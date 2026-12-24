import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { PriorityLevel, Prisma, TicketStatus } from '@prisma/client';
import {
  SLA_STAGE_LABELS,
  SlaStage,
  TicketSlaDto,
  slaStageForStatus,
} from '@anexticket/shared';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RulesService } from '../rules/rules.service';
import {
  BusinessHours,
  DEFAULT_BUSINESS_HOURS,
  SlaCalendar,
  addSlaMinutes,
  slaMinutesBetween,
} from './sla-calendar';
import { TICKET_OUTBOX_TYPES, appendTicketEvent, writeTicketOutbox } from './ticket-events';

/** The ticket columns the SLA view reads. */
export interface SlaFields {
  status: TicketStatus;
  reachedAt: Date | null;
  heldAt: Date | null;
  slaAssignDueAt: Date | null;
  slaReachDueAt: Date | null;
  slaCompleteDueAt: Date | null;
  slaAssignBreachedAt: Date | null;
  slaReachBreachedAt: Date | null;
  slaCompleteBreachedAt: Date | null;
}

const MINUTE = 60_000;

function dueFor(t: SlaFields, stage: SlaStage | null): Date | null {
  if (stage === 'ASSIGN') return t.slaAssignDueAt;
  if (stage === 'REACH') return t.slaReachDueAt;
  if (stage === 'COMPLETE') return t.slaCompleteDueAt;
  return null;
}

/** Internal SLA view of a ticket at `now`. Tickets created before Phase 4d have no clocks. */
export function toSlaDto(t: SlaFields, now: Date = new Date()): TicketSlaDto {
  const stage = slaStageForStatus(t.status, t.reachedAt !== null);
  const due = dueFor(t, stage);
  const paused = t.status === 'ON_HOLD';
  // While on hold the clock stands still at the time left when the hold began
  const ref = paused && t.heldAt ? t.heldAt : now;
  const minutesLeft = due ? Math.floor((due.getTime() - ref.getTime()) / MINUTE) : null;
  const breached = minutesLeft !== null && minutesLeft < 0;
  const breachedStages: SlaStage[] = [];
  if (t.slaAssignBreachedAt || (breached && stage === 'ASSIGN')) breachedStages.push('ASSIGN');
  if (t.slaReachBreachedAt || (breached && stage === 'REACH')) breachedStages.push('REACH');
  if (t.slaCompleteBreachedAt || (breached && stage === 'COMPLETE')) breachedStages.push('COMPLETE');
  return {
    stage: due ? stage : null,
    stageLabel: due && stage ? SLA_STAGE_LABELS[stage] : null,
    dueAt: due?.toISOString() ?? null,
    minutesLeft,
    breached,
    breachedStages,
    paused,
  };
}

const ASSIGN_STATUSES: TicketStatus[] = ['CREATED', 'ADMIN_TRIAGE', 'ALLOCATED', 'REOPENED'];
const TRAVEL_STATUSES: TicketStatus[] = ['ENGINEER_ASSIGNED', 'ON_THE_WAY'];
const ON_SITE_STATUSES: TicketStatus[] = ['REACHED', 'IN_PROGRESS'];
/** Open statuses an SLA reminder / escalation still applies to (ON_HOLD is paused). */
const SLA_OPEN_STATUSES: TicketStatus[] = [...ASSIGN_STATUSES, ...TRAVEL_STATUSES, ...ON_SITE_STATUSES];

/** Any SLA step (assign, reach, complete) was stamped as missed. */
export const SLA_MISSED_WHERE: Prisma.TicketWhereInput = {
  OR: [
    { slaAssignBreachedAt: { not: null } },
    { slaReachBreachedAt: { not: null } },
    { slaCompleteBreachedAt: { not: null } },
  ],
};

/** Admin queue filter: the running SLA clock is past due at `now`. */
export function slaBreachedWhere(now: Date): Prisma.TicketWhereInput {
  return {
    OR: [
      { status: { in: ASSIGN_STATUSES }, slaAssignDueAt: { lt: now } },
      { status: { in: TRAVEL_STATUSES }, reachedAt: null, slaReachDueAt: { lt: now } },
      { status: { in: TRAVEL_STATUSES }, reachedAt: { not: null }, slaCompleteDueAt: { lt: now } },
      { status: { in: ON_SITE_STATUSES }, slaCompleteDueAt: { lt: now } },
    ],
  };
}

export interface SlaDueTimes {
  slaAssignDueAt?: Date;
  slaReachDueAt?: Date;
  slaCompleteDueAt?: Date;
  slaRemindAt?: Date;
  slaEscalateAt?: Date;
}

interface SlaContext {
  calendar: SlaCalendar;
  hours: BusinessHours;
  holidays: Set<string>;
}

/**
 * Phase 4d SLA clocks. Due times come from `sla_policies` (per priority) and are
 * measured from the moment the request was raised. Reminder and escalation fire
 * when the request is still open that long after it was raised.
 */
@Injectable()
export class SlaService {
  constructor(private readonly prisma: PrismaService) {}

  private async context(calendar: SlaCalendar, from: Date): Promise<SlaContext> {
    if (calendar === 'ALWAYS_24X7') return { calendar, hours: DEFAULT_BUSINESS_HOURS, holidays: new Set() };
    const [setting, holidays] = await Promise.all([
      this.prisma.appSetting.findUnique({ where: { key: 'business_hours' } }),
      this.prisma.holidayCalendar.findMany({
        // National holidays (state-specific calendars come with partner regions)
        where: { stateCode: null, date: { gte: new Date(from.getTime() - 86_400_000), lte: new Date(from.getTime() + 120 * 86_400_000) } },
        select: { date: true },
      }),
    ]);
    const v = (setting?.value ?? {}) as Partial<BusinessHours>;
    const hours: BusinessHours = {
      startHour: Number.isInteger(v.startHour) ? v.startHour! : DEFAULT_BUSINESS_HOURS.startHour,
      endHour: Number.isInteger(v.endHour) ? v.endHour! : DEFAULT_BUSINESS_HOURS.endHour,
      workingDays: Array.isArray(v.workingDays) && v.workingDays.length > 0 ? v.workingDays : DEFAULT_BUSINESS_HOURS.workingDays,
    };
    if (!(hours.startHour >= 0 && hours.endHour <= 24 && hours.startHour < hours.endHour)) {
      Object.assign(hours, DEFAULT_BUSINESS_HOURS);
    }
    return { calendar, hours, holidays: new Set(holidays.map((h) => h.date.toISOString().slice(0, 10))) };
  }

  /** Due times for a new request. Empty when no active policy exists for the priority. */
  async dueTimes(priority: PriorityLevel, start: Date): Promise<SlaDueTimes> {
    const policy = await this.prisma.slaPolicy.findFirst({ where: { priority, isActive: true } });
    if (!policy) return {};
    const ctx = await this.context(policy.calendar, start);
    const add = (m: number) => addSlaMinutes(start, m, ctx.calendar, ctx.hours, ctx.holidays);
    return {
      slaAssignDueAt: add(policy.assignWithinMinutes),
      slaReachDueAt: add(policy.reachWithinMinutes),
      slaCompleteDueAt: add(policy.completeWithinMinutes),
      slaRemindAt: add(policy.reminderAfterMinutes),
      slaEscalateAt: add(policy.escalateAfterMinutes),
    };
  }

  /**
   * Resuming from ON_HOLD gives back the paused time: the completion and
   * escalation times move by the SLA minutes the hold lasted.
   */
  async resumeShift(
    t: { priority: PriorityLevel; heldAt: Date | null; slaCompleteDueAt: Date | null; slaEscalateAt: Date | null; slaEscalatedAt: Date | null },
    now: Date,
  ): Promise<Prisma.TicketUpdateManyMutationInput> {
    if (!t.heldAt || !t.slaCompleteDueAt) return {};
    const policy = await this.prisma.slaPolicy.findFirst({ where: { priority: t.priority } });
    const ctx = await this.context(policy?.calendar ?? 'ALWAYS_24X7', t.heldAt);
    const paused = slaMinutesBetween(t.heldAt, now, ctx.calendar, ctx.hours, ctx.holidays);
    if (paused <= 0) return {};
    const shift = (d: Date) => addSlaMinutes(d, paused, ctx.calendar, ctx.hours, ctx.holidays);
    return {
      slaCompleteDueAt: shift(t.slaCompleteDueAt),
      ...(t.slaEscalateAt && !t.slaEscalatedAt ? { slaEscalateAt: shift(t.slaEscalateAt) } : {}),
    };
  }
}

// -----------------------------------------------------------------------------
// Sweeper
// -----------------------------------------------------------------------------

const SWEEP_BATCH = 100;

interface ClaimedTicket {
  id: string;
  ticket_no: string;
  status: TicketStatus;
  priority: string;
  partner_id: string | null;
  customer_user_id: string;
  engineer_user_id: string | null;
  product_line: string;
}

export interface SweepResult {
  breached: number;
  reminded: number;
  escalated: number;
  autoClosed: number;
  /** Phase 4f: complaints that just went past their acknowledge / resolve due time. */
  complaintsOverdue: number;
}

/**
 * Background SLA + auto-close sweep. Each step claims rows with one UPDATE …
 * RETURNING over a FOR UPDATE SKIP LOCKED sub-select, so several API instances
 * never act on the same ticket twice; the timeline row and outbox event are
 * written in the same transaction.
 */
@Injectable()
export class SlaSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SlaSweeper.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RulesService,
  ) {}

  onApplicationBootstrap(): void {
    const ms = loadEnv().SLA_SWEEP_MS;
    if (ms <= 0) return;
    this.timer = setInterval(() => void this.sweepOnce(), ms);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over every SLA rule. Overlapping calls are skipped. */
  async sweepOnce(now: Date = new Date()): Promise<SweepResult> {
    const result: SweepResult = { breached: 0, reminded: 0, escalated: 0, autoClosed: 0, complaintsOverdue: 0 };
    if (this.running) return result;
    this.running = true;
    try {
      result.breached += await this.claim(now, 'sla_assign_breached_at', Prisma.sql`t.status::text = ANY(${ASSIGN_STATUSES}) AND t.sla_assign_due_at <= ${now}`, 'SLA_BREACHED', 'Assign SLA missed');
      result.breached += await this.claim(now, 'sla_reach_breached_at', Prisma.sql`t.status::text = ANY(${TRAVEL_STATUSES}) AND t.reached_at IS NULL AND t.sla_reach_due_at <= ${now}`, 'SLA_BREACHED', 'Reach SLA missed');
      result.breached += await this.claim(now, 'sla_complete_breached_at', Prisma.sql`(t.status::text = ANY(${ON_SITE_STATUSES}) OR (t.status::text = ANY(${TRAVEL_STATUSES}) AND t.reached_at IS NOT NULL)) AND t.sla_complete_due_at <= ${now}`, 'SLA_BREACHED', 'Completion SLA missed');
      result.reminded = await this.claim(now, 'sla_reminded_at', Prisma.sql`t.status::text = ANY(${SLA_OPEN_STATUSES}) AND t.sla_remind_at <= ${now}`, 'SLA_REMINDER', 'SLA reminder: still open');
      result.escalated = await this.claim(now, 'sla_escalated_at', Prisma.sql`t.status::text = ANY(${SLA_OPEN_STATUSES}) AND t.sla_escalate_at <= ${now}`, 'SLA_ESCALATED', 'Escalated to AnexSECURE operations');
      result.autoClosed = await this.autoClose(now);
      result.complaintsOverdue += await this.complaintOverdue(now, 'ack_breached_at', Prisma.sql`c.status = 'OPEN' AND c.ack_due_at <= ${now}`, 'COMPLAINT_ACK_OVERDUE', 'Complaint not acknowledged in time');
      result.complaintsOverdue += await this.complaintOverdue(now, 'resolve_breached_at', Prisma.sql`c.status <> 'RESOLVED' AND c.resolve_due_at <= ${now}`, 'COMPLAINT_RESOLVE_OVERDUE', 'Complaint not resolved in time');
    } catch (err) {
      this.logger.error(`SLA sweep failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return result;
  }

  /** Marks `column` = now on matching tickets where it is still NULL; one internal event each. */
  private async claim(now: Date, column: string, cond: Prisma.Sql, eventType: string, note: string): Promise<number> {
    const col = Prisma.raw(`"${column}"`);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedTicket[]>`
        WITH c AS (
          SELECT t.id FROM tickets t
           WHERE t.${col} IS NULL AND ${cond}
           ORDER BY t.created_at
           LIMIT ${SWEEP_BATCH}
           FOR UPDATE SKIP LOCKED)
        UPDATE tickets t SET ${col} = ${now}
          FROM c, customer_profiles cu, service_categories sc
         WHERE t.id = c.id AND cu.id = t.customer_id AND sc.id = t.service_category_id
        RETURNING t.id, t.ticket_no, t.status, t.priority::text AS priority, t.partner_id,
                  cu.user_id AS customer_user_id,
                  (SELECT e.user_id FROM engineers e WHERE e.id = t.engineer_id) AS engineer_user_id,
                  sc.code AS product_line`;
      for (const r of rows) {
        await appendTicketEvent(tx, {
          ticketId: r.id,
          fromStatus: null,
          toStatus: null,
          eventType,
          actorUserId: null,
          actorType: 'SYSTEM',
          note,
          visibleToCustomer: false,
          at: now,
        });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, {
          ...this.payload(r, r.status, now, eventType, null),
          internal: true,
        });
      }
      return rows.length;
    });
  }

  /**
   * Phase 4f: stamps `column` on complaints past a due time (once each) and adds
   * an internal escalation event on the ticket for AnexSECURE operations.
   */
  private async complaintOverdue(now: Date, column: string, cond: Prisma.Sql, eventType: string, note: string): Promise<number> {
    const col = Prisma.raw(`"${column}"`);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedTicket[]>`
        WITH due AS (
          SELECT c.id FROM complaints c
           WHERE c.${col} IS NULL AND ${cond}
           ORDER BY c.created_at
           LIMIT ${SWEEP_BATCH}
           FOR UPDATE SKIP LOCKED),
        u AS (
          UPDATE complaints c SET ${col} = ${now}, updated_at = ${now}
            FROM due
           WHERE c.id = due.id
          RETURNING c.ticket_id)
        SELECT t.id, t.ticket_no, t.status, t.priority::text AS priority, t.partner_id,
               cu.user_id AS customer_user_id,
               (SELECT e.user_id FROM engineers e WHERE e.id = t.engineer_id) AS engineer_user_id,
               sc.code AS product_line
          FROM u
          JOIN tickets t ON t.id = u.ticket_id
          JOIN customer_profiles cu ON cu.id = t.customer_id
          JOIN service_categories sc ON sc.id = t.service_category_id`;
      for (const r of rows) {
        await appendTicketEvent(tx, {
          ticketId: r.id,
          fromStatus: null,
          toStatus: null,
          eventType,
          actorUserId: null,
          actorType: 'SYSTEM',
          note,
          visibleToCustomer: false,
          at: now,
        });
        await writeTicketOutbox(tx, TICKET_OUTBOX_TYPES.updated, {
          ...this.payload(r, r.status, now, eventType, null),
          internal: true,
        });
      }
      return rows.length;
    });
  }

  /** COMPLETED requests nobody rated close themselves after the closure window (never while disputed). */
  private async autoClose(now: Date): Promise<number> {
    const hours = await this.rules.closureWindowHours();
    const cutoff = new Date(now.getTime() - hours * 3600 * 1000);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedTicket[]>`
        WITH c AS (
          SELECT t.id FROM tickets t
           WHERE t.status = 'COMPLETED' AND t.completed_at <= ${cutoff} AND NOT t.is_disputed
           ORDER BY t.completed_at
           LIMIT ${SWEEP_BATCH}
           FOR UPDATE SKIP LOCKED)
        UPDATE tickets t
           SET status = 'CLOSED', close_reason = 'AUTO_72H', closed_at = ${now},
               last_action_at = ${now}, version = t.version + 1, updated_at = ${now}
          FROM c, customer_profiles cu, service_categories sc
         WHERE t.id = c.id AND cu.id = t.customer_id AND sc.id = t.service_category_id
        RETURNING t.id, t.ticket_no, t.status, t.priority::text AS priority, t.partner_id,
                  cu.user_id AS customer_user_id,
                  (SELECT e.user_id FROM engineers e WHERE e.id = t.engineer_id) AS engineer_user_id,
                  sc.code AS product_line`;
      const note = `Closed automatically ${hours} hours after completion`;
      for (const r of rows) {
        await appendTicketEvent(tx, {
          ticketId: r.id,
          fromStatus: TicketStatus.COMPLETED,
          toStatus: TicketStatus.CLOSED,
          eventType: 'AUTO_CLOSED',
          actorUserId: null,
          actorType: 'SYSTEM',
          note,
          at: now,
        });
        await writeTicketOutbox(
          tx,
          TICKET_OUTBOX_TYPES.statusChanged,
          this.payload(r, TicketStatus.CLOSED, now, 'AUTO_CLOSED', note, TicketStatus.COMPLETED),
        );
      }
      return rows.length;
    });
  }

  private payload(r: ClaimedTicket, status: TicketStatus, now: Date, eventType: string, note: string | null, from: TicketStatus | null = null) {
    return {
      ticketId: r.id,
      ticketNo: r.ticket_no,
      customerUserId: r.customer_user_id,
      partnerId: r.partner_id,
      engineerUserId: r.engineer_user_id,
      fromStatus: from,
      status,
      priority: r.priority,
      productLine: r.product_line,
      eventType,
      note,
      at: now.toISOString(),
    };
  }
}

/**
 * Records a missed milestone at the moment it is met late, so the breach shows
 * even when the sweep has not run since the due time passed.
 */
export function stampIfLate(
  stage: SlaStage,
  t: Pick<SlaFields, 'slaAssignDueAt' | 'slaReachDueAt' | 'slaCompleteDueAt' | 'slaAssignBreachedAt' | 'slaReachBreachedAt' | 'slaCompleteBreachedAt'>,
  now: Date,
): Prisma.TicketUpdateManyMutationInput {
  if (stage === 'ASSIGN') return t.slaAssignDueAt && !t.slaAssignBreachedAt && now > t.slaAssignDueAt ? { slaAssignBreachedAt: now } : {};
  if (stage === 'REACH') return t.slaReachDueAt && !t.slaReachBreachedAt && now > t.slaReachDueAt ? { slaReachBreachedAt: now } : {};
  return t.slaCompleteDueAt && !t.slaCompleteBreachedAt && now > t.slaCompleteDueAt ? { slaCompleteBreachedAt: now } : {};
}
