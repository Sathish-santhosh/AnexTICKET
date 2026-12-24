import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { maskPhone } from '../../common/crypto/crypto.util';
import { AppException } from '../../common/exceptions/app-exception';
import { loadEnv } from '../../config/env.config';

export const OTP_DELIVERY_PROVIDER = Symbol('OTP_DELIVERY_PROVIDER');

/**
 * Dependency Inversion seam for OTP & reset code delivery channels (SOLID: DIP / OCP).
 */
export interface OtpDeliveryProvider {
  deliverLoginOtp(phone: string, otp: string): Promise<void>;
  deliverPasswordResetCode(target: string, code: string, channel: 'email' | 'phone'): Promise<void>;
}

interface Msg91ApiResponse {
  type?: string;
  message?: string;
  request_id?: string;
}

export async function sendSmtpMail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  strict: boolean;
}): Promise<void> {
  const env = loadEnv();
  // Mailpit binds on IPv4 127.0.0.1; avoid Windows localhost -> ::1 DNS fallback stalls in dev
  const resolvedHost = env.SMTP_HOST === 'localhost' ? '127.0.0.1' : env.SMTP_HOST;
  try {
    const transport = nodemailer.createTransport({
      host: resolvedHost,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      // Always bounded: a strict send that stalls must fail (and be recorded), never hang
      ...(params.strict
        ? { connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000 }
        : { connectionTimeout: 1500, greetingTimeout: 1500, socketTimeout: 2000 }),
      ...(env.SMTP_USER && env.SMTP_PASS
        ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }
        : {}),
    });
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: params.to,
      subject: params.subject,
      text: params.text,
      ...(params.html ? { html: params.html } : {}),
      ...(params.attachments?.length ? { attachments: params.attachments } : {}),
    });
  } catch (err) {
    if (params.strict) {
      throw err;
    }
    // Mailpit is optional during isolated unit/integration runs
  }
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
    // Non-blocking dev Mailpit mirror so phone OTP responds immediately (<50ms)
    void sendSmtpMail({
      to: 'dev-otp-inbox@anexticket.local',
      subject: `[DEV] AnexTicket OTP for ${maskPhone(phone)}`,
      text: `Your AnexTicket verification code is ${otp}. Valid for 5 minutes.`,
      strict: false,
    });
  }

  async deliverPasswordResetCode(
    target: string,
    code: string,
    channel: 'email' | 'phone',
  ): Promise<void> {
    const env = loadEnv();
    if (env.NODE_ENV === 'production') {
      throw new AppException(
        'OTP_PROVIDER_INVALID',
        'Console password-reset provider is disabled in production',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const masked = channel === 'phone' ? maskPhone(target) : target;
    this.logger.log(`[DEV PASSWORD RESET] ${masked} -> ${code}`);
    await sendSmtpMail({
      to: channel === 'email' ? target : 'dev-otp-inbox@anexticket.local',
      subject: 'AnexTicket Password Reset Code',
      text: `Your AnexTicket password reset code is ${code}. Valid for 10 minutes. If you did not request this, please ignore this message.`,
      strict: false,
    });
  }
}

@Injectable()
export class Msg91OtpProvider implements OtpDeliveryProvider {
  private readonly logger = new Logger(Msg91OtpProvider.name);

  async deliverLoginOtp(phone: string, otp: string): Promise<void> {
    const env = loadEnv();
    await this.sendMsg91Otp({
      phone,
      code: otp,
      templateId: env.MSG91_TEMPLATE_ID_OTP,
      expiryMinutes: env.MSG91_OTP_EXPIRY_MINUTES,
      purposeLabel: 'login OTP',
    });
  }

  async deliverPasswordResetCode(
    target: string,
    code: string,
    channel: 'email' | 'phone',
  ): Promise<void> {
    const env = loadEnv();
    if (channel === 'phone') {
      await this.sendMsg91Otp({
        phone: target,
        code,
        templateId: env.MSG91_TEMPLATE_ID_RESET || env.MSG91_TEMPLATE_ID_OTP,
        expiryMinutes: 10,
        purposeLabel: 'password reset OTP',
      });
      return;
    }

    try {
      await sendSmtpMail({
        to: target,
        subject: 'AnexTicket Password Reset Code',
        text: `Your AnexTicket password reset code is ${code}. Valid for 10 minutes. If you did not request this, please ignore this message.`,
        strict: true,
      });
    } catch (err) {
      this.logger.error(`Failed to send password reset email: ${(err as Error).message}`);
      throw new AppException(
        'EMAIL_DELIVERY_FAILED',
        'Unable to send password reset email right now. Please try again later.',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /**
   * Calls MSG91 OTP API v5 (POST https://control.msg91.com/api/v5/otp).
   * OTP generation, hashing, expiry, and attempt caps remain server-side in OtpService.
   */
  private async sendMsg91Otp(params: {
    phone: string;
    code: string;
    templateId: string | undefined;
    expiryMinutes: number;
    purposeLabel: string;
  }): Promise<void> {
    const env = loadEnv();
    const authKey = env.MSG91_AUTH_KEY?.trim();
    const templateId = params.templateId?.trim();

    if (!authKey || !templateId) {
      throw new AppException(
        'SMS_PROVIDER_NOT_CONFIGURED',
        'MSG91 credentials are not configured. Set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID_OTP in .env.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const mobileDigits = params.phone.replace(/\D/g, '');
    if (mobileDigits.length < 7 || mobileDigits.length > 15) {
      throw new AppException(
        'INVALID_PHONE_NUMBER',
        'Invalid recipient phone number for SMS delivery.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const baseUrl = env.MSG91_BASE_URL.replace(/\/+$/, '');
    const url = new URL(`${baseUrl}/otp`);
    url.searchParams.set('template_id', templateId);
    url.searchParams.set('mobile', mobileDigits);
    url.searchParams.set('otp', params.code);
    url.searchParams.set('otp_length', String(params.code.length));
    url.searchParams.set('otp_expiry', String(params.expiryMinutes));

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      this.logger.error(
        `[MSG91] Network error sending ${params.purposeLabel} to ${maskPhone(params.phone)}: ${(err as Error).message}`,
      );
      throw new AppException(
        'SMS_DELIVERY_FAILED',
        'Unable to reach SMS gateway. Please try again shortly.',
        HttpStatus.BAD_GATEWAY,
      );
    }

    let payload: Msg91ApiResponse | null = null;
    try {
      payload = (await response.json()) as Msg91ApiResponse;
    } catch {
      payload = null;
    }

    if (!response.ok || payload?.type === 'error') {
      const reason = payload?.message ? String(payload.message).slice(0, 160) : `HTTP ${response.status}`;
      this.logger.error(
        `[MSG91] Rejected ${params.purposeLabel} for ${maskPhone(params.phone)}: ${reason}`,
      );
      throw new AppException(
        'SMS_DELIVERY_FAILED',
        'Unable to send OTP SMS right now. Please try again shortly.',
        HttpStatus.BAD_GATEWAY,
      );
    }

    const requestId = payload?.request_id ?? payload?.message ?? 'accepted';
    this.logger.log(`[MSG91] Sent ${params.purposeLabel} to ${maskPhone(params.phone)} (ref=${requestId})`);
  }
}
