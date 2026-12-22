import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { OtpPurpose } from '@prisma/client';
import {
  generateNumericOtp,
  hmacSha256Hex,
  maskPhone,
  timingSafeEqualHex,
} from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { OTP_DELIVERY_PROVIDER, OtpDeliveryProvider } from './otp-delivery.provider';

const OTP_EXPIRY_MINUTES = 5;
const OTP_MAX_ATTEMPTS = 5;
const OTP_SEND_LIMIT_15M = 3;
const OTP_SEND_LIMIT_DAILY = 10;

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(OTP_DELIVERY_PROVIDER)
    private readonly deliveryProvider: OtpDeliveryProvider,
  ) {}

  async sendLoginOtp(params: {
    phone: string;
    ipAddress: string;
    deviceId?: string;
  }): Promise<{ expiresInSeconds: number; maskedPhone: string; devPreviewOtp?: string }> {
    const env = loadEnv();

    // Anti-SMS-pumping rate limits (per phone 15m, per phone daily, per IP 15m)
    const [phone15m, phoneDaily, ip15m] = await Promise.all([
      this.redis.incrementWindow(`otp:send:15m:${params.phone}`, 15 * 60),
      this.redis.incrementWindow(`otp:send:day:${params.phone}`, 24 * 60 * 60),
      this.redis.incrementWindow(`otp:send:ip:${params.ipAddress}`, 15 * 60),
    ]);

    if (phone15m > OTP_SEND_LIMIT_15M || phoneDaily > OTP_SEND_LIMIT_DAILY || ip15m > 20) {
      throw new AppException(
        'OTP_RATE_LIMITED',
        'Too many OTP requests. Please wait before trying again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = generateNumericOtp(6);
    const otpHash = hmacSha256Hex(`${params.phone}:${OtpPurpose.LOGIN}:${otp}`, env.OTP_HMAC_PEPPER);
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    await this.prisma.otpRequest.create({
      data: {
        id: newId(),
        phone: params.phone,
        purpose: OtpPurpose.LOGIN,
        otpHash,
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        ipAddress: params.ipAddress,
        deviceId: params.deviceId ?? null,
        expiresAt,
      },
    });

    await this.deliveryProvider.deliverLoginOtp(params.phone, otp);

    return {
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      maskedPhone: maskPhone(params.phone),
      ...(env.NODE_ENV !== 'production' && env.DEV_EXPOSE_OTP_PREVIEW
        ? { devPreviewOtp: otp }
        : {}),
    };
  }

  async verifyLoginOtp(phone: string, code: string): Promise<void> {
    const env = loadEnv();
    const latest = await this.prisma.otpRequest.findFirst({
      where: {
        phone,
        purpose: OtpPurpose.LOGIN,
        verifiedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      throw new AppException('OTP_NOT_FOUND', 'No active OTP request found', HttpStatus.BAD_REQUEST);
    }

    if (latest.expiresAt.getTime() < Date.now()) {
      throw new AppException('OTP_EXPIRED', 'OTP has expired; please request a new code', HttpStatus.BAD_REQUEST);
    }

    if (latest.attempts >= latest.maxAttempts) {
      throw new AppException(
        'OTP_ATTEMPTS_EXCEEDED',
        'Maximum OTP attempts exceeded; please request a new code',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Claim one attempt atomically before comparing: the row-level WHERE is re-checked under
    // the row lock, so N parallel guesses can never get more than maxAttempts comparisons.
    const claimed = await this.prisma.otpRequest.updateMany({
      where: {
        id: latest.id,
        verifiedAt: null,
        attempts: { lt: latest.maxAttempts },
        expiresAt: { gt: new Date() },
      },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count === 0) {
      throw new AppException(
        'OTP_ATTEMPTS_EXCEEDED',
        'Maximum OTP attempts exceeded; please request a new code',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const candidateHash = hmacSha256Hex(
      `${phone}:${OtpPurpose.LOGIN}:${code}`,
      env.OTP_HMAC_PEPPER,
    );
    const valid = timingSafeEqualHex(candidateHash, latest.otpHash);

    if (!valid) {
      const remaining = Math.max(0, latest.maxAttempts - (latest.attempts + 1));
      throw new AppException(
        remaining === 0 ? 'OTP_ATTEMPTS_EXCEEDED' : 'OTP_INVALID',
        remaining === 0
          ? 'Maximum OTP attempts exceeded; please request a new code'
          : `Invalid OTP. ${remaining} attempt(s) remaining.`,
        remaining === 0 ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.UNAUTHORIZED,
      );
    }

    // Single use: only one concurrent verify of the same code may win.
    const used = await this.prisma.otpRequest.updateMany({
      where: { id: latest.id, verifiedAt: null },
      data: { verifiedAt: new Date() },
    });
    if (used.count !== 1) {
      throw new AppException('OTP_NOT_FOUND', 'No active OTP request found', HttpStatus.BAD_REQUEST);
    }
  }
}
