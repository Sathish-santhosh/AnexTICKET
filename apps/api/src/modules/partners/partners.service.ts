import { HttpStatus, Injectable } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import {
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
  AdminPartnerRow,
  adminCreatePartnerSchema,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class PartnersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  async listPartners(params: { status?: string }): Promise<{
    items: AdminPartnerRow[];
    pendingCount: number;
  }> {
    const validStatus =
      params.status && Object.values(PartnerApprovalStatus).includes(params.status as PartnerApprovalStatus)
        ? (params.status as PartnerApprovalStatus)
        : undefined;

    const [rows, pendingCount] = await Promise.all([
      this.prisma.partner.findMany({
        where: validStatus ? { approvalStatus: validStatus } : undefined,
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
    ]);

    return {
      pendingCount,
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

    if (existingEmail) {
      throw new AppException(
        'EMAIL_ALREADY_REGISTERED',
        'A user with this business email already exists.',
        HttpStatus.CONFLICT,
      );
    }
    if (existingPhone) {
      throw new AppException(
        'PHONE_ALREADY_REGISTERED',
        'A user with this mobile number already exists.',
        HttpStatus.CONFLICT,
      );
    }
    if (existingGstin) {
      throw new AppException(
        'GSTIN_ALREADY_REGISTERED',
        'A partner with this GSTIN is already registered.',
        HttpStatus.CONFLICT,
      );
    }
    if (!ownerRole) {
      throw new AppException('ROLE_NOT_FOUND', 'Partner owner role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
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
    const existing = await this.prisma.partner.findUnique({ where: { id: partnerId } });
    if (!existing) {
      throw new AppException('NOT_FOUND', 'Partner not found', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.partner.update({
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
      } satisfies Prisma.PartnerUpdateInput,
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

    return updated;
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
}
