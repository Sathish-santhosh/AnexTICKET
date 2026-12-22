import { Injectable, Logger } from '@nestjs/common';
import {
  AdminTicketRealtimeEvent,
  CUSTOMER_STATUS_LABELS,
  CustomerTicketRealtimeEvent,
  EngineerJobRealtimeEvent,
  PartnerTicketRealtimeEvent,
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

  /** Fans a ticket outbox event out to the customer's room, the admin queue room and the allocated partner's room. */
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
    // White-label: the customer event is built field by field and never carries partnerId
    await Promise.all([
      ...(payload.internal
        ? []
        : [
            this.publish({
              room: realtimeRooms.customer(payload.customerUserId),
              event: REALTIME_EVENTS.customerTicketUpdated,
              payload: customerEvent,
            }),
          ]),
      this.publish({
        room: realtimeRooms.adminTickets,
        event: REALTIME_EVENTS.adminTicketUpdated,
        payload: adminEvent,
      }),
      ...(payload.partnerId
        ? [
            this.publish({
              room: realtimeRooms.partner(payload.partnerId),
              event: REALTIME_EVENTS.partnerTicketUpdated,
              payload: adminEvent satisfies PartnerTicketRealtimeEvent,
            }),
          ]
        : []),
      ...(payload.previousPartnerId && payload.previousPartnerId !== payload.partnerId
        ? [
            this.publish({
              room: realtimeRooms.partner(payload.previousPartnerId),
              event: REALTIME_EVENTS.partnerTicketUpdated,
              // The request left this partner: clients drop it instead of refetching it
              payload: { ...adminEvent, eventType: 'TICKET_REMOVED' } satisfies PartnerTicketRealtimeEvent,
            }),
          ]
        : []),
      ...(payload.previousEngineerUserId && payload.previousEngineerUserId !== payload.engineerUserId
        ? [
            this.publish({
              room: realtimeRooms.engineer(payload.previousEngineerUserId),
              event: REALTIME_EVENTS.engineerJobUpdated,
              payload: { ...adminEvent, eventType: 'JOB_REMOVED' } satisfies EngineerJobRealtimeEvent,
            }),
          ]
        : []),
      ...(payload.engineerUserId
        ? [
            this.publish({
              room: realtimeRooms.engineer(payload.engineerUserId),
              event: REALTIME_EVENTS.engineerJobUpdated,
              payload: adminEvent satisfies EngineerJobRealtimeEvent,
            }),
          ]
        : []),
    ]);
    this.logger.debug(`Realtime ${payload.eventType} ${payload.ticketNo}`);
  }
}
