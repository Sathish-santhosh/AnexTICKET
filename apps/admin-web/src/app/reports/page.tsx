'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  CheckCircle2,
  Clock3,
  Download,
  FileSpreadsheet,
  Inbox,
  Layers,
  Loader2,
  MapPinned,
  MapPinOff,
  MessageSquareWarning,
  PieChart,
  RefreshCw,
  Star,
  Timer,
  TrendingUp,
} from 'lucide-react';
import {
  DASHBOARD_RANGES,
  REPORT_FORMATS,
  REPORT_TYPES,
  REPORT_TYPE_LABELS,
  createReportSchema,
  type ReportFormat,
  type ReportJobDto,
  type ReportType,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge } from '@/components/ticket-ui';
import { AreaTrend, ChartCard, ColumnBars, Donut, Legend, RankedBars, SimpleTable, SplitRows, VIZ, VIZ_CRITICAL, type Part } from '@/components/charts';
import { useCountUp } from '@/components/command-visuals';
import { Banner, PageHeader, StatTiles, TabPills } from '@/components/list-kit';
import { usePartnerTiersQuery } from '@/lib/api-hooks';
import { useProductLines } from '@/lib/product-lines';
import { useAuth } from '@/lib/auth-context';
import {
  useCoverageGapsQuery,
  useCreateReport,
  useDownloadReport,
  useOpsMapQuery,
  useOpsSummaryQuery,
  useReportsQuery,
} from '@/lib/ops-hooks';

const OpsMap = dynamic(() => import('@/components/ops-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-[380px] w-full rounded-[14px]" />,
});

type Tab = 'OVERVIEW' | 'GAPS' | 'EXPORTS';

function todayIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}
function daysAgoIst(n: number): string {
  const d = new Date(`${todayIst()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
function fmtMinutes(m: number | null): string {
  if (m === null) return '—';
  if (m >= 1440) return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export default function ReportsPage() {
  const { user, hasPermission } = useAuth();
  const isAdmin = Boolean(user && user.userType === 'ADMIN');
  const canDash = isAdmin && hasPermission('dashboard:admin_read');
  const canReports = isAdmin && hasPermission('reports:read');
  const canExport = isAdmin && hasPermission('reports:export');
  const [tab, setTab] = useState<Tab>('OVERVIEW');
  const [days, setDays] = useState<number>(30);
  const summary = useOpsSummaryQuery(days, canDash);

  const tabs: Array<{ value: Tab; label: string; show: boolean }> = [
    { value: 'OVERVIEW', label: 'Overview', show: canDash },
    { value: 'GAPS', label: 'Coverage gaps', show: canDash },
    { value: 'EXPORTS', label: 'Exports', show: canReports },
  ];
  const visible = tabs.filter((t) => t.show);
  const active = visible.some((t) => t.value === tab) ? tab : visible[0]?.value;

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={BarChart3}
          title="Reports"
          subtitle="How service is going: requests raised and finished, where they stand, products, partner tiers, ratings and target times, plus coverage gaps and Excel/CSV exports."
          primary={
            active !== 'EXPORTS' && active ? (
              <div className="flex rounded-full border border-line bg-canvas-card p-1" role="group" aria-label="Period">
                {DASHBOARD_RANGES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    aria-pressed={days === d}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                      days === d ? 'bg-navy-900 text-white shadow-royal' : 'text-ink-500 hover:text-ink-950'
                    }`}
                  >
                    {d} days
                  </button>
                ))}
              </div>
            ) : undefined
          }
          actions={[
            { label: 'Create an export', hint: 'Excel or CSV of requests, partners, complaints…', icon: FileSpreadsheet, onClick: () => setTab('EXPORTS'), hidden: !canReports },
            { label: 'Coverage gaps', hint: 'Pincodes where no partner covers', icon: MapPinOff, onClick: () => setTab('GAPS'), hidden: !canDash },
            { label: 'Refresh', icon: RefreshCw, onClick: () => void summary.refetch(), hidden: !canDash },
          ]}
        />

        {user && visible.length === 0 && (
          <Banner kind="err">Your role can&apos;t view reports (needs dashboard or report access).</Banner>
        )}

        {visible.length > 1 && active && (
          <div className="w-fit">
            <TabPills value={active} onChange={(v) => setTab(v as Tab)} options={visible.map((t) => ({ value: t.value, label: t.label }))} label="Report sections" />
          </div>
        )}

        {active === 'OVERVIEW' && <Overview q={summary} />}
        {active === 'GAPS' && <Gaps days={days} enabled={canDash} />}
        {active === 'EXPORTS' && <Exports canExport={canExport} />}
      </div>
    </AdminShell>
  );
}

const STATUS_BUCKETS: Array<{ key: string; label: string; statuses: string[] }> = [
  { key: 'new', label: 'New / being triaged', statuses: ['CREATED', 'ADMIN_TRIAGE', 'REOPENED'] },
  { key: 'partner', label: 'With partner', statuses: ['ALLOCATED'] },
  { key: 'engineer', label: 'Engineer working', statuses: ['ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS', 'ON_HOLD'] },
  { key: 'confirm', label: 'Waiting for customer OK', statuses: ['PENDING_CONFIRMATION'] },
  { key: 'done', label: 'Done', statuses: ['COMPLETED', 'CLOSED'] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['CANCELLED'] },
];

function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const v = useCountUp(value);
  return (
    <>
      {v.toLocaleString('en-IN')}
      {suffix}
    </>
  );
}

function Overview({ q }: { q: ReturnType<typeof useOpsSummaryQuery> }) {
  const productLines = useProductLines();
  const tiersQuery = usePartnerTiersQuery(true);

  if (q.isPending)
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  if (q.isError) return <ErrorBox message={q.error.message} />;
  const d = q.data;

  const statusCount = new Map(d.byStatus.map((s) => [s.status, s.count]));
  const statusParts: Part[] = STATUS_BUCKETS.map((b, i) => ({
    key: b.key,
    label: b.label,
    value: b.statuses.reduce((sum, st) => sum + (statusCount.get(st) ?? 0), 0),
    color: VIZ[i],
  }));

  // Tier colour follows the tier (fixed order of known tiers), never its rank in this period.
  const knownTiers = Array.from(new Set([...(tiersQuery.data?.map((t) => t.code) ?? []), ...d.byTier.map((t) => t.tier)]))
    .filter((t) => t !== 'UNASSIGNED')
    .sort();
  const tierCount = new Map(d.byTier.map((t) => [t.tier, t.count]));
  const tierSlots = knownTiers.slice(0, 4);
  const otherTiers = knownTiers.slice(4).reduce((s, t) => s + (tierCount.get(t) ?? 0), 0);
  const tierParts: Part[] = [
    ...tierSlots.map((t, i) => ({ key: t, label: `Tier ${t}`, value: tierCount.get(t) ?? 0, color: VIZ[i] })),
    ...(otherTiers ? [{ key: 'OTHER', label: 'Other tiers', value: otherTiers, color: VIZ[4] }] : []),
    { key: 'UNASSIGNED', label: 'No partner yet', value: tierCount.get('UNASSIGNED') ?? 0, color: VIZ[5] },
  ];

  const productRows = d.byProduct.map((p) => ({
    key: p.code,
    label: productLines.label(p.code),
    value: p.created,
    hint: `${p.completed.toLocaleString('en-IN')} completed`,
  }));
  const ratingRows = d.ratings.map((r) => ({ key: String(r.stars), label: `${r.stars} ★`, value: r.count }));
  const stateRows = d.byState.slice(0, 10).map((s) => ({
    key: s.state,
    label: s.state,
    value: s.created,
    hint: `${s.open} open now · ${s.breached} target missed`,
  }));
  const rated = d.ratings.reduce((s, r) => s + r.count, 0);

  return (
    <div className="space-y-5">
      <StatTiles
        items={[
          { key: 'raised', label: 'Raised', value: <CountUp value={d.totals.created} />, hint: `${d.totals.cancelled} cancelled`, icon: Inbox, tone: 'navy' },
          { key: 'done', label: 'Completed', value: <CountUp value={d.totals.completed} />, hint: d.totals.created ? `${Math.round((d.totals.completed / d.totals.created) * 100)}% of raised` : undefined, icon: CheckCircle2, tone: 'green' },
          { key: 'sla', label: 'On target', value: d.totals.slaMetPct === null ? '—' : <CountUp value={Math.round(d.totals.slaMetPct)} suffix="%" />, hint: 'Of completed requests', icon: Timer, tone: 'teal' },
          { key: 'time', label: 'Avg time to finish', value: fmtMinutes(d.totals.avgCompleteMinutes), hint: 'Raised → completed', icon: Clock3, tone: 'ink' },
          { key: 'rating', label: 'Avg rating', value: d.totals.avgRating === null ? '—' : `${d.totals.avgRating} ★`, hint: `${d.totals.ratedCount} ratings`, icon: Star, tone: 'orange' },
          { key: 'complaints', label: 'Complaints', value: <CountUp value={d.totals.complaints} />, hint: 'Raised in the period', icon: MessageSquareWarning, tone: 'red' },
        ]}
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-8"
          title="Raised and completed per day"
          subtitle={`Last ${d.days} days · hover a day for its numbers`}
          icon={TrendingUp}
          aside={<Legend items={[{ label: 'Raised', color: VIZ[0] }, { label: 'Completed', color: VIZ[2] }]} />}
          table={<SimpleTable head={['Day', 'Raised', 'Completed']} rows={d.daily.map((x) => [x.date, x.created, x.completed])} />}
        >
          <AreaTrend
            data={d.daily.map((x) => ({ key: x.date, label: shortDay(x.date), values: [x.created, x.completed] }))}
            series={[
              { name: 'Raised', color: VIZ[0] },
              { name: 'Completed', color: VIZ[2] },
            ]}
            height={360}
          />
        </ChartCard>
        <ChartCard
          className="xl:col-span-4"
          title="Where requests stand now"
          subtitle="Requests raised in this period, by current stage"
          icon={PieChart}
          table={<SimpleTable head={['Stage', 'Requests']} rows={statusParts.map((p) => [p.label, p.value])} />}
        >
          <Donut parts={statusParts} centerLabel="requests raised" />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-4"
          title="Requests by product"
          subtitle="Raised in the period, most first"
          icon={Boxes}
          table={<SimpleTable head={['Product', 'Raised', 'Completed']} rows={d.byProduct.map((p) => [productLines.label(p.code), p.created, p.completed])} />}
        >
          <RankedBars rows={productRows} />
        </ChartCard>
        <ChartCard
          className="xl:col-span-4"
          title="Requests by partner tier"
          subtitle="Tier of the partner each request went to"
          icon={Layers}
          table={<SimpleTable head={['Tier', 'Requests']} rows={tierParts.map((p) => [p.label, p.value])} />}
        >
          <Donut parts={tierParts} centerLabel="requests" size={160} />
        </ChartCard>
        <ChartCard
          className="lg:col-span-2 xl:col-span-4"
          title="Customer ratings"
          subtitle={rated ? `${rated} ratings · average ${d.totals.avgRating ?? '—'} ★` : 'No ratings yet in this period'}
          icon={Star}
          table={<SimpleTable head={['Stars', 'Ratings']} rows={d.ratings.map((r) => [`${r.stars} ★`, r.count])} />}
        >
          <ColumnBars rows={ratingRows} color={VIZ[3]} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-5"
          title="Target time by priority"
          subtitle="Raised in the period: on time vs target missed"
          icon={AlertTriangle}
          table={<SimpleTable head={['Priority', 'Raised', 'Target missed']} rows={d.byPriority.map((p) => [p.priority, p.created, p.breached])} />}
        >
          <SplitRows
            parts={[
              { name: 'On time', color: VIZ[0] },
              { name: 'Target missed', color: VIZ_CRITICAL },
            ]}
            rows={d.byPriority.map((p) => ({
              key: p.priority,
              tipLabel: `${p.priority} priority`,
              label: <PriorityBadge priority={p.priority} />,
              values: [Math.max(0, p.created - p.breached), p.breached],
            }))}
          />
        </ChartCard>
        <ChartCard className="xl:col-span-7" title="Busiest partners" subtitle="Requests they got in the period, with completion and rating" icon={Building2}>
          {d.topPartners.length === 0 ? (
            <p className="text-xs text-ink-500">No partner had requests in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs">
                <thead className="text-left text-[11px] text-ink-500">
                  <tr>
                    <th className="py-1.5 font-semibold">Partner</th>
                    <th className="py-1.5 text-right font-semibold">Got</th>
                    <th className="py-1.5 font-semibold">Completed</th>
                    <th className="py-1.5 text-right font-semibold">Target missed</th>
                    <th className="py-1.5 text-right font-semibold">Rating</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.topPartners.map((p, i) => {
                    const pct = p.assigned ? Math.min(100, Math.round((p.completed / p.assigned) * 100)) : 0;
                    return (
                      <tr key={p.partnerId}>
                        <td className="py-2.5">
                          <Link href={`/partners/${p.partnerId}`} className="font-bold text-ink-950 hover:underline">
                            {p.name}
                          </Link>
                          <div className="text-[11px] text-ink-500">Tier {p.tier}</div>
                        </td>
                        <td className="py-2.5 text-right font-bold tabular-nums text-ink-950">{p.assigned}</td>
                        <td className="py-2.5 pl-4">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-canvas-well">
                              <div className="bar-grow-x h-full rounded-full" style={{ width: `${pct}%`, background: VIZ[2], animationDelay: `${i * 60}ms` }} />
                            </div>
                            <span className="tabular-nums text-ink-700">
                              {p.completed} <span className="text-ink-400">({pct}%)</span>
                            </span>
                          </div>
                        </td>
                        <td className={`py-2.5 text-right tabular-nums ${p.breached ? 'font-bold text-signalRed-700' : 'text-ink-500'}`}>{p.breached}</td>
                        <td className="py-2.5 text-right tabular-nums text-ink-700">{p.avgRating === null ? '—' : `${p.avgRating} ★`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </ChartCard>
      </div>

      <ChartCard
        title="Requests by state"
        subtitle="Top 10 states by requests raised in the period · hover for open and target missed"
        icon={MapPinned}
        table={<SimpleTable head={['State', 'Open now', 'Raised', 'Target missed']} rows={d.byState.map((s) => [s.state, s.open, s.created, s.breached])} />}
      >
        <RankedBars rows={stateRows} color={VIZ[0]} emptyText="No requests in this period." />
      </ChartCard>
    </div>
  );
}

function shortDay(iso: string): string {
  const [, m, day] = iso.split('-');
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1] ?? m;
  return `${Number(day)} ${month}`;
}

function Gaps({ days, enabled }: { days: number; enabled: boolean }) {
  const gaps = useCoverageGapsQuery(days, enabled);
  const map = useOpsMapQuery(enabled);
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <section className="at-card space-y-3 rounded-2xl p-5 xl:col-span-7">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
          <MapPinOff className="h-4 w-4 text-brandOrange" aria-hidden="true" /> Where customers asked but no partner covers
        </h2>
        <OpsMap data={map.data} gaps={gaps.data} heightClass="h-[420px]" />
        <p className="text-[11px] text-ink-500">
          Dashed orange rings are uncovered pincodes; teal rings are active partner coverage. Use this list for partner recruitment.
        </p>
      </section>
      <section className="at-card rounded-2xl p-5 xl:col-span-5">
        <h2 className="text-sm font-bold text-ink-950">Uncovered pincodes ({gaps.data?.length ?? 0})</h2>
        {gaps.isError && <ErrorBox message={gaps.error.message} />}
        {gaps.isPending ? (
          <Skeleton className="mt-3 h-60 w-full rounded-xl" />
        ) : (gaps.data ?? []).length === 0 ? (
          <p className="mt-3 text-xs text-ink-500">Every request in this period was within a partner&apos;s coverage.</p>
        ) : (
          <div className="mt-3 max-h-[440px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-canvas-card text-left text-[11px] text-ink-500">
                <tr>
                  <th className="py-1.5 font-semibold">Pincode</th>
                  <th className="py-1.5 text-right font-semibold">Requests</th>
                  <th className="py-1.5 text-right font-semibold">Waiting</th>
                  <th className="py-1.5 text-right font-semibold">Nearest partner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(gaps.data ?? []).map((g) => (
                  <tr key={g.pincode}>
                    <td className="py-2">
                      <div className="font-mono font-bold text-ink-950">{g.pincode}</div>
                      <div className="text-[11px] text-ink-500">{g.city}, {g.state}</div>
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-950">{g.requests}</td>
                    <td className={`py-2 text-right tabular-nums ${g.waiting ? 'font-bold text-signalRed-700' : 'text-ink-700'}`}>{g.waiting}</td>
                    <td className="py-2 text-right text-ink-700">{g.nearestPartnerKm === null ? 'over 100 km' : `${g.nearestPartnerKm} km`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

const STATUS_CHIP: Record<ReportJobDto['status'], string> = {
  QUEUED: 'bg-canvas-muted text-ink-700',
  RUNNING: 'chip-navy',
  DONE: 'chip-teal',
  FAILED: 'bg-signalRed-50 text-signalRed-700',
};

function Exports({ canExport }: { canExport: boolean }) {
  const list = useReportsQuery(true);
  const create = useCreateReport();
  const download = useDownloadReport();
  const [type, setType] = useState<ReportType>('TICKETS');
  const [format, setFormat] = useState<ReportFormat>('XLSX');
  const [from, setFrom] = useState(daysAgoIst(29));
  const [to, setTo] = useState(todayIst());
  const [error, setError] = useState<string | null>(null);
  const today = useMemo(() => todayIst(), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createReportSchema.safeParse({ type, format, from, to });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the dates');
    setError(null);
    await create.mutateAsync(parsed.data).catch((err: Error) => setError(err.message));
  };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {canExport && (
        <form onSubmit={submit} className="at-card space-y-4 rounded-2xl p-5 xl:col-span-4" noValidate>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <FileSpreadsheet className="h-4 w-4 text-navy-700" aria-hidden="true" /> New export
          </h2>
          <label className="block text-xs font-bold text-ink-900">
            Report
            <select
              value={type}
              onChange={(e) => setType(e.target.value as ReportType)}
              className="mt-1.5 w-full rounded-xl border border-line bg-canvas-card px-3 py-2 text-sm font-normal text-ink-950"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>{REPORT_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-ink-900">
              From
              <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="mt-1.5 w-full rounded-xl border border-line bg-canvas-card px-3 py-2 text-sm font-normal text-ink-950" />
            </label>
            <label className="block text-xs font-bold text-ink-900">
              To
              <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="mt-1.5 w-full rounded-xl border border-line bg-canvas-card px-3 py-2 text-sm font-normal text-ink-950" />
            </label>
          </div>
          <fieldset>
            <legend className="text-xs font-bold text-ink-900">Format</legend>
            <div className="mt-1.5 flex gap-2">
              {REPORT_FORMATS.map((f) => (
                <label key={f} className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold ${format === f ? 'border-navy-500 bg-navy-50 text-ink-950' : 'border-line text-ink-500'}`}>
                  <input type="radio" name="format" value={f} checked={format === f} onChange={() => setFormat(f)} className="sr-only" />
                  {f === 'XLSX' ? 'Excel (.xlsx)' : 'CSV'}
                </label>
              ))}
            </div>
          </fieldset>
          {type === 'PARTNER_SCORECARDS' && (
            <p className="text-[11px] text-ink-500">Uses the latest nightly scorecard of each partner within the dates.</p>
          )}
          {error && <p className="text-[11px] font-semibold text-signalRed-700">{error}</p>}
          <button type="submit" disabled={create.isPending} className="btn-royal inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold">
            {create.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Create export
          </button>
          <p className="text-[11px] text-ink-500">Exports build in the background. Downloads are logged in the audit chain.</p>
        </form>
      )}
      <section className={`at-card rounded-2xl p-5 ${canExport ? 'xl:col-span-8' : 'xl:col-span-12'}`}>
        <h2 className="text-sm font-bold text-ink-950">Recent exports</h2>
        {list.isError && <ErrorBox message={list.error.message} />}
        {download.isError && <ErrorBox message={download.error.message} />}
        {list.isPending ? (
          <Skeleton className="mt-3 h-40 w-full rounded-xl" />
        ) : (list.data ?? []).length === 0 ? (
          <p className="mt-3 text-xs text-ink-500">No exports yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {(list.data ?? []).map((r) => (
              <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <b className="text-ink-950">{r.typeLabel}</b>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CHIP[r.status]}`}>{r.status.toLowerCase()}</span>
                    <span className="text-ink-500">{r.format}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-500">
                    {r.from} → {r.to} · {r.requestedByName ?? 'Unknown'} · {new Date(r.createdAt).toLocaleString('en-IN')}
                    {r.rowCount !== null && ` · ${r.rowCount.toLocaleString('en-IN')} rows`}
                  </div>
                  {r.error && <div className="mt-0.5 text-[11px] font-semibold text-signalRed-700">{r.error}</div>}
                </div>
                {r.status === 'DONE' && canExport && (
                  <button
                    type="button"
                    onClick={() => download.mutate(r.id)}
                    disabled={download.isPending}
                    className="inline-flex items-center gap-1.5 self-start rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink-700 hover:bg-canvas-muted sm:self-auto"
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </button>
                )}
                {(r.status === 'QUEUED' || r.status === 'RUNNING') && (
                  <Loader2 className="h-4 w-4 animate-spin self-start text-ink-400 sm:self-auto" aria-label="Building" />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="mt-3 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">{message}</div>
  );
}
