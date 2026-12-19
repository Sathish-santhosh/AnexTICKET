import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { maskPhone } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { loadEnv } from '../../config/env.config';

export const OTP_DELIVERY_PROVIDER = Symbol('OTP_DELIVERY_PROVIDER');

/**
 * Dependency Inversion seam for OTP delivery channels (SOLID: DIP / OCP).
 * Phase 3 swaps or composes MSG91 DLT + backup SMS + WhatsApp fallback here.
 */
export interface OtpDeliveryProvider {
  deliverLoginOtp(phone: string, otp: string): Promise<void>;
}

@Injectable()
export class ConsoleMailpitOtpProvider implements OtpDeliveryProvider {
  private readonly logger = new Logger(ConsoleMailpitOtpProvider.name);

  async deliverLoginOtp(phone: string, otp: string): Promise<void> {
    const env = loadEnv();
    if (env.NODE_ENV === 'production') {
      throw new AppException(
        'OTP_PROVIDER_INVALID',
        'Console OTP provider is disabled in production',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    this.logger.log(`[DEV OTP] ${maskPhone(phone)} -> ${otp}`);
    try {
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: false,
      });
      await transport.sendMail({
        from: env.SMTP_FROM,
        to: 'dev-otp-inbox@anexticket.local',
        subject: `[DEV] AnexTicket OTP for ${maskPhone(phone)}`,
        text: `Your AnexTicket verification code is ${otp}. Valid for 5 minutes.`,
      });
    } catch {
      // Mailpit is optional during isolated unit/integration runs
    }
  }
}

@Injectable()
export class Msg91OtpProvider implements OtpDeliveryProvider {
  async deliverLoginOtp(_phone: string, _otp: string): Promise<void> {
    throw new AppException(
      'SMS_PROVIDER_NOT_CONFIGURED',
      'MSG91 DLT gateway integration is scheduled for Phase 3',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
