import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CoverageGapDto,
  OPEN_TICKET_STATUSES,
  OpsDashboardDto,
  OpsMapDto,
  OpsMapPoint,
  OpsTrendDto,
  PRIORITIES,
  PartnerTier,
  Priority,
  TICKET_MAP_LIMIT,
  TICKET_MAP_NEARBY,
  TicketMapDto,
  TicketMapNearbyPartner,
  TicketMapPin,
  TREND_BUCKET_SPAN,
  TrendBucket,
} from '@anexticket/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { toSlaDto } from '../tickets/sla.service';
import { opsTicketSelect, startOfIndiaDay } from './control-centre.service';

const OPEN = [...OPEN_TICKET_STATUSES] as string[];
/** A stage clock was missed (stamped by the sweeper) or is running past due at `now` (same rule as the queue filter). */
function breachedSql(now: Date): Prisma.Sql {
  const assign = ['CREATED', 'ADMIN_TRIAGE', 'ALLOCATED', 'REOPENED'];
  const travel = ['ENGINEER_ASSIGNED', 'ON_THE_WAY'];
  const onSite = ['REACHED', 'IN_PROGRESS'];
  return Prisma.sql`(t.sla_assign_breached_at IS NOT NULL OR t.sla_reach_breached_at IS NOT NULL OR t.sla_complete_breached_at IS NOT NULL
    OR (t.status::text = ANY(${assign}) AND t.sla_assign_due_at < ${now})
    OR (t.status::text = ANY(${travel}) AND t.reached_at IS NULL AND t.sla_reach_due_at < ${now})
    OR (t.status::text = ANY(${travel}) AND t.reached_at IS NOT NULL AND t.sla_complete_due_at < ${now})
    OR (t.status::text = ANY(${onSite}) AND t.sla_complete_due_at < ${now}))`;
}
const GAP_NEAREST_KM = 100;
const GAP_LIMIT = 200;

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const round1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);

/** Phase 5 overview dashboard: period totals, trends, India map and coverage gaps. */
@Injectable()
export class OpsDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private range(days: number, now: Date) {
    return { from: startOfIndiaDay(now, -(days - 1)), to: now };
  }

  async summary(days: number, now = new Date()): Promise<OpsDashboardDto> {
    const { from, to } = this.range(days, now);
    const breached = breachedSql(now);
    // The four aggregates are independent: run them concurrently.
    const [[totalsRow], daily, prio, states, statusRows, productRows, tierRows, ratingRows, partnerRows] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        (SELECT COUNT(*) FROM tickets t WHERE t.created_at >= ${from})::int AS created,
        (SELECT COUNT(*) FROM tickets t WHERE t.completed_at >= ${from})::int AS completed,
        (SELECT COUNT(*) FROM tickets t WHERE t.cancelled_at >= ${from})::int AS cancelled,
        (SELECT COUNT(*) FROM tickets t WHERE t.completed_at >= ${from} AND t.sla_complete_due_at IS NOT NULL)::int AS sla_tracked,
        (SELECT COUNT(*) FROM tickets t WHERE t.completed_at >= ${from} AND t.sla_complete_due_at IS NOT NULL
            AND t.sla_complete_breached_at IS NULL AND t.completed_at <= t.sla_complete_due_at)::int AS sla_met,
        (SELECT AVG(EXTRACT(EPOCH FROM (t.completed_at - t.created_at)) / 60) FROM tickets t WHERE t.completed_at >= ${from})::float8 AS avg_complete_minutes,
        (SELECT AVG(t.rating_stars) FROM tickets t WHERE t.rated_at >= ${from})::float8 AS avg_rating,
        (SELECT COUNT(*) FROM tickets t WHERE t.rated_at >= ${from})::int AS rated,
        (SELECT COUNT(*) FROM complaints c WHERE c.created_at >= ${from})::int AS complaints`,

      // One indexed range scan per series grouped by IST day (the old per-day correlated
      // subqueries could not use an index and scanned tickets twice per day of the window).
      this.prisma.$queryRaw<Array<{ date: string; created: number; completed: number }>>`
      WITH d AS (
        SELECT generate_series((${from}::timestamptz AT TIME ZONE 'Asia/Kolkata')::date,
                               (${to}::timestamptz AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day')::date AS day
      ),
      c AS (
        SELECT (t.created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*)::int AS n
          FROM tickets t WHERE t.created_at >= ${from} GROUP BY 1
      ),
      k AS (
        SELECT (t.completed_at AT TIME ZONE 'Asia/Kolkata')::date AS day, COUNT(*)::int AS n
          FROM tickets t WHERE t.completed_at >= ${from} GROUP BY 1
      )
      SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
             COALESCE(c.n, 0)::int AS created,
             COALESCE(k.n, 0)::int AS completed
        FROM d LEFT JOIN c ON c.day = d.day LEFT JOIN k ON k.day = d.day
       ORDER BY d.day`,

      this.prisma.$queryRaw<Array<{ priority: string; created: number; breached: number }>>`
      SELECT t.priority::text AS priority, COUNT(*)::int AS created,
             COUNT(*) FILTER (WHERE ${breached})::int AS breached
        FROM tickets t WHERE t.created_at >= ${from}
       GROUP BY t.priority`,

      this.prisma.$queryRaw<Array<{ state: string; open: number; created: number; breached: number }>>`
      SELECT s.state,
             COUNT(*) FILTER (WHERE t.status::text = ANY(${OPEN}))::int AS open,
             COUNT(*) FILTER (WHERE t.created_at >= ${from})::int AS created,
             COUNT(*) FILTER (WHERE t.created_at >= ${from} AND ${breached})::int AS breached
        FROM tickets t JOIN customer_sites s ON s.id = t.site_id
       WHERE t.created_at >= ${from} OR t.status::text = ANY(${OPEN})
       GROUP BY s.state
       ORDER BY open DESC, created DESC, s.state`,

      this.prisma.$queryRaw<Array<{ status: string; count: number }>>`
      SELECT t.status::text AS status, COUNT(*)::int AS count
        FROM tickets t WHERE t.created_at >= ${from}
       GROUP BY 1 ORDER BY 2 DESC`,

      this.prisma.$queryRaw<Array<{ code: string; created: number; completed: number }>>`
      SELECT sc.code, COUNT(*) FILTER (WHERE t.created_at >= ${from})::int AS created,
             COUNT(*) FILTER (WHERE t.completed_at >= ${from})::int AS completed
        FROM tickets t JOIN service_categories sc ON sc.id = t.service_category_id
       WHERE t.created_at >= ${from} OR t.completed_at >= ${from}
       GROUP BY sc.code ORDER BY 2 DESC`,

      this.prisma.$queryRaw<Array<{ tier: string; count: number }>>`
      SELECT COALESCE(p.tier, 'UNASSIGNED') AS tier, COUNT(*)::int AS count
        FROM tickets t LEFT JOIN partners p ON p.id = t.partner_id
       WHERE t.created_at >= ${from}
       GROUP BY 1 ORDER BY 1`,

      this.prisma.$queryRaw<Array<{ stars: number; count: number }>>`
      SELECT t.rating_stars::int AS stars, COUNT(*)::int AS count
        FROM tickets t WHERE t.rated_at >= ${from} AND t.rating_stars IS NOT NULL
       GROUP BY 1`,

      this.prisma.$queryRaw<Array<{ partner_id: string; name: string; tier: string; assigned: number; completed: number; breached: number; avg_rating: number | null }>>`
      SELECT p.id AS partner_id, p.legal_name AS name, p.tier,
             COUNT(*) FILTER (WHERE t.created_at >= ${from})::int AS assigned,
             COUNT(*) FILTER (WHERE t.completed_at >= ${from})::int AS completed,
             COUNT(*) FILTER (WHERE t.created_at >= ${from} AND ${breached})::int AS breached,
             AVG(t.rating_stars) FILTER (WHERE t.rated_at >= ${from})::float8 AS avg_rating
        FROM tickets t JOIN partners p ON p.id = t.partner_id
       WHERE t.created_at >= ${from} OR t.completed_at >= ${from}
       GROUP BY p.id, p.legal_name, p.tier
       ORDER BY assigned DESC, completed DESC
       LIMIT 8`,
    ]);
    const ratingMap = new Map(ratingRows.map((r) => [num(r.stars), num(r.count)]));

    const slaTracked = num(totalsRow.sla_tracked);
    const byPrio = new Map(prio.map((p) => [p.priority, p]));
    return {
      days,
      from: from.toISOString(),
      to: to.toISOString(),
      totals: {
        created: num(totalsRow.created),
        completed: num(totalsRow.completed),
        cancelled: num(totalsRow.cancelled),
        slaMetPct: slaTracked ? round1((num(totalsRow.sla_met) / slaTracked) * 100) : null,
        avgCompleteMinutes: numOrNull(totalsRow.avg_complete_minutes) === null ? null : Math.round(num(totalsRow.avg_complete_minutes)),
        avgRating: round1(numOrNull(totalsRow.avg_rating)),
        ratedCount: num(totalsRow.rated),
        complaints: num(totalsRow.complaints),
      },
      daily: daily.map((d) => ({ date: d.date, created: num(d.created), completed: num(d.completed) })),
      byPriority: PRIORITIES.map((p: Priority) => ({
        priority: p,
        created: num(byPrio.get(p)?.created),
        breached: num(byPrio.get(p)?.breached),
      })),
      byState: states.map((s) => ({ state: s.state, open: num(s.open), created: num(s.created), breached: num(s.breached) })),
      byStatus: statusRows.map((r) => ({ status: r.status, count: num(r.count) })),
      byProduct: productRows.map((r) => ({ code: r.code, created: num(r.created), completed: num(r.completed) })),
      byTier: tierRows.map((r) => ({ tier: r.tier, count: num(r.count) })),
      ratings: [1, 2, 3, 4, 5].map((stars) => ({ stars, count: ratingMap.get(stars) ?? 0 })),
      topPartners: partnerRows.map((r) => ({
        partnerId: r.partner_id,
        name: r.name,
        tier: r.tier,
        assigned: num(r.assigned),
        completed: num(r.completed),
        breached: num(r.breached),
        avgRating: round1(numOrNull(r.avg_rating)),
      })),
    };
  }

  /** Open requests grouped by pincode, plus active partner coverage centres. */
  async map(now = new Date()): Promise<OpsMapDto> {
    const [open, coverage] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { status: { in: [...OPEN_TICKET_STATUSES] } },
        select: opsTicketSelect,
      }),
      this.prisma.partnerCoverage.findMany({
        where: { isActive: true, partner: { approvalStatus: 'APPROVED', status: 'ACTIVE' } },
        select: {
          id: true,
          latitude: true,
          longitude: true,
          radiusKm: true,
          partner: { select: { legalName: true, tradeName: true, tier: true } },
        },
      }),
    ]);
    const byPin = new Map<string, OpsMapPoint & { n: number }>();
    for (const t of open) {
      const sla = toSlaDto(t, now);
      const p = byPin.get(t.pincode) ?? {
        pincode: t.pincode,
        city: t.site.city,
        state: t.site.state,
        latitude: 0,
        longitude: 0,
        open: 0,
        breached: 0,
        n: 0,
      };
      p.latitude += t.latitude;
      p.longitude += t.longitude;
      p.n += 1;
      p.open += 1;
      if (sla.breached && !sla.paused) p.breached += 1;
      byPin.set(t.pincode, p);
    }
    return {
      points: [...byPin.values()]
        .map(({ n, ...p }) => ({ ...p, latitude: p.latitude / n, longitude: p.longitude / n }))
        .sort((a, b) => b.open - a.open),
      partners: coverage.map((c) => ({
        id: c.id,
        name: c.partner.tradeName ?? c.partner.legalName,
        latitude: c.latitude,
        longitude: c.longitude,
        radiusKm: c.radiusKm,
        tier: c.partner.tier as PartnerTier,
      })),
    };
  }

  /**
   * Open tickets at their site location, each with its 5 nearest approved + active
   * partners (nearest coverage centre per partner). Feeds the linked dashboard maps.
   */
  async ticketPins(now = new Date()): Promise<TicketMapDto> {
    const [rows, totalRows] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT t.id, t.ticket_no, t.status::text AS status, t.priority::text AS priority, t.created_at,
               t.latitude, t.longitude, t.pincode, t.partner_id,
               s.city, s.state, sc.code AS category_code, sc.name AS category_name, it.name AS issue_name,
               ${breachedSql(now)} AS breached,
               near.partners
          FROM tickets t
          JOIN customer_sites s ON s.id = t.site_id
          JOIN service_categories sc ON sc.id = t.service_category_id
          JOIN issue_types it ON it.id = t.issue_type_id
          LEFT JOIN LATERAL (
            SELECT COALESCE(json_agg(json_build_object(
                     'partnerId', x.partner_id, 'name', x.name, 'tier', x.tier,
                     'distanceKm', x.km, 'withinRadius', x.within,
                     'latitude', x.latitude, 'longitude', x.longitude,
                     'phone', x.phone, 'email', x.email, 'city', x.city, 'openJobs', x.open_jobs
                   ) ORDER BY x.km), '[]'::json) AS partners
              FROM (
                SELECT d.* FROM (
                  SELECT DISTINCT ON (c.partner_id)
                         c.partner_id, COALESCE(p.trade_name, p.legal_name) AS name, p.tier::text AS tier,
                         ROUND((ST_Distance(c.center, t.location) / 1000)::numeric, 1)::float8 AS km,
                         ST_DWithin(c.center, t.location, c.radius_km * 1000) AS within,
                         c.latitude, c.longitude,
                         p.contact_phone AS phone, p.contact_email AS email, p.city,
                         (SELECT COUNT(*) FROM tickets ot
                           WHERE ot.partner_id = c.partner_id AND ot.status::text = ANY(${OPEN}))::int AS open_jobs
                    FROM partner_coverage c JOIN partners p ON p.id = c.partner_id
                   WHERE c.is_active AND p.approval_status = 'APPROVED' AND p.status = 'ACTIVE'
                   ORDER BY c.partner_id, ST_Distance(c.center, t.location)
                ) d
                ORDER BY d.km
                LIMIT ${TICKET_MAP_NEARBY}
              ) x
          ) near ON TRUE
         WHERE t.status::text = ANY(${OPEN})
         ORDER BY t.created_at DESC
         LIMIT ${TICKET_MAP_LIMIT}`,
      this.prisma.ticket.count({ where: { status: { in: [...OPEN_TICKET_STATUSES] } } }),
    ]);
    return {
      totalOpen: totalRows,
      tickets: rows.map((r) => ({
        id: String(r.id),
        ticketNo: String(r.ticket_no),
        status: r.status as TicketMapPin['status'],
        priority: r.priority as Priority,
        categoryCode: String(r.category_code),
        categoryName: String(r.category_name),
        issueName: String(r.issue_name),
        city: String(r.city ?? ''),
        state: String(r.state ?? ''),
        pincode: String(r.pincode),
        latitude: num(r.latitude),
        longitude: num(r.longitude),
        createdAt: (r.created_at as Date).toISOString(),
        partnerId: r.partner_id ? String(r.partner_id) : null,
        slaBreached: Boolean(r.breached),
        nearbyPartners: ((r.partners as TicketMapNearbyPartner[] | null) ?? []).map((p) => ({
          partnerId: String(p.partnerId),
          name: String(p.name),
          tier: p.tier as PartnerTier,
          distanceKm: num(p.distanceKm),
          withinRadius: Boolean(p.withinRadius),
          latitude: num(p.latitude),
          longitude: num(p.longitude),
          phone: p.phone ? String(p.phone) : null,
          email: p.email ? String(p.email) : null,
          city: p.city ? String(p.city) : null,
          openJobs: num(p.openJobs),
        })),
      })),
    };
  }

  /**
   * Pincodes with demand in the period that no approved, active partner covers
   * (same reach rule as allocation: same pincode or within the coverage radius).
   */
  /** New vs completed per IST day / week / month / year (TREND_BUCKET_SPAN buckets, the current one last). */
  async trend(bucket: TrendBucket, now = new Date()): Promise<OpsTrendDto> {
    const n = TREND_BUCKET_SPAN[bucket];
    const step = `1 ${bucket}`;
    const rows = await this.prisma.$queryRaw<Array<{ start: string; created: number; completed: number }>>`
      WITH r AS (
        SELECT date_trunc(${bucket}, (${now}::timestamptz AT TIME ZONE 'Asia/Kolkata')) AS last
      ),
      w AS (
        SELECT r.last - (${n - 1}::int * ${step}::interval) AS first, r.last FROM r
      ),
      b AS (
        SELECT generate_series(w.first, w.last, ${step}::interval) AS b FROM w
      ),
      c AS (
        SELECT date_trunc(${bucket}, t.created_at AT TIME ZONE 'Asia/Kolkata') AS b, COUNT(*)::int AS n
          FROM tickets t, w WHERE t.created_at >= (w.first AT TIME ZONE 'Asia/Kolkata') GROUP BY 1
      ),
      k AS (
        SELECT date_trunc(${bucket}, t.completed_at AT TIME ZONE 'Asia/Kolkata') AS b, COUNT(*)::int AS n
          FROM tickets t, w WHERE t.completed_at >= (w.first AT TIME ZONE 'Asia/Kolkata') GROUP BY 1
      )
      SELECT to_char(b.b, 'YYYY-MM-DD') AS start,
             COALESCE(c.n, 0)::int AS created,
             COALESCE(k.n, 0)::int AS completed
        FROM b LEFT JOIN c ON c.b = b.b LEFT JOIN k ON k.b = b.b
       ORDER BY b.b`;
    const points = rows.map((r) => ({ start: r.start, created: num(r.created), completed: num(r.completed) }));
    return {
      bucket,
      points,
      totals: {
        created: points.reduce((s, p) => s + p.created, 0),
        completed: points.reduce((s, p) => s + p.completed, 0),
      },
    };
  }

  async coverageGaps(days: number, now = new Date()): Promise<CoverageGapDto[]> {
    const { from } = this.range(days, now);
    const waiting = ['CREATED', 'ADMIN_TRIAGE', 'REOPENED'];
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH live AS (
        SELECT c.pincode, c.center, c.radius_km
          FROM partner_coverage c JOIN partners p ON p.id = c.partner_id
         WHERE c.is_active AND p.approval_status = 'APPROVED' AND p.status = 'ACTIVE'
      ),
      demand AS (
        SELECT t.id, t.pincode, t.location, t.latitude, t.longitude, t.status::text AS status, s.city, s.state
          FROM tickets t JOIN customer_sites s ON s.id = t.site_id
         WHERE t.created_at >= ${from}
           AND NOT EXISTS (
             SELECT 1 FROM live l
              WHERE l.pincode = t.pincode OR ST_DWithin(l.center, t.location, l.radius_km * 1000)
           )
      )
      SELECT g.pincode, g.city, g.state, g.latitude, g.longitude, g.requests, g.waiting,
             (SELECT MIN(ST_Distance(l.center, g.loc)) / 1000.0 FROM live l
               WHERE ST_DWithin(l.center, g.loc, ${GAP_NEAREST_KM * 1000}))::float8 AS nearest_km
        FROM (
          SELECT d.pincode, MAX(d.city) AS city, MAX(d.state) AS state,
                 AVG(d.latitude)::float8 AS latitude, AVG(d.longitude)::float8 AS longitude,
                 ST_Centroid(ST_Collect(d.location::geometry))::geography AS loc,
                 COUNT(*)::int AS requests,
                 COUNT(*) FILTER (WHERE d.status = ANY(${waiting}))::int AS waiting
            FROM demand d
           GROUP BY d.pincode
        ) g
       ORDER BY g.requests DESC, g.waiting DESC, g.pincode
       LIMIT ${GAP_LIMIT}`;
    return rows.map((r) => ({
      pincode: String(r.pincode),
      city: String(r.city),
      state: String(r.state),
      latitude: num(r.latitude),
      longitude: num(r.longitude),
      requests: num(r.requests),
      waiting: num(r.waiting),
      nearestPartnerKm: round1(numOrNull(r.nearest_km)),
    }));
  }
}
