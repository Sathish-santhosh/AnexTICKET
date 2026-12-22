import { Injectable, Logger } from '@nestjs/common';
import {
  AdminTicketRealtimeEvent,
  CUSTOMER_STATUS_LABELS,
  CustomerTicketRealtimeEvent,
  REALTIME_EVENTS,
  TicketStatus,
} from '@anexticket/shared';
import { RedisService } from '../../redis/redis.service';
import { TicketOutboxPayload } from '../tickets/ticket-events';
import { REALTIME_CHANNEL, RealtimeMessage, realtimeRooms } from './realtime.gateway';

@Injectable()
export class RealtimePublisher {
  private readonly logger = new Logger(RealtimePublisher.name);

  constructor(private readonly redis: RedisService) {}

  private async publish(msg: RealtimeMessage): Promise<void> {
    await this.redis.client.publish(REALTIME_CHANNEL, JSON.stringify(msg));
  }

  /** Fans a ticket outbox event out to the customer's room and the admin queue room. */
  async publishTicketEvent(payload: TicketOutboxPayload): Promise<void> {
    const status = payload.status as TicketStatus;
    const customerEvent: CustomerTicketRealtimeEvent = {
      ticketId: payload.ticketId,
      ticketNo: payload.ticketNo,
      status,
      statusLabel: CUSTOMER_STATUS_LABELS[status],
      at: payload.at,
    };
    const adminEvent: AdminTicketRealtimeEvent = {
      ticketId: payload.ticketId,
      ticketNo: payload.ticketNo,
      status,
      priority: payload.priority as AdminTicketRealtimeEvent['priority'],
      productLine: payload.productLine as AdminTicketRealtimeEvent['productLine'],
      eventType: payload.eventType,
      at: payload.at,
    };
    await Promise.all([
      this.publish({
        room: realtimeRooms.customer(payload.customerUserId),
        event: REALTIME_EVENTS.customerTicketUpdated,
        payload: customerEvent,
      }),
      this.publish({
        room: realtimeRooms.adminTickets,
        event: REALTIME_EVENTS.adminTicketUpdated,
        payload: adminEvent,
      }),
    ]);
    this.logger.debug(`Realtime ${payload.eventType} ${payload.ticketNo}`);
  }
}
