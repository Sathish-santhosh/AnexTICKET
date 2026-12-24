import { HttpStatus, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import type { AccountSettings, AccountUpdateInput, ChangePasswordInput, Language } from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';

/** Account settings any signed-in user may change about themselves. */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  private async load(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        userType: true,
        fullName: true,
        email: true,
        phone: true,
        preferredLanguage: true,
        passwordHash: true,
        mfaEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        deletedAt: true,
      },
    });
    if (!user || user.deletedAt) {
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    }
    return user;
  }

  async settings(userId: string): Promise<AccountSettings> {
    const u = await this.load(userId);
    return {
      userType: u.userType,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      preferredLanguage: (u.preferredLanguage || 'en') as Language,
      hasPassword: Boolean(u.passwordHash),
      mfaEnabled: u.mfaEnabled,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      memberSince: u.createdAt.toISOString(),
      canEditName: u.userType !== 'ENGINEER',
    };
  }

  async update(userId: string, input: AccountUpdateInput, meta: RequestMeta): Promise<AccountSettings> {
    const before = await this.load(userId);
    if (input.fullName !== undefined && before.userType === 'ENGINEER' && input.fullName !== before.fullName) {
      throw new AppException(
        'NAME_LOCKED',
        'Your name is part of your verified identity. Ask your service desk to change it.',
        HttpStatus.FORBIDDEN,
      );
    }
    const data = {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.preferredLanguage !== undefined ? { preferredLanguage: input.preferredLanguage } : {}),
    };
    await this.prisma.user.update({ where: { id: userId }, data });
    await this.audit.record({
      actorUserId: userId,
      action: 'ACCOUNT_UPDATED',
      entity: 'user',
      entityId: userId,
      before: { fullName: before.fullName, preferredLanguage: before.preferredLanguage },
      after: data,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.settings(userId);
  }

  /**
   * Sets or changes the password. Every session, this one included, is signed
   * out afterwards, so a stolen session cannot outlive a password change.
   */
  async changePassword(userId: string, input: ChangePasswordInput, meta: RequestMeta): Promise<{ signedOut: true }> {
    const user = await this.load(userId);
    if (user.passwordHash) {
      const ok = input.currentPassword ? await verify(user.passwordHash, input.currentPassword) : false;
      if (!ok) {
        await this.audit.record({
          actorUserId: userId,
          action: 'PASSWORD_CHANGE_FAILED',
          entity: 'user',
          entityId: userId,
          reason: 'Wrong current password',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
        throw new AppException('INVALID_CURRENT_PASSWORD', 'Your current password is not correct', HttpStatus.BAD_REQUEST);
      }
    }
    const passwordHash = await hash(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
          sessionEpoch: { increment: 1 },
        },
      });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.redis.invalidateSessionEpoch(userId);
    await this.audit.record({
      actorUserId: userId,
      action: user.passwordHash ? 'PASSWORD_CHANGED' : 'PASSWORD_SET',
      entity: 'user',
      entityId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { signedOut: true };
  }
}
