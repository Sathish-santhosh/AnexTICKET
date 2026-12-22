import { Prisma, TicketStatus } from '@prisma/client';
import { newId } from '../../common/utils/uuid';

export const TICKET_OUTBOX_AGGREGATE = 'ticket';
export const TICKET_OUTBOX_TYPES = {
  created: 'ticket.created',
  statusChanged: 'ticket.status_changed',
  photoAdded: 'ticket.photo_added',
  /** No status change (quote, SLA): live update only. */
  updated: 'ticket.updated',
} as const;
export type TicketOutboxType = (typeof TICKET_OUTBOX_TYPES)[keyof typeof TICKET_OUTBOX_TYPES];

/** Payload of every ticket outbox event (read by realtime and notifications). */
export interface TicketOutboxPayload {
  ticketId: string;
  ticketNo: string;
  customerUserId: string;
  /** Allocated partner (internal routing only: never forwarded to customers). */
  partnerId?: string | null;
  /** Assigned engineer's user (internal routing only: never forwarded to customers). */
  engineerUserId?: string | null;
  /** Phase 4e: partner / engineer the request was just taken from (they get a live update too). */
  previousPartnerId?: string | null;
  previousEngineerUserId?: string | null;
  fromStatus: TicketStatus | null;
  status: TicketStatus;
  priority: string;
  productLine: string;
  eventType: string;
  /** Customer-visible note (e.g. cancel reason), or null. */
  note: string | null;
  at: string;
  /** AnexSECURE / partner-only event (SLA): never pushed to the customer. */
  internal?: boolean;
}

export interface AppendTicketEventInput {
  ticketId: string;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  eventType: string;
  actorUserId: string | null;
  actorType: 'CUSTOMER' | 'ADMIN' | 'SYSTEM' | 'PARTNER_USER' | 'ENGINEER';
  note?: string | null;
  visibleToCustomer?: boolean;
  at?: Date;
}

export type ActorType = AppendTicketEventInput['actorType'];

/** Appends one timeline row. Must run inside the same transaction as the ticket change. */
export async function appendTicketEvent(
  tx: Prisma.TransactionClient,
  input: AppendTicketEventInput,
): Promise<void> {
  await tx.ticketEvent.create({
    data: {
      id: newId(),
      ticketId: input.ticketId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      eventType: input.eventType,
      actorUserId: input.actorUserId,
      actorType: input.actorType,
      note: input.note ?? null,
      visibleToCustomer: input.visibleToCustomer ?? true,
      ...(input.at ? { createdAt: input.at } : {}),
    },
  });
}

/** Writes the transactional outbox row that drives live updates and notifications. */
export async function writeTicketOutbox(
  tx: Prisma.TransactionClient,
  type: TicketOutboxType,
  payload: TicketOutboxPayload,
): Promise<void> {
  await tx.outboxEvent.create({
    data: {
      id: newId(),
      aggregate: TICKET_OUTBOX_AGGREGATE,
      aggregateId: payload.ticketId,
      type,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
}
