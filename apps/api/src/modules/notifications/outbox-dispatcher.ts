import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { TICKET_OUTBOX_AGGREGATE, TicketOutboxPayload } from '../tickets/ticket-events';
import { NotificationsService } from './notifications.service';

const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 5;

interface ClaimedRow {
  id: string;
  type: string;
  payload: TicketOutboxPayload;
  attempts: number;
  created_at: Date;
}

/**
 * Transactional-outbox relay for ticket events: claims unpublished rows with
 * FOR UPDATE SKIP LOCKED (safe with several API instances), pushes live updates,
 * then sends notifications. A failed row is released for retry, up to 5 attempts.
 */
@Injectable()
export class OutboxDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxDispatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimePublisher,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap(): void {
    const ms = loadEnv().OUTBOX_POLL_MS;
    if (ms <= 0) return;
    this.timer = setInterval(() => void this.drainOnce(), ms);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Processes one batch; returns how many events were handled. Overlapping calls are skipped. */
  async drainOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const rows = await this.prisma.$queryRaw<ClaimedRow[]>`
        UPDATE outbox_events
           SET published_at = now(), attempts = attempts + 1
         WHERE id IN (
           SELECT id FROM outbox_events
            WHERE published_at IS NULL AND aggregate = ${TICKET_OUTBOX_AGGREGATE} AND attempts < ${MAX_ATTEMPTS}
            ORDER BY created_at
            LIMIT ${BATCH_SIZE}
            FOR UPDATE SKIP LOCKED)
        RETURNING id, type, payload, attempts, created_at`;
      rows.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
      for (const row of rows) {
        try {
          await this.realtime.publishTicketEvent(row.payload);
          await this.notifications.notifyForTicketEvent(row.id, row.type, row.payload);
        } catch (err) {
          const retry = row.attempts < MAX_ATTEMPTS;
          this.logger.warn(
            `Outbox ${row.type} ${row.id} failed (attempt ${row.attempts}${retry ? ', will retry' : ', giving up'}): ${(err as Error).message}`,
          );
          if (retry) {
            await this.prisma.outboxEvent.update({ where: { id: row.id }, data: { publishedAt: null } });
          }
        }
      }
      return rows.length;
    } catch (err) {
      this.logger.error(`Outbox poll failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
