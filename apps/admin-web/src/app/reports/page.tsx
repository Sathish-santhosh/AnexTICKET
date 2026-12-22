'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { BarChart3, Download, FileSpreadsheet, Loader2, MapPinOff } from 'lucide-react';
import {
  DASHBOARD_RANGES,
  REPORT_FORMATS,
  REPORT_TYPES,
  REPORT_TYPE_LABELS,
  createReportSchema,
  type OpsDashboardDto,
  type ReportFormat,
  type ReportJobDto,
  type ReportType,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge } from '@/components/ticket-ui';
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <BarChart3 className="h-6 w-6 text-navy-900" /> Reports
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">Service performance, coverage gaps and Excel/CSV exports.</p>
          </div>
          {active !== 'EXPORTS' && active && (
            <div className="flex gap-1.5" role="group" aria-label="Period">
              {DASHBOARD_RANGES.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  aria-pressed={days === d}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                    days === d ? 'bg-navy-900 text-white' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50'
                  }`}
                >
                  {d} days
                </button>
              ))}
            </div>
          )}
        </div>

        {user && visible.length === 0 && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view reports (needs dashboard:admin_read or reports:read).
          </div>
        )}

        <div className="flex flex-wrap gap-2" role="tablist">
          {visible.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active === t.value}
              onClick={() => setTab(t.value)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                active === t.value ? 'bg-navy-900 text-white shadow-royal' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {active === 'OVERVIEW' && <Overview days={days} enabled={canDash} />}
        {active === 'GAPS' && <Gaps days={days} enabled={canDash} />}
        {active === 'EXPORTS' && <Exports canExport={canExport} />}
      </div>
    </AdminShell>
  );
}

function Overview({ days, enabled }: { days: number; enabled: boolean }) {
  const q = useOpsSummaryQuery(days, enabled);
  if (q.isPending) return <Skeleton className="h-80 w-full rounded-2xl" />;
  if (q.isError) return <ErrorBox message={q.error.message} />;
  const d = q.data;
  const tiles = [
    { label: 'Raised', value: d.totals.created.toLocaleString('en-IN') },
    { label: 'Completed', value: d.totals.completed.toLocaleString('en-IN') },
    { label: 'Completed within SLA', value: d.totals.slaMetPct === null ? '—' : `${d.totals.slaMetPct}%` },
    { label: 'Average time to complete', value: fmtMinutes(d.totals.avgCompleteMinutes) },
    { label: 'Average rating', value: d.totals.avgRating === null ? '—' : `${d.totals.avgRating} ★ (${d.totals.ratedCount})` },
    { label: 'Complaints', value: d.totals.complaints.toLocaleString('en-IN') },
    { label: 'Cancelled', value: d.totals.cancelled.toLocaleString('en-IN') },
  ];
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7" aria-label="Period totals">
        {tiles.map((t) => (
          <div key={t.label} className="at-card rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-ink-500">{t.label}</div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-ink-950">{t.value}</div>
          </div>
        ))}
      </section>
      <TrendChart d={d} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="at-card rounded-2xl p-5 xl:col-span-4">
          <h2 className="text-sm font-bold text-ink-950">By priority</h2>
          <table className="mt-3 w-full text-xs">
            <thead className="text-left text-[11px] text-ink-500">
              <tr>
                <th className="py-1.5 font-semibold">Priority</th>
                <th className="py-1.5 text-right font-semibold">Raised</th>
                <th className="py-1.5 text-right font-semibold">SLA missed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.byPriority.map((p) => (
                <tr key={p.priority}>
                  <td className="py-2"><PriorityBadge priority={p.priority} /></td>
                  <td className="py-2 text-right tabular-nums text-ink-950">{p.created}</td>
                  <td className={`py-2 text-right tabular-nums ${p.breached ? 'font-bold text-signalRed-700' : 'text-ink-700'}`}>
                    {p.breached}
                    {p.created > 0 && <span className="ml-1 font-normal text-ink-500">({Math.round((p.breached / p.created) * 100)}%)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="at-card rounded-2xl p-5 xl:col-span-8">
          <h2 className="text-sm font-bold text-ink-950">By state</h2>
          {d.byState.length === 0 ? (
            <p className="mt-3 text-xs text-ink-500">No requests in this period.</p>
          ) : (
            <div className="mt-3 max-h-[320px] overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-canvas-card text-left text-[11px] text-ink-500">
                  <tr>
                    <th className="py-1.5 font-semibold">State</th>
                    <th className="py-1.5 text-right font-semibold">Open now</th>
                    <th className="py-1.5 text-right font-semibold">Raised</th>
                    <th className="py-1.5 text-right font-semibold">SLA missed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.byState.map((s) => (
                    <tr key={s.state}>
                      <td className="py-2 font-semibold text-ink-950">{s.state}</td>
                      <td className="py-2 text-right tabular-nums text-ink-950">{s.open}</td>
                      <td className="py-2 text-right tabular-nums text-ink-700">{s.created}</td>
                      <td className={`py-2 text-right tabular-nums ${s.breached ? 'font-bold text-signalRed-700' : 'text-ink-700'}`}>{s.breached}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Daily raised vs completed, as paired bars (SVG, no chart library). */
function TrendChart({ d }: { d: OpsDashboardDto }) {
  const max = Math.max(1, ...d.daily.map((x) => Math.max(x.created, x.completed)));
  const W = 900;
  const H = 180;
  const step = W / d.daily.length;
  const bar = Math.max(2, Math.min(14, step / 2 - 2));
  const labelEvery = Math.ceil(d.daily.length / 10);
  return (
    <section className="at-card rounded-2xl p-5" aria-labelledby="trend-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="trend-title" className="text-sm font-bold text-ink-950">Raised and completed per day</h2>
        <div className="flex gap-3 text-[11px] text-ink-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-navy-700" /> Raised</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-tealBrand-600" /> Completed</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="mt-3 h-auto w-full" role="img" aria-label={`Daily raised and completed requests over ${d.days} days`}>
        <line x1={0} x2={W} y1={H} y2={H} className="stroke-line" />
        {d.daily.map((x, i) => {
          const cx = i * step + step / 2;
          const h1 = (x.created / max) * (H - 8);
          const h2 = (x.completed / max) * (H - 8);
          return (
            <g key={x.date}>
              <title>{`${x.date}: ${x.created} raised, ${x.completed} completed`}</title>
              <rect x={cx - bar - 1} y={H - h1} width={bar} height={h1} rx={2} className="fill-navy-700" />
              <rect x={cx + 1} y={H - h2} width={bar} height={h2} rx={2} className="fill-tealBrand-600" />
              {i % labelEvery === 0 && (
                <text x={cx} y={H + 15} textAnchor="middle" className="fill-ink-500 text-[10px]">
                  {x.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </section>
  );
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
