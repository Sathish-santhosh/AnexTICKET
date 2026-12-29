import { Injectable } from '@nestjs/common';
import { TicketStatus } from '@prisma/client';
import {
  ControlCentreDto,
  NEEDS_ACTION_LABELS,
  NEEDS_ACTION_REASONS,
  NeedsActionItem,
  NeedsActionReason,
  OPEN_TICKET_STATUSES,
  OpsRules,
  PRIORITIES,
  Priority,
  UpcomingDeadlineItem,
} from '@anexticket/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RulesService } from '../rules/rules.service';
import { toSlaDto } from '../tickets/sla.service';
import { todayInIndia } from '../tickets/tickets.service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const NEEDS_ACTION_LIMIT = 200;

const WAITING: TicketStatus[] = ['CREATED', 'ADMIN_TRIAGE', 'REOPENED'];
const IN_FIELD: TicketStatus[] = ['ALLOCATED', 'ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS'];

export const opsTicketSelect = {
  id: true,
  ticketNo: true,
  priority: true,
  status: true,
  pincode: true,
  latitude: true,
  longitude: true,
  createdAt: true,
  heldAt: true,
  reachedAt: true,
  completionOtpSentAt: true,
  isDisputed: true,
  slaAssignDueAt: true,
  slaReachDueAt: true,
  slaCompleteDueAt: true,
  slaAssignBreachedAt: true,
  slaReachBreachedAt: true,
  slaCompleteBreachedAt: true,
  site: { select: { city: true, state: true } },
  issueType: { select: { name: true } },
  partner: { select: { legalName: true, tradeName: true } },
} as const;

/** Start of today in India (IST), as an instant. */
export function startOfIndiaDay(now = new Date(), offsetDays = 0): Date {
  const d = new Date(`${todayInIndia(now)}T00:00:00+05:30`);
  return new Date(d.getTime() + offsetDays * 24 * HOUR);
}

interface ComplaintFlag {
  overdueAt: Date | null;
  openSince: Date | null;
}

/**
 * Phase 5 request control centre: live counters plus the "needs action now"
 * list, ordered by the most urgent reason, then priority, then how long it has waited.
 */
@Injectable()
export class ControlCentreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RulesService,
  ) {}

  async get(now = new Date()): Promise<ControlCentreDto> {
    const rules = await this.rules.ops();
    const todayStart = startOfIndiaDay(now);
    const [open, complaints, disputed, createdToday, completedToday] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { status: { in: [...OPEN_TICKET_STATUSES] } },
        select: opsTicketSelect,
      }),
      this.prisma.complaint.findMany({
        where: { status: { not: 'RESOLVED' } },
        select: { ticketId: true, status: true, createdAt: true, ackDueAt: true, resolveDueAt: true },
      }),
      this.prisma.ticket.count({ where: { isDisputed: true } }),
      this.prisma.ticket.count({ where: { createdAt: { gte: todayStart } } }),
      this.prisma.ticket.count({ where: { completedAt: { gte: todayStart } } }),
    ]);

    // Complaint state per ticket (a closed request can still carry an open complaint)
    const flags = new Map<string, ComplaintFlag>();
    let complaintsOverdue = 0;
    for (const c of complaints) {
      const due = c.status === 'OPEN' && c.ackDueAt <= now ? c.ackDueAt : c.resolveDueAt <= now ? c.resolveDueAt : null;
      if (due) complaintsOverdue++;
      const f = flags.get(c.ticketId) ?? { overdueAt: null, openSince: null };
      if (due && (!f.overdueAt || due < f.overdueAt)) f.overdueAt = due;
      if (c.status === 'OPEN' && (!f.openSince || c.createdAt < f.openSince)) f.openSince = c.createdAt;
      flags.set(c.ticketId, f);
    }
    const openIds = new Set(open.map((t) => t.id));
    const extraIds = [...flags.keys()].filter((id) => !openIds.has(id));
    const extra = extraIds.length
      ? await this.prisma.ticket.findMany({ where: { id: { in: extraIds } }, select: opsTicketSelect })
      : [];

    const counters = {
      open: open.length,
      waitingAllocation: 0,
      inField: 0,
      onHold: 0,
      awaitingOtp: 0,
      slaBreached: 0,
      slaDueSoon: 0,
      disputed,
      complaintsOverdue,
      createdToday,
      completedToday,
      withPartner: 0,
      onTheWay: 0,
      onSite: 0,
    };
    const items: NeedsActionItem[] = [];
    const upcoming: UpcomingDeadlineItem[] = [];
    for (const t of [...open, ...extra]) {
      const isOpen = openIds.has(t.id);
      if (isOpen) {
        if (WAITING.includes(t.status)) counters.waitingAllocation++;
        else if (IN_FIELD.includes(t.status)) {
          counters.inField++;
          if (t.status === 'ALLOCATED') counters.withPartner++;
          else if (t.status === 'ENGINEER_ASSIGNED' || t.status === 'ON_THE_WAY') counters.onTheWay++;
          else counters.onSite++;
        }
        else if (t.status === 'ON_HOLD') counters.onHold++;
        else if (t.status === 'PENDING_CONFIRMATION') counters.awaitingOtp++;
      }
      const sla = isOpen ? toSlaDto(t, now) : null;
      const clock = sla && !sla.paused && sla.dueAt ? { dueAt: sla.dueAt, stageLabel: sla.stageLabel } : null;
      if (clock && sla && !sla.breached && sla.minutesLeft !== null && sla.minutesLeft > 0 && sla.minutesLeft <= 24 * 60) {
        upcoming.push({
          ticketId: t.id,
          ticketNo: t.ticketNo,
          issueName: t.issueType.name,
          priority: t.priority as Priority,
          status: t.status,
          city: t.site.city,
          pincode: t.pincode,
          partnerName: t.partner ? (t.partner.tradeName ?? t.partner.legalName) : null,
          stageLabel: clock.stageLabel,
          dueAt: clock.dueAt,
          minutesLeft: sla.minutesLeft,
        });
      }
      const found = isOpen ? reasonsFor(t, rules, now) : new Map<NeedsActionReason, Date>();
      const f = flags.get(t.id);
      if (f?.overdueAt) found.set('COMPLAINT_OVERDUE', f.overdueAt);
      else if (f?.openSince) found.set('COMPLAINT_OPEN', f.openSince);
      if (found.has('SLA_BREACHED')) counters.slaBreached++;
      if (found.has('SLA_DUE_SOON')) counters.slaDueSoon++;
      if (found.size === 0) continue;
      const reasons = NEEDS_ACTION_REASONS.filter((r) => found.has(r));
      const reason = reasons[0];
      items.push({
        ticketId: t.id,
        ticketNo: t.ticketNo,
        issueName: t.issueType.name,
        priority: t.priority as Priority,
        status: t.status,
        city: t.site.city,
        pincode: t.pincode,
        partnerName: t.partner ? (t.partner.tradeName ?? t.partner.legalName) : null,
        reasons,
        reason,
        reasonLabel: NEEDS_ACTION_LABELS[reason],
        since: (found.get(reason) as Date).toISOString(),
        dueAt: clock?.dueAt ?? null,
        stageLabel: clock?.stageLabel ?? null,
      });
    }
    items.sort(
      (a, b) =>
        NEEDS_ACTION_REASONS.indexOf(a.reason) - NEEDS_ACTION_REASONS.indexOf(b.reason) ||
        PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
        a.since.localeCompare(b.since),
    );
    return {
      counters,
      needsAction: items.slice(0, NEEDS_ACTION_LIMIT),
      upcoming: upcoming.sort((a, b) => a.minutesLeft - b.minutesLeft).slice(0, 6),
      rules,
      generatedAt: now.toISOString(),
    };
  }
}

type OpsTicket = {
  status: TicketStatus;
  createdAt: Date;
  heldAt: Date | null;
  completionOtpSentAt: Date | null;
} & Parameters<typeof toSlaDto>[0];

/** Reasons from the ticket itself (complaints are added by the caller), with when each became urgent. */
export function reasonsFor(t: OpsTicket, rules: OpsRules, now: Date): Map<NeedsActionReason, Date> {
  const found = new Map<NeedsActionReason, Date>();
  const sla = toSlaDto(t, now);
  if (!sla.paused && sla.dueAt && sla.minutesLeft !== null) {
    if (sla.breached) found.set('SLA_BREACHED', new Date(sla.dueAt));
    else if (sla.minutesLeft <= rules.dueSoonMinutes) found.set('SLA_DUE_SOON', new Date(sla.dueAt));
  }
  if (WAITING.includes(t.status)) {
    const at = new Date(t.createdAt.getTime() + rules.newWaitingMinutes * MINUTE);
    if (at <= now) found.set('WAITING_ALLOCATION', at);
  }
  if (t.status === 'ON_HOLD' && t.heldAt) {
    const at = new Date(t.heldAt.getTime() + rules.holdLongHours * HOUR);
    if (at <= now) found.set('ON_HOLD_LONG', at);
  }
  if (t.status === 'PENDING_CONFIRMATION' && t.completionOtpSentAt) {
    const at = new Date(t.completionOtpSentAt.getTime() + rules.otpPendingHours * HOUR);
    if (at <= now) found.set('OTP_PENDING_LONG', at);
  }
  return found;
}
