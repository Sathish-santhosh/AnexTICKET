'use client';

/**
 * Admin Command Center: operations sections (live counters, needs action, service performance,
 * people & quality) plus the page header and the scroll-reveal wrapper. Data comes from the
 * existing control-centre, dashboard summary, engineers, scorecards and complaints endpoints.
 */

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlarmClock,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock3,
  FileBarChart,
  Gauge,
  Hourglass,
  KeyRound,
  MapPinned,
  MessageSquareWarning,
  PauseCircle,
  PieChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Star,
  TimerOff,
  Trophy,
  Truck,

  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import {
  SCORE_BAND_LABELS,
  SCORE_BANDS,
  type AdminComplaintSummary,
  type ControlCentreDto,
  type EngineerRow,
  type OpsDashboardDto,
  type PartnerScorecardDto,
  type ScoreBand,
} from '@anexticket/shared';
import { AreaTrend, ChartCard, Donut, RankedBars, SimpleTable, SplitRows, VIZ, VIZ_CRITICAL, type Part } from '@/components/charts';
import { useCountUp } from '@/components/command-visuals';
import { ActionsMenu, TabPills, timeAgo } from '@/components/list-kit';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge, PRODUCT_LABEL } from '@/components/ticket-ui';

/* ───────────────────────── helpers ───────────────────────── */

export function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

function minutesText(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h}h ${r}m` : `${h}h`;
}

const PRIORITY_TEXT: Record<string, string> = { CRITICAL: 'Critical', HIGH: 'High', NORMAL: 'Normal', LOW: 'Low' };

/** Fades + lifts its children in the first time they scroll into view. */
export function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${inView ? 'is-in' : ''} ${className}`} style={{ '--reveal-delay': `${delay}ms` } as React.CSSProperties}>
      {children}
    </div>
  );
}

/** Card title row used by every new section, so the page reads as one system. */
export function SectionTitle({
  icon: Icon,
  title,
  subtitle,
  href,
  linkLabel = 'View all',
  aside,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: React.ReactNode;
  href?: string;
  linkLabel?: string;
  aside?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-navy-50 text-navy-800">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-ink-500">{subtitle}</p>}
        </div>
      </div>
      {aside}
      {href && (
        <Link href={href} className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold text-royal-700 hover:underline">
          {linkLabel} <ArrowRight className="h-[15px] w-[15px]" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/* ───────────────────────── header ───────────────────────── */

function greeting(h: number): string {
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardHeader({
  name,
  days,
  onDays,
  onRefresh,
  refreshing,
  updatedAt,
  apiUp,
  canAddPartner,
  showDays,
}: {
  name: string | null;
  days: number;
  onDays: (d: number) => void;
  onRefresh: () => void;
  refreshing: boolean;
  updatedAt: number | null;
  apiUp: boolean | null;
  canAddPartner: boolean;
  showDays: boolean;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const istHour = now ? Number(now.toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' })) : 9;
  const first = name?.trim().split(/\s+/)[0] ?? '';

  return (
    <div className="bento-enter flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-ink-500">
          {now && (
            <span className="tabular-nums">
              {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })} ·{' '}
              {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST
            </span>
          )}
          {apiUp !== null && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${apiUp ? 'chip-teal' : 'bg-signalRed-50 text-signalRed-700'}`}
            >
              <i className={`inline-block h-[7px] w-[7px] rounded-full ${apiUp ? 'live-dot bg-tealBrand' : 'alert-dot bg-signalRed-600'}`} />
              {apiUp ? 'All systems live' : 'API not reachable'}
            </span>
          )}
          {updatedAt && <span>Updated {timeAgo(new Date(updatedAt).toISOString())}</span>}
        </div>
        <h1 className="mt-1 text-xl font-extrabold tracking-[-0.02em] text-ink-950 sm:text-2xl">
          {greeting(istHour)}
          {first ? `, ${first}` : ''}
        </h1>
        <p className="text-[13px] text-ink-500">Requests, SLAs, partners and engineers across India, live.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showDays && (
          <TabPills
            label="Time window"
            value={String(days)}
            onChange={(v) => onDays(Number(v))}
            options={[7, 30, 90].map((n) => ({ value: String(n), label: `${n} days` }))}
          />
        )}
        <button type="button" onClick={onRefresh} className="btn-ghost h-9 px-3 text-xs" aria-label="Refresh dashboard">
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
        </button>
        <ActionsMenu
          items={[
            { label: 'Add partner', icon: Plus, href: '/partners?add=1', hidden: !canAddPartner },
            { label: 'Service requests', icon: ClipboardList, href: '/requests' },
            { label: 'Control centre', icon: Activity, href: '/control-centre' },
            { label: 'Reports', icon: FileBarChart, href: '/reports' },
          ]}
        />
      </div>
    </div>
  );
}

/* ───────────────────────── live operations ───────────────────────── */

type Tone = 'navy' | 'teal' | 'red' | 'orange' | 'green' | 'ink';
const TONE: Record<Tone, { icon: string; bar: string }> = {
  navy: { icon: 'bg-navy-50 text-navy-800', bar: 'bg-navy-700' },
  teal: { icon: 'bg-tealBrand-50 text-tealBrand-700', bar: 'bg-tealBrand-600' },
  red: { icon: 'bg-signalRed-50 text-signalRed-700', bar: 'bg-signalRed-600' },
  orange: { icon: 'bg-coral-50 text-coral-700', bar: 'bg-coral-500' },
  green: { icon: 'bg-signalGreen-50 text-signalGreen-700', bar: 'bg-signalGreen-600' },
  ink: { icon: 'bg-canvas-muted text-ink-700', bar: 'bg-ink-400' },
};

interface LiveTile {
  key: string;
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  tone: Tone;
  href: string;
  alert?: boolean;
}

function TodayRing({ created, completed }: { created: number; completed: number }) {
  const size = 132;
  const stroke = 12;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const pctDone = created > 0 ? Math.min(100, Math.round((completed / created) * 100)) : completed > 0 ? 100 : 0;
  const shown = useCountUp(pctDone);
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--teal)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(pctDone / 100) * C} ${C}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="arc-draw"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular-nums text-[26px] font-extrabold leading-none text-ink-950">{shown}%</span>
        <span className="mt-1 text-[10.5px] font-semibold text-ink-500">closed vs new</span>
      </div>
    </div>
  );
}

export function LiveOpsRow({ data, loading }: { data: ControlCentreDto | undefined; loading: boolean }) {
  const c = data?.counters;
  const tiles: LiveTile[] = [
    { key: 'open', label: 'Open requests', value: c?.open ?? 0, hint: 'not finished yet', icon: ClipboardList, tone: 'navy', href: '/requests?status=OPEN' },
    {
      key: 'waiting',
      label: 'Waiting for a partner',
      value: c?.waitingAllocation ?? 0,
      hint: 'needs allocation',
      icon: Hourglass,
      tone: c?.waitingAllocation ? 'orange' : 'ink',
      href: '/requests?status=ADMIN_TRIAGE',
      alert: Boolean(c?.waitingAllocation),
    },
    { key: 'field', label: 'Engineers in the field', value: c?.inField ?? 0, hint: 'on the way or working', icon: Truck, tone: 'teal', href: '/control-centre' },
    { key: 'hold', label: 'On hold', value: c?.onHold ?? 0, hint: 'waiting for parts or customer', icon: PauseCircle, tone: c?.onHold ? 'orange' : 'ink', href: '/requests?status=ON_HOLD' },
    { key: 'otp', label: 'Waiting for OTP', value: c?.awaitingOtp ?? 0, hint: 'work done, customer to confirm', icon: KeyRound, tone: 'ink', href: '/requests?status=PENDING_CONFIRMATION' },
    {
      key: 'breached',
      label: 'SLA missed',
      value: c?.slaBreached ?? 0,
      hint: 'open and past a deadline',
      icon: TimerOff,
      tone: c?.slaBreached ? 'red' : 'green',
      href: '/requests?sla=BREACHED',
      alert: Boolean(c?.slaBreached),
    },
    { key: 'soon', label: 'Due within the hour', value: c?.slaDueSoon ?? 0, hint: 'act before it is late', icon: AlarmClock, tone: c?.slaDueSoon ? 'orange' : 'ink', href: '/control-centre' },
    {
      key: 'complaints',
      label: 'Complaints overdue',
      value: c?.complaintsOverdue ?? 0,
      hint: `${c?.disputed ?? 0} disputed in total`,
      icon: MessageSquareWarning,
      tone: c?.complaintsOverdue ? 'red' : 'ink',
      href: '/complaints?overdue=1',
      alert: Boolean(c?.complaintsOverdue),
    },
  ];

  return (
    <section aria-label="Live operations" className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t, i) => {
          const tone = TONE[t.tone];
          const Icon = t.icon;
          return (
            <Link
              key={t.key}
              href={t.href}
              className={`at-card lift bento-enter group relative overflow-hidden p-4 stagger-${(i % 6) + 1}`}
              aria-label={`${t.label}: ${t.value}. ${t.hint}`}
            >
              <span className={`absolute inset-x-0 top-0 h-[3px] ${tone.bar} bar-grow-x`} aria-hidden="true" />
              <div className="flex items-start justify-between gap-2">
                <span className="text-[12px] font-semibold leading-tight text-ink-500">{t.label}</span>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${tone.icon}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                {loading ? (
                  <Skeleton className="h-8 w-14 rounded-lg" />
                ) : (
                  <b className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.02em] text-ink-950">
                    <Num value={t.value} />
                  </b>
                )}
                {t.alert && !loading && <i className="alert-dot inline-block h-2 w-2 rounded-full bg-signalRed-600" aria-hidden="true" />}
              </div>
              <span className="mt-1.5 flex items-center justify-between text-[11px] text-ink-500">
                {t.hint}
                <ArrowRight className="h-3.5 w-3.5 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </div>

      <div className="at-card bento-enter stagger-3 flex flex-col items-center justify-between gap-3 p-5 text-center">
        <div className="flex w-full items-center justify-between">
          <span className="text-[13px] font-bold text-ink-950">Today</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">
            <i className="live-dot inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" /> live
          </span>
        </div>
        {loading ? <Skeleton className="h-[132px] w-[132px] rounded-full" /> : <TodayRing created={c?.createdToday ?? 0} completed={c?.completedToday ?? 0} />}
        <div className="grid w-full grid-cols-2 gap-2">
          <div className="rounded-xl bg-canvas-well p-2.5">
            <div className="tabular-nums text-lg font-extrabold text-ink-950">
              <Num value={c?.createdToday ?? 0} />
            </div>
            <div className="text-[11px] text-ink-500">new today</div>
          </div>
          <div className="rounded-xl bg-canvas-well p-2.5">
            <div className="tabular-nums text-lg font-extrabold text-tealBrand-700">
              <Num value={c?.completedToday ?? 0} />
            </div>
            <div className="text-[11px] text-ink-500">closed today</div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── needs action ───────────────────────── */

const REASON_TONE = (reason: string) =>
  /BREACH|OVERDUE|MISSED|LATE/i.test(reason)
    ? 'bg-signalRed-50 text-signalRed-700'
    : /SOON|DUE/i.test(reason)
      ? 'bg-coral-50 text-coral-700'
      : 'bg-navy-50 text-navy-800';

export function NeedsActionCard({ data, loading }: { data: ControlCentreDto | undefined; loading: boolean }) {
  const items = (data?.needsAction ?? []).slice(0, 6);
  const total = data?.needsAction.length ?? 0;
  return (
    <div className="at-card flex h-full flex-col p-5">
      <SectionTitle
        icon={ShieldAlert}
        title="Needs action now"
        subtitle={loading ? 'Loading…' : total ? `${total} request${total === 1 ? '' : 's'} need someone to step in` : 'Nothing is waiting on you'}
        href="/control-centre"
        linkLabel="Control centre"
      />
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-canvas-well p-6 text-center">
          <CheckCircle2 className="h-8 w-8 text-tealBrand-600" aria-hidden="true" />
          <p className="text-sm font-bold text-ink-950">All clear</p>
          <p className="text-[12px] text-ink-500">No missed SLAs, stuck allocations or overdue complaints.</p>
        </div>
      ) : (
        <ul className="grid gap-2 xl:grid-cols-2">
          {items.map((i, idx) => (
            <li key={i.ticketId} className="row-in" style={{ animationDelay: `${idx * 60}ms` }}>
              <Link
                href={`/requests/${i.ticketId}`}
                className="lift flex items-center gap-3 rounded-xl border border-line bg-canvas-card px-3 py-2.5 hover:border-navy-100"
              >
                <PriorityBadge priority={i.priority} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[12px] font-bold text-navy-900">#{i.ticketNo}</span>
                    <span className="truncate text-[12.5px] font-semibold text-ink-950">{i.issueName}</span>
                  </div>
                  <div className="truncate text-[11px] text-ink-500">
                    {i.city} {i.pincode} · {i.partnerName ?? 'No partner yet'}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${REASON_TONE(i.reason)}`}>{i.reasonLabel}</span>
                  <span className="text-[10.5px] text-ink-500">{timeAgo(i.since)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ───────────────────────── service performance ───────────────────────── */

const ADMIN_STATUS_BUCKETS: Array<{ key: string; label: string; statuses: string[]; color: string }> = [
  { key: 'new', label: 'Not started yet', statuses: ['CREATED', 'ADMIN_TRIAGE', 'REOPENED', 'ALLOCATED'], color: VIZ[1] },
  { key: 'field', label: 'Engineer working', statuses: ['ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS'], color: VIZ[0] },
  { key: 'hold', label: 'On hold', statuses: ['ON_HOLD'], color: VIZ[3] },
  { key: 'otp', label: 'Waiting for OTP', statuses: ['PENDING_CONFIRMATION'], color: VIZ[4] },
  { key: 'done', label: 'Completed', statuses: ['COMPLETED', 'CLOSED'], color: VIZ[2] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['CANCELLED'], color: VIZ[5] },
];

function dayLabel(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

function MiniStat({ icon: Icon, label, value, hint, tone = 'ink' }: { icon: LucideIcon; label: string; value: React.ReactNode; hint?: string; tone?: Tone }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas-card p-3">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${TONE[tone].icon}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <div className="truncate text-[11.5px] font-semibold text-ink-500">{label}</div>
        <div className="tabular-nums text-lg font-extrabold leading-tight text-ink-950">{value}</div>
        {hint && <div className="truncate text-[10.5px] text-ink-500">{hint}</div>}
      </div>
    </div>
  );
}

export function ServicePerformance({ data, loading, days }: { data: OpsDashboardDto | undefined; loading: boolean; days: number }) {
  const t = data?.totals;
  const statusParts: Part[] = ADMIN_STATUS_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    color: b.color,
    value: (data?.byStatus ?? []).filter((s) => b.statuses.includes(s.status)).reduce((n, s) => n + s.count, 0),
  }));
  const statusTotal = statusParts.reduce((n, p) => n + p.value, 0);
  const trend = (data?.daily ?? []).map((d) => ({ key: d.date, label: dayLabel(d.date), values: [d.created, d.completed] }));
  const slaRows = (data?.byPriority ?? [])
    .filter((p) => p.created > 0)
    .map((p) => ({
      key: p.priority,
      label: PRIORITY_TEXT[p.priority] ?? p.priority,
      tipLabel: PRIORITY_TEXT[p.priority] ?? p.priority,
      values: [Math.max(0, p.created - p.breached), p.breached] as [number, number],
    }));
  const stateRows = [...(data?.byState ?? [])]
    .sort((a, b) => b.open - a.open || b.created - a.created)
    .slice(0, 8)
    .map((s) => ({ key: s.state, label: s.state || 'Unknown', value: s.open, hint: s.breached ? `${s.breached} missed SLA` : undefined }));
  const productRows = [...(data?.byProduct ?? [])]
    .sort((a, b) => b.created - a.created)
    .map((p) => ({ key: p.code, label: PRODUCT_LABEL[p.code as keyof typeof PRODUCT_LABEL] ?? p.code, value: p.created, hint: `${p.completed} completed` }));
  const top = (data?.topPartners ?? []).slice(0, 6);

  return (
    <section aria-label="Service performance" className="space-y-4">
      <Reveal>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <MiniStat icon={ClipboardList} label={`New · ${days} days`} value={loading ? '…' : <Num value={t?.created ?? 0} />} tone="navy" />
          <MiniStat icon={CheckCircle2} label="Completed" value={loading ? '…' : <Num value={t?.completed ?? 0} />} hint={t ? `${t.cancelled} cancelled` : undefined} tone="green" />
          <MiniStat
            icon={Gauge}
            label="SLA met"
            value={t?.slaMetPct == null ? '—' : `${t.slaMetPct}%`}
            hint="finished inside the SLA"
            tone={t?.slaMetPct == null ? 'ink' : t.slaMetPct >= 90 ? 'green' : t.slaMetPct >= 75 ? 'orange' : 'red'}
          />
          <MiniStat icon={Clock3} label="Avg time to finish" value={minutesText(t?.avgCompleteMinutes ?? null)} hint="created → completed" tone="teal" />
          <MiniStat icon={Star} label="Customer rating" value={t?.avgRating == null ? '—' : `${t.avgRating.toFixed(1)} ★`} hint={`${t?.ratedCount ?? 0} ratings`} tone="orange" />
          <MiniStat icon={MessageSquareWarning} label="Complaints" value={loading ? '…' : <Num value={t?.complaints ?? 0} />} hint={`raised in ${days} days`} tone={t?.complaints ? 'red' : 'ink'} />
        </div>
      </Reveal>

      <div className="grid gap-4 xl:grid-cols-3">
        <Reveal className="xl:col-span-2">
          <ChartCard
            title="New vs completed requests"
            subtitle={`Per day, last ${days} days (IST)`}
            icon={BarChart3}
            table={<SimpleTable head={['Day', 'New', 'Completed']} rows={(data?.daily ?? []).map((d) => [dayLabel(d.date), d.created, d.completed])} />}
          >
            {data ? (
              <AreaTrend
                data={trend}
                series={[
                  { name: 'New', color: VIZ[0] },
                  { name: 'Completed', color: VIZ[2] },
                ]}
              />
            ) : (
              <Skeleton className="h-56 rounded-xl" />
            )}
          </ChartCard>
        </Reveal>
        <Reveal delay={80}>
          <ChartCard
            title="Where requests stand"
            subtitle={`Requests raised in ${days} days`}
            icon={PieChart}
            table={<SimpleTable head={['Status', 'Requests']} rows={statusParts.map((p) => [p.label, p.value])} />}
          >
            {data ? statusTotal ? <Donut parts={statusParts} centerLabel="requests" /> : <p className="text-xs text-ink-500">No requests in this window.</p> : <Skeleton className="h-48 rounded-xl" />}
          </ChartCard>
        </Reveal>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Reveal>
          <ChartCard
            title="SLA by priority"
            subtitle="Inside the SLA vs missed"
            icon={TimerOff}
            table={<SimpleTable head={['Priority', 'On time', 'Missed']} rows={slaRows.map((r) => [r.tipLabel, r.values[0], r.values[1]])} />}
          >
            {data ? (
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
        </Reveal>
        <Reveal delay={80}>
          <ChartCard
            title="Open requests by state"
            subtitle="Top 8 states right now"
            icon={MapPinned}
            table={<SimpleTable head={['State', 'Open', 'Missed SLA']} rows={(data?.byState ?? []).map((s) => [s.state, s.open, s.breached])} />}
          >
            {data ? <RankedBars rows={stateRows} color={VIZ[1]} unit="open" emptyText="No open requests." /> : <Skeleton className="h-40 rounded-xl" />}
          </ChartCard>
        </Reveal>
        <Reveal delay={160}>
          <ChartCard
            title="By product line"
            subtitle={`New requests in ${days} days`}
            icon={Wrench}
            table={<SimpleTable head={['Product', 'New', 'Completed']} rows={(data?.byProduct ?? []).map((p) => [p.code, p.created, p.completed])} />}
          >
            {data ? <RankedBars rows={productRows} color={VIZ[0]} unit="requests" emptyText="No requests in this window." /> : <Skeleton className="h-40 rounded-xl" />}
          </ChartCard>
        </Reveal>
      </div>

      <Reveal>
        <div className="at-card overflow-hidden p-5">
          <SectionTitle icon={Trophy} title="Busiest partners" subtitle={`Most requests in the last ${days} days`} href="/scorecards" linkLabel="Scorecards" />
          {!data ? (
            <Skeleton className="h-32 rounded-xl" />
          ) : top.length === 0 ? (
            <p className="text-xs text-ink-500">No partner got a request in this window.</p>
          ) : (
            <div className="custom-scrollbar overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-[11px] font-bold uppercase tracking-wide text-ink-500">
                    <th className="py-2 pr-3">Partner</th>
                    <th className="py-2 pr-3 text-right">Assigned</th>
                    <th className="py-2 pr-3">Completed</th>
                    <th className="py-2 pr-3 text-right">Missed SLA</th>
                    <th className="py-2 text-right">Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {top.map((p, idx) => {
                    const done = p.assigned ? Math.round((p.completed / p.assigned) * 100) : 0;
                    return (
                      <tr key={p.partnerId} className="row-in border-b border-line/60 last:border-0" style={{ animationDelay: `${idx * 50}ms` }}>
                        <td className="py-2.5 pr-3">
                          <Link href={`/partners/${p.partnerId}`} className="font-semibold text-ink-950 hover:underline">
                            {p.name}
                          </Link>
                          <span className="ml-2 rounded-full bg-canvas-muted px-1.5 py-0.5 text-[10px] font-bold text-ink-700">Tier {p.tier}</span>
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right font-semibold">{p.assigned}</td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-canvas-well">
                              <div className="bar-grow-x h-full rounded-full bg-tealBrand-600" style={{ width: `${done}%` }} />
                            </div>
                            <span className="tabular-nums text-[11.5px] text-ink-700">
                              {p.completed} ({done}%)
                            </span>
                          </div>
                        </td>
                        <td className={`tabular-nums py-2.5 pr-3 text-right font-semibold ${p.breached ? 'text-signalRed-700' : 'text-ink-500'}`}>{p.breached}</td>
                        <td className="tabular-nums py-2.5 text-right">{p.avgRating == null ? '—' : `${p.avgRating.toFixed(1)} ★`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Reveal>
    </section>
  );
}

/* ───────────────────────── people & quality ───────────────────────── */

function Segments({ parts }: { parts: Array<{ key: string; label: string; value: number; cls: string }> }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-canvas-well" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => <div key={p.key} className={`bar-grow-x h-full ${p.cls}`} style={{ width: `${(p.value / total) * 100}%` }} title={`${p.label}: ${p.value}`} />)}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-ink-700">
              <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${p.cls}`} aria-hidden="true" />
              <span className="truncate">{p.label}</span>
            </span>
            <b className="tabular-nums text-ink-950">{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const BAND_CLS: Record<ScoreBand, string> = {
  TOP: 'bg-tealBrand-600',
  GOOD: 'bg-navy-700',
  WATCH: 'bg-coral-500',
  ACTION: 'bg-signalRed-600',
  NEW: 'bg-ink-300',
};

export function PeopleQuality({
  engineers,
  engineersLoading,
  scorecards,
  scorecardsLoading,
  complaints,
  complaintsLoading,
}: {
  engineers: EngineerRow[] | null;
  engineersLoading: boolean;
  scorecards: PartnerScorecardDto[] | null;
  scorecardsLoading: boolean;
  complaints: AdminComplaintSummary | null;
  complaintsLoading: boolean;
}) {
  const showEng = engineers !== null || engineersLoading;
  const showScore = scorecards !== null || scorecardsLoading;
  const showComplaints = complaints !== null || complaintsLoading;
  if (!showEng && !showScore && !showComplaints) return null;

  const eng = engineers ?? [];
  const count = (s: string) => eng.filter((e) => e.verificationStatus === s).length;
  const busy = eng.filter((e) => (e.openJobs ?? 0) > 0 && e.verificationStatus === 'VERIFIED').length;
  const cards = scorecards ?? [];
  const scored = cards.filter((c) => c.score !== null);
  const avgScore = scored.length ? Math.round(scored.reduce((n, c) => n + (c.score ?? 0), 0) / scored.length) : null;

  return (
    <section aria-label="People and quality" className="grid gap-4 lg:grid-cols-3">
      {showEng && (
        <Reveal>
          <div className="at-card flex h-full flex-col p-5">
            <SectionTitle icon={Users} title="Engineers" subtitle={`${eng.length} across all partners`} href="/engineers" />
            {engineersLoading && !engineers ? (
              <Skeleton className="h-28 rounded-xl" />
            ) : (
              <>
                <div className="mb-3 flex items-baseline gap-2">
                  <span className="tabular-nums text-[30px] font-extrabold tracking-[-0.03em] text-ink-950">
                    <Num value={count('VERIFIED')} />
                  </span>
                  <span className="text-[13px] font-semibold text-ink-500">verified · {busy} on a job now</span>
                </div>
                <Segments
                  parts={[
                    { key: 'v', label: 'Verified', value: count('VERIFIED'), cls: 'bg-tealBrand-600' },
                    { key: 'p', label: 'Waiting', value: count('PENDING'), cls: 'bg-coral-500' },
                    { key: 'r', label: 'Rejected', value: count('REJECTED'), cls: 'bg-signalRed-600' },
                    { key: 's', label: 'Suspended', value: count('SUSPENDED'), cls: 'bg-ink-400' },
                  ]}
                />
                {count('PENDING') > 0 && (
                  <Link href="/engineers?tab=PENDING" className="mt-auto pt-3 text-[12px] font-semibold text-coral-700 hover:underline">
                    {count('PENDING')} waiting for their partner to verify →
                  </Link>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}

      {showScore && (
        <Reveal delay={80}>
          <div className="at-card flex h-full flex-col p-5">
            <SectionTitle icon={Trophy} title="Partner scorecards" subtitle={avgScore === null ? 'No scores yet' : `Average score ${avgScore} / 100`} href="/scorecards" />
            {scorecardsLoading && !scorecards ? (
              <Skeleton className="h-28 rounded-xl" />
            ) : (
              <>
                <div className="mb-3 flex items-baseline gap-2">
                  <span className="tabular-nums text-[30px] font-extrabold tracking-[-0.03em] text-ink-950">
                    <Num value={cards.filter((c) => c.band === 'TOP').length} />
                  </span>
                  <span className="text-[13px] font-semibold text-ink-500">top performers</span>
                </div>
                <Segments parts={SCORE_BANDS.map((b) => ({ key: b, label: SCORE_BAND_LABELS[b], value: cards.filter((c) => c.band === b).length, cls: BAND_CLS[b] }))} />
                {cards.some((c) => c.band === 'ACTION') && (
                  <Link href="/scorecards" className="mt-auto pt-3 text-[12px] font-semibold text-signalRed-700 hover:underline">
                    {cards.filter((c) => c.band === 'ACTION').length} partner(s) need action →
                  </Link>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}

      {showComplaints && (
        <Reveal delay={160}>
          <div className="at-card flex h-full flex-col p-5">
            <SectionTitle
              icon={MessageSquareWarning}
              title="Complaints"
              subtitle={complaints?.avgResolveHours == null ? 'Customer complaints' : `Resolved in ${complaints.avgResolveHours} h on average`}
              href="/complaints"
            />
            {complaintsLoading && !complaints ? (
              <Skeleton className="h-28 rounded-xl" />
            ) : (
              <>
                <div className="mb-3 flex items-baseline gap-2">
                  <span className={`tabular-nums text-[30px] font-extrabold tracking-[-0.03em] ${complaints?.overdue ? 'text-signalRed-700' : 'text-ink-950'}`}>
                    <Num value={complaints?.overdue ?? 0} />
                  </span>
                  <span className="text-[13px] font-semibold text-ink-500">overdue · {complaints?.last30d ?? 0} in 30 days</span>
                </div>
                <Segments
                  parts={[
                    { key: 'o', label: 'Open', value: complaints?.open ?? 0, cls: 'bg-signalRed-600' },
                    { key: 'a', label: 'Acknowledged', value: complaints?.acknowledged ?? 0, cls: 'bg-coral-500' },
                    { key: 'r', label: 'Resolved', value: complaints?.resolved ?? 0, cls: 'bg-tealBrand-600' },
                  ]}
                />
                {(complaints?.byCategory ?? []).filter((c) => c.unresolved > 0).length > 0 && (
                  <p className="mt-auto pt-3 text-[11.5px] text-ink-500">
                    Most unresolved:{' '}
                    <b className="text-ink-950">
                      {[...(complaints?.byCategory ?? [])].sort((a, b) => b.unresolved - a.unresolved)[0]?.label}
                    </b>
                  </p>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}
    </section>
  );
}


