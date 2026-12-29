'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  CheckCircle2,
  Gauge,
  Inbox,
  Info,
  Lightbulb,
  MessageSquareWarning,
  PieChart,
  RefreshCw,
  Star,
  TimerOff,
  Trophy,
  Undo2,
} from 'lucide-react';
import { PARTNER_INSIGHT_DAYS, type PartnerInsightDays } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { AreaTrend, ChartCard, ColumnBars, Donut, RankedBars, SimpleTable, SplitRows, VIZ, VIZ_CRITICAL, type Part } from '@/components/charts';
import { useCountUp } from '@/components/command-visuals';
import { Banner, PageHeader, StatTiles, TabPills, type StatTile } from '@/components/list-kit';
import { EngineerPerformanceTable, formatMinutes, PARTNER_STATUS_BUCKETS, pct } from '@/components/partner-desk-ui';
import { BAND_TEXT, MeasureBar, ScoreBadge, ScoreRing, measuresOf } from '@/components/scorecard-ui';
import { Skeleton } from '@/components/skeleton';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import { useMyScorecardQuery } from '@/lib/ops-hooks';
import { usePartnerDashboardQuery, usePartnerInsightsQuery } from '@/lib/partner-self-hooks';

const PRIORITY_TEXT: Record<string, string> = { CRITICAL: 'Critical', HIGH: 'High', NORMAL: 'Normal', LOW: 'Low' };

function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00+05:30`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

export default function PartnerPerformancePage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('dashboard:partner_read'));
  const [days, setDays] = useState<PartnerInsightDays>(30);
  const dash = usePartnerDashboardQuery(canRead);
  const scorecard = useMyScorecardQuery(canRead);
  const insights = usePartnerInsightsQuery(days, canRead);
  const d = dash.data;
  const ins = insights.data;
  const card = scorecard.data;

  // Leaderboard: most completed this month, then best rated
  const ranked = useMemo(
    () =>
      [...(d?.engineerRows ?? [])].sort(
        (a, b) =>
          b.completedThisMonth - a.completedThisMonth ||
          (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) ||
          b.completedTotal - a.completedTotal,
      ),
    [d],
  );

  const measures = card ? measuresOf(card) : [];
  const weakest = measures
    .filter((m) => m.score !== null && m.score < 80)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .slice(0, 3);

  const slaMissed = (ins?.slaByPriority ?? []).reduce((n, p) => n + p.missed, 0);
  const slaTotal = (ins?.slaByPriority ?? []).reduce((n, p) => n + p.total, 0);
  const ratingTotal = (ins?.ratings ?? []).reduce((n, r) => n + r.count, 0);

  const tiles: StatTile[] = [
    { key: 'received', label: `Received · ${days} days`, value: <Num value={ins?.received ?? 0} />, hint: 'requests allocated to you', icon: Inbox, tone: 'navy' },
    { key: 'completed', label: `Completed · ${days} days`, value: <Num value={ins?.completed ?? 0} />, hint: 'closed with customer OTP', icon: CheckCircle2, tone: 'green' },
    {
      key: 'avg',
      label: 'Avg time to finish',
      value: formatMinutes(ins?.avgCompletionMinutes ?? null),
      hint: 'allocation → done',
      icon: Gauge,
      tone: 'teal',
    },
    {
      key: 'sla',
      label: 'Target missed',
      value: <Num value={slaMissed} />,
      hint: slaTotal ? `${Math.round(((slaTotal - slaMissed) / slaTotal) * 100)}% on time` : 'no requests yet',
      icon: TimerOff,
      tone: slaMissed ? 'red' : 'ink',
    },
    {
      key: 'rating',
      label: 'Customer rating',
      value: d?.quality.ratingAvg == null ? '—' : `${d.quality.ratingAvg.toFixed(1)} ★`,
      hint: `${d?.quality.ratingCount ?? 0} rating(s), all time`,
      icon: Star,
      tone: 'orange',
    },
    {
      key: 'returned',
      label: `Returned · ${days} days`,
      value: <Num value={ins?.returned ?? 0} />,
      hint: 'sent back to AnexSECURE',
      icon: Undo2,
      tone: ins?.returned ? 'orange' : 'ink',
    },
  ];

  const trendData = (ins?.daily ?? []).map((p) => ({ key: p.date, label: dayLabel(p.date), values: [p.received, p.completed] }));
  const ratingRows = [5, 4, 3, 2, 1].map((s) => ({
    key: String(s),
    label: `${s} ★`,
    value: ins?.ratings.find((r) => r.stars === s)?.count ?? 0,
  }));
  const slaRows = (ins?.slaByPriority ?? [])
    .filter((p) => p.total > 0)
    .map((p) => ({
      key: p.priority,
      label: PRIORITY_TEXT[p.priority] ?? p.priority,
      tipLabel: PRIORITY_TEXT[p.priority] ?? p.priority,
      values: [p.total - p.missed, p.missed] as [number, number],
    }));
  const productRows = (ins?.byProduct ?? []).map((p) => ({
    key: p.productLine,
    label: PRODUCT_LABEL[p.productLine as keyof typeof PRODUCT_LABEL] ?? p.productLine,
    value: p.count,
  }));
  const statusParts: Part[] = PARTNER_STATUS_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    color: b.color,
    value: (d?.byStatus ?? []).filter((s) => b.statuses.includes(s.status)).reduce((n, s) => n + s.count, 0),
  }));
  const statusTotal = statusParts.reduce((n, p) => n + p.value, 0);

  const refresh = () => {
    void dash.refetch();
    void scorecard.refetch();
    void insights.refetch();
  };

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={Trophy}
          title="Performance"
          subtitle="How AnexSECURE scores your company, what your numbers look like, and where to improve."
          badge={card ? <ScoreBadge score={card.score} band={card.band} /> : undefined}
          primary={
            <TabPills
              label="Time window"
              value={String(days)}
              onChange={(v) => setDays(Number(v) as PartnerInsightDays)}
              options={PARTNER_INSIGHT_DAYS.map((n) => ({ value: String(n), label: `${n} days` }))}
            />
          }
          actions={[{ label: 'Refresh', icon: RefreshCw, onClick: refresh }]}
        />

        {user && !canRead && <Banner kind="err">Your role cannot view performance (needs dashboard:partner_read).</Banner>}
        {dash.isError && <Banner kind="err">{dash.error.message}</Banner>}
        {insights.isError && <Banner kind="err">{insights.error.message}</Banner>}

        {canRead && (
          <>
            {/* Scorecard: ring + measures + tips */}
            <section className="at-card grid gap-5 rounded-2xl p-5 lg:grid-cols-[auto_1fr_1fr]" aria-labelledby="score-title">
              {scorecard.isLoading ? (
                <Skeleton className="h-40 rounded-xl lg:col-span-3" />
              ) : scorecard.isError || !card ? (
                <div className="flex items-start gap-3 lg:col-span-3">
                  <Info className="mt-0.5 h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
                  <div>
                    <h2 id="score-title" className="text-sm font-bold text-ink-950">No scorecard yet</h2>
                    <p className="text-xs text-ink-500">
                      AnexSECURE scores partners every night from completed requests. It shows up here after your first few jobs.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-col items-center gap-2 text-center lg:pr-3">
                    <ScoreRing score={card.score} band={card.band} size={120} stroke={11} />
                    <h2 id="score-title" className={`text-sm font-extrabold ${BAND_TEXT[card.band]}`}>{card.bandLabel}</h2>
                    <p className="max-w-[12rem] text-[11px] text-ink-500">
                      Score out of 100 over the last {card.periodDays} days · {card.completed} completed
                    </p>
                  </div>
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-ink-500">What makes up your score</h3>
                    {measures.map((m) => (
                      <div key={m.key} title={m.tip}>
                        <MeasureBar m={m} />
                      </div>
                    ))}
                    <p className="text-[11px] text-ink-400">
                      Updated {new Date(card.computedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST
                    </p>
                  </div>
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-500">
                      <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" /> Where to improve
                    </h3>
                    {weakest.length === 0 ? (
                      <p className="rounded-xl bg-canvas-well p-3 text-xs text-ink-700">
                        Every measure is 80 or above. Keep doing what you are doing.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {weakest.map((m) => (
                          <li key={m.key} className="rounded-xl bg-canvas-well p-3">
                            <div className="text-xs font-bold text-ink-950">
                              {m.label}: {m.display}
                            </div>
                            <p className="mt-0.5 text-[11px] text-ink-700">{m.tip}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    {d && d.tickets.disputed > 0 && (
                      <Link href="/partner/requests?status=ALL" className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-signalRed-700 hover:underline">
                        <MessageSquareWarning className="h-3.5 w-3.5" aria-hidden="true" />
                        {d.tickets.disputed} open complaint{d.tickets.disputed === 1 ? '' : 's'}: sort them out to protect your score
                      </Link>
                    )}
                  </div>
                </>
              )}
            </section>

            <StatTiles items={tiles} loading={!ins && insights.isLoading} />

            <div className="grid gap-4 xl:grid-cols-3">
              <ChartCard
                className="xl:col-span-2"
                title="Received vs completed"
                subtitle={`Per day, last ${days} days (IST)`}
                icon={BarChart3}
                table={<SimpleTable head={['Day', 'Received', 'Completed']} rows={(ins?.daily ?? []).map((p) => [dayLabel(p.date), p.received, p.completed])} />}
              >
                {ins ? (
                  <AreaTrend
                    data={trendData}
                    series={[
                      { name: 'Received', color: VIZ[0] },
                      { name: 'Completed', color: VIZ[2] },
                    ]}
                  />
                ) : (
                  <Skeleton className="h-56 rounded-xl" />
                )}
              </ChartCard>

              <ChartCard
                title="Where requests stand"
                subtitle="All requests ever sent to you"
                icon={PieChart}
                table={<SimpleTable head={['Status', 'Requests']} rows={statusParts.map((p) => [p.label, p.value])} />}
              >
                {d ? (
                  statusTotal ? (
                    <Donut parts={statusParts} centerLabel="requests" />
                  ) : (
                    <p className="text-xs text-ink-500">No requests yet.</p>
                  )
                ) : (
                  <Skeleton className="h-48 rounded-xl" />
                )}
              </ChartCard>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <ChartCard
                title="Customer ratings"
                subtitle={`${ratingTotal} rating(s) in ${days} days`}
                icon={Star}
                table={<SimpleTable head={['Stars', 'Ratings']} rows={ratingRows.map((r) => [r.label, r.value])} />}
              >
                {ins ? (
                  ratingTotal ? (
                    <ColumnBars rows={ratingRows} color={VIZ[3]} unit="ratings" />
                  ) : (
                    <p className="text-xs text-ink-500">No ratings in this window. Ask customers to rate the visit before the engineer leaves.</p>
                  )
                ) : (
                  <Skeleton className="h-40 rounded-xl" />
                )}
              </ChartCard>

              <ChartCard
                title="Target time by priority"
                subtitle="Met every target time vs missed one"
                icon={TimerOff}
                table={<SimpleTable head={['Priority', 'On time', 'Missed']} rows={slaRows.map((r) => [r.tipLabel, r.values[0], r.values[1]])} />}
              >
                {ins ? (
                  slaRows.length ? (
                    <SplitRows
                      rows={slaRows}
                      parts={[
                        { name: 'On time', color: VIZ[0] },
                        { name: 'Missed', color: VIZ_CRITICAL },
                      ]}
                    />
                  ) : (
                    <p className="text-xs text-ink-500">No requests in this window.</p>
                  )
                ) : (
                  <Skeleton className="h-40 rounded-xl" />
                )}
              </ChartCard>

              <ChartCard
                title="By product line"
                subtitle={`Requests received in ${days} days`}
                icon={BarChart3}
                table={<SimpleTable head={['Product', 'Requests']} rows={productRows.map((r) => [r.label, r.value])} />}
              >
                {ins ? <RankedBars rows={productRows} color={VIZ[1]} unit="requests" emptyText="No requests in this window." /> : <Skeleton className="h-40 rounded-xl" />}
              </ChartCard>
            </div>

            <section className="at-card overflow-hidden rounded-2xl" aria-labelledby="leaderboard-title">
              <div className="flex flex-wrap items-end justify-between gap-2 px-4 pt-4">
                <div>
                  <h2 id="leaderboard-title" className="text-sm font-bold text-ink-950">Engineer leaderboard</h2>
                  <p className="text-[11px] text-ink-500">Ranked by jobs completed this month, then by customer rating.</p>
                </div>
                <span className="text-[11px] text-ink-500">
                  On time (90 days): <b className="text-ink-950">{pct(d?.quality.onTimeRate ?? null)}</b>
                </span>
              </div>
              {d ? <EngineerPerformanceTable rows={ranked} /> : <Skeleton className="m-4 h-40 rounded-xl" />}
            </section>
          </>
        )}
      </div>
    </AdminShell>
  );
}
