import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import { Prisma, UserStatus, UserType } from '@prisma/client';
import {
  AuthUserProfile,
  Language,
  LoginResponseData,
  PermissionCode,
  RoleCode,
} from '@anexticket/shared';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  sha256Hex,
} from '../../common/crypto/crypto.util';
import { buildTotpUri, generateTotpSecret, verifyTotpCode } from '../../common/crypto/totp.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { JwtTokenService } from './jwt-token.service';
import { OtpService } from './otp.service';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const REFRESH_GRACE_MS = 20_000; // 20s parallel-tab rotation grace window (doc 02 §13.1)

const REFRESH_TTL_DAYS: Record<UserType, number> = {
  CUSTOMER: 30,
  ENGINEER: 7,
  PARTNER_USER: 7,
  ADMIN: 0.5, // 12 hours
};

export interface IssuedSessionResult {
  loginData: LoginResponseData;
  refreshToken: string;
  refreshMaxAgeMs: number;
  csrfToken: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtTokens: JwtTokenService,
    private readonly otpService: OtpService,
    private readonly audit: AuditService,
  ) {}

  async sendOtp(phone: string, meta: RequestMeta) {
    return this.otpService.sendLoginOtp({ phone, ipAddress: meta.ipAddress });
  }

  async verifyOtpAndLogin(
    params: {
      phone: string;
      code: string;
      audience: 'CUSTOMER' | 'ENGINEER';
      deviceId?: string;
      preferredLanguage?: Language;
    },
    meta: RequestMeta,
  ): Promise<IssuedSessionResult> {
    await this.otpService.verifyLoginOtp(params.phone, params.code);

    let user = await this.prisma.user.findUnique({
      where: { phone: params.phone },
      include: this.userInclude(),
    });

    if (!user) {
      if (params.audience === 'ENGINEER') {
        throw new AppException(
          'ENGINEER_NOT_REGISTERED',
          'Engineer account not found. Ask your Partner company to onboard you first.',
          HttpStatus.NOT_FOUND,
        );
      }

      // Self-service Customer registration via verified mobile OTP
      const customerRole = await this.prisma.role.findUnique({ where: { code: 'CUSTOMER' } });
      if (!customerRole) {
        throw new AppException('ROLE_NOT_FOUND', 'Customer role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
      }
      user = await this.prisma.user.create({
        data: {
          id: newId(),
          userType: UserType.CUSTOMER,
          phone: params.phone,
          fullName: 'Customer',
          status: UserStatus.ACTIVE,
          preferredLanguage: params.preferredLanguage ?? 'en',
          userRoles: { create: { roleId: customerRole.id } },
        },
        include: this.userInclude(),
      });

      await this.audit.record({
        actorUserId: user.id,
        action: 'CUSTOMER_REGISTERED',
        entity: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    if (user.status !== UserStatus.ACTIVE || user.deletedAt) {
      throw new AppException('ACCOUNT_INACTIVE', 'Account is suspended or inactive', HttpStatus.FORBIDDEN);
    }

    if (user.userType !== params.audience) {
      throw new AppException(
        'WRONG_PORTAL',
        `This phone number is registered for a different account type`,
        HttpStatus.FORBIDDEN,
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.logLoginAttempt(user.id, params.phone, 'OTP', true, null, meta);
    await this.audit.record({
      actorUserId: user.id,
      action: 'USER_LOGIN_OTP',
      entity: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return this.issueSessionForUser(user, params.deviceId, meta);
  }

  async passwordLogin(
    params: {
      identifier: string;
      password: string;
      portal: 'ADMIN' | 'PARTNER';
      deviceId?: string;
    },
    meta: RequestMeta,
  ): Promise<{ issued?: IssuedSessionResult; challenge?: LoginResponseData }> {
    const normalized = params.identifier.trim().toLowerCase();
    const isEmail = normalized.includes('@');
    const phoneNormalized =
      !isEmail && /^[6-9]\d{9}$/.test(normalized) ? `+91${normalized}` : normalized;

    const user = await this.prisma.user.findFirst({
      where: isEmail ? { email: normalized } : { phone: phoneNormalized },
      include: this.userInclude(),
    });

    if (!user || !user.passwordHash || user.deletedAt) {
      await this.logLoginAttempt(null, normalized, 'PASSWORD', false, 'INVALID_CREDENTIALS', meta);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Account lockout guard against brute force
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'ACCOUNT_LOCKED', meta);
      throw new AppException(
        'ACCOUNT_LOCKED',
        'Account temporarily locked after repeated failed attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'ACCOUNT_INACTIVE', meta);
      throw new AppException('ACCOUNT_INACTIVE', 'Account is suspended or inactive', HttpStatus.FORBIDDEN);
    }

    const expectedType = params.portal === 'ADMIN' ? UserType.ADMIN : UserType.PARTNER_USER;
    if (user.userType !== expectedType) {
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'WRONG_PORTAL', meta);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const passwordValid = await verify(user.passwordHash, params.password);
    if (!passwordValid) {
      const nextCount = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextCount,
          lockedUntil:
            nextCount >= MAX_FAILED_LOGINS
              ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
              : null,
        },
      });
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'BAD_PASSWORD', meta);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Reset failed counter
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });

    // Mandatory TOTP 2FA for Admin users (doc 02 §13.1)
    if (user.userType === UserType.ADMIN || user.mfaEnabled) {
      const purpose = user.mfaEnabled && user.totpSecretEnc ? 'MFA_VERIFY' : 'MFA_SETUP';
      const challengeToken = this.jwtTokens.signMfaChallengeToken({
        sub: user.id,
        purpose,
        portal: params.portal,
      });
      return {
        challenge: {
          requiresMfa: true,
          mfaSetupRequired: purpose === 'MFA_SETUP',
          challengeToken,
        },
      };
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    await this.logLoginAttempt(user.id, normalized, 'PASSWORD', true, null, meta);
    await this.audit.record({
      actorUserId: user.id,
      action: 'USER_LOGIN_PASSWORD',
      entity: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { issued: await this.issueSessionForUser(user, params.deviceId, meta) };
  }

  async initTotpSetup(challengeToken: string): Promise<{ secret: string; otpauthUri: string }> {
    const env = loadEnv();
    const claims = this.jwtTokens.verifyMfaChallengeToken(challengeToken);
    if (claims.purpose !== 'MFA_SETUP') {
      throw new AppException('MFA_ALREADY_ENABLED', 'MFA is already configured', HttpStatus.BAD_REQUEST);
    }

    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new AppException('ACCOUNT_INACTIVE', 'Account unavailable', HttpStatus.FORBIDDEN);
    }

    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpSecretEnc: encryptSecret(secret, env.DATA_ENCRYPTION_KEY) },
    });

    return {
      secret,
      otpauthUri: buildTotpUri(secret, user.email ?? user.phone ?? user.id, 'AnexTicket'),
    };
  }

  async verify2faAndLogin(
    challengeToken: string,
    code: string,
    meta: RequestMeta,
  ): Promise<IssuedSessionResult> {
    const env = loadEnv();
    const claims = this.jwtTokens.verifyMfaChallengeToken(challengeToken);
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      include: this.userInclude(),
    });

    if (!user || user.status !== UserStatus.ACTIVE || user.deletedAt || !user.totpSecretEnc) {
      throw new AppException('MFA_NOT_READY', 'MFA verification cannot proceed', HttpStatus.UNAUTHORIZED);
    }

    const secret = decryptSecret(user.totpSecretEnc, env.DATA_ENCRYPTION_KEY);
    if (!verifyTotpCode(secret, code, 1)) {
      await this.logLoginAttempt(
        user.id,
        user.email ?? user.phone ?? user.id,
        'TOTP',
        false,
        'INVALID_TOTP',
        meta,
      );
      throw new AppException('INVALID_TOTP', 'Invalid 6-digit authenticator code', HttpStatus.UNAUTHORIZED);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true, lastLoginAt: new Date() },
    });
    await this.logLoginAttempt(user.id, user.email ?? user.phone ?? user.id, 'TOTP', true, null, meta);
    await this.audit.record({
      actorUserId: user.id,
      action: claims.purpose === 'MFA_SETUP' ? 'ADMIN_MFA_ENROLLED_AND_LOGIN' : 'USER_LOGIN_2FA',
      entity: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return this.issueSessionForUser(user, undefined, meta);
  }

  /**
   * Opaque refresh token rotation with:
   * - Family-wide reuse detection (stolen token replay revokes whole family)
   * - 20-second grace window for concurrent requests from same client
   */
  async refreshSession(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<IssuedSessionResult> {
    if (!rawRefreshToken) {
      throw new AppException('REFRESH_TOKEN_MISSING', 'Refresh cookie missing', HttpStatus.UNAUTHORIZED);
    }

    const env = loadEnv();
    const tokenHash = sha256Hex(rawRefreshToken);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: { include: this.userInclude() } },
    });

    if (!session) {
      throw new AppException('INVALID_REFRESH_TOKEN', 'Invalid refresh token', HttpStatus.UNAUTHORIZED);
    }

    if (session.revokedAt) {
      throw new AppException('SESSION_REVOKED', 'Session has been revoked', HttpStatus.UNAUTHORIZED);
    }

    if (session.expiresAt.getTime() < Date.now()) {
      throw new AppException('REFRESH_TOKEN_EXPIRED', 'Refresh token expired', HttpStatus.UNAUTHORIZED);
    }

    const user = session.user;
    if (user.status !== UserStatus.ACTIVE || user.deletedAt) {
      await this.revokeSessionFamily(session.familyId);
      throw new AppException('ACCOUNT_INACTIVE', 'Account suspended or inactive', HttpStatus.UNAUTHORIZED);
    }

    // Token already rotated: check 20s grace window vs reuse attack
    if (session.rotatedAt) {
      if (
        session.graceExpiresAt &&
        session.graceExpiresAt.getTime() > Date.now() &&
        session.replacedByTokenEnc
      ) {
        const replacementToken = decryptSecret(session.replacedByTokenEnc, env.DATA_ENCRYPTION_KEY);
        const profile = this.toProfile(user);
        const { token: accessToken, expiresInSeconds } = this.jwtTokens.signAccessToken({
          sub: user.id,
          userType: profile.userType,
          partnerId: profile.partnerId,
          roles: profile.roles,
          permissions: profile.permissions,
          epoch: user.sessionEpoch,
          sid: session.id,
        });
        const maxAgeMs = Math.max(0, session.expiresAt.getTime() - Date.now());
        return {
          refreshToken: replacementToken,
          refreshMaxAgeMs: maxAgeMs,
          csrfToken: generateOpaqueToken(24),
          loginData: {
            requiresMfa: false,
            accessToken,
            expiresInSeconds,
            user: profile,
          },
        };
      }

      // Reuse detected outside grace window -> revoke entire session family!
      this.logger.warn(`Refresh token reuse detected for family ${session.familyId}, user ${user.id}`);
      await this.revokeSessionFamily(session.familyId);
      await this.audit.record({
        actorUserId: user.id,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entity: 'session_family',
        entityId: session.familyId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw new AppException(
        'REFRESH_TOKEN_REUSED',
        'Security alert: refresh token reuse detected; all sessions revoked',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Normal atomic rotation
    const newRefreshToken = generateOpaqueToken(48);
    const newTokenHash = sha256Hex(newRefreshToken);
    const newSessionId = newId();
    const ttlMs = REFRESH_TTL_DAYS[user.userType] * 24 * 60 * 60 * 1000;
    const newExpiresAt = new Date(Date.now() + ttlMs);
    const graceExpiresAt = new Date(Date.now() + REFRESH_GRACE_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.session.update({
        where: { id: session.id },
        data: {
          rotatedAt: new Date(),
          graceExpiresAt,
          replacedByTokenEnc: encryptSecret(newRefreshToken, env.DATA_ENCRYPTION_KEY),
        },
      });
      await tx.session.create({
        data: {
          id: newSessionId,
          userId: user.id,
          familyId: session.familyId,
          tokenHash: newTokenHash,
          parentId: session.id,
          deviceId: session.deviceId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          expiresAt: newExpiresAt,
        },
      });
    });

    const profile = this.toProfile(user);
    const { token: accessToken, expiresInSeconds } = this.jwtTokens.signAccessToken({
      sub: user.id,
      userType: profile.userType,
      partnerId: profile.partnerId,
      roles: profile.roles,
      permissions: profile.permissions,
      epoch: user.sessionEpoch,
      sid: newSessionId,
    });
    const csrfToken = generateOpaqueToken(24);

    return {
      refreshToken: newRefreshToken,
      refreshMaxAgeMs: ttlMs,
      csrfToken,
      loginData: {
        requiresMfa: false,
        accessToken,
        expiresInSeconds,
        user: profile,
        csrfToken,
      },
    };
  }

  async logout(rawRefreshToken: string | undefined, userId?: string, meta?: RequestMeta): Promise<void> {
    if (rawRefreshToken) {
      const tokenHash = sha256Hex(rawRefreshToken);
      const session = await this.prisma.session.findUnique({ where: { tokenHash } });
      if (session) {
        await this.revokeSessionFamily(session.familyId);
      }
    }
    if (userId) {
      await this.audit.record({
        actorUserId: userId,
        action: 'USER_LOGOUT',
        entity: 'user',
        entityId: userId,
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
        requestId: meta?.requestId,
      });
    }
  }

  async getMe(userId: string): Promise<AuthUserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: this.userInclude(),
    });
    if (!user || user.deletedAt) {
      throw new AppException('NOT_FOUND', 'User not found', HttpStatus.NOT_FOUND);
    }
    return this.toProfile(user);
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { sessionEpoch: { increment: 1 } },
      });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    await this.redis.invalidateSessionEpoch(userId);
  }

  private async revokeSessionFamily(familyId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueSessionForUser(
    user: UserWithRelations,
    deviceId: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuedSessionResult> {
    const refreshToken = generateOpaqueToken(48);
    const tokenHash = sha256Hex(refreshToken);
    const sessionId = newId();
    const familyId = newId();
    const ttlMs = REFRESH_TTL_DAYS[user.userType] * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);

    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        familyId,
        tokenHash,
        deviceId: deviceId ?? null,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent?.slice(0, 512) ?? null,
        expiresAt,
      },
    });

    await this.redis.setSessionEpoch(user.id, user.sessionEpoch, 30);

    const profile = this.toProfile(user);
    const { token: accessToken, expiresInSeconds } = this.jwtTokens.signAccessToken({
      sub: user.id,
      userType: profile.userType,
      partnerId: profile.partnerId,
      roles: profile.roles,
      permissions: profile.permissions,
      epoch: user.sessionEpoch,
      sid: sessionId,
    });
    const csrfToken = generateOpaqueToken(24);

    return {
      refreshToken,
      refreshMaxAgeMs: ttlMs,
      csrfToken,
      loginData: {
        requiresMfa: false,
        accessToken,
        expiresInSeconds,
        user: profile,
        csrfToken,
      },
    };
  }

  private userInclude() {
    return {
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: {
                include: { permission: true },
              },
            },
          },
        },
      },
      partnerLink: true,
    } satisfies Prisma.UserInclude;
  }

  private toProfile(user: UserWithRelations): AuthUserProfile {
    const roles = user.userRoles.map((ur) => ur.role.code as RoleCode);
    const permSet = new Set<PermissionCode>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permSet.add(rp.permission.code as PermissionCode);
      }
    }
    return {
      id: user.id,
      userType: user.userType,
      phone: user.phone,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
      preferredLanguage: (user.preferredLanguage as Language) || 'en',
      partnerId: user.partnerLink?.partnerId ?? null,
      roles,
      permissions: Array.from(permSet),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    };
  }

  private async logLoginAttempt(
    userId: string | null,
    identifier: string,
    method: string,
    success: boolean,
    reason: string | null,
    meta: RequestMeta,
  ): Promise<void> {
    try {
      await this.prisma.loginAttempt.create({
        data: {
          id: newId(),
          userId,
          identifier,
          method,
          success,
          reason,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        },
      });
    } catch {
      // Non-fatal
    }
  }
}

type UserWithRelations = Prisma.UserGetPayload<{
  include: {
    userRoles: {
      include: {
        role: {
          include: {
            rolePermissions: {
              include: { permission: true };
            };
          };
        };
      };
    };
    partnerLink: true;
  };
}>;
