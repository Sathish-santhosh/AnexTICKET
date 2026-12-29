import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import crypto from 'crypto';
import { hash } from '@node-rs/argon2';
import {
  DocumentReviewStatus,
  EngineerDocumentType,
  EngineerVerificationStatus,
  PartnerApprovalStatus,
  PartnerStatus,
  Prisma,
  TicketStatus,
  UserStatus,
  UserType,
} from '@prisma/client';
import { z } from 'zod';
import {
  adminApprovePartnerSchema,
  adminAssignTierSchema,
  adminCreatePartnerSchema,
  AdminEngineerDetail,
  AdminPartnerRow,
  CreateEngineerProfile,
  EngineerRow,
  maskAadhaar,
  maskAccount,
  presignEngineerDocumentSchema,
  reviewDocumentSchema,
  reviewFinancialsSchema,
  verifyEngineerSchema,
} from '@anexticket/shared';
import { encryptSecret, hmacSha256Hex } from '../../common/crypto/crypto.util';
import { generateTempPassword, tempPasswordExpiry } from '../../common/crypto/temp-password';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { ProductLinesService } from '../catalog/product-lines.service';
import { TiersService } from '../catalog/tiers.service';
import { BrevoEmailService } from '../notifications/brevo-email.service';
import { buildEngineerOnboardingEmail } from '../notifications/engineer-onboarding-email';
import { IssuedCertificate, PartnerCertificateService } from './certificate/partner-certificate.service';
import { computeDocumentsValid, utcDay } from './document-expiry.job';
import { StorageService } from '../storage/storage.service';

/** 409 for a duplicate value; `field` lets the form show the message under that input. */
/** What the partner sees after an engineer is added or the invite is resent (never the password). */
export interface EngineerOnboardingEmailResult {
  sent: boolean;
  email: string;
  expiresAt: string;
}

const ONBOARDING_RESEND_COOLDOWN_MS = 60_000;

function engineerConflict(code: string, field: string, message: string): AppException {
  return new AppException(code, message, HttpStatus.CONFLICT, [{ field, message }]);
}

/** Application states an admin may approve from. */
const APPROVABLE_STATUSES: readonly PartnerApprovalStatus[] = [
  PartnerApprovalStatus.PENDING_REVIEW,
  PartnerApprovalStatus.INFO_REQUESTED,
];

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly brevoEmail: BrevoEmailService,
    private readonly certificates: PartnerCertificateService,
    private readonly productLines: ProductLinesService,
    private readonly tiers: TiersService,
  ) {}

  private readonly logger = new Logger(PartnersService.name);

  async listPartners(params: { status?: string }): Promise<{
    items: AdminPartnerRow[];
    pendingCount: number;
    infoRequestedCount: number;
  }> {
    const validStatus =
      params.status &&
      Object.values(PartnerApprovalStatus).includes(params.status as PartnerApprovalStatus)
        ? (params.status as PartnerApprovalStatus)
        : undefined;

    const where: Prisma.PartnerWhereInput =
      params.status === 'SUSPENDED'
        ? { status: PartnerStatus.SUSPENDED }
        : validStatus
          ? { approvalStatus: validStatus }
          : { approvalStatus: { not: PartnerApprovalStatus.DRAFT } };

    const [rows, pendingCount, infoRequestedCount] = await Promise.all([
      this.prisma.partner.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          partnerUsers: {
            orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
            take: 1,
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  status: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.partner.count({
        where: { approvalStatus: PartnerApprovalStatus.PENDING_REVIEW },
      }),
      this.prisma.partner.count({
        where: { approvalStatus: PartnerApprovalStatus.INFO_REQUESTED },
      }),
    ]);

    return {
      pendingCount,
      infoRequestedCount,
      items: rows.map((p) => ({
        id: p.id,
        legalName: p.legalName,
        tradeName: p.tradeName,
        entityType: p.entityType,
        gstin: p.gstin,
        pan: p.pan,
        contactEmail: p.contactEmail,
        contactPhone: p.contactPhone,
        addressLine: p.addressLine,
        city: p.city,
        state: p.state,
        pincode: p.pincode,
        serviceCategories: p.serviceCategories,
        teamSize: p.teamSize,
        approvalStatus: p.approvalStatus,
        rejectionReason: p.rejectionReason,
        status: p.status,
        tier: p.tier,
        maxOpenTickets: p.maxOpenTickets,
        maxRadiusKm: p.maxRadiusKm,
        openTicketCount: p.openTicketCount,
        documentsValid: p.documentsValid,
        approvedAt: p.approvedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
        owner: p.partnerUsers[0]?.user ?? null,
      })),
    };
  }

  /**
   * Admin-initiated partner creation: auto-approved immediately so the partner can log in right away.
   */
  /** 404 unless the partner exists (admin sub-resource routes: documents, financials, coverage). */
  async assertPartnerExists(partnerId: string): Promise<void> {
    const found = await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { id: true } });
    if (!found) throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
  }

  async createPartnerAutoApproved(
    input: z.infer<typeof adminCreatePartnerSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<AdminPartnerRow> {
    input = {
      ...input,
      serviceCategories: await this.productLines.assertActive(input.serviceCategories),
      tier: await this.tiers.assertActiveTier(input.tier),
    };
    await this.tiers.assertRange(input.maxRadiusKm);
    const normalizedEmail = input.email.trim().toLowerCase();
    const [existingEmail, existingPhone, existingGstin, ownerRole] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      this.prisma.user.findUnique({ where: { phone: input.phone } }),
      input.gstin ? this.prisma.partner.findUnique({ where: { gstin: input.gstin } }) : null,
      this.prisma.role.findUnique({ where: { code: 'PARTNER_OWNER' } }),
    ]);

    const conflicts: Array<{ field: string; message: string; code: string }> = [];
    if (existingEmail) {
      conflicts.push({
        field: 'email',
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'A user with this business email already exists.',
      });
    }
    if (existingPhone) {
      conflicts.push({
        field: 'phone',
        code: 'PHONE_ALREADY_REGISTERED',
        message: 'A user with this mobile number already exists.',
      });
    }
    if (existingGstin) {
      conflicts.push({
        field: 'gstin',
        code: 'GSTIN_ALREADY_REGISTERED',
        message: 'A partner with this GSTIN is already registered.',
      });
    }
    if (conflicts.length > 0) {
      throw new AppException(
        conflicts.length === 1 ? conflicts[0].code : 'REGISTRATION_CONFLICT',
        conflicts.map((c) => c.message).join(' '),
        HttpStatus.CONFLICT,
        conflicts.map(({ field, message }) => ({ field, message })),
      );
    }
    if (!ownerRole) {
      throw new AppException(
        'ROLE_NOT_FOUND',
        'Partner owner role is not seeded',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const passwordHash = await hash(input.password);
    const partnerId = newId();
    const userId = newId();
    const now = new Date();

    const partner = await this.prisma.$transaction(async (tx) => {
      const created = await tx.partner.create({
        data: {
          id: partnerId,
          legalName: input.companyName.trim(),
          tradeName: input.tradeName?.trim() || input.companyName.trim(),
          entityType: input.entityType,
          gstin: input.gstin ?? null,
          pan: input.pan ?? null,
          contactEmail: normalizedEmail,
          contactPhone: input.phone,
          addressLine: input.addressLine.trim(),
          city: input.city.trim(),
          state: input.state.trim(),
          pincode: input.pincode,
          serviceCategories: input.serviceCategories,
          teamSize: input.teamSize,
          approvalStatus: PartnerApprovalStatus.APPROVED,
          approvedByUserId: actorUserId,
          approvedAt: now,
          acceptedTermsAt: now,
          status: PartnerStatus.ACTIVE,
          tier: input.tier,
          maxOpenTickets: input.maxOpenTickets,
          maxRadiusKm: input.maxRadiusKm,
          documentsValid: true,
        },
      });

      await tx.partnerService.createMany({
        data: input.serviceCategories.map((code) => ({
          id: newId(),
          partnerId,
          serviceCategoryCode: code,
          experienceYears: 1,
          isActive: true,
        })),
      });

      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: null,
          toStatus: PartnerApprovalStatus.APPROVED,
          actorUserId,
          note: 'Created directly by AnexSECURE Admin (auto-approved).',
        },
      });

      await tx.user.create({
        data: {
          id: userId,
          userType: UserType.PARTNER_USER,
          fullName: input.contactName.trim(),
          email: normalizedEmail,
          phone: input.phone,
          passwordHash,
          status: UserStatus.ACTIVE,
          userRoles: { create: { roleId: ownerRole.id } },
          partnerLink: {
            create: {
              id: newId(),
              partnerId,
              title: 'Primary Owner',
              isOwner: true,
            },
          },
        },
      });

      return created;
    });

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_CREATED_AND_APPROVED',
      entity: 'partner',
      entityId: partnerId,
      after: {
        legalName: partner.legalName,
        approvalStatus: partner.approvalStatus,
        tier: partner.tier,
        maxOpenTickets: partner.maxOpenTickets,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      id: partner.id,
      legalName: partner.legalName,
      tradeName: partner.tradeName,
      entityType: partner.entityType,
      gstin: partner.gstin,
      pan: partner.pan,
      contactEmail: partner.contactEmail,
      contactPhone: partner.contactPhone,
      addressLine: partner.addressLine,
      city: partner.city,
      state: partner.state,
      pincode: partner.pincode,
      serviceCategories: partner.serviceCategories,
      teamSize: partner.teamSize,
      approvalStatus: partner.approvalStatus,
      rejectionReason: partner.rejectionReason,
      status: partner.status,
      tier: partner.tier,
      maxOpenTickets: partner.maxOpenTickets,
      maxRadiusKm: partner.maxRadiusKm,
      openTicketCount: partner.openTicketCount,
      documentsValid: partner.documentsValid,
      approvedAt: partner.approvedAt?.toISOString() ?? null,
      createdAt: partner.createdAt.toISOString(),
      owner: {
        id: userId,
        fullName: input.contactName.trim(),
        email: normalizedEmail,
        phone: input.phone,
        status: UserStatus.ACTIVE,
      },
    };
  }

  async approvePartner(
    partnerId: string,
    input: z.infer<typeof adminApprovePartnerSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    input = { ...input, tier: await this.tiers.assertActiveTier(input.tier) };
    await this.tiers.assertRange(input.maxRadiusKm);
    const existing = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: {
        partnerUsers: {
          orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
          take: 1,
          include: { user: { select: { fullName: true, email: true } } },
        },
      },
    });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }
    // Only a submitted application can be approved. A SUSPENDED partner goes through the audited
    // reactivate flow; DRAFT/REJECTED must be (re)submitted and reviewed first.
    if (!APPROVABLE_STATUSES.includes(existing.approvalStatus)) {
      throw new AppException(
        'INVALID_STATUS',
        `Partner cannot be approved from ${existing.approvalStatus}`,
        HttpStatus.CONFLICT,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.partner.update({
        where: { id: partnerId },
        data: {
          approvalStatus: PartnerApprovalStatus.APPROVED,
          status: PartnerStatus.ACTIVE,
          documentsValid: true,
          rejectionReason: null,
          approvedByUserId: actorUserId,
          approvedAt: new Date(),
          tier: input.tier,
          maxOpenTickets: input.maxOpenTickets,
          ...(input.maxRadiusKm ? { maxRadiusKm: input.maxRadiusKm } : {}),
        },
        select: {
          id: true,
          legalName: true,
          approvalStatus: true,
          tier: true,
          maxOpenTickets: true,
          maxRadiusKm: true,
          approvedAt: true,
        },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: existing.approvalStatus,
          toStatus: PartnerApprovalStatus.APPROVED,
          actorUserId,
          note: `Approved as Tier ${input.tier} (max ${input.maxOpenTickets} open tickets).`,
        },
      });
      return next;
    });

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_APPROVED',
      entity: 'partner',
      entityId: partnerId,
      before: { approvalStatus: existing.approvalStatus, tier: existing.tier },
      after: {
        approvalStatus: updated.approvalStatus,
        tier: updated.tier,
        maxOpenTickets: updated.maxOpenTickets,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    // Signed "Authorized Service Partner" certificate: stored in S3 and attached to the email.
    // The approval stands even if this fails; staff can re-issue it from the partner page.
    let issued: IssuedCertificate | null = null;
    try {
      issued = await this.certificates.issue(partnerId, actorUserId, meta);
    } catch (err) {
      this.logger.error(`Partner certificate not issued for ${partnerId}: ${(err as Error).message}`);
    }

    const owner = existing.partnerUsers[0]?.user;
    const recipientEmail = existing.contactEmail || owner?.email || '';
    const emailResult = recipientEmail
      ? await this.brevoEmail.sendPartnerApprovedEmail(
          {
            partnerId,
            companyName: updated.legalName,
            contactName: owner?.fullName || updated.legalName,
            contactEmail: recipientEmail,
            tier: updated.tier,
            maxOpenTickets: updated.maxOpenTickets,
            maxRadiusKm: updated.maxRadiusKm,
            certificateNo: issued?.certificate.certificateNo,
          },
          issued ? [{ name: issued.fileName, content: issued.pdf, contentType: 'application/pdf' }] : undefined,
        )
      : { sent: false, provider: 'skipped' as const };

    return {
      ...updated,
      emailNotified: emailResult.sent,
      certificate: issued?.certificate ?? null,
    };
  }

  async requestInfo(partnerId: string, message: string, actorUserId: string, meta: RequestMeta) {
    const existing = await this.prisma.partner.findUnique({ where: { id: partnerId } });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.partner.update({
        where: { id: partnerId },
        data: { approvalStatus: PartnerApprovalStatus.INFO_REQUESTED },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: existing.approvalStatus,
          toStatus: PartnerApprovalStatus.INFO_REQUESTED,
          actorUserId,
          note: message.slice(0, 500),
        },
      });
      await tx.partnerInfoMessage.create({
        data: {
          id: newId(),
          partnerId,
          senderUserId: actorUserId,
          senderSide: 'ADMIN',
          message,
        },
      });
    });

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_INFO_REQUESTED',
      entity: 'partner',
      entityId: partnerId,
      before: { approvalStatus: existing.approvalStatus },
      after: { approvalStatus: PartnerApprovalStatus.INFO_REQUESTED },
      reason: message.slice(0, 400),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { partnerId, approvalStatus: PartnerApprovalStatus.INFO_REQUESTED };
  }

  async rejectPartner(
    partnerId: string,
    reason: string,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: { partnerUsers: { select: { userId: true } } },
    });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const userIds = existing.partnerUsers.map((pu) => pu.userId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.partner.update({
        where: { id: partnerId },
        data: {
          approvalStatus: PartnerApprovalStatus.REJECTED,
          rejectionReason: reason,
          documentsValid: false,
          maxOpenTickets: 0,
        },
        select: { id: true, legalName: true, approvalStatus: true, rejectionReason: true },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: existing.approvalStatus,
          toStatus: PartnerApprovalStatus.REJECTED,
          actorUserId,
          note: reason,
        },
      });
      if (userIds.length > 0) {
        await tx.user.updateMany({
          where: { id: { in: userIds } },
          data: { sessionEpoch: { increment: 1 } },
        });
        await tx.session.updateMany({
          where: { userId: { in: userIds }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return next;
    });

    await Promise.all(userIds.map((id) => this.redis.invalidateSessionEpoch(id)));

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_REJECTED',
      entity: 'partner',
      entityId: partnerId,
      before: { approvalStatus: existing.approvalStatus },
      after: { approvalStatus: PartnerApprovalStatus.REJECTED, rejectionReason: reason },
      reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }

  async suspendPartner(partnerId: string, reason: string, actorUserId: string, meta: RequestMeta) {
    const existing = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      include: { partnerUsers: { select: { userId: true } } },
    });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const userIds = existing.partnerUsers.map((pu) => pu.userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.partner.update({
        where: { id: partnerId },
        data: { status: PartnerStatus.SUSPENDED },
      });
      await tx.partnerStatusHistory.create({
        data: {
          id: newId(),
          partnerId,
          fromStatus: existing.approvalStatus,
          toStatus: existing.approvalStatus,
          actorUserId,
          note: `Suspended: ${reason}`,
        },
      });
      if (userIds.length > 0) {
        await tx.user.updateMany({
          where: { id: { in: userIds } },
          data: { sessionEpoch: { increment: 1 } },
        });
        await tx.session.updateMany({
          where: { userId: { in: userIds }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });

    await Promise.all(userIds.map((id) => this.redis.invalidateSessionEpoch(id)));
    await this.audit.record({
      actorUserId,
      action: 'PARTNER_SUSPENDED',
      entity: 'partner',
      entityId: partnerId,
      before: { status: existing.status },
      after: { status: PartnerStatus.SUSPENDED },
      reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { partnerId, status: PartnerStatus.SUSPENDED };
  }

  async reactivatePartner(partnerId: string, actorUserId: string, meta: RequestMeta) {
    const existing = await this.prisma.partner.findUnique({ where: { id: partnerId } });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }
    await this.prisma.partner.update({
      where: { id: partnerId },
      data: { status: PartnerStatus.ACTIVE },
    });
    await this.audit.record({
      actorUserId,
      action: 'PARTNER_REACTIVATED',
      entity: 'partner',
      entityId: partnerId,
      before: { status: existing.status },
      after: { status: PartnerStatus.ACTIVE },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { partnerId, status: PartnerStatus.ACTIVE };
  }

  async assignTier(
    partnerId: string,
    input: z.infer<typeof adminAssignTierSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    input = { ...input, tier: await this.tiers.assertActiveTier(input.tier) };
    await this.tiers.assertRange(input.maxRadiusKm);
    const [existing, tierCfg] = await Promise.all([
      this.prisma.partner.findUnique({ where: { id: partnerId } }),
      this.prisma.partnerTier.findUnique({ where: { code: input.tier } }),
    ]);
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }
    const maxOpenTickets = input.maxOpenTickets ?? tierCfg?.defaultMaxOpenTickets ?? 10;
    const maxRadiusKm = input.maxRadiusKm ?? tierCfg?.defaultMaxRadiusKm ?? existing.maxRadiusKm;

    const updated = await this.prisma.partner.update({
      where: { id: partnerId },
      data: {
        tier: input.tier,
        maxOpenTickets,
        maxRadiusKm,
      },
      select: { id: true, tier: true, maxOpenTickets: true, maxRadiusKm: true },
    });

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_TIER_ASSIGNED',
      entity: 'partner',
      entityId: partnerId,
      before: { tier: existing.tier, maxOpenTickets: existing.maxOpenTickets },
      after: updated,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  async listTiers() {
    // Active tiers only, in the admin's display order (Settings → Partner tiers)
    return this.prisma.partnerTier.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  }

  async reviewDocument(
    partnerId: string,
    documentId: string,
    input: z.infer<typeof reviewDocumentSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const doc = await this.prisma.partnerDocument.findFirst({
      where: { id: documentId, partnerId },
    });
    if (!doc) {
      throw new AppException('NOT_FOUND', 'Document not found', HttpStatus.NOT_FOUND);
    }
    if (input.decision === 'APPROVED' && doc.scanStatus !== 'CLEAN') {
      throw new AppException(
        'DOCUMENT_NOT_CLEAN',
        'Only malware-scanned CLEAN documents can be approved.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { updated, documentsValidChanged } = await this.prisma.$transaction(async (tx) => {
      const doc = await tx.partnerDocument.update({
        where: { id: documentId },
        data: {
          reviewStatus: input.decision as DocumentReviewStatus,
          rejectionReason: input.decision === 'REJECTED' ? (input.rejectionReason ?? 'Rejected during review') : null,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
        },
        select: { id: true, docType: true, reviewStatus: true, rejectionReason: true, reviewedAt: true },
      });
      // Approving a renewed document must restore allocation eligibility once every
      // mandatory type is valid again (the expiry sweep only ever clears the flag).
      const partner = await tx.partner.findUnique({
        where: { id: partnerId },
        select: { approvalStatus: true, documentsValid: true },
      });
      let changed: boolean | null = null;
      if (partner?.approvalStatus === PartnerApprovalStatus.APPROVED) {
        const valid = await computeDocumentsValid(tx, partnerId, utcDay(new Date()));
        if (valid !== partner.documentsValid) {
          await tx.partner.update({ where: { id: partnerId }, data: { documentsValid: valid } });
          changed = valid;
        }
      }
      return { updated: doc, documentsValidChanged: changed };
    });
    if (documentsValidChanged !== null) {
      await this.audit.record({
        actorUserId,
        action: 'PARTNER_DOCUMENTS_VALIDITY_CHANGED',
        entity: 'partner',
        entityId: partnerId,
        after: { documentsValid: documentsValidChanged, triggeredByDocumentId: documentId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    await this.audit.record({
      actorUserId,
      action: input.decision === 'APPROVED' ? 'PARTNER_DOC_APPROVED' : 'PARTNER_DOC_REJECTED',
      entity: 'partner_document',
      entityId: documentId,
      after: { partnerId, decision: input.decision },
      reason: input.rejectionReason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  async getDocumentDownloadUrl(partnerId: string, documentId: string) {
    const doc = await this.prisma.partnerDocument.findFirst({
      where: { id: documentId, partnerId },
    });
    if (!doc) {
      throw new AppException('NOT_FOUND', 'Document not found', HttpStatus.NOT_FOUND);
    }
    if (doc.scanStatus !== 'CLEAN') {
      throw new AppException(
        'DOCUMENT_UNAVAILABLE',
        'Document download is blocked until malware scan reports CLEAN.',
        HttpStatus.FORBIDDEN,
      );
    }
    return this.storage.createPresignedDownloadUrl({
      bucket: doc.bucket,
      s3Key: doc.s3Key,
      downloadFileName: doc.originalName,
    });
  }

  async reviewFinancials(
    partnerId: string,
    input: z.infer<typeof reviewFinancialsSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.partnerFinancial.findUnique({ where: { partnerId } });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner financials not submitted yet', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.partnerFinancial.update({
      where: { partnerId },
      data: {
        reviewStatus: input.decision as DocumentReviewStatus,
        reviewNotes: input.reviewNotes ?? null,
        ...(input.extractedFiguresJson
          ? { extractedFiguresJson: input.extractedFiguresJson as Prisma.InputJsonValue }
          : {}),
        reviewedById: actorUserId,
        reviewedAt: new Date(),
      },
      select: { id: true, reviewStatus: true, reviewNotes: true, reviewedAt: true },
    });

    await this.audit.record({
      actorUserId,
      action: 'PARTNER_FINANCIALS_REVIEWED',
      entity: 'partner_financial',
      entityId: existing.id,
      after: { partnerId, decision: input.decision },
      reason: input.reviewNotes,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  // ===========================================================================
  // Engineers (Partner adds; Admin verifies; white-labeled AXE-XXXXX ID)
  // ===========================================================================

  async createEngineer(
    partnerId: string,
    input: CreateEngineerProfile,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<EngineerRow & { onboardingEmail: EngineerOnboardingEmailResult }> {
    const env = loadEnv();
    input = { ...input, skills: await this.productLines.assertActive(input.skills, 'skills') };
    const normalizedEmail = input.email.trim().toLowerCase();
    const aadhaarHash = hmacSha256Hex(`AADHAAR:${input.aadhaarNumber}`, env.OTP_HMAC_PEPPER);
    const [existingPhone, existingEmail, existingAadhaar, engRole, partner] = await Promise.all([
      this.prisma.user.findUnique({ where: { phone: input.phone } }),
      this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      this.prisma.engineer.findUnique({ where: { aadhaarHash }, select: { id: true } }),
      this.prisma.role.findUnique({ where: { code: 'ENGINEER' } }),
      this.prisma.partner.findUnique({ where: { id: partnerId }, select: { legalName: true, tradeName: true } }),
    ]);

    if (existingPhone) throw engineerConflict('PHONE_ALREADY_REGISTERED', 'phone', 'This mobile number is already registered. Use another number.');
    if (existingEmail) throw engineerConflict('EMAIL_ALREADY_REGISTERED', 'email', 'This email is already registered. Use another email.');
    if (existingAadhaar) throw engineerConflict('AADHAAR_ALREADY_REGISTERED', 'aadhaarNumber', 'An engineer with this Aadhaar is already registered.');
    if (!engRole) {
      throw new AppException('ROLE_NOT_FOUND', 'ENGINEER role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    // The engineer never gets a partner-chosen password: a random temporary one is emailed and
    // must be replaced at first sign-in (enforced by the PASSWORD_CHANGE_REQUIRED guard).
    const tempPassword = generateTempPassword();
    const passwordHash = await hash(tempPassword);
    const tempPasswordExpiresAt = tempPasswordExpiry();
    const userId = newId();
    const engineerId = newId();
    const anexEngineerId = `AXE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const isoDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

    const eng = await this.prisma.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          id: userId,
          userType: UserType.ENGINEER,
          fullName: input.fullName.trim(),
          phone: input.phone,
          email: normalizedEmail,
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt,
          status: UserStatus.ACTIVE,
          userRoles: { create: { roleId: engRole.id } },
        },
      });
      return tx.engineer.create({
        data: {
          id: engineerId,
          partnerId,
          userId,
          anexEngineerId,
          employeeCode: input.employeeCode?.trim() || null,
          fullName: input.fullName.trim(),
          phone: input.phone,
          email: normalizedEmail,
          verificationStatus: EngineerVerificationStatus.PENDING,
          dateOfBirth: isoDate(input.dateOfBirth),
          gender: input.gender,
          qualification: input.qualification ?? null,
          experienceYears: input.experienceYears ?? null,
          addressLine: input.addressLine,
          city: input.city,
          state: input.state,
          pincode: input.pincode,
          emergencyContactName: input.emergencyContactName,
          emergencyContactPhone: input.emergencyContactPhone,
          // Aadhaar and account number: ciphertext + last 4 only (never logged or returned)
          aadhaarEnc: encryptSecret(input.aadhaarNumber, env.DATA_ENCRYPTION_KEY),
          aadhaarHash,
          aadhaarLast4: input.aadhaarNumber.slice(-4),
          aadhaarConsentAt: new Date(),
          drivingLicenceNo: input.drivingLicenceNo ?? null,
          drivingLicenceExpiry: input.drivingLicenceExpiry ? isoDate(input.drivingLicenceExpiry) : null,
          bankAccountHolder: input.bankAccountHolder,
          bankName: input.bankName,
          bankAccountEnc: encryptSecret(input.bankAccountNumber, env.DATA_ENCRYPTION_KEY),
          bankAccountLast4: input.bankAccountNumber.slice(-4),
          bankIfsc: input.bankIfsc,
          skills: {
            create: input.skills.map((code) => ({
              id: newId(),
              partnerId,
              serviceCategoryCode: code,
              level: 'CERTIFIED',
            })),
          },
        },
        include: { skills: true, _count: { select: { documents: true } } },
      });
    }).catch((err: unknown) => {
      // Two requests with the same phone / email / Aadhaar raced past the checks above
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = String((err.meta?.target as string[] | string | undefined) ?? '');
        if (target.includes('aadhaar')) throw engineerConflict('AADHAAR_ALREADY_REGISTERED', 'aadhaarNumber', 'An engineer with this Aadhaar is already registered.');
        if (target.includes('email')) throw engineerConflict('EMAIL_ALREADY_REGISTERED', 'email', 'This email is already registered. Use another email.');
        if (target.includes('phone')) throw engineerConflict('PHONE_ALREADY_REGISTERED', 'phone', 'This mobile number is already registered. Use another number.');
      }
      throw err;
    });

    await this.audit.record({
      actorUserId,
      action: 'ENGINEER_CREATED',
      entity: 'engineer',
      entityId: engineerId,
      // No PII: only which KYC parts were captured
      after: {
        partnerId,
        anexEngineerId,
        skills: input.skills,
        kyc: { aadhaar: true, bank: true, drivingLicence: Boolean(input.drivingLicenceNo), aadhaarConsent: true },
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const onboardingEmail = await this.sendEngineerOnboardingEmail(
      {
        engineerId,
        engineerName: eng.fullName,
        partnerName: partner?.tradeName || partner?.legalName || 'Your service partner',
        anexEngineerId,
        email: normalizedEmail,
        phone: eng.phone,
        tempPassword,
        expiresAt: tempPasswordExpiresAt,
      },
      actorUserId,
      meta,
    );

    return {
      id: eng.id,
      partnerId: eng.partnerId,
      userId: eng.userId,
      anexEngineerId: eng.anexEngineerId,
      employeeCode: eng.employeeCode,
      fullName: eng.fullName,
      phone: eng.phone,
      email: eng.email,
      aadhaarLast4: eng.aadhaarLast4,
      verificationStatus: eng.verificationStatus,
      rejectionReason: eng.rejectionReason,
      isActive: eng.isActive,
      skills: eng.skills.map((s) => s.serviceCategoryCode),
      documentsCount: eng._count.documents,
      createdAt: eng.createdAt.toISOString(),
      onboardingEmail,
    };
  }

  /**
   * Sends a fresh temporary password to an engineer who has not set their own password yet.
   * The previous temporary password and any session opened with it stop working.
   */
  async resendEngineerOnboarding(
    partnerId: string,
    engineerId: string,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<EngineerOnboardingEmailResult> {
    const eng = await this.prisma.engineer.findFirst({
      where: { id: engineerId, partnerId },
      select: {
        id: true,
        fullName: true,
        phone: true,
        anexEngineerId: true,
        isActive: true,
        onboardingEmailSentAt: true,
        partner: { select: { legalName: true, tradeName: true } },
        user: { select: { id: true, email: true, passwordHash: true, mustChangePassword: true, status: true, deletedAt: true } },
      },
    });
    if (!eng) throw new AppException('NOT_FOUND', 'Engineer not found', HttpStatus.NOT_FOUND);
    if (!eng.isActive || eng.user.deletedAt || eng.user.status !== UserStatus.ACTIVE) {
      throw new AppException('ENGINEER_INACTIVE', 'This engineer is not active.', HttpStatus.CONFLICT);
    }
    if (!eng.user.mustChangePassword && eng.user.passwordHash) {
      throw new AppException(
        'ENGINEER_ALREADY_ONBOARDED',
        'This engineer has already set their own password. They can use "Forgot password" on the sign-in page.',
        HttpStatus.CONFLICT,
      );
    }
    const email = eng.user.email;
    if (!email) {
      throw new AppException('ENGINEER_EMAIL_MISSING', 'Add an email address for this engineer first.', HttpStatus.CONFLICT);
    }
    if (eng.onboardingEmailSentAt && Date.now() - eng.onboardingEmailSentAt.getTime() < ONBOARDING_RESEND_COOLDOWN_MS) {
      throw new AppException('ONBOARDING_EMAIL_TOO_SOON', 'The email was just sent. Wait a minute before sending it again.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const tempPassword = generateTempPassword();
    const passwordHash = await hash(tempPassword);
    const expiresAt = tempPasswordExpiry();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: eng.user.id },
        data: {
          passwordHash,
          mustChangePassword: true,
          tempPasswordExpiresAt: expiresAt,
          failedLoginCount: 0,
          lockedUntil: null,
          sessionEpoch: { increment: 1 },
        },
      });
      await tx.session.updateMany({ where: { userId: eng.user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.redis.invalidateSessionEpoch(eng.user.id);

    return this.sendEngineerOnboardingEmail(
      {
        engineerId: eng.id,
        engineerName: eng.fullName,
        partnerName: eng.partner.tradeName || eng.partner.legalName,
        anexEngineerId: eng.anexEngineerId,
        email,
        phone: eng.phone,
        tempPassword,
        expiresAt,
      },
      actorUserId,
      meta,
      true,
    );
  }

  private async sendEngineerOnboardingEmail(
    p: {
      engineerId: string;
      engineerName: string;
      partnerName: string;
      anexEngineerId: string;
      email: string;
      phone: string;
      tempPassword: string;
      expiresAt: Date;
    },
    actorUserId: string,
    meta: RequestMeta,
    resend = false,
  ): Promise<EngineerOnboardingEmailResult> {
    const env = loadEnv();
    const mail = buildEngineerOnboardingEmail({
      engineerName: p.engineerName,
      partnerName: p.partnerName,
      anexEngineerId: p.anexEngineerId,
      email: p.email,
      phone: p.phone,
      tempPassword: p.tempPassword,
      expiresAt: p.expiresAt,
      portalBaseUrl: env.NEXT_PUBLIC_PORTAL_URL,
      supportEmail: env.NEXT_PUBLIC_SUPPORT_EMAIL,
      supportPhone: env.NEXT_PUBLIC_SUPPORT_PHONE,
    });
    const result = await this.brevoEmail.sendEmail({
      to: [p.email],
      subject: mail.subject,
      htmlContent: mail.htmlContent,
      textContent: mail.textContent,
    });
    if (result.sent) {
      await this.prisma.engineer.update({ where: { id: p.engineerId }, data: { onboardingEmailSentAt: new Date() } });
    }
    await this.audit.record({
      actorUserId,
      action: resend ? 'ENGINEER_ONBOARDING_EMAIL_RESENT' : 'ENGINEER_ONBOARDING_EMAIL_SENT',
      entity: 'engineer',
      entityId: p.engineerId,
      // Delivery outcome only: no address, no password
      after: { sent: result.sent, provider: result.provider, tempPasswordExpiresAt: p.expiresAt.toISOString() },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { sent: result.sent, email: p.email, expiresAt: p.expiresAt.toISOString() };
  }

  async listEngineersForPartner(partnerId: string): Promise<EngineerRow[]> {
    const rows = await this.prisma.engineer.findMany({
      where: { partnerId },
      orderBy: { createdAt: 'desc' },
      include: { skills: true, _count: { select: { documents: true } } },
    });
    return rows.map((e) => ({
      id: e.id,
      partnerId: e.partnerId,
      userId: e.userId,
      anexEngineerId: e.anexEngineerId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      phone: e.phone,
      email: e.email,
      aadhaarLast4: e.aadhaarLast4,
      verificationStatus: e.verificationStatus,
      rejectionReason: e.rejectionReason,
      isActive: e.isActive,
      skills: e.skills.map((s) => s.serviceCategoryCode),
      documentsCount: e._count.documents,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  async listAllEngineers(status?: string): Promise<EngineerRow[]> {
    const validStatus =
      status &&
      Object.values(EngineerVerificationStatus).includes(status as EngineerVerificationStatus)
        ? (status as EngineerVerificationStatus)
        : undefined;
    const rows = await this.prisma.engineer.findMany({
      where: validStatus ? { verificationStatus: validStatus } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        partner: { select: { legalName: true } },
        skills: true,
        _count: {
          select: {
            documents: true,
            tickets: {
              where: {
                status: {
                  in: [
                    TicketStatus.ENGINEER_ASSIGNED,
                    TicketStatus.ON_THE_WAY,
                    TicketStatus.REACHED,
                    TicketStatus.IN_PROGRESS,
                    TicketStatus.ON_HOLD,
                    TicketStatus.PENDING_CONFIRMATION,
                  ],
                },
              },
            },
          },
        },
      },
    });
    return rows.map((e) => ({
      id: e.id,
      partnerId: e.partnerId,
      partnerName: e.partner.legalName,
      city: e.city,
      experienceYears: e.experienceYears,
      openJobs: e._count.tickets,
      userId: e.userId,
      anexEngineerId: e.anexEngineerId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      phone: e.phone,
      email: e.email,
      aadhaarLast4: e.aadhaarLast4,
      verificationStatus: e.verificationStatus,
      rejectionReason: e.rejectionReason,
      isActive: e.isActive,
      skills: e.skills.map((s) => s.serviceCategoryCode),
      documentsCount: e._count.documents,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  /** Partner desk: the same masked engineer view, only for an engineer of this partner. */
  async getOwnEngineerDetail(partnerId: string, engineerId: string): Promise<AdminEngineerDetail> {
    const own = await this.prisma.engineer.findFirst({ where: { id: engineerId, partnerId }, select: { id: true } });
    if (!own) throw new AppException('NOT_FOUND', 'Engineer not found', HttpStatus.NOT_FOUND);
    return this.getEngineerDetail(engineerId);
  }

  /** Admin read-only view of one engineer: KYC (masked), documents, partner, account and job history. */
  async getEngineerDetail(engineerId: string): Promise<AdminEngineerDetail> {
    const e = await this.prisma.engineer.findUnique({
      where: { id: engineerId },
      include: {
        partner: { select: { id: true, legalName: true, city: true, tier: true, contactPhone: true } },
        user: { select: { id: true, status: true, lastLoginAt: true, mfaEnabled: true } },
        skills: { select: { serviceCategoryCode: true } },
        documents: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            docType: true,
            originalName: true,
            mimeType: true,
            sizeBytes: true,
            numberLast4: true,
            reviewStatus: true,
            scanStatus: true,
            expiresAt: true,
            createdAt: true,
          },
        },
      },
    });
    if (!e) throw new AppException('NOT_FOUND', 'Engineer not found', HttpStatus.NOT_FOUND);

    const OPEN: TicketStatus[] = [
      TicketStatus.ENGINEER_ASSIGNED,
      TicketStatus.ON_THE_WAY,
      TicketStatus.REACHED,
      TicketStatus.IN_PROGRESS,
      TicketStatus.ON_HOLD,
      TicketStatus.PENDING_CONFIRMATION,
    ];
    const [total, open, completed, recent, verifier] = await Promise.all([
      this.prisma.ticket.count({ where: { engineerId } }),
      this.prisma.ticket.count({ where: { engineerId, status: { in: OPEN } } }),
      this.prisma.ticket.count({ where: { engineerId, status: { in: [TicketStatus.COMPLETED, TicketStatus.CLOSED] } } }),
      this.prisma.ticket.findMany({
        where: { engineerId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          ticketNo: true,
          status: true,
          createdAt: true,
          serviceCategory: { select: { code: true } },
          site: { select: { city: true } },
        },
      }),
      e.verifiedById
        ? this.prisma.user.findUnique({ where: { id: e.verifiedById }, select: { fullName: true } })
        : Promise.resolve(null),
    ]);
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

    return {
      id: e.id,
      anexEngineerId: e.anexEngineerId,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      phone: e.phone,
      email: e.email,
      gender: e.gender,
      dateOfBirth: day(e.dateOfBirth),
      qualification: e.qualification,
      experienceYears: e.experienceYears,
      addressLine: e.addressLine,
      city: e.city,
      state: e.state,
      pincode: e.pincode,
      emergencyContactName: e.emergencyContactName,
      emergencyContactPhone: e.emergencyContactPhone,
      aadhaarMasked: maskAadhaar(e.aadhaarLast4),
      aadhaarConsentAt: e.aadhaarConsentAt?.toISOString() ?? null,
      drivingLicenceNo: e.drivingLicenceNo,
      drivingLicenceExpiry: day(e.drivingLicenceExpiry),
      bankAccountHolder: e.bankAccountHolder,
      bankName: e.bankName,
      bankAccountMasked: maskAccount(e.bankAccountLast4),
      bankIfsc: e.bankIfsc,
      verificationStatus: e.verificationStatus,
      rejectionReason: e.rejectionReason,
      verifiedAt: e.verifiedAt?.toISOString() ?? null,
      verifiedByName: verifier?.fullName ?? null,
      isActive: e.isActive,
      onboardingEmailSentAt: e.onboardingEmailSentAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      skills: e.skills.map((s) => s.serviceCategoryCode),
      partner: {
        id: e.partner.id,
        name: e.partner.legalName,
        city: e.partner.city,
        tier: e.partner.tier,
        contactPhone: e.partner.contactPhone,
      },
      account: e.user
        ? {
            userId: e.user.id,
            status: e.user.status,
            lastLoginAt: e.user.lastLoginAt?.toISOString() ?? null,
            mfaEnabled: e.user.mfaEnabled,
          }
        : null,
      documents: e.documents.map((d) => ({
        ...d,
        expiresAt: day(d.expiresAt),
        createdAt: d.createdAt.toISOString(),
      })),
      stats: {
        totalJobs: total,
        openJobs: open,
        completedJobs: completed,
        lastJobAt: recent[0]?.createdAt.toISOString() ?? null,
      },
      recentJobs: recent.map((t) => ({
        id: t.id,
        ticketNo: t.ticketNo,
        status: t.status,
        serviceCategoryCode: t.serviceCategory.code,
        createdAt: t.createdAt.toISOString(),
        siteCity: t.site?.city ?? null,
      })),
    };
  }

  async verifyEngineer(
    engineerId: string,
    input: z.infer<typeof verifyEngineerSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const eng = await this.prisma.engineer.findUnique({ where: { id: engineerId } });
    if (!eng) {
      throw new AppException('NOT_FOUND', 'Engineer not found', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.engineer.update({
      where: { id: engineerId },
      data: {
        verificationStatus: input.decision as EngineerVerificationStatus,
        rejectionReason: input.decision === 'VERIFIED' ? null : (input.rejectionReason ?? null),
        verifiedById: actorUserId,
        verifiedAt: new Date(),
        isActive: input.decision === 'VERIFIED',
      },
      select: { id: true, anexEngineerId: true, verificationStatus: true, verifiedAt: true },
    });

    await this.audit.record({
      actorUserId,
      action: `ENGINEER_${input.decision}`,
      entity: 'engineer',
      entityId: engineerId,
      before: { verificationStatus: eng.verificationStatus },
      after: { verificationStatus: input.decision },
      reason: input.rejectionReason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  }

  /**
   * Partner desk verification: only the partner's own engineer, only from PENDING or REJECTED
   * (a SUSPENDED engineer was stopped by AnexSECURE and stays with AnexSECURE), and approval
   * needs the KYC profile on file.
   */
  async partnerVerifyEngineer(
    partnerId: string,
    engineerId: string,
    input: { decision: 'VERIFIED' | 'REJECTED'; rejectionReason?: string },
    actorUserId: string,
    meta: RequestMeta,
  ) {
    const eng = await this.prisma.engineer.findFirst({ where: { id: engineerId, partnerId } });
    if (!eng) throw new AppException('NOT_FOUND', 'Engineer not found', HttpStatus.NOT_FOUND);
    if (eng.verificationStatus === 'SUSPENDED') {
      throw new AppException('FORBIDDEN', 'AnexSECURE suspended this engineer. Contact AnexSECURE support to review it.', HttpStatus.FORBIDDEN);
    }
    if (eng.verificationStatus === 'VERIFIED' && input.decision === 'REJECTED') {
      throw new AppException('INVALID_STATUS', 'This engineer is already verified. Contact AnexSECURE support to take them off jobs.', HttpStatus.CONFLICT);
    }
    if (eng.verificationStatus === input.decision) {
      throw new AppException('INVALID_STATUS', `This engineer is already ${input.decision === 'VERIFIED' ? 'verified' : 'rejected'}.`, HttpStatus.CONFLICT);
    }
    if (input.decision === 'VERIFIED') {
      const complete = Boolean(eng.dateOfBirth && eng.addressLine && eng.emergencyContactPhone && eng.aadhaarHash && eng.bankAccountLast4);
      if (!complete) {
        throw new AppException(
          'PROFILE_INCOMPLETE',
          'Finish the KYC profile first: date of birth, address, emergency contact, Aadhaar and bank details.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }
    return this.verifyEngineer(engineerId, input, actorUserId, meta);
  }

  async presignEngineerDocument(
    partnerId: string,
    engineerId: string,
    input: z.infer<typeof presignEngineerDocumentSchema>,
  ) {
    const eng = await this.prisma.engineer.findFirst({ where: { id: engineerId, partnerId } });
    if (!eng) {
      throw new AppException('NOT_FOUND', 'Engineer not found for this partner', HttpStatus.NOT_FOUND);
    }
    const env = loadEnv();
    const documentId = newId();
    const bucket = env.S3_BUCKET_PARTNER_DOCS;
    const s3Key = this.storage.buildEngineerDocKey(partnerId, engineerId, documentId, input.fileName);

    const presigned = await this.storage.createPresignedUploadPost({
      bucket,
      s3Key,
      mimeType: input.mimeType,
    });

    await this.prisma.engineerDocument.create({
      data: {
        id: documentId,
        partnerId,
        engineerId,
        docType: input.docType as EngineerDocumentType,
        bucket,
        s3Key,
        originalName: input.fileName.slice(0, 255),
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        numberLast4: input.numberLast4 ?? null,
        expiresAt: input.expiresAt ? new Date(`${input.expiresAt}T00:00:00.000Z`) : null,
      },
    });

    return {
      documentId,
      uploadUrl: presigned.uploadUrl,
      fields: presigned.fields,
      bucket,
      s3Key,
      expiresInSeconds: presigned.expiresInSeconds,
    };
  }

  async confirmEngineerDocument(partnerId: string, engineerId: string, documentId: string) {
    const doc = await this.prisma.engineerDocument.findFirst({
      where: { id: documentId, partnerId, engineerId },
    });
    if (!doc) {
      throw new AppException('NOT_FOUND', 'Engineer document not found', HttpStatus.NOT_FOUND);
    }
    const result = await this.storage.verifyUploadedObject({
      bucket: doc.bucket,
      s3Key: doc.s3Key,
      declaredMime: doc.mimeType,
    });
    const updated = await this.prisma.engineerDocument.update({
      where: { id: doc.id },
      data: {
        scanStatus: result.scanStatus,
        sizeBytes: result.sizeBytes,
      },
      select: { id: true, docType: true, scanStatus: true, originalName: true },
    });
    if (doc.docType === EngineerDocumentType.PROFILE_PHOTO && result.scanStatus === 'CLEAN') {
      await this.prisma.engineer.update({
        where: { id: engineerId },
        data: { photoS3Key: doc.s3Key },
      });
    }
    return updated;
  }
}
