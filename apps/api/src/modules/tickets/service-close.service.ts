import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TicketStatus } from '@prisma/client';
import {
  CreateQuoteInput,
  LOW_RATING_MAX_STARS,
  QUOTABLE_STATUSES,
  QUOTE_STATUS_LABELS,
  QuoteLineDto,
  QuoteStatus,
  RateCardSnapshotLine,
  RateTicketInput,
  RejectQuoteInput,
  TicketQuoteDto,
  TicketRatingDto,
  formatRupees,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CustomersService } from '../customers/customers.service';
import { ActorType, TICKET_OUTBOX_TYPES, TicketOutboxType, appendTicketEvent, writeTicketOutbox } from './ticket-events';

/** Customers may decide a quote while the engineer is working or holding for their answer. */
const QUOTE_DECIDABLE_STATUSES: readonly TicketStatus[] = ['IN_PROGRESS', 'ON_HOLD'];

const ticketSelect = {
  id: true,
  ticketNo: true,
  status: true,
  priority: true,
  partnerId: true,
  engineerId: true,
  customerId: true,
  version: true,
  rateCardSnapshot: true,
  customer: { select: { userId: true } },
  engineer: { select: { userId: true } },
  serviceCategory: { select: { code: true } },
} satisfies Prisma.TicketSelect;
type TicketRow = Prisma.TicketGetPayload<{ select: typeof ticketSelect }>;

type QuoteRow = Prisma.TicketQuoteGetPayload<object>;

export function toQuoteDto(q: QuoteRow): TicketQuoteDto {
  const status = q.status as QuoteStatus;
  return {
    id: q.id,
    quoteNo: q.quoteNo,
    status,
    statusLabel: QUOTE_STATUS_LABELS[status] ?? q.status,
    lines: q.lines as unknown as QuoteLineDto[],
    totalPaise: q.totalPaise,
    note: q.note,
    createdAt: q.createdAt.toISOString(),
    decidedAt: q.decidedAt?.toISOString() ?? null,
    rejectReason: q.rejectReason,
  };
}

export function toRatingDto(t: { ratingStars: number | null; ratingComment: string | null; ratedAt: Date | null }): TicketRatingDto | null {
  return t.ratingStars && t.ratedAt
    ? { stars: t.ratingStars, comment: t.ratingComment, ratedAt: t.ratedAt.toISOString() }
    : null;
}

function notFound(): AppException {
  return new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
}

function quoteNotFound(): AppException {
  return new AppException('QUOTE_NOT_FOUND', 'Quote not found', HttpStatus.NOT_FOUND);
}

function quoteDecided(): AppException {
  return new AppException('QUOTE_NOT_PENDING', 'This quote was already answered or withdrawn', HttpStatus.CONFLICT);
}

/**
 * Phase 4d: quotes for extra work and the customer's rating.
 * - Engineer raises a quote while IN_PROGRESS; rate-card lines are priced from the
 *   snapshot the customer accepted, never by the engineer. One PENDING at a time.
 * - Customer approves or declines it (white-label: no partner data in the DTO).
 * - Customer rates 1–5 after COMPLETED, which closes the request (CLOSED, RATED).
 */
@Injectable()
export class ServiceCloseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
  ) {}

  /** Quotes of a ticket, newest first. Withdrawn ones are left out for the customer. */
  async quotesFor(ticketId: string, includeWithdrawn = true): Promise<TicketQuoteDto[]> {
    const rows = await this.prisma.ticketQuote.findMany({
      where: { ticketId, ...(includeWithdrawn ? {} : { status: { not: 'WITHDRAWN' } }) },
      orderBy: { quoteNo: 'desc' },
    });
    return rows.map(toQuoteDto);
  }

  async hasPendingQuote(ticketId: string): Promise<boolean> {
    return (await this.prisma.ticketQuote.count({ where: { ticketId, status: 'PENDING' } })) > 0;
  }

  /** Timeline row + live update (no status change), in the caller's transaction. */
  private async record(
    tx: Prisma.TransactionClient,
    t: TicketRow,
    p: {
      eventType: string;
      note: string;
      actorUserId: string;
      actorType: ActorType;
      at: Date;
      toStatus?: TicketStatus;
      outbox?: TicketOutboxType;
    },
  ): Promise<void> {
    await appendTicketEvent(tx, {
      ticketId: t.id,
      fromStatus: p.toStatus ? t.status : null,
      toStatus: p.toStatus ?? null,
      eventType: p.eventType,
      actorUserId: p.actorUserId,
      actorType: p.actorType,
      note: p.note,
      at: p.at,
    });
    await writeTicketOutbox(tx, p.outbox ?? TICKET_OUTBOX_TYPES.updated, {
      ticketId: t.id,
      ticketNo: t.ticketNo,
      customerUserId: t.customer.userId,
      partnerId: t.partnerId,
      engineerUserId: t.engineer?.userId ?? null,
      fromStatus: p.toStatus ? t.status : null,
      status: p.toStatus ?? t.status,
      priority: t.priority,
      productLine: t.serviceCategory.code,
      eventType: p.eventType,
      note: p.note,
      at: p.at.toISOString(),
    });
  }

  private async auditRecord(
    actorUserId: string,
    action: string,
    ticketId: string,
    meta: RequestMeta,
    extra: { before?: Record<string, unknown>; after?: Record<string, unknown>; reason?: string } = {},
  ): Promise<void> {
    await this.audit.record({
      actorUserId,
      action,
      entity: 'ticket',
      entityId: ticketId,
      ...extra,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  // ---------------------------------------------------------------------------
  // Engineer: quotes
  // ---------------------------------------------------------------------------

  private async engineerTicket(engineerId: string, ticketId: string): Promise<TicketRow> {
    const t = await this.prisma.ticket.findFirst({ where: { id: ticketId, engineerId }, select: ticketSelect });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Job not found', HttpStatus.NOT_FOUND);
    return t;
  }

  /** Prices every line; rate-card lines take the accepted snapshot price. */
  private priceLines(t: TicketRow, input: CreateQuoteInput): QuoteLineDto[] {
    const card = (t.rateCardSnapshot as unknown as RateCardSnapshotLine[] | null) ?? [];
    return input.lines.map((l, i) => {
      if (l.kind === 'RATE_CARD') {
        const item = card.find((c) => c.code === l.code);
        if (!item) {
          throw new AppException('QUOTE_LINE_INVALID', 'That item is not on this request’s rate card', HttpStatus.UNPROCESSABLE_ENTITY, [
            { field: `lines.${i}.code`, message: 'Not on the accepted rate card' },
          ]);
        }
        return {
          kind: 'RATE_CARD',
          code: item.code,
          name: item.name,
          unit: item.unit,
          quantity: l.quantity,
          unitPricePaise: item.pricePaise,
          amountPaise: item.pricePaise * l.quantity,
        };
      }
      return {
        kind: l.kind,
        code: null,
        name: l.name,
        unit: null,
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise,
        amountPaise: l.unitPricePaise * l.quantity,
      };
    });
  }

  async createQuote(
    engineerId: string,
    userId: string,
    ticketId: string,
    input: CreateQuoteInput,
    meta: RequestMeta,
  ): Promise<TicketQuoteDto> {
    const t = await this.engineerTicket(engineerId, ticketId);
    if (!QUOTABLE_STATUSES.includes(t.status)) {
      throw new AppException('INVALID_STATUS', 'A quote can be raised only while the work is in progress', HttpStatus.CONFLICT);
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== t.version) {
      throw new AppException('CONCURRENT_UPDATE', 'The job changed meanwhile. Please reload.', HttpStatus.CONFLICT);
    }
    if (await this.hasPendingQuote(t.id)) {
      throw new AppException('QUOTE_PENDING', 'A quote is already waiting for the customer', HttpStatus.CONFLICT);
    }
    const lines = this.priceLines(t, input);
    const totalPaise = lines.reduce((s, l) => s + l.amountPaise, 0);
    const id = newId();
    const now = new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        const last = await tx.ticketQuote.aggregate({ where: { ticketId }, _max: { quoteNo: true } });
        const quoteNo = (last._max.quoteNo ?? 0) + 1;
        await tx.ticketQuote.create({
          data: {
            id,
            ticketId,
            quoteNo,
            lines: lines as unknown as Prisma.InputJsonValue,
            totalPaise,
            note: input.note || null,
            createdByUserId: userId,
            createdAt: now,
          },
        });
        await tx.ticket.update({ where: { id: ticketId }, data: { lastActionAt: now } });
        await this.record(tx, t, {
          eventType: 'QUOTE_SENT',
          note: `Quote #${quoteNo} for extra work: ${formatRupees(totalPaise)} (incl. GST)`,
          actorUserId: userId,
          actorType: 'ENGINEER',
          at: now,
        });
      });
    } catch (err) {
      // Partial unique index: one PENDING quote per ticket (two engineers' taps racing)
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppException('QUOTE_PENDING', 'A quote is already waiting for the customer', HttpStatus.CONFLICT);
      }
      throw err;
    }
    await this.auditRecord(userId, 'TICKET_QUOTE_CREATED', ticketId, meta, { after: { quoteId: id, totalPaise, lines: lines.length } });
    return toQuoteDto(await this.prisma.ticketQuote.findUniqueOrThrow({ where: { id } }));
  }

  async withdrawQuote(engineerId: string, userId: string, ticketId: string, quoteId: string, meta: RequestMeta): Promise<TicketQuoteDto> {
    const t = await this.engineerTicket(engineerId, ticketId);
    return this.decide(t, quoteId, 'WITHDRAWN', userId, 'ENGINEER', meta);
  }

  // ---------------------------------------------------------------------------
  // Customer: quote decision + rating
  // ---------------------------------------------------------------------------

  private async customerTicket(userId: string, ticketId: string): Promise<TicketRow & { ratingStars: number | null; completedAt: Date | null }> {
    const customerId = await this.customers.requireCustomerId(userId);
    const t = await this.prisma.ticket.findFirst({
      where: { id: ticketId, customerId },
      select: { ...ticketSelect, ratingStars: true, completedAt: true },
    });
    if (!t) throw notFound();
    return t;
  }

  async approveQuote(userId: string, ticketId: string, quoteId: string, meta: RequestMeta): Promise<TicketQuoteDto> {
    const t = await this.customerTicket(userId, ticketId);
    return this.decide(t, quoteId, 'APPROVED', userId, 'CUSTOMER', meta);
  }

  async rejectQuote(userId: string, ticketId: string, quoteId: string, input: RejectQuoteInput, meta: RequestMeta): Promise<TicketQuoteDto> {
    const t = await this.customerTicket(userId, ticketId);
    return this.decide(t, quoteId, 'REJECTED', userId, 'CUSTOMER', meta, input.reason);
  }

  private async decide(
    t: TicketRow,
    quoteId: string,
    to: 'APPROVED' | 'REJECTED' | 'WITHDRAWN',
    userId: string,
    actorType: ActorType,
    meta: RequestMeta,
    reason?: string,
  ): Promise<TicketQuoteDto> {
    const quote = await this.prisma.ticketQuote.findFirst({ where: { id: quoteId, ticketId: t.id } });
    if (!quote || (actorType === 'CUSTOMER' && quote.status === 'WITHDRAWN')) throw quoteNotFound();
    if (quote.status !== 'PENDING') throw quoteDecided();
    if (to !== 'WITHDRAWN' && !QUOTE_DECIDABLE_STATUSES.includes(t.status)) {
      throw new AppException('INVALID_STATUS', 'This quote can no longer be answered', HttpStatus.CONFLICT);
    }
    const now = new Date();
    const total = formatRupees(quote.totalPaise);
    const note =
      to === 'APPROVED'
        ? `Quote #${quote.quoteNo} approved (${total})`
        : to === 'REJECTED'
          ? `Quote #${quote.quoteNo} declined: ${reason}`
          : `Quote #${quote.quoteNo} withdrawn`;
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticketQuote.updateMany({
        where: { id: quote.id, status: 'PENDING' },
        data: { status: to, decidedAt: now, decidedByUserId: userId, rejectReason: reason ?? null },
      });
      if (updated.count !== 1) throw quoteDecided();
      await tx.ticket.update({ where: { id: t.id }, data: { lastActionAt: now } });
      await this.record(tx, t, { eventType: `QUOTE_${to}`, note, actorUserId: userId, actorType, at: now });
    });
    await this.auditRecord(userId, `TICKET_QUOTE_${to}`, t.id, meta, {
      before: { status: 'PENDING' },
      after: { quoteId: quote.id, status: to, totalPaise: quote.totalPaise },
      ...(reason ? { reason } : {}),
    });
    return toQuoteDto(await this.prisma.ticketQuote.findUniqueOrThrow({ where: { id: quote.id } }));
  }

  /** Rating closes the request: COMPLETED -> CLOSED (RATED). Low ratings are flagged to operations. */
  async rate(userId: string, ticketId: string, input: RateTicketInput, meta: RequestMeta): Promise<void> {
    const t = await this.customerTicket(userId, ticketId);
    if (t.ratingStars !== null) {
      throw new AppException('ALREADY_RATED', 'You have already rated this request', HttpStatus.CONFLICT);
    }
    if (t.status !== 'COMPLETED') {
      throw new AppException('INVALID_STATUS', 'You can rate the service once the work is confirmed', HttpStatus.CONFLICT);
    }
    const now = new Date();
    const comment = input.comment?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.updateMany({
        where: { id: t.id, status: 'COMPLETED', ratingStars: null },
        data: {
          status: 'CLOSED',
          ratingStars: input.stars,
          ratingComment: comment,
          ratedAt: now,
          closeReason: 'RATED',
          closedAt: now,
          lastActionAt: now,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new AppException('CONCURRENT_UPDATE', 'The request changed meanwhile. Please reload.', HttpStatus.CONFLICT);
      }
      if (t.partnerId) {
        await tx.$executeRaw`
          UPDATE partners
             SET rating_avg = COALESCE((SELECT ROUND(AVG(rating_stars)::numeric, 2) FROM tickets
                                         WHERE partner_id = ${t.partnerId}::uuid AND rating_stars IS NOT NULL), 0),
                 updated_at = now()
           WHERE id = ${t.partnerId}::uuid`;
      }
      await this.record(tx, t, {
        eventType: 'RATED',
        note: `Rated ${input.stars} of 5${comment ? `: ${comment}` : ''}`,
        actorUserId: userId,
        actorType: 'CUSTOMER',
        at: now,
        toStatus: TicketStatus.CLOSED,
        outbox: TICKET_OUTBOX_TYPES.statusChanged,
      });
      if (input.stars <= LOW_RATING_MAX_STARS) {
        await appendTicketEvent(tx, {
          ticketId: t.id,
          fromStatus: null,
          toStatus: null,
          eventType: 'LOW_RATING',
          actorUserId: null,
          actorType: 'SYSTEM',
          note: `Low rating (${input.stars} of 5): AnexSECURE operations to follow up`,
          visibleToCustomer: false,
          at: new Date(now.getTime() + 1),
        });
      }
    });
    await this.auditRecord(userId, 'TICKET_RATED', t.id, meta, { after: { stars: input.stars } });
  }
}

/**
 * Phase 4e: a quote is the outgoing engineer's / partner's offer, so it is
 * withdrawn when the job changes hands. Runs in the caller's transaction;
 * returns the withdrawn quote's number, or null when none was pending.
 */
export async function withdrawPendingQuote(
  tx: Prisma.TransactionClient,
  ticketId: string,
  actorUserId: string,
  actorType: ActorType,
  at: Date,
  reason = 'the job moved to another engineer',
): Promise<number | null> {
  const pending = await tx.ticketQuote.findFirst({ where: { ticketId, status: 'PENDING' } });
  if (!pending) return null;
  await tx.ticketQuote.update({
    where: { id: pending.id },
    data: { status: 'WITHDRAWN', decidedAt: at, decidedByUserId: actorUserId },
  });
  await appendTicketEvent(tx, {
    ticketId,
    fromStatus: null,
    toStatus: null,
    eventType: 'QUOTE_WITHDRAWN',
    actorUserId,
    actorType,
    note: `Quote #${pending.quoteNo} withdrawn: ${reason}`,
    at,
  });
  return pending.quoteNo;
}
