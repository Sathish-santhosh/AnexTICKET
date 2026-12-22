import { Injectable, Logger } from '@nestjs/common';
import { NotificationChannel, NotificationDeliveryStatus, Prisma } from '@prisma/client';
import { CUSTOMER_STATUS_LABELS, TicketStatus } from '@anexticket/shared';
import { maskPhone } from '../../common/crypto/crypto.util';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { sendSmtpMail } from '../auth/otp-delivery.provider';
import { TICKET_OUTBOX_TYPES, TicketOutboxPayload } from '../tickets/ticket-events';

const DLT_PENDING = 'PENDING_DLT_REGISTRATION';
const SMS_TIMEOUT_MS = 8000;

interface DeliveryResult {
  status: NotificationDeliveryStatus;
  providerMessageId?: string | null;
  error?: string | null;
}

/** Replaces {{name}} placeholders; unknown names become empty strings. */
export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => vars[key] ?? '');
}

function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}***@${domain ?? ''}`;
}

/**
 * Sends customer notifications for ticket outbox events (SMS + email; push from Phase 6),
 * plus the partner-desk alert when a request is allocated (Phase 4a).
 * One `notification_deliveries` row per (event, user, channel) makes retries safe:
 * a channel that already has a row is never sent twice.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  private templateFor(type: string): string | null {
    if (type === TICKET_OUTBOX_TYPES.created) return 'TICKET_RECEIVED_CUSTOMER';
    if (type === TICKET_OUTBOX_TYPES.statusChanged) return 'TICKET_STATUS_CUSTOMER';
    return null; // e.g. photo_added: live update only
  }

  async notifyForTicketEvent(outboxEventId: string, type: string, payload: TicketOutboxPayload): Promise<void> {
    const code = this.templateFor(type);
    if (!code) return;

    const ticket = await this.prisma.ticket.findUnique({
      where: { id: payload.ticketId },
      include: {
        issueType: { select: { name: true } },
        site: { select: { city: true, addressLine: true } },
        engineer: { select: { user: { select: { id: true, phone: true, email: true, status: true } } } },
        customer: { include: { user: { select: { id: true, fullName: true, phone: true, email: true, preferredLanguage: true, status: true } } } },
      },
    });
    if (!ticket) return;

    // Partner desk: told when a request is allocated to them (internal, not white-labelled)
    if ((payload.eventType === 'PARTNER_ALLOCATED' || payload.eventType === 'PARTNER_REALLOCATED') && payload.partnerId) {
      await this.notifyPartnerUsers(outboxEventId, payload.partnerId, 'TICKET_ALLOCATED_PARTNER', {
        ticketNo: payload.ticketNo,
        productLine: payload.productLine.replace('_', ' '),
        issueName: ticket.issueType.name,
        priority: payload.priority,
        city: ticket.site.city,
        pincode: ticket.pincode,
      });
    }

    // Field engineer: told about the new job (address details live in the engineer app, Phase 4c)
    // Only while that engineer still has the job: an alert drained after a later swap (Phase 4e) is stale
    const stillAssigned = !payload.engineerUserId || ticket.engineer?.user.id === payload.engineerUserId;
    if (payload.eventType === 'ENGINEER_ASSIGNED' && ticket.engineer && stillAssigned && ticket.engineer.user.status === 'ACTIVE') {
      await this.notifyUsers(outboxEventId, [ticket.engineer.user], 'TICKET_ASSIGNED_ENGINEER', {
        ticketNo: payload.ticketNo,
        productLine: payload.productLine.replace('_', ' '),
        issueName: ticket.issueType.name,
        priority: payload.priority,
        city: ticket.site.city,
        pincode: ticket.pincode,
      });
    }

    const user = ticket.customer.user;
    if (user.status !== 'ACTIVE') return;
    // The completion OTP message (sendCompletionOtp) already tells the customer
    if (payload.eventType === 'COMPLETION_REQUESTED') return;
    // The customer closed it themselves by rating: no message needed
    if (payload.eventType === 'RATED') return;
    // Moving the request between partners is internal: the customer is not texted about it
    if (payload.eventType === 'PARTNER_RETURNED' || payload.eventType === 'PARTNER_REALLOCATED') return;

    const status = payload.status as TicketStatus;
    const vars: Record<string, string> = {
      ticketNo: payload.ticketNo,
      productLine: payload.productLine.replace('_', ' '),
      issueName: ticket.issueType.name,
      customerName: user.fullName.split(/\s+/)[0],
      statusLabel: CUSTOMER_STATUS_LABELS[status],
      noteLine: payload.note ? `\n\n${payload.note}` : '',
    };

    const templates = await this.prisma.notificationTemplate.findMany({
      where: { code, isActive: true, language: { in: [user.preferredLanguage, 'en'] } },
      orderBy: { version: 'desc' },
    });
    const pick = (channel: string) =>
      templates.find((t) => t.channel === channel && t.language === user.preferredLanguage) ??
      templates.find((t) => t.channel === channel && t.language === 'en');

    const sms = pick('SMS');
    if (sms && user.phone) {
      await this.deliverOnce(outboxEventId, user.id, NotificationChannel.SMS, code, maskPhone(user.phone), () =>
        this.sendSms(user.phone as string, renderTemplate(sms.body, vars), sms.dltTemplateId, vars),
      );
    }
    const email = pick('EMAIL');
    if (email && user.email) {
      await this.deliverOnce(outboxEventId, user.id, NotificationChannel.EMAIL, code, maskEmail(user.email), () =>
        this.sendEmail(user.email as string, renderTemplate(email.subject ?? 'AnexSECURE update', vars), renderTemplate(email.body, vars)),
      );
    }
  }

  /**
   * Sends the customer's completion OTP (SMS + email) right away. Deliberately NOT
   * via the outbox: the code must never be stored in plain text. Each send gets
   * its own delivery rows (fresh key), so a resend is a new message.
   * Returns the masked phone it was sent to, or null.
   */
  async sendCompletionOtp(ticketId: string, otp: string): Promise<string | null> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        issueType: { select: { name: true } },
        customer: { include: { user: { select: { id: true, fullName: true, phone: true, email: true, status: true } } } },
      },
    });
    if (!ticket || ticket.customer.user.status !== 'ACTIVE') return null;
    const user = ticket.customer.user;
    const code = 'TICKET_COMPLETION_OTP_CUSTOMER';
    const vars = {
      ticketNo: ticket.ticketNo,
      issueName: ticket.issueType.name,
      customerName: user.fullName.split(/\s+/)[0],
      otp,
    };
    const templates = await this.prisma.notificationTemplate.findMany({
      where: { code, isActive: true, language: 'en' },
      orderBy: { version: 'desc' },
    });
    const sms = templates.find((t) => t.channel === 'SMS');
    const email = templates.find((t) => t.channel === 'EMAIL');
    const sendKey = newId();
    if (loadEnv().NOTIFY_SMS_PROVIDER === 'console') {
      // Dev only: the console SMS log must not print the code; say where to find it instead
      this.logger.log(`[SMS console] completion OTP for ${ticket.ticketNo} sent to ${maskPhone(user.phone)} (code hidden)`);
    }
    if (sms && user.phone) {
      await this.deliverOnce(sendKey, user.id, NotificationChannel.SMS, code, maskPhone(user.phone), () =>
        loadEnv().NOTIFY_SMS_PROVIDER === 'console'
          ? Promise.resolve({ status: NotificationDeliveryStatus.SKIPPED, error: 'Console SMS provider: not sent' })
          : this.sendSms(user.phone as string, renderTemplate(sms.body, vars), sms.dltTemplateId, vars),
      );
    }
    if (email && user.email) {
      await this.deliverOnce(sendKey, user.id, NotificationChannel.EMAIL, code, maskEmail(user.email), () =>
        this.sendEmail(user.email as string, renderTemplate(email.subject ?? 'AnexSECURE completion code', vars), renderTemplate(email.body, vars)),
      );
    }
    return user.phone ? maskPhone(user.phone) : null;
  }

  /** Sends one template to every active user of a partner company (owner and managers). */
  private async notifyPartnerUsers(
    outboxEventId: string,
    partnerId: string,
    code: string,
    vars: Record<string, string>,
  ): Promise<void> {
    const links = await this.prisma.partnerUser.findMany({
      where: { partnerId, user: { status: 'ACTIVE' } },
      select: { user: { select: { id: true, phone: true, email: true } } },
    });
    await this.notifyUsers(outboxEventId, links.map((l) => l.user), code, vars);
  }

  /** Sends one English template (SMS + email where present) to each user, at most once per event and channel. */
  private async notifyUsers(
    outboxEventId: string,
    users: { id: string; phone: string | null; email: string | null }[],
    code: string,
    vars: Record<string, string>,
  ): Promise<void> {
    if (users.length === 0) return;
    const templates = await this.prisma.notificationTemplate.findMany({
      where: { code, isActive: true, language: 'en' },
      orderBy: { version: 'desc' },
    });
    const sms = templates.find((t) => t.channel === 'SMS');
    const email = templates.find((t) => t.channel === 'EMAIL');
    for (const user of users) {
      if (sms && user.phone) {
        await this.deliverOnce(outboxEventId, user.id, NotificationChannel.SMS, code, maskPhone(user.phone), () =>
          this.sendSms(user.phone as string, renderTemplate(sms.body, vars), sms.dltTemplateId, vars),
        );
      }
      if (email && user.email) {
        await this.deliverOnce(outboxEventId, user.id, NotificationChannel.EMAIL, code, maskEmail(user.email), () =>
          this.sendEmail(user.email as string, renderTemplate(email.subject ?? 'AnexSECURE service update', vars), renderTemplate(email.body, vars)),
        );
      }
    }
  }

  private async deliverOnce(
    outboxEventId: string,
    userId: string,
    channel: NotificationChannel,
    templateCode: string,
    recipientMasked: string,
    send: () => Promise<DeliveryResult>,
  ): Promise<void> {
    const done = await this.prisma.notificationDelivery.findUnique({
      where: { outboxEventId_userId_channel: { outboxEventId, userId, channel } },
      select: { id: true },
    });
    if (done) return;
    let result: DeliveryResult;
    try {
      result = await send();
    } catch (err) {
      result = { status: NotificationDeliveryStatus.FAILED, error: (err as Error).message.slice(0, 500) };
    }
    try {
      await this.prisma.notificationDelivery.create({
        data: {
          id: newId(),
          outboxEventId,
          userId,
          channel,
          templateCode,
          recipientMasked,
          status: result.status,
          providerMessageId: result.providerMessageId ?? null,
          error: result.error ?? null,
        },
      });
    } catch (err) {
      // Another dispatcher recorded it first
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
    if (result.status === NotificationDeliveryStatus.FAILED) {
      this.logger.warn(`${channel} ${templateCode} to ${recipientMasked} failed: ${result.error}`);
    }
  }

  private async sendEmail(to: string, subject: string, text: string): Promise<DeliveryResult> {
    await sendSmtpMail({ to, subject, text, strict: true });
    return { status: NotificationDeliveryStatus.SENT };
  }

  /**
   * SMS needs a DLT-approved template in India. Until a real DLT template ID is set
   * (Admin settings / seed), messages are recorded as SKIPPED, never as sent.
   */
  private async sendSms(
    phone: string,
    text: string,
    dltTemplateId: string | null,
    vars: Record<string, string>,
  ): Promise<DeliveryResult> {
    const env = loadEnv();
    if (env.NOTIFY_SMS_PROVIDER === 'console') {
      this.logger.log(`[SMS console] to ${maskPhone(phone)}: ${text}`);
      return { status: NotificationDeliveryStatus.SKIPPED, error: 'Console SMS provider: logged, not sent' };
    }
    if (!dltTemplateId || dltTemplateId === DLT_PENDING) {
      return { status: NotificationDeliveryStatus.SKIPPED, error: 'DLT template not registered yet' };
    }
    const authKey = env.MSG91_AUTH_KEY?.trim();
    if (!authKey) {
      return { status: NotificationDeliveryStatus.SKIPPED, error: 'MSG91_AUTH_KEY is not set' };
    }
    // MSG91 Flow API (not yet run against a live account: needs approved DLT templates)
    const res = await fetch(`${env.MSG91_BASE_URL.replace(/\/+$/, '')}/flow`, {
      method: 'POST',
      headers: { accept: 'application/json', authkey: authKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: dltTemplateId,
        short_url: '0',
        recipients: [{ mobiles: phone.replace(/\D/g, ''), ...vars }],
      }),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || body.type === 'error') {
      return { status: NotificationDeliveryStatus.FAILED, error: `MSG91 ${res.status}: ${body.message ?? 'error'}` };
    }
    return { status: NotificationDeliveryStatus.SENT, providerMessageId: body.message ?? null };
  }
}
