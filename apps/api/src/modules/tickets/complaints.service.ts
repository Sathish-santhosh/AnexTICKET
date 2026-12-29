import { HttpStatus, Injectable } from '@nestjs/common';
import { Complaint, Prisma, TicketStatus } from '@prisma/client';
import {
  AcknowledgeComplaintInput,
  AdminComplaintDto,
  AdminComplaintListQuery,
  AdminComplaintSummary,
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_STATUS_LABELS,
  ComplaintCategory,
  ComplaintStatus,
  CustomerComplaintDto,
  Paginated,
  RaiseComplaintInput,
  ResolveComplaintInput,
  canRaiseComplaint,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RulesService } from '../rules/rules.service';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';

/** IST midnight `daysBack` days before today (local copy: importing the ops helper would make a module cycle). */
function istDayStart(now: Date, daysBack: number): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(new Date(`${ymd}T00:00:00+05:30`).getTime() - daysBack * 24 * 3600 * 1000);
}

const HOUR_MS = 3600 * 1000;

/** Ticket fields every complaint write needs (event + outbox routing). */
const ticketRouting = {
  id: true,
  ticketNo: true,
  status: true,
  priority: true,
  partnerId: true,
  closedAt: true,
  serviceCategory: { select: { code: true } },
  customer: { select: { userId: true } },
  engineer: { select: { userId: true } },
} satisfies Prisma.TicketSelect;

type TicketRouting = Prisma.TicketGetPayload<{ select: typeof ticketRouting }>;

const adminInclude = {
  ticket: {
    select: {
      id: true,
      ticketNo: true,
      status: true,
      customer: { select: { user: { select: { fullName: true } } } },
      partner: { select: { legalName: true, tradeName: true } },
      engineer: { select: { fullName: true } },
    },
  },
} satisfies Prisma.ComplaintInclude;

type AdminComplaintRow = Prisma.ComplaintGetPayload<{ include: typeof adminInclude }>;

const UNRESOLVED: ComplaintStatus[] = ['OPEN', 'ACKNOWLEDGED'];

export function toCustomerComplaintDto(c: Complaint): CustomerComplaintDto {
  const category = c.category as ComplaintCategory;
  const status = c.status as ComplaintStatus;
  return {
    id: c.id,
    category,
    categoryLabel: COMPLAINT_CATEGORY_LABELS[category] ?? c.category,
    description: c.description,
    status,
    statusLabel: COMPLAINT_STATUS_LABELS[status] ?? c.status,
    createdAt: c.createdAt.toISOString(),
    acknowledgedAt: c.acknowledgedAt?.toISOString() ?? null,
    ackNote: c.ackNote,
    resolvedAt: c.closedAt?.toISOString() ?? null,
    resolution: c.resolution,
    resolveDueAt: c.resolveDueAt.toISOString(),
  };
}

/**
 * Phase 4f: customer complaints (design pack 02 §693). Owner: AnexSECURE
 * support. Raising one flags the ticket `is_disputed`, which blocks the 72 h
 * auto-close until it is resolved. The partner only sees the flag; the text
 * stays with AnexSECURE. Ack / resolve breaches are stamped by the SLA sweep.
 */
@Injectable()
export class ComplaintsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly rules: RulesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  async raise(
    customerId: string,
    userId: string,
    ticketId: string,
    input: RaiseComplaintInput,
    meta: RequestMeta,
  ): Promise<void> {
    const t = await this.prisma.ticket.findFirst({ where: { id: ticketId, customerId }, select: ticketRouting });
    if (!t) throw new AppException('TICKET_NOT_FOUND', 'Request not found', HttpStatus.NOT_FOUND);
    const open = await this.prisma.complaint.count({ where: { ticketId, status: { in: UNRESOLVED } } });
    if (open > 0) throw this.alreadyOpen();
    const rules = await this.rules.complaints();
    if (!canRaiseComplaint(t.status, t.closedAt, false, new Date(), rules.afterCloseDays)) {
      throw new AppException(
        'COMPLAINT_NOT_ALLOWED',
        `A complaint can be raised once an engineer is assigned, and up to ${rules.afterCloseDays} days after the request is closed`,
        HttpStatus.CONFLICT,
      );
    }
    const now = new Date();
    const complaintId = newId();
    const label = COMPLAINT_CATEGORY_LABELS[input.category];
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.complaint.create({
          data: {
            id: complaintId,
            ticketId,
            raisedByUserId: userId,
            category: input.category,
            description: input.description,
            ackDueAt: new Date(now.getTime() + rules.ackHours * HOUR_MS),
            resolveDueAt: new Date(now.getTime() + rules.resolveDays * 24 * HOUR_MS),
          },
        });
        // A flag, not a status: the version is not bumped (the engineer's flow is not disturbed)
        await tx.ticket.update({ where: { id: ticketId }, data: { isDisputed: true, lastActionAt: now } });
        await appendTicketEvent(tx, {
          ticketId,
          fromStatus: null,
          toStatus: null,
          eventType: 'COMPLAINT_RAISED',
          actorUserId: userId,
          actorType: 'CUSTOMER',
          note: `Complaint received: ${label}`,
          at: now,
        });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, this.payload(t, now, 'COMPLAINT_RAISED'));
      });
    } catch (err) {
      // Partial unique index: one unresolved complaint per ticket (concurrent double submit)
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw this.alreadyOpen();
      throw err;
    }
    await this.audit.record({
      actorUserId: userId,
      action: 'COMPLAINT_RAISED',
      entity: 'complaint',
      entityId: complaintId,
      after: { ticketId, category: input.category },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  private alreadyOpen(): AppException {
    return new AppException(
      'COMPLAINT_ALREADY_OPEN',
      'You already have an open complaint on this request. AnexSECURE support will get back to you.',
      HttpStatus.CONFLICT,
    );
  }

  /** Complaints on a ticket for the customer, newest first. */
  async forCustomer(ticketId: string): Promise<CustomerComplaintDto[]> {
    const rows = await this.prisma.complaint.findMany({ where: { ticketId }, orderBy: { createdAt: 'desc' } });
    return rows.map(toCustomerComplaintDto);
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  private async toAdminDtos(rows: AdminComplaintRow[], now = new Date()): Promise<AdminComplaintDto[]> {
    const userIds = [
      ...new Set(rows.flatMap((c) => [c.raisedByUserId, c.ownerUserId]).filter((v): v is string => Boolean(v))),
    ];
    const users = userIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
      : [];
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    return rows.map((c) => {
      const status = c.status as ComplaintStatus;
      const overdue =
        (status === 'OPEN' && c.ackDueAt <= now) || (status !== 'RESOLVED' && c.resolveDueAt <= now);
      return {
        ...toCustomerComplaintDto(c),
        ticketId: c.ticket.id,
        ticketNo: c.ticket.ticketNo,
        ticketStatus: c.ticket.status,
        customerName: c.ticket.customer.user.fullName,
        partnerName: c.ticket.partner ? c.ticket.partner.tradeName || c.ticket.partner.legalName : null,
        engineerName: c.ticket.engineer?.fullName ?? null,
        raisedByName: name.get(c.raisedByUserId) ?? null,
        ownerName: c.ownerUserId ? (name.get(c.ownerUserId) ?? null) : null,
        ackDueAt: c.ackDueAt.toISOString(),
        ackBreachedAt: c.ackBreachedAt?.toISOString() ?? null,
        resolveBreachedAt: c.resolveBreachedAt?.toISOString() ?? null,
        overdue,
        canAcknowledge: status === 'OPEN',
        canResolve: status !== 'RESOLVED',
      };
    });
  }

  async forAdmin(ticketId: string): Promise<AdminComplaintDto[]> {
    const rows = await this.prisma.complaint.findMany({
      where: { ticketId },
      include: adminInclude,
      orderBy: { createdAt: 'desc' },
    });
    return this.toAdminDtos(rows);
  }

  /** Support queue: unresolved first by the nearest due time; resolved newest first. */
  async list(query: AdminComplaintListQuery): Promise<Paginated<AdminComplaintDto>> {
    const now = new Date();
    const statusWhere: Prisma.ComplaintWhereInput =
      query.status === 'UNRESOLVED'
        ? { status: { in: UNRESOLVED } }
        : query.status === 'ALL'
          ? {}
          : { status: query.status };
    const and: Prisma.ComplaintWhereInput[] = [statusWhere];
    if (query.overdue) {
      and.push({
        OR: [
          { status: 'OPEN', ackDueAt: { lte: now } },
          { status: { in: UNRESOLVED }, resolveDueAt: { lte: now } },
        ],
      });
    }
    if (query.category) and.push({ category: query.category });
    const q = query.q?.trim();
    if (q) {
      and.push({
        OR: [
          { description: { contains: q, mode: 'insensitive' } },
          { ticket: { ticketNo: { contains: q, mode: 'insensitive' } } },
          { ticket: { customer: { user: { fullName: { contains: q, mode: 'insensitive' } } } } },
          { ticket: { partner: { legalName: { contains: q, mode: 'insensitive' } } } },
          { ticket: { engineer: { fullName: { contains: q, mode: 'insensitive' } } } },
        ],
      });
    }
    const where: Prisma.ComplaintWhereInput = { AND: and };
    const orderBy: Prisma.ComplaintOrderByWithRelationInput[] =
      query.status === 'RESOLVED' || query.status === 'ALL'
        ? [{ createdAt: 'desc' }]
        : [{ resolveDueAt: 'asc' }, { createdAt: 'asc' }];
    const [total, rows] = await Promise.all([
      this.prisma.complaint.count({ where }),
      this.prisma.complaint.findMany({
        where,
        include: adminInclude,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: await this.toAdminDtos(rows, now), total, page: query.page, pageSize: query.pageSize };
  }

  /** Queue header numbers: counts by status, overdue, by category and average time to resolve. */
  async summary(days?: number): Promise<AdminComplaintSummary> {
    const now = new Date();
    const from = days ? istDayStart(now, days - 1) : null;
    const [[row], cats, periodRows, periodCats] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT
          COUNT(*) FILTER (WHERE status = 'OPEN')::int AS open,
          COUNT(*) FILTER (WHERE status = 'ACKNOWLEDGED')::int AS acknowledged,
          COUNT(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved,
          COUNT(*) FILTER (WHERE (status = 'OPEN' AND ack_due_at <= ${now})
                              OR (status IN ('OPEN', 'ACKNOWLEDGED') AND resolve_due_at <= ${now}))::int AS overdue,
          COUNT(*) FILTER (WHERE created_at > ${now}::timestamptz - interval '30 days')::int AS last30d,
          AVG(EXTRACT(EPOCH FROM (closed_at - created_at)) / 3600)
            FILTER (WHERE status = 'RESOLVED' AND closed_at IS NOT NULL AND closed_at > ${now}::timestamptz - interval '90 days')::float8 AS avg_resolve_hours
        FROM complaints`,
      this.prisma.$queryRaw<Array<{ category: string; count: number; unresolved: number }>>`
        SELECT category, COUNT(*)::int AS count,
               COUNT(*) FILTER (WHERE status IN ('OPEN', 'ACKNOWLEDGED'))::int AS unresolved
          FROM complaints GROUP BY category ORDER BY 2 DESC`,
      from
        ? this.prisma.$queryRaw<Array<Record<string, unknown>>>`
            SELECT
              COUNT(*) FILTER (WHERE created_at >= ${from})::int AS raised,
              COUNT(*) FILTER (WHERE status = 'RESOLVED' AND closed_at >= ${from})::int AS resolved,
              AVG(EXTRACT(EPOCH FROM (closed_at - created_at)) / 3600)
                FILTER (WHERE status = 'RESOLVED' AND closed_at >= ${from})::float8 AS avg_resolve_hours
            FROM complaints
            WHERE created_at >= ${from} OR closed_at >= ${from}`
        : Promise.resolve([] as Array<Record<string, unknown>>),
      from
        ? this.prisma.$queryRaw<Array<{ category: string; count: number }>>`
            SELECT category, COUNT(*)::int AS count FROM complaints
             WHERE created_at >= ${from} GROUP BY category ORDER BY 2 DESC`
        : Promise.resolve([] as Array<{ category: string; count: number }>),
    ]);
    const pr = periodRows[0];
    const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
    return {
      open: n(row?.open),
      acknowledged: n(row?.acknowledged),
      resolved: n(row?.resolved),
      overdue: n(row?.overdue),
      last30d: n(row?.last30d),
      avgResolveHours: row?.avg_resolve_hours === null || row?.avg_resolve_hours === undefined ? null : Math.round(Number(row.avg_resolve_hours) * 10) / 10,
      byCategory: cats.map((c) => ({
        category: c.category as ComplaintCategory,
        label: COMPLAINT_CATEGORY_LABELS[c.category as ComplaintCategory] ?? c.category,
        count: n(c.count),
        unresolved: n(c.unresolved),
      })),
      ...(days && pr
        ? {
            period: {
              days,
              raised: n(pr.raised),
              resolved: n(pr.resolved),
              avgResolveHours:
                pr.avg_resolve_hours === null || pr.avg_resolve_hours === undefined ? null : Math.round(Number(pr.avg_resolve_hours) * 10) / 10,
              byCategory: periodCats.map((c) => ({
                category: c.category as ComplaintCategory,
                label: COMPLAINT_CATEGORY_LABELS[c.category as ComplaintCategory] ?? c.category,
                count: n(c.count),
              })),
            },
          }
        : {}),
    };
  }

  private async loadForUpdate(complaintId: string) {
    const c = await this.prisma.complaint.findUnique({
      where: { id: complaintId },
      include: { ticket: { select: ticketRouting } },
    });
    if (!c) throw new AppException('COMPLAINT_NOT_FOUND', 'Complaint not found', HttpStatus.NOT_FOUND);
    return c;
  }

  private changedMeanwhile(): AppException {
    return new AppException('CONCURRENT_UPDATE', 'The complaint changed meanwhile. Please reload.', HttpStatus.CONFLICT);
  }

  async acknowledge(
    adminUserId: string,
    complaintId: string,
    input: AcknowledgeComplaintInput,
    meta: RequestMeta,
  ): Promise<AdminComplaintDto> {
    const c = await this.loadForUpdate(complaintId);
    if (c.status !== 'OPEN') {
      throw new AppException('INVALID_STATUS', 'Only a new complaint can be acknowledged', HttpStatus.CONFLICT);
    }
    const now = new Date();
    const note = input.note?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.complaint.updateMany({
        where: { id: c.id, status: 'OPEN' },
        data: { status: 'ACKNOWLEDGED', ownerUserId: adminUserId, acknowledgedAt: now, ackNote: note },
      });
      if (updated.count !== 1) throw this.changedMeanwhile();
      await tx.ticket.update({ where: { id: c.ticketId }, data: { lastActionAt: now } });
      await appendTicketEvent(tx, {
        ticketId: c.ticketId,
        fromStatus: null,
        toStatus: null,
        eventType: 'COMPLAINT_ACKNOWLEDGED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: note ?? 'AnexSECURE support is looking into your complaint',
        at: now,
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, this.payload(c.ticket, now, 'COMPLAINT_ACKNOWLEDGED'));
    });
    await this.audit.record({
      actorUserId: adminUserId,
      action: 'COMPLAINT_ACKNOWLEDGED',
      entity: 'complaint',
      entityId: c.id,
      before: { status: c.status },
      after: { status: 'ACKNOWLEDGED', late: now > c.ackDueAt },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return (await this.forAdmin(c.ticketId)).find((x) => x.id === c.id)!;
  }

  async resolve(
    adminUserId: string,
    complaintId: string,
    input: ResolveComplaintInput,
    meta: RequestMeta,
  ): Promise<AdminComplaintDto> {
    const c = await this.loadForUpdate(complaintId);
    if (c.status === 'RESOLVED') {
      throw new AppException('INVALID_STATUS', 'This complaint is already resolved', HttpStatus.CONFLICT);
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.complaint.updateMany({
        where: { id: c.id, status: { in: UNRESOLVED } },
        data: {
          status: 'RESOLVED',
          resolution: input.resolution,
          resolvedByUserId: adminUserId,
          closedAt: now,
          // Resolving a new complaint acknowledges it too
          ownerUserId: c.ownerUserId ?? adminUserId,
          acknowledgedAt: c.acknowledgedAt ?? now,
        },
      });
      if (updated.count !== 1) throw this.changedMeanwhile();
      // At most one unresolved complaint per ticket: the dispute ends here
      await tx.ticket.update({ where: { id: c.ticketId }, data: { isDisputed: false, lastActionAt: now } });
      await appendTicketEvent(tx, {
        ticketId: c.ticketId,
        fromStatus: null,
        toStatus: null,
        eventType: 'COMPLAINT_RESOLVED',
        actorUserId: adminUserId,
        actorType: 'ADMIN',
        note: 'Your complaint was resolved. See the resolution on this request.',
        at: now,
      });
      await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, this.payload(c.ticket, now, 'COMPLAINT_RESOLVED'));
    });
    await this.audit.record({
      actorUserId: adminUserId,
      action: 'COMPLAINT_RESOLVED',
      entity: 'complaint',
      entityId: c.id,
      before: { status: c.status },
      after: { status: 'RESOLVED', late: now > c.resolveDueAt },
      reason: input.resolution,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return (await this.forAdmin(c.ticketId)).find((x) => x.id === c.id)!;
  }

  private payload(t: TicketRouting, now: Date, eventType: string) {
    return {
      ticketId: t.id,
      ticketNo: t.ticketNo,
      customerUserId: t.customer.userId,
      partnerId: t.partnerId,
      engineerUserId: t.engineer?.userId ?? null,
      fromStatus: null,
      status: t.status as TicketStatus,
      priority: t.priority,
      productLine: t.serviceCategory.code,
      eventType,
      note: null,
      at: now.toISOString(),
    };
  }
}
