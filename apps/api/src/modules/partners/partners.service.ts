import { HttpStatus, Injectable } from '@nestjs/common';
import crypto from 'crypto';
import { hash } from '@node-rs/argon2';
import {
  DocumentReviewStatus,
  EngineerDocumentType,
  EngineerVerificationStatus,
  PartnerApprovalStatus,
  PartnerStatus,
  PartnerTierCode,
  Prisma,
  UserStatus,
  UserType,
} from '@prisma/client';
import { z } from 'zod';
import {
  adminApprovePartnerSchema,
  adminAssignTierSchema,
  adminCreatePartnerSchema,
  AdminPartnerRow,
  createEngineerSchema,
  EngineerRow,
  presignEngineerDocumentSchema,
  reviewDocumentSchema,
  reviewFinancialsSchema,
  verifyEngineerSchema,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { BrevoEmailService } from '../notifications/brevo-email.service';
import { computeDocumentsValid, utcDay } from './document-expiry.job';
import { StorageService } from '../storage/storage.service';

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
  ) {}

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
  async createPartnerAutoApproved(
    input: z.infer<typeof adminCreatePartnerSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<AdminPartnerRow> {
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
          tier: input.tier as PartnerTierCode,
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
          tier: input.tier as PartnerTierCode,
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

    const owner = existing.partnerUsers[0]?.user;
    const recipientEmail = existing.contactEmail || owner?.email || '';
    const emailResult = recipientEmail
      ? await this.brevoEmail.sendPartnerApprovedEmail({
          partnerId,
          companyName: updated.legalName,
          contactName: owner?.fullName || updated.legalName,
          contactEmail: recipientEmail,
          tier: updated.tier,
          maxOpenTickets: updated.maxOpenTickets,
          maxRadiusKm: updated.maxRadiusKm,
        })
      : { sent: false, provider: 'skipped' as const };

    return { ...updated, emailNotified: emailResult.sent };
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
    const [existing, tierCfg] = await Promise.all([
      this.prisma.partner.findUnique({ where: { id: partnerId } }),
      this.prisma.partnerTier.findUnique({ where: { code: input.tier as PartnerTierCode } }),
    ]);
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }
    const maxOpenTickets = input.maxOpenTickets ?? tierCfg?.defaultMaxOpenTickets ?? 10;
    const maxRadiusKm = input.maxRadiusKm ?? tierCfg?.defaultMaxRadiusKm ?? existing.maxRadiusKm;

    const updated = await this.prisma.partner.update({
      where: { id: partnerId },
      data: {
        tier: input.tier as PartnerTierCode,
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
    return this.prisma.partnerTier.findMany({ orderBy: { priorityWeight: 'desc' } });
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
    input: z.infer<typeof createEngineerSchema>,
    actorUserId: string,
    meta: RequestMeta,
  ): Promise<EngineerRow> {
    const normalizedEmail = input.email?.trim().toLowerCase() || undefined;
    const [existingPhone, existingEmail, engRole] = await Promise.all([
      this.prisma.user.findUnique({ where: { phone: input.phone } }),
      normalizedEmail ? this.prisma.user.findUnique({ where: { email: normalizedEmail } }) : null,
      this.prisma.role.findUnique({ where: { code: 'ENGINEER' } }),
    ]);

    if (existingPhone) {
      throw new AppException(
        'PHONE_ALREADY_REGISTERED',
        'A user with this mobile number already exists.',
        HttpStatus.CONFLICT,
      );
    }
    if (existingEmail) {
      throw new AppException(
        'EMAIL_ALREADY_REGISTERED',
        'A user with this email already exists.',
        HttpStatus.CONFLICT,
      );
    }
    if (!engRole) {
      throw new AppException('ROLE_NOT_FOUND', 'ENGINEER role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const passwordHash = input.password ? await hash(input.password) : null;
    const userId = newId();
    const engineerId = newId();
    const anexEngineerId = `AXE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const eng = await this.prisma.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          id: userId,
          userType: UserType.ENGINEER,
          fullName: input.fullName.trim(),
          phone: input.phone,
          email: normalizedEmail ?? null,
          passwordHash,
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
          email: normalizedEmail ?? null,
          aadhaarLast4: input.aadhaarLast4 ?? null,
          verificationStatus: EngineerVerificationStatus.PENDING,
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
    });

    await this.audit.record({
      actorUserId,
      action: 'ENGINEER_CREATED',
      entity: 'engineer',
      entityId: engineerId,
      after: { partnerId, anexEngineerId, skills: input.skills },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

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
    };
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
        _count: { select: { documents: true } },
      },
    });
    return rows.map((e) => ({
      id: e.id,
      partnerId: e.partnerId,
      partnerName: e.partner.legalName,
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
