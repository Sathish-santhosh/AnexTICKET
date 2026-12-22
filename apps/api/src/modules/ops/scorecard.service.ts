import { HttpStatus, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { PartnerScorecard, Prisma } from '@prisma/client';
import {
  PartnerScorecardDto,
  PartnerTier,
  SCORE_BAND_LABELS,
  ScoreBand,
  ScorecardListDto,
  ScorecardListQuery,
  ScorecardMetrics,
  ScorecardRules,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { newId } from '../../common/utils/uuid';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';
import { RulesService } from '../rules/rules.service';
import { todayInIndia } from '../tickets/tickets.service';

const DAY = 24 * 3600 * 1000;
const MOVE_ACTIONS = ['TICKET_RETURNED_BY_PARTNER', 'TICKET_REALLOCATED'];

interface RawMetrics {
  partner_id: string;
  completed: number;
  reached: number;
  on_time: number;
  rating_avg: number | null;
  rated: number;
  no_hold: number;
  complaints: number;
  moves: number;
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Metrics -> 0..100 score. A metric with no data drops out and its weight is shared by the rest. */
export function scoreFor(m: ScorecardMetrics, rules: ScorecardRules): { score: number | null; band: ScoreBand } {
  if (m.completed < rules.minCompleted) return { score: null, band: 'NEW' };
  const parts: Array<[number, number | null]> = [
    [rules.weights.onTime, m.onTimePct === null ? null : m.onTimePct / 100],
    [rules.weights.rating, m.ratingAvg === null ? null : (m.ratingAvg - 1) / 4],
    [rules.weights.firstVisitFix, m.firstVisitFixPct === null ? null : m.firstVisitFixPct / 100],
    [rules.weights.complaints, m.complaintRatePct === null ? null : 1 - Math.min(1, m.complaintRatePct / 100)],
    [rules.weights.moves, m.movesRatePct === null ? null : 1 - Math.min(1, m.movesRatePct / 100)],
  ];
  let total = 0;
  let weight = 0;
  for (const [w, v] of parts) {
    if (v === null || w === 0) continue;
    total += w * Math.max(0, Math.min(1, v));
    weight += w;
  }
  const score = weight === 0 ? 0 : Math.round((total / weight) * 100);
  const band: ScoreBand =
    score >= rules.bands.top ? 'TOP' : score >= rules.bands.good ? 'GOOD' : score >= rules.bands.watch ? 'WATCH' : 'ACTION';
  return { score, band };
}

type ScorecardRow = PartnerScorecard & {
  partner: { legalName: string; tradeName: string | null; tier: string; city: string | null };
};

function toDto(r: ScorecardRow): PartnerScorecardDto {
  const band = r.band as ScoreBand;
  return {
    partnerId: r.partnerId,
    partnerName: r.partner.tradeName ?? r.partner.legalName,
    tier: r.partner.tier as PartnerTier,
    city: r.partner.city,
    score: r.score,
    band,
    bandLabel: SCORE_BAND_LABELS[band],
    periodDays: r.periodDays,
    asOf: r.asOf.toISOString().slice(0, 10),
    computedAt: r.computedAt.toISOString(),
    completed: r.completed,
    onTimePct: r.onTimePct,
    ratingAvg: r.ratingAvg,
    ratedCount: r.ratedCount,
    firstVisitFixPct: r.firstVisitFixPct,
    complaintRatePct: r.complaintRatePct,
    complaints: r.complaints,
    moves: r.moves,
    movesRatePct: r.movesRatePct,
  };
}

const partnerSelect = { select: { legalName: true, tradeName: true, tier: true, city: true } } as const;

/**
 * Phase 5 partner scorecards (HLD §8.3, adapted to admin-first allocation):
 * one snapshot per approved partner per IST day over the last `periodDays`.
 */
@Injectable()
export class ScorecardService {
  private readonly logger = new Logger(ScorecardService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RulesService,
  ) {}

  /** Compute and store today's snapshot for every approved partner. Returns the number of partners scored. */
  async computeAll(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const rules = await this.rules.scorecard();
      const asOf = new Date(`${todayInIndia(now)}T00:00:00.000Z`);
      const since = new Date(now.getTime() - rules.periodDays * DAY);
      const rows = await this.prisma.$queryRaw<RawMetrics[]>`
        SELECT p.id AS partner_id,
          (SELECT COUNT(*) FROM tickets t WHERE t.partner_id = p.id AND t.completed_at >= ${since})::int AS completed,
          (SELECT COUNT(*) FROM tickets t WHERE t.partner_id = p.id AND t.reached_at >= ${since})::int AS reached,
          (SELECT COUNT(*) FROM tickets t WHERE t.partner_id = p.id AND t.reached_at >= ${since}
              AND t.sla_reach_breached_at IS NULL
              AND (t.sla_reach_due_at IS NULL OR t.reached_at <= t.sla_reach_due_at))::int AS on_time,
          (SELECT AVG(t.rating_stars) FROM tickets t WHERE t.partner_id = p.id AND t.rated_at >= ${since})::float8 AS rating_avg,
          (SELECT COUNT(*) FROM tickets t WHERE t.partner_id = p.id AND t.rated_at >= ${since})::int AS rated,
          (SELECT COUNT(*) FROM tickets t WHERE t.partner_id = p.id AND t.completed_at >= ${since}
              AND NOT EXISTS (SELECT 1 FROM ticket_events e WHERE e.ticket_id = t.id AND e.to_status = 'ON_HOLD'))::int AS no_hold,
          (SELECT COUNT(*) FROM complaints c JOIN tickets t ON t.id = c.ticket_id
            WHERE t.partner_id = p.id AND c.created_at >= ${since})::int AS complaints,
          (SELECT COUNT(*) FROM audit_logs a
            WHERE a.entity = 'ticket' AND a.action = ANY(${MOVE_ACTIONS}) AND a.created_at >= ${since}
              AND a.before ->> 'partnerId' = p.id::text)::int AS moves
        FROM partners p
        WHERE p.approval_status = 'APPROVED'`;

      for (const r of rows) {
        const completed = Number(r.completed);
        const moves = Number(r.moves);
        const metrics: ScorecardMetrics = {
          completed,
          onTimePct: pct(Number(r.on_time), Number(r.reached)),
          ratingAvg: r.rating_avg === null ? null : Math.round(Number(r.rating_avg) * 100) / 100,
          ratedCount: Number(r.rated),
          firstVisitFixPct: pct(Number(r.no_hold), completed),
          complaints: Number(r.complaints),
          complaintRatePct: pct(Number(r.complaints), completed),
          moves,
          movesRatePct: pct(moves, completed + moves),
        };
        const { score, band } = scoreFor(metrics, rules);
        const data = { ...metrics, periodDays: rules.periodDays, score, band, computedAt: now };
        await this.prisma.partnerScorecard.upsert({
          where: { partnerId_asOf: { partnerId: r.partner_id, asOf } },
          create: { id: newId(), partnerId: r.partner_id, asOf, ...data },
          update: data,
        });
      }
      return rows.length;
    } finally {
      this.running = false;
    }
  }

  /** True when today's snapshot is missing (the scheduler then computes it). */
  async dueToday(now = new Date()): Promise<boolean> {
    const asOf = new Date(`${todayInIndia(now)}T00:00:00.000Z`);
    const [approved, done] = await Promise.all([
      this.prisma.partner.count({ where: { approvalStatus: 'APPROVED' } }),
      this.prisma.partnerScorecard.count({ where: { asOf } }),
    ]);
    return approved > 0 && done === 0;
  }

  private async latestAsOf(): Promise<Date | null> {
    const r = await this.prisma.partnerScorecard.aggregate({ _max: { asOf: true } });
    return r._max.asOf;
  }

  async list(query: ScorecardListQuery): Promise<ScorecardListDto> {
    const [asOf, rules] = await Promise.all([this.latestAsOf(), this.rules.scorecard()]);
    if (!asOf) return { items: [], asOf: null, rules };
    const where: Prisma.PartnerScorecardWhereInput = { asOf };
    if (query.band !== 'ALL') where.band = query.band;
    if (query.q) {
      where.partner = {
        OR: [
          { legalName: { contains: query.q, mode: 'insensitive' } },
          { tradeName: { contains: query.q, mode: 'insensitive' } },
          { city: { contains: query.q, mode: 'insensitive' } },
        ],
      };
    }
    const rows = await this.prisma.partnerScorecard.findMany({
      where,
      include: { partner: partnerSelect },
      orderBy: [{ score: { sort: 'desc', nulls: 'last' } }, { completed: 'desc' }],
    });
    return { items: rows.map(toDto), asOf: asOf.toISOString().slice(0, 10), rules };
  }

  async forPartner(partnerId: string): Promise<PartnerScorecardDto> {
    const row = await this.prisma.partnerScorecard.findFirst({
      where: { partnerId },
      include: { partner: partnerSelect },
      orderBy: { asOf: 'desc' },
    });
    if (!row) {
      throw new AppException('SCORECARD_NOT_READY', 'Your scorecard is calculated overnight; check back tomorrow', HttpStatus.NOT_FOUND);
    }
    return toDto(row);
  }

  /** Latest snapshot per partner within [from, to] (report export). */
  async snapshotsBetween(from: Date, to: Date): Promise<PartnerScorecardDto[]> {
    const rows = await this.prisma.partnerScorecard.findMany({
      where: { asOf: { gte: from, lte: to } },
      include: { partner: partnerSelect },
      orderBy: [{ partnerId: 'asc' }, { asOf: 'desc' }],
      distinct: ['partnerId'],
    });
    return rows.map(toDto).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }
}

/** Checks hourly (SCORECARD_SWEEP_MS) and computes the day's snapshot once. */
@Injectable()
export class ScorecardScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ScorecardScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly scorecards: ScorecardService) {}

  onApplicationBootstrap(): void {
    const ms = loadEnv().SCORECARD_SWEEP_MS;
    if (ms <= 0) return;
    this.timer = setInterval(() => void this.tick(), ms);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = new Date()): Promise<void> {
    try {
      if (await this.scorecards.dueToday(now)) {
        const n = await this.scorecards.computeAll(now);
        this.logger.log(`Scorecards computed for ${n} partners`);
      }
    } catch (err) {
      this.logger.error(`Scorecard run failed: ${(err as Error).message}`);
    }
  }
}
