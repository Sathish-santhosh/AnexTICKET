import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import {
  CustomerAccountType,
  PartnerApprovalStatus,
  PartnerStatus,
  Prisma,
  UserStatus,
  UserType,
} from '@prisma/client';
import {
  AuthUserProfile,
  Language,
  LoginResponseData,
  PartnerRegistrationResponseData,
  PermissionCode,
  RoleCode,
} from '@anexticket/shared';
import {
  decryptSecret,
  encryptSecret,
  generateNumericOtp,
  generateOpaqueToken,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqualHex,
} from '../../common/crypto/crypto.util';
import { buildTotpUri, generateTotpSecret, verifyTotpCode } from '../../common/crypto/totp.util';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { ProductLinesService } from '../catalog/product-lines.service';
import { DEFAULT_PARTNER_TIER, TiersService } from '../catalog/tiers.service';
import { BrevoEmailService } from '../notifications/brevo-email.service';
import { JwtTokenService } from './jwt-token.service';
import { OTP_DELIVERY_PROVIDER, OtpDeliveryProvider } from './otp-delivery.provider';
import { OtpService } from './otp.service';
import { recordFailedPassword } from './password-lockout';

const REFRESH_GRACE_MS = 20_000; // 20s parallel-tab rotation grace window (doc 02 §13.1)
const RESET_CODE_TTL_SECONDS = 600; // 10 minutes
const RESET_MAX_ATTEMPTS = 5;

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
    private readonly brevoEmail: BrevoEmailService,
    private readonly productLines: ProductLinesService,
    private readonly tiers: TiersService,
    @Inject(OTP_DELIVERY_PROVIDER)
    private readonly deliveryProvider: OtpDeliveryProvider,
  ) {}

  async sendOtp(phone: string, meta: RequestMeta) {
    return this.otpService.sendLoginOtp({ phone, ipAddress: meta.ipAddress });
  }

  async verifyOtpAndLogin(
    params: {
      phone: string;
      code: string;
      audience: 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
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

    const allowedTypes: UserType[] =
      params.audience === 'PORTAL'
        ? [UserType.CUSTOMER, UserType.ENGINEER]
        : [params.audience];
    if (!allowedTypes.includes(user.userType)) {
      throw new AppException(
        'WRONG_PORTAL',
        'This phone number is registered for a different account type',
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
      portal: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
      deviceId?: string;
    },
    meta: RequestMeta,
  ): Promise<{ issued?: IssuedSessionResult; challenge?: LoginResponseData }> {
    const normalized = params.identifier.trim().toLowerCase();
    const isEmail = normalized.includes('@');
    const phoneNormalized =
      !isEmail && /^[6-9]\d{9}$/.test(normalized.replace(/[\s()-]/g, ''))
        ? `+91${normalized.replace(/[\s()-]/g, '')}`
        : isEmail
          ? normalized
          : normalized.replace(/[\s()-]/g, '');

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

    const allowedTypes: UserType[] =
      params.portal === 'PORTAL'
        ? [UserType.CUSTOMER, UserType.ENGINEER]
        : [this.portalToUserType(params.portal)];
    if (!allowedTypes.includes(user.userType)) {
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'WRONG_PORTAL', meta);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Invalid email/phone or password',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const passwordValid = await verify(user.passwordHash, params.password);
    if (!passwordValid) {
      // Atomic increment: parallel wrong passwords each count, so the lockout cannot be dodged.
      await recordFailedPassword(this.prisma, user.id);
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

    // An emailed temporary password only works until it expires; the partner can resend it
    if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt.getTime() < Date.now()) {
      await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'TEMP_PASSWORD_EXPIRED', meta);
      throw new AppException(
        'TEMP_PASSWORD_EXPIRED',
        'Your temporary password has expired. Ask your service partner to resend the onboarding email.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Enforce Admin approval gate before allowing Partner users to sign in
    if (user.userType === UserType.PARTNER_USER) {
      const partner = user.partnerLink?.partner;
      if (!partner || partner.approvalStatus === PartnerApprovalStatus.PENDING_REVIEW || partner.approvalStatus === PartnerApprovalStatus.DRAFT || partner.approvalStatus === PartnerApprovalStatus.INFO_REQUESTED) {
        await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'PARTNER_PENDING_APPROVAL', meta);
        throw new AppException(
          'PARTNER_PENDING_APPROVAL',
          'Your partner account is pending AnexSECURE Admin approval. You can sign in once approved.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (partner.approvalStatus === PartnerApprovalStatus.REJECTED || partner.status !== PartnerStatus.ACTIVE) {
        await this.logLoginAttempt(user.id, normalized, 'PASSWORD', false, 'PARTNER_NOT_ACTIVE', meta);
        throw new AppException(
          'PARTNER_NOT_ACTIVE',
          'This partner organization is not active. Please contact AnexSECURE Operations.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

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

  async registerCustomer(
    params: {
      accountType: 'INDIVIDUAL' | 'BUSINESS';
      fullName: string;
      companyName?: string;
      gstin?: string;
      phone: string;
      otpCode: string;
      email?: string;
      password?: string;
      addressLine: string;
      city: string;
      state: string;
      pincode: string;
      preferredLanguage?: Language;
      acceptTerms: true;
      deviceId?: string;
    },
    meta: RequestMeta,
  ): Promise<IssuedSessionResult> {
    await this.otpService.verifyLoginOtp(params.phone, params.otpCode);

    const existingPhone = await this.prisma.user.findUnique({ where: { phone: params.phone } });
    if (existingPhone) {
      throw new AppException(
        'PHONE_ALREADY_REGISTERED',
        'An account with this mobile number already exists. Please sign in instead.',
        HttpStatus.CONFLICT,
      );
    }

    const normalizedEmail = params.email?.trim().toLowerCase() || undefined;
    if (normalizedEmail) {
      const existingEmail = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existingEmail) {
        throw new AppException(
          'EMAIL_ALREADY_REGISTERED',
          'An account with this email address already exists.',
          HttpStatus.CONFLICT,
        );
      }
    }

    const customerRole = await this.prisma.role.findUnique({ where: { code: 'CUSTOMER' } });
    if (!customerRole) {
      throw new AppException('ROLE_NOT_FOUND', 'Customer role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const passwordHash = params.password ? await hash(params.password) : null;
    const now = new Date();
    const user = await this.prisma.user.create({
      data: {
        id: newId(),
        userType: UserType.CUSTOMER,
        fullName: params.fullName.trim(),
        phone: params.phone,
        email: normalizedEmail ?? null,
        passwordHash,
        status: UserStatus.ACTIVE,
        preferredLanguage: params.preferredLanguage ?? 'en',
        lastLoginAt: now,
        userRoles: { create: { roleId: customerRole.id } },
        customerProfile: {
          create: {
            id: newId(),
            accountType: params.accountType as CustomerAccountType,
            companyName: params.accountType === 'BUSINESS' ? (params.companyName?.trim() ?? null) : null,
            gstin: params.accountType === 'BUSINESS' ? (params.gstin ?? null) : null,
            addressLine: params.addressLine.trim(),
            city: params.city.trim(),
            state: params.state.trim(),
            pincode: params.pincode,
            acceptedTermsAt: now,
          },
        },
      },
      include: this.userInclude(),
    });

    await this.audit.record({
      actorUserId: user.id,
      action: 'CUSTOMER_REGISTERED',
      entity: 'user',
      entityId: user.id,
      after: { accountType: params.accountType, city: params.city.trim(), pincode: params.pincode },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return this.issueSessionForUser(user, params.deviceId, meta);
  }

  /**
   * Self-registered Partner accounts stay PENDING_REVIEW with NO active session until
   * AnexSECURE Admin approves them. (Admin-created partners auto-approve via PartnersService.)
   */
  async registerPartner(
    params: {
      companyName: string;
      tradeName?: string;
      entityType: string;
      contactName: string;
      email: string;
      phone: string;
      password: string;
      gstin?: string;
      pan?: string;
      addressLine: string;
      city: string;
      state: string;
      pincode: string;
      serviceCategories: string[];
      maxRadiusKm: number;
      teamSize: number;
      acceptTerms: true;
      deviceId?: string;
    },
    meta: RequestMeta,
  ): Promise<PartnerRegistrationResponseData> {
    params = { ...params, serviceCategories: await this.productLines.assertActive(params.serviceCategories) };
    await this.tiers.assertRange(params.maxRadiusKm);
    const normalizedEmail = params.email.trim().toLowerCase();
    const [existingEmail, existingPhone, existingGstin, ownerRole] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      this.prisma.user.findUnique({ where: { phone: params.phone } }),
      params.gstin ? this.prisma.partner.findUnique({ where: { gstin: params.gstin } }) : null,
      this.prisma.role.findUnique({ where: { code: 'PARTNER_OWNER' } }),
    ]);

    const conflicts: Array<{ field: string; message: string; code: string }> = [];
    if (existingEmail) {
      conflicts.push({
        field: 'email',
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this work email already exists. Please sign in instead.',
      });
    }
    if (existingPhone) {
      conflicts.push({
        field: 'phone',
        code: 'PHONE_ALREADY_REGISTERED',
        message: 'An account with this mobile number already exists.',
      });
    }
    if (existingGstin) {
      conflicts.push({
        field: 'gstin',
        code: 'GSTIN_ALREADY_REGISTERED',
        message: 'A partner organization with this GSTIN is already registered.',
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
      throw new AppException('ROLE_NOT_FOUND', 'Partner owner role is not seeded', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const passwordHash = await hash(params.password);
    const partnerId = newId();
    const userId = newId();
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.partner.create({
        data: {
          id: partnerId,
          legalName: params.companyName.trim(),
          tradeName: params.tradeName?.trim() || params.companyName.trim(),
          entityType: params.entityType,
          gstin: params.gstin ?? null,
          pan: params.pan ?? null,
          contactEmail: normalizedEmail,
          contactPhone: params.phone,
          addressLine: params.addressLine.trim(),
          city: params.city.trim(),
          state: params.state.trim(),
          pincode: params.pincode,
          serviceCategories: params.serviceCategories,
          teamSize: params.teamSize,
          approvalStatus: PartnerApprovalStatus.PENDING_REVIEW,
          status: PartnerStatus.ACTIVE,
          tier: DEFAULT_PARTNER_TIER,
          maxOpenTickets: 0,
          maxRadiusKm: params.maxRadiusKm,
          documentsValid: false,
          acceptedTermsAt: now,
        },
      });
      await tx.user.create({
        data: {
          id: userId,
          userType: UserType.PARTNER_USER,
          fullName: params.contactName.trim(),
          email: normalizedEmail,
          phone: params.phone,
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
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'PARTNER_ACCOUNT_REGISTERED',
      entity: 'partner',
      entityId: partnerId,
      after: {
        companyName: params.companyName.trim(),
        city: params.city.trim(),
        pincode: params.pincode,
        serviceCategories: params.serviceCategories,
        approvalStatus: 'PENDING_REVIEW',
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    const emailResult = await this.brevoEmail.sendPartnerSignupAdminNotification({
      partnerId,
      companyName: params.companyName.trim(),
      tradeName: params.tradeName?.trim() || null,
      entityType: params.entityType,
      contactName: params.contactName.trim(),
      contactEmail: normalizedEmail,
      contactPhone: params.phone,
      gstin: params.gstin ?? null,
      pan: params.pan ?? null,
      addressLine: params.addressLine.trim(),
      city: params.city.trim(),
      state: params.state.trim(),
      pincode: params.pincode,
      teamSize: params.teamSize,
      serviceCategories: params.serviceCategories,
    });

    return {
      submitted: true,
      status: 'PENDING_REVIEW',
      partnerId,
      adminNotified: emailResult.sent,
      message:
        'Partner registration submitted! Your account will be activated after AnexSECURE Admin reviews and approves your application.',
    };
  }

  /**
   * Anti-enumeration password reset trigger: always returns the exact same generic
   * response regardless of whether an account exists for the supplied identifier.
   */
  async forgotPassword(
    params: { identifier: string; portal: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL' },
    meta: RequestMeta,
  ): Promise<{ message: string; expiresInSeconds: number }> {
    const env = loadEnv();
    const { normalized, isEmail, phoneNormalized } = this.normalizeIdentifier(params.identifier);

    // Partner & Admin password resets are strictly email OTP only (no mobile option).
    if ((params.portal === 'PARTNER' || params.portal === 'ADMIN') && !isEmail) {
      throw new AppException(
        'EMAIL_REQUIRED',
        'Please enter your registered email address to receive the 6-digit password reset OTP.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [idCount, ipCount] = await Promise.all([
      this.redis.incrementWindow(`pwdreset:req:15m:${params.portal}:${normalized}`, 15 * 60),
      this.redis.incrementWindow(`pwdreset:req:ip:${meta.ipAddress}`, 15 * 60),
    ]);
    if (idCount > 3 || ipCount > 15) {
      throw new AppException(
        'RESET_RATE_LIMITED',
        'Too many password reset requests. Please wait 15 minutes and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const allowedResetTypes: UserType[] =
      params.portal === 'PORTAL'
        ? [UserType.CUSTOMER, UserType.ENGINEER]
        : [this.portalToUserType(params.portal)];
    const user = await this.prisma.user.findFirst({
      where: isEmail ? { email: normalized } : { phone: phoneNormalized },
      select: { id: true, fullName: true, email: true, phone: true, status: true, userType: true, deletedAt: true },
    });

    if (user && !user.deletedAt && user.status === UserStatus.ACTIVE && allowedResetTypes.includes(user.userType)) {
      const code = generateNumericOtp(6);
      const codeHash = hmacSha256Hex(
        `${params.portal}:${normalized}:RESET:${code}`,
        env.OTP_HMAC_PEPPER,
      );
      const key = `pwdreset:code:${params.portal}:${normalized}`;
      await this.redis.setString(
        key,
        JSON.stringify({ userId: user.id, codeHash, attempts: 0 }),
        RESET_CODE_TTL_SECONDS,
      );

      const channel = isEmail ? 'email' : 'phone';
      const target = isEmail ? (user.email ?? normalized) : (user.phone ?? phoneNormalized);
      if (channel === 'email' && env.BREVO_API_KEY?.trim() && env.NODE_ENV !== 'test') {
        await this.brevoEmail.sendPasswordResetOtpEmail({
          toEmail: target,
          recipientName: user.fullName,
          code,
          expiresMinutes: Math.round(RESET_CODE_TTL_SECONDS / 60),
          portalLabel:
            params.portal === 'ADMIN' ? 'AnexTicket Admin Console' : 'AnexTicket Partner Desk',
        });
      } else {
        await this.deliveryProvider.deliverPasswordResetCode(target, code, channel);
      }

      await this.audit.record({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entity: 'user',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }

    return {
      message: 'If an account matches those details, a 6-digit reset code has been sent.',
      expiresInSeconds: RESET_CODE_TTL_SECONDS,
    };
  }

  async resetPassword(
    params: {
      identifier: string;
      portal: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
      code: string;
      newPassword: string;
    },
    meta: RequestMeta,
  ): Promise<{ reset: true }> {
    const env = loadEnv();
    const { normalized, isEmail } = this.normalizeIdentifier(params.identifier);
    if ((params.portal === 'PARTNER' || params.portal === 'ADMIN') && !isEmail) {
      throw new AppException(
        'EMAIL_REQUIRED',
        'Please use your registered email address to reset your password.',
        HttpStatus.BAD_REQUEST,
      );
    }
    const key = `pwdreset:code:${params.portal}:${normalized}`;
    const raw = await this.redis.getString(key);

    if (!raw) {
      throw new AppException(
        'RESET_CODE_INVALID',
        'Reset code is invalid or expired. Please request a new code.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const record = JSON.parse(raw) as { userId: string; codeHash: string; attempts: number };
    const candidateHash = hmacSha256Hex(
      `${params.portal}:${normalized}:RESET:${params.code}`,
      env.OTP_HMAC_PEPPER,
    );

    if (!timingSafeEqualHex(candidateHash, record.codeHash)) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= RESET_MAX_ATTEMPTS) {
        await this.redis.deleteKey(key);
        throw new AppException(
          'RESET_ATTEMPTS_EXCEEDED',
          'Maximum reset attempts exceeded. Please request a new code.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await this.redis.setString(
        key,
        JSON.stringify({ ...record, attempts: nextAttempts }),
        RESET_CODE_TTL_SECONDS,
      );
      throw new AppException(
        'RESET_CODE_INVALID',
        `Invalid reset code. ${RESET_MAX_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
        HttpStatus.UNAUTHORIZED,
      );
    }

    const newHash = await hash(params.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newHash,
          failedLoginCount: 0,
          lockedUntil: null,
          // The user chose this password, so any temporary-password requirement is met
          mustChangePassword: false,
          tempPasswordExpiresAt: null,
          sessionEpoch: { increment: 1 },
        },
      });
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.redis.deleteKey(key);
    await this.redis.invalidateSessionEpoch(record.userId);
    await this.audit.record({
      actorUserId: record.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      entity: 'user',
      entityId: record.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { reset: true };
  }

  private normalizeIdentifier(raw: string) {
    const normalized = raw.trim().toLowerCase();
    const isEmail = normalized.includes('@');
    const phoneNormalized =
      !isEmail && /^[6-9]\d{9}$/.test(normalized.replace(/[\s()-]/g, ''))
        ? `+91${normalized.replace(/[\s()-]/g, '')}`
        : isEmail
          ? normalized
          : normalized.replace(/[\s()-]/g, '');
    return {
      normalized: isEmail ? normalized : phoneNormalized,
      isEmail,
      phoneNormalized,
    };
  }

  private portalToUserType(portal: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER'): UserType {
    if (portal === 'ADMIN') return UserType.ADMIN;
    if (portal === 'PARTNER') return UserType.PARTNER_USER;
    if (portal === 'ENGINEER') return UserType.ENGINEER;
    return UserType.CUSTOMER;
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
          ...(profile.mustChangePassword ? { pwc: true } : {}),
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

    const rotated = await this.prisma.$transaction(async (tx) => {
      // Compare-and-set on rotatedAt: of two concurrent refreshes with the same token only one
      // may create a child session, otherwise the token family forks and reuse detection is blind.
      const claimed = await tx.session.updateMany({
        where: { id: session.id, rotatedAt: null },
        data: {
          rotatedAt: new Date(),
          graceExpiresAt,
          replacedByTokenEnc: encryptSecret(newRefreshToken, env.DATA_ENCRYPTION_KEY),
        },
      });
      if (claimed.count !== 1) return false;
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
      return true;
    });
    if (!rotated) {
      // Lost the race: the session is now rotated within its grace window, so re-running
      // takes the grace path and hands back the winner's replacement token.
      return this.refreshSession(rawRefreshToken, meta);
    }

    const profile = this.toProfile(user);
    const { token: accessToken, expiresInSeconds } = this.jwtTokens.signAccessToken({
      sub: user.id,
      userType: profile.userType,
      partnerId: profile.partnerId,
      roles: profile.roles,
      permissions: profile.permissions,
      epoch: user.sessionEpoch,
      sid: newSessionId,
      ...(profile.mustChangePassword ? { pwc: true } : {}),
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
      ...(profile.mustChangePassword ? { pwc: true } : {}),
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
      partnerLink: {
        include: {
          partner: {
            select: {
              legalName: true,
              approvalStatus: true,
              status: true,
              tier: true,
              maxOpenTickets: true,
              openTicketCount: true,
              maxRadiusKm: true,
              documentsValid: true,
            },
          },
        },
      },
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
    const partner = user.userType === UserType.PARTNER_USER ? user.partnerLink?.partner : null;
    return {
      id: user.id,
      userType: user.userType,
      phone: user.phone,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
      preferredLanguage: (user.preferredLanguage as Language) || 'en',
      partnerId: user.userType === UserType.PARTNER_USER ? (user.partnerLink?.partnerId ?? null) : null,
      ...(partner ? { partnerSummary: partner } : {}),
      roles,
      permissions: Array.from(permSet),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      mustChangePassword: user.mustChangePassword,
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
    partnerLink: {
      include: {
        partner: {
          select: {
            legalName: true;
            approvalStatus: true;
            status: true;
            tier: true;
            maxOpenTickets: true;
            openTicketCount: true;
            maxRadiusKm: true;
            documentsValid: true;
          };
        };
      };
    };
  };
}>;
