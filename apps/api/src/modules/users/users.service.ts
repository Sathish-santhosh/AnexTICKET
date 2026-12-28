import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, UserStatus, UserType } from '@prisma/client';
import {
  AdminUserDetail,
  AdminUserRow,
  AdminUsersSummary,
  USER_GROUP_TO_TYPE,
  UserGroup,
  userGroupOf,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  async listUsers(params: {
    page: number;
    limit: number;
    q?: string;
    group?: UserGroup;
    status?: UserStatus;
  }): Promise<{ total: number; items: AdminUserRow[] }> {
    const and: Prisma.UserWhereInput[] = [{ deletedAt: null }];
    if (params.group) and.push({ userType: USER_GROUP_TO_TYPE[params.group] as UserType });
    if (params.status) and.push({ status: params.status });
    const q = params.q?.trim();
    if (q) {
      and.push({
        OR: [
          { fullName: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q } },
          { partnerLink: { partner: { legalName: { contains: q, mode: 'insensitive' } } } },
          { engineerProfile: { anexEngineerId: { contains: q, mode: 'insensitive' } } },
          { customerProfile: { companyName: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    const where: Prisma.UserWhereInput = { AND: and };
    const now = new Date();
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          userType: true,
          email: true,
          phone: true,
          fullName: true,
          status: true,
          mfaEnabled: true,
          sessionEpoch: true,
          lastLoginAt: true,
          lockedUntil: true,
          createdAt: true,
          partnerLink: { select: { partner: { select: { legalName: true } } } },
          engineerProfile: { select: { partner: { select: { legalName: true } } } },
          customerProfile: { select: { companyName: true, city: true } },
          _count: { select: { sessions: { where: { revokedAt: null, expiresAt: { gt: now } } } } },
        },
      }),
    ]);

    return {
      total,
      items: users.map((u) => ({
        id: u.id,
        userType: u.userType,
        group: userGroupOf(u.userType),
        email: u.email,
        phone: u.phone,
        fullName: u.fullName,
        status: u.status,
        mfaEnabled: u.mfaEnabled,
        sessionEpoch: u.sessionEpoch,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
        organisation:
          u.partnerLink?.partner.legalName ??
          u.engineerProfile?.partner.legalName ??
          u.customerProfile?.companyName ??
          (u.customerProfile ? `Individual · ${u.customerProfile.city}` : null),
        activeSessions: u._count.sessions,
      })),
    };
  }

  async summary(): Promise<AdminUsersSummary> {
    const rows = await this.prisma.$queryRaw<
      Array<{ user_type: string; status: string; c: number; mfa: number; locked: number; recent: number }>
    >`
      SELECT user_type::text AS user_type, status::text AS status, count(*)::int AS c,
             count(*) FILTER (WHERE mfa_enabled)::int AS mfa,
             count(*) FILTER (WHERE locked_until > now())::int AS locked,
             count(*) FILTER (WHERE last_login_at > now() - interval '7 days')::int AS recent
      FROM users WHERE deleted_at IS NULL GROUP BY 1, 2`;
    const out: AdminUsersSummary = {
      total: 0,
      byGroup: { ADMIN: 0, PARTNER: 0, ENGINEER: 0, CUSTOMER: 0 },
      byStatus: {},
      mfaOn: 0,
      lockedOut: 0,
      activeLast7d: 0,
    };
    for (const r of rows) {
      const g = userGroupOf(r.user_type);
      if (g !== 'SYSTEM') out.byGroup[g] += r.c;
      out.byStatus[r.status] = (out.byStatus[r.status] ?? 0) + r.c;
      out.total += r.c;
      out.mfaOn += r.mfa;
      out.lockedOut += r.locked;
      out.activeLast7d += r.recent;
    }
    return out;
  }

  /** Everything an admin needs on one person: profile, organisation, sessions, sign-ins, activity. */
  async getUserDetail(userId: string): Promise<AdminUserDetail> {
    const now = new Date();
    const u = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: {
        partnerLink: {
          include: { partner: { select: { id: true, legalName: true, tier: true, city: true, approvalStatus: true } } },
        },
        engineerProfile: {
          select: {
            id: true,
            anexEngineerId: true,
            partnerId: true,
            verificationStatus: true,
            partner: { select: { legalName: true } },
            skills: { select: { serviceCategoryCode: true } },
          },
        },
        customerProfile: {
          select: {
            id: true,
            accountType: true,
            companyName: true,
            city: true,
            state: true,
            _count: { select: { sites: true, devices: true } },
          },
        },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          orderBy: { lastActiveAt: 'desc' },
          take: 10,
          select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastActiveAt: true, expiresAt: true },
        },
        loginAttempts: {
          orderBy: { createdAt: 'desc' },
          take: 12,
          select: { id: true, method: true, success: true, reason: true, ipAddress: true, userAgent: true, createdAt: true },
        },
      },
    });
    if (!u) throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);

    const [requests, activity] = await Promise.all([
      u.customerProfile ? this.prisma.ticket.count({ where: { customerId: u.customerProfile.id } }) : Promise.resolve(0),
      this.prisma.auditLog.findMany({
        where: { OR: [{ actorUserId: userId }, { entity: 'user', entityId: userId }] },
        orderBy: { id: 'desc' },
        take: 15,
        select: {
          id: true,
          action: true,
          entity: true,
          entityId: true,
          createdAt: true,
          ipAddress: true,
          actorUserId: true,
          actor: { select: { fullName: true } },
        },
      }),
    ]);

    return {
      id: u.id,
      userType: u.userType,
      group: userGroupOf(u.userType),
      email: u.email,
      phone: u.phone,
      fullName: u.fullName,
      status: u.status,
      mfaEnabled: u.mfaEnabled,
      sessionEpoch: u.sessionEpoch,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
      preferredLanguage: u.preferredLanguage,
      failedLoginCount: u.failedLoginCount,
      mustChangePassword: u.mustChangePassword,
      organisation:
        u.partnerLink?.partner.legalName ?? u.engineerProfile?.partner.legalName ?? u.customerProfile?.companyName ?? null,
      activeSessions: u.sessions.length,
      partner: u.partnerLink
        ? {
            id: u.partnerLink.partner.id,
            name: u.partnerLink.partner.legalName,
            tier: u.partnerLink.partner.tier,
            city: u.partnerLink.partner.city,
            approvalStatus: u.partnerLink.partner.approvalStatus,
            title: u.partnerLink.title,
            isOwner: u.partnerLink.isOwner,
          }
        : null,
      engineer: u.engineerProfile
        ? {
            id: u.engineerProfile.id,
            anexEngineerId: u.engineerProfile.anexEngineerId,
            partnerId: u.engineerProfile.partnerId,
            partnerName: u.engineerProfile.partner.legalName,
            verificationStatus: u.engineerProfile.verificationStatus,
            skills: u.engineerProfile.skills.map((s) => s.serviceCategoryCode),
          }
        : null,
      customer: u.customerProfile
        ? {
            accountType: u.customerProfile.accountType,
            companyName: u.customerProfile.companyName,
            city: u.customerProfile.city,
            state: u.customerProfile.state,
            sites: u.customerProfile._count.sites,
            devices: u.customerProfile._count.devices,
            requests,
          }
        : null,
      sessions: u.sessions.map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(),
        lastActiveAt: s.lastActiveAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
      loginAttempts: u.loginAttempts.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
      activity: activity.map((a) => ({
        id: a.id.toString(),
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        createdAt: a.createdAt.toISOString(),
        ipAddress: a.ipAddress,
        byUser: a.actorUserId === userId,
        actorName: a.actor?.fullName ?? null,
      })),
    };
  }

  /** Signs the person out of every device: bumps session epoch and revokes refresh sessions. */
  async revokeSessions(targetUserId: string, actorUserId: string, meta: RequestMeta) {
    const user = await this.prisma.user.findFirst({ where: { id: targetUserId, deletedAt: null } });
    if (!user) throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    if (user.id === actorUserId) {
      throw new AppException(
        'CANNOT_REVOKE_SELF',
        'Use "Sign out" on your own account instead',
        HttpStatus.BAD_REQUEST,
      );
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id: targetUserId },
        data: { sessionEpoch: { increment: 1 } },
        select: { sessionEpoch: true },
      });
      const revoked = await tx.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { sessionEpoch: next.sessionEpoch, revoked: revoked.count };
    });
    await this.redis.invalidateSessionEpoch(targetUserId);
    await this.audit.record({
      actorUserId,
      action: 'USER_SESSIONS_REVOKED',
      entity: 'user',
      entityId: targetUserId,
      before: { sessionEpoch: user.sessionEpoch },
      after: { sessionEpoch: result.sessionEpoch, revokedSessions: result.revoked },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return result;
  }

  /** Clears a lock-out after too many wrong passwords. */
  async unlockUser(targetUserId: string, actorUserId: string, meta: RequestMeta) {
    const user = await this.prisma.user.findFirst({ where: { id: targetUserId, deletedAt: null } });
    if (!user) throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
    await this.audit.record({
      actorUserId,
      action: 'USER_UNLOCKED',
      entity: 'user',
      entityId: targetUserId,
      before: { failedLoginCount: user.failedLoginCount, lockedUntil: user.lockedUntil?.toISOString() ?? null },
      after: { failedLoginCount: 0, lockedUntil: null },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { unlocked: true };
  }

  /**
   * Atomically suspends the user, increments session_epoch, and revokes all
   * active refresh sessions in a single DB transaction before busting cache.
   */
  async suspendUser(
    targetUserId: string,
    actorUserId: string,
    reason: string,
    meta: RequestMeta,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user || user.deletedAt) {
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    }
    if (user.id === actorUserId) {
      throw new AppException(
        'CANNOT_SUSPEND_SELF',
        'You cannot suspend your own account',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id: targetUserId },
        data: {
          status: UserStatus.SUSPENDED,
          sessionEpoch: { increment: 1 },
        },
        select: { id: true, status: true, sessionEpoch: true },
      });
      await tx.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return next;
    });

    await this.redis.invalidateSessionEpoch(targetUserId);

    await this.audit.record({
      actorUserId,
      action: 'USER_SUSPENDED',
      entity: 'user',
      entityId: targetUserId,
      before: { status: user.status },
      after: { status: UserStatus.SUSPENDED, sessionEpoch: updated.sessionEpoch },
      reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }

  async reactivateUser(targetUserId: string, actorUserId: string, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user || user.deletedAt) {
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    }
    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { status: UserStatus.ACTIVE, failedLoginCount: 0, lockedUntil: null },
      select: { id: true, status: true },
    });

    await this.audit.record({
      actorUserId,
      action: 'USER_REACTIVATED',
      entity: 'user',
      entityId: targetUserId,
      before: { status: user.status },
      after: { status: UserStatus.ACTIVE },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updated;
  }
}
