import { HttpStatus, Injectable } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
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

  async listUsers(params: { page: number; limit: number }) {
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.findMany({
        where: { deletedAt: null },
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
          preferredLanguage: true,
          sessionEpoch: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: { include: { role: { select: { code: true, name: true } } } },
          partnerLink: {
            select: { partnerId: true, partner: { select: { legalName: true, tier: true } } },
          },
        },
      }),
    ]);

    return {
      total,
      items: users.map((u) => ({
        ...u,
        roles: u.userRoles.map((ur) => ur.role.code),
        partner: u.partnerLink?.partner ?? null,
      })),
    };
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
