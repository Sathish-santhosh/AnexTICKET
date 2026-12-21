import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, WebhookEventStatus } from '@prisma/client';
import { Request } from 'express';
import { z } from 'zod';
import { hmacSha256Hex, timingSafeEqualHex } from '../../common/crypto/crypto.util';
import { Public } from '../../common/decorators/auth.decorators';
import { AppException } from '../../common/exceptions/app-exception';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';

const kybWebhookPayloadSchema = z.object({
  provider: z.string().trim().min(2).max(60).default('sandbox-kyb'),
  eventId: z.string().trim().min(3).max(160),
  eventType: z.string().trim().min(3).max(120),
  partnerId: z.string().uuid().optional(),
  checkType: z.enum(['GST', 'PAN', 'MCA', 'UDYAM', 'BANK']).optional(),
  status: z.enum(['PASSED', 'MANUAL_REVIEW', 'FAILED']).optional(),
  summary: z.record(z.unknown()).optional(),
});

@ApiTags('Webhooks')
@Controller('webhooks')
export class KybWebhookController {
  private readonly logger = new Logger(KybWebhookController.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Raw-body HMAC-SHA256 verified KYB webhook.
   * Deduplicates strictly on (provider, provider_event_id) and persists webhook + outbox atomically.
   * Note: FAILED webhook status is converted to MANUAL_REVIEW, never auto-rejecting a partner.
   */
  @Public()
  @Post('kyb')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Inbound KYB provider webhook (HMAC-SHA256 + idempotent outbox)' })
  async handleKybWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-kyb-signature') signature: string | undefined,
    @Body() rawBodyParsed: unknown,
  ) {
    const env = loadEnv();
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new AppException(
        'MISSING_RAW_BODY',
        'Raw request body is required for webhook signature verification',
        HttpStatus.BAD_REQUEST,
      );
    }
    const expectedSig = hmacSha256Hex(req.rawBody.toString('utf8'), env.KYB_WEBHOOK_SECRET);

    if (!signature || !timingSafeEqualHex(signature.trim().toLowerCase(), expectedSig.toLowerCase())) {
      this.logger.warn('Rejected KYB webhook with invalid HMAC signature');
      throw new AppException(
        'INVALID_WEBHOOK_SIGNATURE',
        'Invalid webhook HMAC signature',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const parsed = kybWebhookPayloadSchema.safeParse(rawBodyParsed);
    if (!parsed.success) {
      throw new AppException(
        'INVALID_WEBHOOK_PAYLOAD',
        'Malformed KYB webhook payload',
        HttpStatus.BAD_REQUEST,
      );
    }

    const evt = parsed.data;
    const existing = await this.prisma.webhookEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider: evt.provider,
          providerEventId: evt.eventId,
        },
      },
      select: { id: true, status: true },
    });

    if (existing) {
      return { deduplicated: true, webhookEventId: existing.id };
    }

    const webhookEventId = newId();
    try {
      await this.prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({
        data: {
          id: webhookEventId,
          provider: evt.provider,
          providerEventId: evt.eventId,
          eventType: evt.eventType,
          payload: evt as unknown as Prisma.InputJsonValue,
          signatureValid: true,
          status: WebhookEventStatus.PROCESSED,
          processedAt: new Date(),
        },
      });

      // Never auto-reject on failed KYB webhook: downgrade FAILED -> MANUAL_REVIEW
      if (evt.partnerId && evt.checkType) {
        const safeStatus = evt.status === 'PASSED' ? 'PASSED' : 'MANUAL_REVIEW';
        const partnerExists = await tx.partner.findUnique({
          where: { id: evt.partnerId },
          select: { id: true },
        });
        if (partnerExists) {
          await tx.verificationCheck.create({
            data: {
              id: newId(),
              partnerId: evt.partnerId,
              checkType: evt.checkType,
              status: safeStatus,
              provider: evt.provider,
              providerRef: evt.eventId,
              summary: {
                ...(evt.summary ?? {}),
                webhookEventId,
                autoRejected: false,
              } as Prisma.InputJsonValue,
              checkedAt: new Date(),
            },
          });
        }
      }

      await tx.outboxEvent.create({
        data: {
          id: newId(),
          aggregate: 'kyb_webhook',
          aggregateId: webhookEventId,
          type: `KYB_WEBHOOK_${evt.eventType.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}`,
          payload: {
            webhookEventId,
            provider: evt.provider,
            partnerId: evt.partnerId ?? null,
            checkType: evt.checkType ?? null,
          },
        },
      });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const raced = await this.prisma.webhookEvent.findUnique({
          where: {
            provider_providerEventId: {
              provider: evt.provider,
              providerEventId: evt.eventId,
            },
          },
          select: { id: true },
        });
        if (raced) {
          return { deduplicated: true, webhookEventId: raced.id };
        }
      }
      throw err;
    }

    return { deduplicated: false, webhookEventId };
  }
}
