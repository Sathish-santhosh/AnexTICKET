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
  Building2,
  AreaChart,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  FileBarChart,
  FilePlus2,
  Hourglass,
  KeyRound,
  LineChart,
  Layers,
  MapPinned,
  MessageSquareWarning,
  PauseCircle,
  PieChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Timer,
  TimerOff,
  Trophy,
  Truck,
  UserCog,

  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_SCORECARD_RULES,
  SCORE_BAND_LABELS,
  SCORE_BANDS,
  type AdminComplaintSummary,
  type AdminPartnerRow,
  type ControlCentreDto,
  type CoverageGapDto,
  type EngineerRow,
  type OpsDashboardDto,
  type PartnerScorecardDto,
  type ScoreBand,
  type TrendBucket,
  TREND_BUCKETS,
} from '@anexticket/shared';
import { AreaTrend, ChartCard, Donut, RankedBars, SimpleTable, VIZ, type Part, type TrendVariant } from '@/components/charts';
import { useOpsTrendQuery } from '@/lib/ops-hooks';
import { useCountUp } from '@/components/command-visuals';
import { ActionsMenu, TabPills, timeAgo } from '@/components/list-kit';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge } from '@/components/ticket-ui';

/* ───────────────────────── helpers ───────────────────────── */

export function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}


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
        <p className="text-[13px] text-ink-500">Requests, target times, partners and engineers across India, live.</p>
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

export type Tone = 'navy' | 'teal' | 'red' | 'orange' | 'green' | 'ink';
const TONE: Record<Tone, { icon: string }> = {
  navy: { icon: 'bg-navy-50 text-navy-800' },
  teal: { icon: 'bg-tealBrand-50 text-tealBrand-700' },
  red: { icon: 'bg-signalRed-50 text-signalRed-700' },
  orange: { icon: 'bg-coral-50 text-coral-700' },
  green: { icon: 'bg-signalGreen-50 text-signalGreen-700' },
  ink: { icon: 'bg-canvas-muted text-ink-700' },
};

export interface FlowStage {
  key: string;
  label: string;
  hint: string;
  value: number;
  icon: LucideIcon;
  tone: Tone;
  /** No href when no list view matches the count (e.g. closed today) */
  href?: string;
  pulse?: boolean;
}

function TodayRing({ created, completed, size = 112 }: { created: number; completed: number; size?: number }) {
  const stroke = 11;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const pctDone = created > 0 ? Math.min(100, Math.round((completed / created) * 100)) : completed > 0 ? 100 : 0;
  const shown = useCountUp(pctDone);
  const idle = created === 0 && completed === 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        {pctDone > 0 && (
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
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular-nums text-[22px] font-extrabold leading-none text-ink-950">{idle ? '—' : `${shown}%`}</span>
        <span className="mt-1 text-[10px] font-semibold text-ink-500">{idle ? 'nothing yet today' : 'closed vs new'}</span>
      </div>
    </div>
  );
}

/** Track between two flow stages; marches (and carries a dot) while work sits upstream. */
function FlowConnector({ active }: { active: boolean }) {
  return (
    <div className="relative hidden min-w-[18px] flex-1 md:block" aria-hidden="true">
      {/* Centre = 36px (node md:p-2 + half of the md:h-14 icon) so the line runs through the icons */}
      <div className={`flow-track mt-[34.5px] h-[3px] rounded-full ${active ? 'is-active' : ''}`} />
      {active && (
        <span className="flow-dot-lane">
          <span className="flow-dot" />
        </span>
      )}
    </div>
  );
}

function FlowNode({ s, loading, index }: { s: FlowStage; loading: boolean; index: number }) {
  const Icon = s.icon;
  const linked = Boolean(s.href);
  const Tag: React.ElementType = linked ? Link : 'div';
  return (
    <Tag
      {...(linked ? { href: s.href } : { role: 'group' })}
      className={`flow-node bento-enter group relative z-[1] grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 rounded-2xl border border-line bg-canvas-card p-2.5 text-left md:flex md:w-[96px] md:flex-col md:items-center md:gap-1.5 md:border-0 md:bg-transparent md:p-2 md:text-center lg:w-[108px] stagger-${index + 1} ${linked ? 'is-link' : ''}`}
      aria-label={loading ? `${s.label}: loading` : `${s.label}: ${s.value}. ${s.hint}`}
    >
      <span
        className={`flow-icon relative row-span-3 flex h-11 w-11 items-center justify-center rounded-xl ring-4 ring-canvas-card transition-transform duration-300 md:h-14 md:w-14 md:rounded-2xl ${linked ? 'group-hover:-translate-y-1 group-hover:scale-105' : ''} ${TONE[s.tone].icon}`}
      >
        <Icon className="h-5 w-5 md:h-6 md:w-6" aria-hidden="true" />
        {s.pulse && s.value > 0 && <span className="alert-dot absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-signalRed-600" />}
      </span>
      {loading ? (
        <Skeleton className="h-6 w-10 rounded-lg md:mt-1 md:h-7" />
      ) : (
        <b className="tabular-nums text-[22px] font-extrabold leading-none tracking-[-0.02em] text-ink-950 md:mt-1 md:text-[26px]">
          <Num value={s.value} />
        </b>
      )}
      <span className={`text-[12px] font-bold leading-tight text-ink-950 ${linked ? 'group-hover:text-royal-700' : ''}`}>{s.label}</span>
      <span className="text-[10.5px] leading-tight text-ink-500">{s.hint}</span>
    </Tag>
  );
}

/** Request journey line: stages joined by tracks that march while work sits upstream. */
export function JourneyFlow({ stages, loading }: { stages: FlowStage[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:flex md:items-start md:justify-between md:gap-0">
      {stages.map((s, i) => (
        <React.Fragment key={s.key}>
          <FlowNode s={s} loading={loading} index={i} />
          {i < stages.length - 1 && <FlowConnector active={!loading && s.value > 0} />}
        </React.Fragment>
      ))}
    </div>
  );
}

/**
 * Live operations: the request journey from "raised" to "closed" (flow line), how the target
 * times of open requests stand, and today's closed-vs-new ring. One panel, no wall of boxes.
 */
export function LiveOpsRow({ data, loading }: { data: ControlCentreDto | undefined; loading: boolean }) {
  const c = data?.counters;
  const withPartner = c?.withPartner ?? 0;
  const inField = Math.max(0, (c?.inField ?? 0) - withPartner);
  const fieldHint =
    c?.onTheWay !== undefined && c?.onSite !== undefined ? `${c.onTheWay} on the way · ${c.onSite} on site` : 'on the way or working';
  const stages: FlowStage[] = [
    { key: 'raised', label: 'Raised today', hint: 'new since midnight', value: c?.createdToday ?? 0, icon: FilePlus2, tone: 'navy', href: '/requests' },
    {
      key: 'waiting',
      label: 'Waiting for a partner',
      hint: 'needs allocation',
      value: c?.waitingAllocation ?? 0,
      icon: Hourglass,
      tone: c?.waitingAllocation ? 'orange' : 'ink',
      href: '/requests?status=ADMIN_TRIAGE',
      pulse: true,
    },
    { key: 'assign', label: 'Engineer to assign', hint: 'partner accepted', value: withPartner, icon: UserCog, tone: withPartner ? 'navy' : 'ink', href: '/requests?status=ALLOCATED' },
    { key: 'field', label: 'In the field', hint: fieldHint, value: inField, icon: Truck, tone: 'teal', href: '/control-centre' },
    { key: 'otp', label: 'Waiting for OTP', hint: 'customer to confirm', value: c?.awaitingOtp ?? 0, icon: KeyRound, tone: 'navy', href: '/requests?status=PENDING_CONFIRMATION' },
    { key: 'closed', label: 'Closed today', hint: 'OTP confirmed', value: c?.completedToday ?? 0, icon: CheckCircle2, tone: 'green' },
  ];
  const onHold = c?.onHold ?? 0;
  const open = c?.open ?? 0;
  const breached = c?.slaBreached ?? 0;
  const soon = c?.slaDueSoon ?? 0;
  const onTarget = Math.max(0, open - breached - soon);
  const healthTotal = Math.max(1, onTarget + soon + breached);
  const onTargetPct = open ? Math.round((onTarget / open) * 100) : 100;
  const health = [
    { key: 'ok', label: 'On target', value: onTarget, cls: 'bg-tealBrand-600', href: '/control-centre' },
    { key: 'soon', label: 'Near target (under 1 h)', value: soon, cls: 'bg-coral-500', href: '/control-centre' },
    { key: 'missed', label: 'Target missed', value: breached, cls: 'bg-signalRed-600', href: '/requests?sla=BREACHED' },
  ];

  return (
    <section aria-label="Live operations" className="at-card bento-enter relative overflow-hidden p-5">
      <div className="pointer-events-none absolute -right-28 -top-28 h-72 w-72 rounded-full bg-tealBrand/10 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-navy-700/10 blur-3xl" aria-hidden="true" />

      <div className="relative grid gap-5 2xl:grid-cols-[minmax(0,1fr)_272px]">
        <div className="min-w-0">
          <SectionTitle
            icon={Activity}
            title="Live operations"
            subtitle={
              loading ? (
                'Loading…'
              ) : (
                <>
                  <b className="tabular-nums text-ink-950">
                    <Num value={open} />
                  </b>{' '}
                  open request{open === 1 ? '' : 's'} right now · from raised to closed
                </>
              )
            }
            aside={
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-2.5 py-1 text-[11px] font-semibold text-ink-500">
                <i className="live-dot inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" /> live
              </span>
            }
          />

          {/* Request journey */}
          <JourneyFlow stages={stages} loading={loading} />

          {/* Detour: paused requests leave the line until parts / the customer are ready */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
            <Link
              href="/requests?status=ON_HOLD"
              className={`lift inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                onHold ? 'border-coral-500/30 bg-coral-50 text-coral-700' : 'border-line bg-canvas-card text-ink-500'
              }`}
            >
              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <b className="tabular-nums">{loading ? '…' : <Num value={onHold} />}</b> on hold
              <span className="font-normal opacity-80">· waiting for parts or the customer</span>
            </Link>
          </div>

          {/* Target time health of everything still open */}
          <div className="mt-4 rounded-2xl border border-line bg-canvas-well/70 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[12.5px] font-bold text-ink-950">Target time health of open requests</span>
              <span className={`text-[12px] font-bold ${breached ? 'text-signalRed-700' : 'text-tealBrand-700'}`}>
                {loading ? '…' : `${onTargetPct}% on target`}
              </span>
            </div>
            <div
              className="mt-2.5 flex h-3 gap-[2px] overflow-hidden rounded-full bg-canvas-card"
              role="img"
              aria-label={loading ? 'Target time health: loading' : health.map((h) => `${h.label} ${h.value}`).join(', ')}
            >
              {!loading &&
                health
                  .filter((h) => h.value > 0)
                  .map((h, i) => (
                    <div
                      key={h.key}
                      className={`bar-grow-x h-full ${h.cls}`}
                      style={{ width: `${(h.value / healthTotal) * 100}%`, animationDelay: `${0.15 + i * 0.12}s` }}
                      title={`${h.label}: ${h.value}`}
                    />
                  ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[12px]">
              {health.map((h) => (
                <Link key={h.key} href={h.href} className="inline-flex items-center gap-1.5 text-ink-700 hover:text-ink-950 hover:underline">
                  <i className={`inline-block h-2 w-2 rounded-full ${h.cls} ${h.key === 'missed' && h.value > 0 ? 'alert-dot' : ''}`} aria-hidden="true" />
                  {h.label}
                  <b className="tabular-nums text-ink-950">{loading ? '…' : <Num value={h.value} />}</b>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Today + complaints: side column on very wide screens, a strip below otherwise */}
        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center 2xl:flex 2xl:flex-col 2xl:items-stretch 2xl:border-l 2xl:border-t-0 2xl:pl-5 2xl:pt-0">
          <div className="flex items-center gap-4 2xl:flex-col 2xl:gap-3">
            {loading ? (
              <Skeleton className="h-[120px] w-[120px] shrink-0 rounded-full" />
            ) : (
              <TodayRing created={c?.createdToday ?? 0} completed={c?.completedToday ?? 0} size={120} />
            )}
            <div className="2xl:text-center">
              <div className="text-[13px] font-bold text-ink-950">Today</div>
              <div className="text-[11px] text-ink-500">closed vs raised · IST, since midnight</div>
            </div>
          </div>
          <Link
            href="/complaints?overdue=1"
            className={`lift group flex items-center gap-3 rounded-xl border p-3 2xl:mt-auto ${
              c?.complaintsOverdue ? 'border-signalRed-500/30 bg-signalRed-50' : 'border-line bg-canvas-card'
            }`}
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${c?.complaintsOverdue ? TONE.red.icon : TONE.ink.icon}`}>
              <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-bold text-ink-950">
                <span className="tabular-nums">{loading ? '…' : <Num value={c?.complaintsOverdue ?? 0} />}</span> complaint
                {c?.complaintsOverdue === 1 ? '' : 's'} overdue
              </span>
              <span className="block text-[11px] text-ink-500">{loading ? '…' : c?.disputed ?? 0} disputed in total</span>
            </span>
            {c?.complaintsOverdue ? <i className="alert-dot inline-block h-2 w-2 rounded-full bg-signalRed-600" aria-hidden="true" /> : null}
            <ArrowRight className="h-4 w-4 text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-ink-950" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── network pulse ───────────────────────── */

const DAY_MS = 24 * 3600 * 1000;

/** Splits the window into equal buckets (7 → daily, 30 → 3-day, 90 → weekly) and counts ISO dates per bucket. */
function bucketize(dates: Array<string | null | undefined>, days: number, now: number) {
  const n = days <= 7 ? days : days <= 30 ? 10 : 13;
  const size = (days * DAY_MS) / n;
  const start = now - days * DAY_MS;
  const counts = new Array<number>(n).fill(0);
  let total = 0;
  for (const d of dates) {
    if (!d) continue;
    const t = new Date(d).getTime();
    if (Number.isNaN(t) || t < start || t > now) continue;
    counts[Math.min(n - 1, Math.floor((t - start) / size))] += 1;
    total += 1;
  }
  return { counts, total, size };
}

function PulseCell({
  icon: Icon,
  tone,
  title,
  href,
  linkLabel,
  className = '',
  children,
}: {
  icon: LucideIcon;
  tone: Tone;
  title: string;
  href: string;
  linkLabel: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`pulse-cell group flex min-w-0 flex-col gap-2 p-4 ${className}`}>
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110 ${TONE[tone].icon}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="text-[12.5px] font-bold text-ink-950">{title}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2">{children}</div>
      <Link href={href} className="inline-flex w-fit items-center gap-1 text-[12px] font-bold text-royal-700 transition-all hover:gap-1.5">
        {linkLabel} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * Replaces the four KPI boxes: one panel with customers, coverage gaps, partner growth and
 * Smart Coverage. Nothing here repeats a number shown elsewhere on the page; the gap and growth
 * cells follow the header's 7 / 30 / 90-day window.
 */
export function NetworkPulse({
  days,
  customers,
  gaps,
  partners,
  coverage,
}: {
  days: number;
  customers: { total: number; business: number; individual: number; pincodes: number; loading: boolean };
  gaps: { items: CoverageGapDto[] | undefined; loading: boolean; enabled: boolean; fetching: boolean };
  partners: { items: AdminPartnerRow[]; loading: boolean; enabled: boolean };
  coverage: { cachedPins: number; partnerCentres: number; loading: boolean };
}) {
  // Stable "now" per render window so buckets don't jitter between renders
  const [now] = useState(() => Date.now());
  const growth = bucketize(partners.items.map((p) => p.createdAt), days, now);
  const approvedInWindow = partners.items.filter((p) => p.approvedAt && new Date(p.approvedAt).getTime() >= now - days * DAY_MS).length;
  const maxBucket = Math.max(1, ...growth.counts);
  const gapItems = gaps.items ?? [];
  const gapRequests = gapItems.reduce((n, g) => n + g.requests, 0);
  const bizPct = customers.total ? Math.round((customers.business / customers.total) * 100) : 0;

  return (
    <section aria-label="Network pulse" className="at-card bento-enter stagger-2 flex h-full flex-col p-5">
      <SectionTitle
        icon={Activity}
        title="Network pulse"
        subtitle={`Customers, coverage and partner growth · last ${days} days where marked`}
      />
      <div className="pulse-grid grid flex-1 overflow-hidden rounded-2xl border border-line sm:grid-cols-2">
        {/* Customers */}
        <PulseCell icon={Users} tone="navy" title="Customer base" href="#maps" linkLabel="See on map">
          {customers.loading ? (
            <Skeleton className="h-16 rounded-xl" />
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <b className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.03em] text-ink-950">
                  <Num value={customers.total} />
                </b>
                <span className="text-[12px] text-ink-500">
                  in <b className="text-ink-950">{customers.pincodes}</b> PIN code{customers.pincodes === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-canvas-well" role="img" aria-label={`${customers.business} business, ${customers.individual} individual`}>
                {customers.business > 0 && <div className="bar-grow-x h-full bg-navy-700" style={{ width: `${bizPct}%` }} />}
                {customers.individual > 0 && <div className="bar-grow-x h-full bg-tealBrand-600" style={{ width: `${100 - bizPct}%`, animationDelay: '0.12s' }} />}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-ink-700">
                <span className="inline-flex items-center gap-1.5">
                  <i className="h-2 w-2 rounded-full bg-navy-700" aria-hidden="true" /> Business <b className="tabular-nums text-ink-950">{customers.business}</b>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="h-2 w-2 rounded-full bg-tealBrand-600" aria-hidden="true" /> Individual <b className="tabular-nums text-ink-950">{customers.individual}</b>
                </span>
              </div>
            </>
          )}
        </PulseCell>

        {/* Coverage gaps */}
        {gaps.enabled && (
          <PulseCell icon={MapPinned} tone={gapItems.length ? 'red' : 'teal'} title={`Coverage gaps · ${days} days`} href="/reports" linkLabel="Open gap report" className="border-t border-line sm:border-l sm:border-t-0">
            {gaps.loading ? (
              <Skeleton className="h-16 rounded-xl" />
            ) : gapItems.length === 0 ? (
              <p className="flex items-center gap-2 text-[12px] text-ink-700">
                <CheckCircle2 className="h-4 w-4 text-tealBrand-600" aria-hidden="true" /> Every PIN code with requests has a partner.
              </p>
            ) : (
              <div className={`transition-opacity ${gaps.fetching ? 'opacity-50' : ''}`}>
                <div className="flex items-baseline gap-2">
                  <b className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.03em] text-signalRed-700">
                    <Num value={gapItems.length} />
                  </b>
                  <span className="text-[12px] text-ink-500">
                    PIN code{gapItems.length === 1 ? '' : 's'} with no partner · {gapRequests} request{gapRequests === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="mt-2 grid gap-1">
                  {gapItems.slice(0, 3).map((g, i) => (
                    <li key={g.pincode} className="row-in flex items-center justify-between gap-2 text-[11.5px]" style={{ animationDelay: `${i * 70}ms` }}>
                      <span className="min-w-0 truncate text-ink-700">
                        <b className="font-mono text-ink-950">{g.pincode}</b> {g.city}
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-500">
                        {g.requests} req · {g.nearestPartnerKm === null ? '100+ km' : `${Math.round(g.nearestPartnerKm)} km`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </PulseCell>
        )}

        {/* Partner growth */}
        {partners.enabled && (
          <PulseCell icon={Building2} tone="teal" title={`Partner growth · ${days} days`} href="/partners" linkLabel="Review partners" className="border-t border-line">
            {partners.loading ? (
              <Skeleton className="h-16 rounded-xl" />
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <b className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.03em] text-ink-950">
                    +<Num value={growth.total} />
                  </b>
                  <span className="text-[12px] text-ink-500">
                    new application{growth.total === 1 ? '' : 's'} · <b className="text-ink-950">{approvedInWindow}</b> approved
                  </span>
                </div>
                <div className="flex h-10 items-end gap-[3px]" role="img" aria-label={`New partner applications per ${days <= 7 ? 'day' : days <= 30 ? '3 days' : 'week'}: ${growth.counts.join(', ')}`}>
                  {growth.counts.map((v, i) => (
                    <i
                      key={i}
                      className={`bar-rise block flex-1 rounded-t-[3px] ${v ? 'bg-tealBrand-600' : 'bg-canvas-well'}`}
                      style={{ height: `${v ? Math.max(18, (v / maxBucket) * 100) : 10}%`, animationDelay: `${0.1 + i * 0.035}s` }}
                      title={`${v} application${v === 1 ? '' : 's'}`}
                    />
                  ))}
                </div>
              </>
            )}
          </PulseCell>
        )}

        {/* Smart Coverage */}
        <PulseCell icon={Layers} tone="orange" title="Smart Coverage" href="/partners" linkLabel="Open coverage" className="border-t border-line sm:border-l">
          {coverage.loading ? (
            <Skeleton className="h-16 rounded-xl" />
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <b className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.03em] text-ink-950">
                  <Num value={coverage.cachedPins} />
                </b>
                <span className="text-[12px] text-ink-500">PIN codes ready for matching</span>
              </div>
              <p className="flex items-center gap-2 text-[11.5px] text-ink-700">
                <i className="live-dot inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" aria-hidden="true" />
                Live India Post lookup for new PIN codes
              </p>
              <p className="text-[11.5px] text-ink-500">
                <b className="text-ink-950">{coverage.partnerCentres}</b> partner coverage centre{coverage.partnerCentres === 1 ? '' : 's'} on the map
              </p>
            </>
          )}
        </PulseCell>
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

/** Re-renders every `ms` so countdowns stay current between control-centre refreshes. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/** "45m", "1h 20m", "2d 3h" */
function span(msAbs: number): string {
  const m = Math.max(1, Math.round(msAbs / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Target-time countdown chip: red when late, amber under an hour, navy otherwise. */
export function DeadlineChip({ dueAt, now, stage }: { dueAt: string; now: number; stage?: string | null }) {
  const left = new Date(dueAt).getTime() - now;
  const late = left <= 0;
  const cls = late ? 'bg-signalRed-50 text-signalRed-700' : left < 3_600_000 ? 'bg-coral-50 text-coral-700' : 'bg-navy-50 text-navy-800';
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${cls}`}
      title={`${stage ? `${stage} target` : 'Target time'}: ${new Date(dueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} IST`}
    >
      <Timer className={`h-3 w-3 ${!late && left < 3_600_000 ? 'tick-pulse' : ''}`} aria-hidden="true" />
      {late ? `Late by ${span(-left)}` : `Ends in ${span(left)}`}
    </span>
  );
}

export function NeedsActionCard({ data, loading }: { data: ControlCentreDto | undefined; loading: boolean }) {
  const now = useNow();
  const items = (data?.needsAction ?? []).slice(0, 6);
  const total = data?.needsAction.length ?? 0;
  const upcoming = data?.upcoming ?? [];
  const showUpcoming = data?.upcoming !== undefined;
  return (
    <div className="at-card flex h-full flex-col p-5">
      <SectionTitle
        icon={ShieldAlert}
        title="Needs action now"
        subtitle={loading ? 'Loading…' : total ? `${total} request${total === 1 ? '' : 's'} need someone to step in` : 'Nothing is waiting on you'}
        href="/control-centre"
        linkLabel="Control centre"
      />
      <div className={`grid gap-4 ${showUpcoming ? 'xl:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div className="min-w-0">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-14 rounded-xl" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 rounded-xl bg-canvas-well p-6 text-center">
              <CheckCircle2 className="h-8 w-8 text-tealBrand-600" aria-hidden="true" />
              <p className="text-sm font-bold text-ink-950">All clear</p>
              <p className="text-[12px] text-ink-500">No missed target times, stuck allocations or overdue complaints.</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              {items.map((i, idx) => (
                <li key={i.ticketId} className="row-in min-w-0" style={{ animationDelay: `${idx * 60}ms` }}>
                  <Link
                    href={`/requests/${i.ticketId}`}
                    className="lift flex items-center gap-3 rounded-xl border border-line bg-canvas-card px-3 py-2.5 hover:border-navy-100"
                  >
                    <PriorityBadge priority={i.priority} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="whitespace-nowrap font-mono text-[12px] font-bold text-navy-900">#{i.ticketNo}</span>
                        <span className="truncate text-[12.5px] font-semibold text-ink-950">{i.issueName}</span>
                      </div>
                      <div className="truncate text-[11px] text-ink-500">
                        {i.city} {i.pincode} · {i.partnerName ?? 'No partner yet'}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold ${REASON_TONE(i.reason)}`}>{i.reasonLabel}</span>
                      {i.dueAt ? (
                        <DeadlineChip dueAt={i.dueAt} now={now} stage={i.stageLabel} />
                      ) : (
                        <span className="whitespace-nowrap text-[10.5px] text-ink-500">{timeAgo(i.since)}</span>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Next target times to run out: open requests that are not late yet, soonest first */}
        {showUpcoming && (
          <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-canvas-well/70 p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink-950">
                <Timer className="h-3.5 w-3.5 text-coral-700" aria-hidden="true" /> Running out next
              </span>
              <span className="text-[11px] text-ink-500">next 24 h</span>
            </div>
            {loading ? (
              <Skeleton className="h-24 rounded-xl" />
            ) : upcoming.length === 0 ? (
              <p className="flex flex-1 items-center justify-center py-4 text-center text-[12px] text-ink-500">No target time runs out in the next 24 hours.</p>
            ) : (
              <ul className="grid gap-1.5">
                {upcoming.map((u, idx) => {
                  const left = new Date(u.dueAt).getTime() - now;
                  // bar = share of the last 24 h still left; shrinks as the clock runs down
                  const pctLeft = Math.max(3, Math.min(100, (left / (24 * 3_600_000)) * 100));
                  const bar = left <= 0 ? 'bg-signalRed-600' : left < 3_600_000 ? 'bg-coral-500' : 'bg-navy-700';
                  return (
                    <li key={u.ticketId} className="row-in" style={{ animationDelay: `${idx * 60}ms` }}>
                      <Link href={`/requests/${u.ticketId}`} className="group block rounded-xl bg-canvas-card px-3 py-2 transition hover:shadow-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate text-[12px]">
                            <b className="font-mono text-navy-900">#{u.ticketNo}</b>{' '}
                            <span className="text-ink-700">{u.stageLabel ?? u.issueName}</span>
                          </span>
                          <DeadlineChip dueAt={u.dueAt} now={now} stage={u.stageLabel} />
                        </div>
                        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-canvas-well">
                          <div className={`bar-grow-x h-full rounded-full ${bar}`} style={{ width: `${pctLeft}%` }} />
                        </div>
                        <div className="mt-1 truncate text-[10.5px] text-ink-500">
                          {u.city} {u.pincode} · {u.partnerName ?? 'No partner yet'}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── new vs completed trend ───────────────────────── */

const TREND_TEXT: Record<TrendBucket, { pill: string; subtitle: string; unit: string }> = {
  day: { pill: 'Day', subtitle: 'Per day · last 30 days', unit: 'days' },
  week: { pill: 'Week', subtitle: 'Per week · last 12 weeks', unit: 'weeks' },
  month: { pill: 'Month', subtitle: 'Per month · last 12 months', unit: 'months' },
  year: { pill: 'Year', subtitle: 'Per year · last 5 years', unit: 'years' },
};

function trendLabel(start: string, bucket: TrendBucket): string {
  const d = new Date(`${start}T00:00:00+05:30`);
  const opt = { timeZone: 'Asia/Kolkata' } as const;
  if (bucket === 'year') return d.toLocaleDateString('en-IN', { ...opt, year: 'numeric' });
  if (bucket === 'month') return d.toLocaleDateString('en-IN', { ...opt, month: 'short', year: '2-digit' });
  return d.toLocaleDateString('en-IN', { ...opt, day: 'numeric', month: 'short' });
}

const VARIANTS: Array<{ value: TrendVariant; label: string; icon: LucideIcon }> = [
  { value: 'area', label: 'Area chart', icon: AreaChart },
  { value: 'line', label: 'Line chart', icon: LineChart },
  { value: 'bar', label: 'Bar chart', icon: BarChart3 },
];

/** Remembers a dashboard choice in localStorage (falls back silently when storage is blocked). */
export function useStoredChoice<T extends string>(key: string, initial: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const s = window.localStorage.getItem(key) as T | null;
      if (s && allowed.includes(s)) setV(s);
    } catch {
      /* storage blocked */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (next: T) => {
    setV(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      /* storage blocked */
    }
  };
  return [v, set];
}

/** Area / line / bar switch for trend charts. */
export function ChartVariantToggle({ value, onChange }: { value: TrendVariant; onChange: (v: TrendVariant) => void }) {
  return (
    <div role="radiogroup" aria-label="Chart type" className="flex rounded-xl border border-line bg-canvas-well p-0.5">
      {VARIANTS.map((o) => {
        const on = o.value === value;
        const I = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={`flex h-7 w-8 items-center justify-center rounded-lg transition ${on ? 'bg-navy-900 text-white shadow-royal' : 'text-ink-500 hover:bg-canvas-card hover:text-ink-950'}`}
          >
            <I className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/** New vs completed with its own grouping (day / week / month / year) and chart type. */
function TrendCard() {
  const [bucket, setBucket] = useStoredChoice<TrendBucket>('dash.trend.bucket', 'day', TREND_BUCKETS);
  const [variant, setVariant] = useStoredChoice<TrendVariant>('dash.trend.variant', 'area', ['area', 'line', 'bar'] as const);
  const q = useOpsTrendQuery(bucket, true);
  const data = q.data;
  const points = (data?.points ?? []).map((p) => ({
    key: p.start,
    label: data ? trendLabel(p.start, data.bucket) : p.start,
    values: [p.created, p.completed],
  }));
  const tot = data?.totals;
  const donePct = tot && tot.created ? Math.round((tot.completed / tot.created) * 100) : null;
  const swapping = q.isFetching && q.isPlaceholderData;

  return (
    <ChartCard
      className="flex h-full flex-col"
      title="New vs completed requests"
      subtitle={`${TREND_TEXT[bucket].subtitle} (IST)`}
      icon={BarChart3}
      aside={
        <div className="flex flex-wrap items-center gap-1.5">
          <ChartVariantToggle value={variant} onChange={setVariant} />
          <TabPills
            label="Group by"
            value={bucket}
            onChange={(v) => setBucket(v as TrendBucket)}
            options={TREND_BUCKETS.map((b) => ({ value: b, label: TREND_TEXT[b].pill }))}
          />
        </div>
      }
      table={
        <SimpleTable
          head={[TREND_TEXT[bucket].pill, 'New', 'Completed']}
          rows={(data?.points ?? []).map((p) => [trendLabel(p.start, data?.bucket ?? bucket), p.created, p.completed])}
        />
      }
    >
      <div className={`flex flex-1 flex-col transition-opacity duration-300 ${swapping ? 'opacity-50' : ''}`} aria-busy={swapping}>
        {tot && (
          <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[12px] text-ink-500">
            <span>
              <b className="tabular-nums text-[15px] text-ink-950">
                <Num value={tot.created} />
              </b>{' '}
              new
            </span>
            <span>
              <b className="tabular-nums text-[15px] text-ink-950">
                <Num value={tot.completed} />
              </b>{' '}
              completed
            </span>
            {donePct !== null && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${donePct >= 80 ? 'chip-teal' : donePct >= 50 ? 'chip-navy' : 'chip-org'}`}>
                {donePct}% completion
              </span>
            )}
          </div>
        )}
        <div className="flex-1">
          {q.isError ? (
            <p className="text-xs font-semibold text-signalRed-700">Unable to load the trend: {q.error.message}</p>
          ) : data ? (
            <AreaTrend
              data={points}
              height={236}
              variant={variant}
              unit={TREND_TEXT[data.bucket].unit}
              series={[
                { name: 'New', color: VIZ[0] },
                { name: 'Completed', color: VIZ[2] },
              ]}
            />
          ) : (
            <Skeleton className="h-[236px] rounded-xl" />
          )}
        </div>
      </div>
    </ChartCard>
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


export function ServicePerformance({ data, days, fetching = false }: { data: OpsDashboardDto | undefined; days: number; fetching?: boolean }) {
  const statusParts: Part[] = ADMIN_STATUS_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    color: b.color,
    value: (data?.byStatus ?? []).filter((s) => b.statuses.includes(s.status)).reduce((n, s) => n + s.count, 0),
  }));
  const statusTotal = statusParts.reduce((n, p) => n + p.value, 0);
  const stateRows = [...(data?.byState ?? [])]
    .filter((s) => s.open > 0 || s.created > 0)
    .sort((a, b) => b.open - a.open || b.created - a.created)
    .slice(0, 8)
    .map((s) => ({ key: s.state, label: s.state || 'Unknown', value: s.open, hint: s.breached ? `${s.breached} missed target time in the period` : undefined }));
  const top = (data?.topPartners ?? []).slice(0, 6);
  const worstState = [...(data?.byState ?? [])].filter((s) => s.breached > 0).sort((a, b) => b.breached - a.breached)[0] ?? null;

  return (
    <section aria-label="Service performance" aria-busy={fetching} className={`period-swap space-y-4 ${fetching ? 'is-loading' : ''}`}>
      {/* 472px keeps the donut legend beside the ring (no tall stacked card, no gap under the trend) */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_472px]">
        <Reveal className="h-full">
          <TrendCard />
        </Reveal>
        <Reveal className="h-full" delay={80}>
          <ChartCard
            className="flex h-full flex-col"
            title="Where requests stand"
            subtitle={`Requests raised in ${days} days`}
            icon={PieChart}
            table={<SimpleTable head={['Status', 'Requests']} rows={statusParts.map((p) => [p.label, p.value])} />}
          >
            <div className="flex flex-1 items-center justify-center">
              {data ? (
                statusTotal ? (
                  <div className="w-full">
                    <Donut parts={statusParts} centerLabel="requests" size={168} />
                  </div>
                ) : (
                  <p className="text-xs text-ink-500">No requests in this window.</p>
                )
              ) : (
                <Skeleton className="h-44 w-full rounded-xl" />
              )}
            </div>
          </ChartCard>
        </Reveal>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Reveal className="h-full xl:col-span-2">
          <div className="at-card h-full overflow-hidden p-5">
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
                      <th className="py-2 pr-3 text-right">Target missed</th>
                      <th className="py-2 text-right">Rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((p, idx) => {
                      const done = p.assigned ? Math.round((p.completed / p.assigned) * 100) : 0;
                      return (
                        <tr key={p.partnerId} className="row-in border-b border-line/60 transition-colors last:border-0 hover:bg-canvas-well/60" style={{ animationDelay: `${idx * 60}ms` }}>
                          <td className="py-2.5 pr-3">
                            <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-navy-50 text-[10px] font-extrabold text-navy-800">{idx + 1}</span>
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
        <Reveal className="h-full" delay={80}>
          <ChartCard
            className="flex h-full flex-col"
            title="Open requests by state"
            subtitle="Top 8 states right now"
            icon={MapPinned}
            table={<SimpleTable head={['State', 'Open', 'Target missed (period)']} rows={(data?.byState ?? []).map((s) => [s.state, s.open, s.breached])} />}
          >
            <div className="flex flex-1 flex-col">
              {data ? <RankedBars rows={stateRows} color={VIZ[1]} unit="open" emptyText="No open requests." /> : <Skeleton className="h-40 rounded-xl" />}
              {data && (
                <p className="mt-auto flex items-start gap-1.5 border-t border-line pt-3 text-[11.5px] text-ink-500">
                  <TimerOff className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${worstState ? 'text-signalRed-600' : 'text-ink-400'}`} aria-hidden="true" />
                  {worstState ? (
                    <span>
                      Most missed target times in the last {days} days: <b className="text-ink-950">{worstState.state}</b> ({worstState.breached})
                    </span>
                  ) : (
                    <span>No missed target times in the last {days} days.</span>
                  )}
                </p>
              )}
            </div>
          </ChartCard>
        </Reveal>
      </div>
    </section>
  );
}

/* ───────────────────────── people & quality ───────────────────────── */

/** Small progress ring with a centred figure. */
export function Ring({ pct, size = 92, stroke = 9, color, children, label }: { pct: number; size?: number; stroke?: number; color: string; children: React.ReactNode; label: string }) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        {p > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(p / 100) * C} ${C}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            className="arc-draw"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/** Half-circle gauge for a 0–100 score. */
function ScoreGauge({ score, color }: { score: number | null; color: string }) {
  const w = 150;
  const stroke = 12;
  const r = (w - stroke) / 2;
  const len = Math.PI * r;
  const v = score === null ? 0 : Math.max(0, Math.min(100, score));
  const shown = useCountUp(Math.round(v));
  const d = `M${stroke / 2},${w / 2} A${r},${r} 0 0 1 ${w - stroke / 2},${w / 2}`;
  return (
    <div className="relative shrink-0" style={{ width: w, height: w / 2 + 8 }} role="img" aria-label={score === null ? 'No average score yet' : `Average score ${Math.round(v)} out of 100`}>
      <svg width={w} height={w / 2 + 8} aria-hidden="true">
        <path d={d} fill="none" stroke="var(--line)" strokeWidth={stroke} strokeLinecap="round" />
        {v > 0 && <path d={d} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(v / 100) * len} ${len}`} className="arc-draw" />}
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="tabular-nums text-[28px] font-extrabold leading-none tracking-[-0.03em] text-ink-950">{score === null ? '—' : shown}</div>
        <div className="text-[10.5px] font-semibold text-ink-500">average score / 100</div>
      </div>
    </div>
  );
}

function initials(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? p[0]?.[1] ?? '')).toUpperCase() || '?';
}

const BAND_CLS: Record<ScoreBand, string> = {
  TOP: 'bg-tealBrand-600',
  GOOD: 'bg-navy-700',
  WATCH: 'bg-coral-500',
  ACTION: 'bg-signalRed-600',
  NEW: 'bg-ink-300',
};
const BAND_COLOR: Record<ScoreBand, string> = {
  TOP: 'var(--teal)',
  GOOD: 'var(--navy-m)',
  WATCH: 'var(--orange)',
  ACTION: 'var(--red)',
  NEW: 'var(--line)',
};

/** Stacked bar + chip legend (chips, not a grid of boxes). */
function SegmentBar({ parts }: { parts: Array<{ key: string; label: string; value: number; cls: string }> }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-canvas-well" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p, i) => (
              <div key={p.key} className={`bar-grow-x h-full ${p.cls}`} style={{ width: `${(p.value / total) * 100}%`, animationDelay: `${0.1 + i * 0.08}s` }} title={`${p.label}: ${p.value}`} />
            ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {parts.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-700">
            <i className={`inline-block h-1.5 w-1.5 rounded-full ${p.cls}`} aria-hidden="true" />
            {p.label} <b className="tabular-nums text-ink-950">{p.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function CardFoot({ href, tone = 'royal', children }: { href: string; tone?: 'royal' | 'red' | 'orange'; children: React.ReactNode }) {
  const cls = tone === 'red' ? 'text-signalRed-700' : tone === 'orange' ? 'text-coral-700' : 'text-royal-700';
  return (
    <Link href={href} className={`group mt-auto inline-flex items-center gap-1 border-t border-line pt-3 text-[12px] font-bold ${cls}`}>
      {children} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

export function PeopleQuality({
  days,
  engineers,
  engineersLoading,
  scorecards,
  scorecardsAsOf,
  scorecardBands = DEFAULT_SCORECARD_RULES.bands,
  scorecardsLoading,
  complaints,
  complaintsLoading,
  complaintsFetching = false,
}: {
  days: number;
  engineers: EngineerRow[] | null;
  engineersLoading: boolean;
  scorecards: PartnerScorecardDto[] | null;
  scorecardsAsOf: string | null;
  /** Band cut-offs from the scorecard rules (same rule the API bands partners with) */
  scorecardBands?: { top: number; good: number; watch: number };
  scorecardsLoading: boolean;
  complaints: AdminComplaintSummary | null;
  complaintsLoading: boolean;
  complaintsFetching?: boolean;
}) {
  const [now] = useState(() => Date.now());
  const showEng = engineers !== null || engineersLoading;
  const showScore = scorecards !== null || scorecardsLoading;
  const showComplaints = complaints !== null || complaintsLoading;
  if (!showEng && !showScore && !showComplaints) return null;

  // Engineers
  const eng = engineers ?? [];
  const count = (s: string) => eng.filter((e) => e.verificationStatus === s).length;
  const verified = count('VERIFIED');
  const busyList = eng.filter((e) => (e.openJobs ?? 0) > 0 && e.verificationStatus === 'VERIFIED').sort((a, b) => (b.openJobs ?? 0) - (a.openJobs ?? 0));
  const busy = busyList.length;
  const freeNow = Math.max(0, verified - busy);
  const newInWindow = eng.filter((e) => new Date(e.createdAt).getTime() >= now - days * 24 * 3600 * 1000).length;
  const partnerCount = new Set(eng.map((e) => e.partnerId)).size;
  const verifiedPct = eng.length ? Math.round((verified / eng.length) * 100) : 0;
  const utilPct = verified ? Math.round((busy / verified) * 100) : 0;

  // Scorecards
  const cards = scorecards ?? [];
  const scored = cards.filter((c) => c.score !== null);
  const avgScore = scored.length ? Math.round(scored.reduce((n, c) => n + (c.score ?? 0), 0) / scored.length) : null;
  const avgBand: ScoreBand =
    avgScore === null ? 'NEW' : avgScore >= scorecardBands.top ? 'TOP' : avgScore >= scorecardBands.good ? 'GOOD' : avgScore >= scorecardBands.watch ? 'WATCH' : 'ACTION';
  const topCards = [...scored].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 3);
  const actionCount = cards.filter((c) => c.band === 'ACTION').length;
  const asOfLabel = scorecardsAsOf ? new Date(scorecardsAsOf).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : null;

  // Complaints
  const period = complaints?.period;
  const raised = period?.raised ?? complaints?.last30d ?? 0;
  const resolvedInWindow = period?.resolved ?? 0;
  const cmpMax = Math.max(1, raised, resolvedInWindow);
  const cats = [...(period?.byCategory ?? complaints?.byCategory ?? [])].sort((a, b) => b.count - a.count).slice(0, 3);
  const catMax = Math.max(1, ...cats.map((c) => c.count));
  const avgHours = period ? period.avgResolveHours : complaints?.avgResolveHours ?? null;

  return (
    <section aria-label="People and quality" className="grid gap-4 lg:grid-cols-3">
      {showEng && (
        <Reveal className="h-full">
          <div className="at-card lift flex h-full flex-col gap-3.5 p-5">
            <SectionTitle icon={Users} title="Engineers" subtitle={`${eng.length} across ${partnerCount} partner${partnerCount === 1 ? '' : 's'}`} href="/engineers" />
            {engineersLoading && !engineers ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <Ring pct={verifiedPct} color="var(--teal)" label={`${verified} of ${eng.length} engineers verified`}>
                    <b className="tabular-nums text-[22px] font-extrabold leading-none text-ink-950">
                      <Num value={verified} />
                    </b>
                    <span className="mt-0.5 text-[10px] font-semibold text-ink-500">verified</span>
                  </Ring>
                  <ul className="grid min-w-0 flex-1 gap-2 text-[12px]">
                    <li>
                      <div className="flex justify-between gap-2">
                        <span className="text-ink-700">On a job now</span>
                        <b className="tabular-nums text-ink-950">
                          {busy} <span className="font-semibold text-ink-500">({utilPct}%)</span>
                        </b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas-well">
                        <div className="bar-grow-x h-full rounded-full bg-navy-700" style={{ width: `${utilPct}%` }} />
                      </div>
                    </li>
                    <li className="flex justify-between gap-2">
                      <span className="text-ink-700">Free to dispatch</span>
                      <b className="tabular-nums text-tealBrand-700">{freeNow}</b>
                    </li>
                    <li className="flex justify-between gap-2">
                      <span className="text-ink-700">Joined · {days} days</span>
                      <b className="tabular-nums text-ink-950">+{newInWindow}</b>
                    </li>
                  </ul>
                </div>
                <SegmentBar
                  parts={[
                    { key: 'v', label: 'Verified', value: verified, cls: 'bg-tealBrand-600' },
                    { key: 'p', label: 'Waiting', value: count('PENDING'), cls: 'bg-coral-500' },
                    { key: 'r', label: 'Rejected', value: count('REJECTED'), cls: 'bg-signalRed-600' },
                    { key: 's', label: 'Suspended', value: count('SUSPENDED'), cls: 'bg-ink-400' },
                  ]}
                />
                {busyList.length > 0 && (
                  <ul className="grid gap-1.5">
                    {busyList.slice(0, 3).map((e, i) => (
                      <li key={e.id} className="row-in flex items-center gap-2.5 text-[12px]" style={{ animationDelay: `${i * 60}ms` }}>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-50 text-[10.5px] font-extrabold text-navy-800">{initials(e.fullName)}</span>
                        <span className="min-w-0 flex-1 truncate">
                          <b className="text-ink-950">{e.fullName}</b> <span className="text-ink-500">· {e.partnerName ?? e.city ?? ''}</span>
                        </span>
                        <span className="chip-navy shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums">
                          {e.openJobs} job{e.openJobs === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {count('PENDING') > 0 ? (
                  <CardFoot href="/engineers?tab=PENDING" tone="orange">
                    {count('PENDING')} waiting for their partner to verify
                  </CardFoot>
                ) : (
                  <CardFoot href="/engineers">See every engineer</CardFoot>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}

      {showScore && (
        <Reveal className="h-full" delay={80}>
          <div className="at-card lift flex h-full flex-col gap-3.5 p-5">
            <SectionTitle
              icon={Trophy}
              title="Partner scorecards"
              subtitle={asOfLabel ? `Latest scorecard · as of ${asOfLabel}` : 'Latest scorecard'}
              href="/scorecards"
            />
            {scorecardsLoading && !scorecards ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : (
              <>
                <div className="flex items-end justify-between gap-3">
                  <ScoreGauge score={avgScore} color={BAND_COLOR[avgBand]} />
                  <div className="text-right text-[12px] text-ink-500">
                    <div>
                      <b className="tabular-nums text-[18px] text-ink-950">{scored.length}</b> scored
                    </div>
                    <div>
                      <b className="tabular-nums text-tealBrand-700">{cards.filter((c) => c.band === 'TOP').length}</b> top performers
                    </div>
                  </div>
                </div>
                <SegmentBar parts={SCORE_BANDS.map((b) => ({ key: b, label: SCORE_BAND_LABELS[b], value: cards.filter((c) => c.band === b).length, cls: BAND_CLS[b] }))} />
                {topCards.length > 0 && (
                  <ul className="grid gap-1.5">
                    {topCards.map((c, i) => (
                      <li key={c.partnerId} className="row-in grid grid-cols-[auto_minmax(0,1fr)_72px_auto] items-center gap-2 text-[12px]" style={{ animationDelay: `${i * 60}ms` }}>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-extrabold ${i === 0 ? 'bg-tealBrand-600 text-white' : 'bg-navy-50 text-navy-800'}`}
                        >
                          {i + 1}
                        </span>
                        <Link href={`/partners/${c.partnerId}`} className="truncate font-semibold text-ink-950 hover:underline">
                          {c.partnerName}
                        </Link>
                        <span className="h-1.5 overflow-hidden rounded-full bg-canvas-well">
                          <span className={`bar-grow-x block h-full rounded-full ${BAND_CLS[c.band]}`} style={{ width: `${c.score ?? 0}%` }} />
                        </span>
                        <b className="tabular-nums text-ink-950">{c.score}</b>
                      </li>
                    ))}
                  </ul>
                )}
                {actionCount > 0 ? (
                  <CardFoot href="/scorecards" tone="red">
                    {actionCount} partner{actionCount === 1 ? '' : 's'} need action
                  </CardFoot>
                ) : (
                  <CardFoot href="/scorecards">Open scorecards</CardFoot>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}

      {showComplaints && (
        <Reveal className="h-full" delay={160}>
          <div className={`at-card lift flex h-full flex-col gap-3.5 p-5 transition-opacity ${complaintsFetching ? 'opacity-60' : ''}`} aria-busy={complaintsFetching}>
            <SectionTitle icon={MessageSquareWarning} title="Complaints" subtitle={`Raised and resolved · last ${days} days`} href="/complaints" />
            {complaintsLoading && !complaints ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <div
                    className={`flex h-[84px] w-[84px] shrink-0 flex-col items-center justify-center rounded-2xl ${complaints?.overdue ? 'bg-signalRed-50 text-signalRed-700' : 'bg-tealBrand-50 text-tealBrand-700'}`}
                  >
                    <b className="tabular-nums text-[26px] font-extrabold leading-none">
                      <Num value={complaints?.overdue ?? 0} />
                    </b>
                    <span className="mt-1 text-[10px] font-bold">overdue now</span>
                  </div>
                  <ul className="grid min-w-0 flex-1 gap-2 text-[12px]">
                    {[
                      { k: 'raised', label: 'Raised', v: raised, cls: 'bg-coral-500' },
                      { k: 'resolved', label: 'Resolved', v: resolvedInWindow, cls: 'bg-tealBrand-600' },
                    ].map((r) => (
                      <li key={r.k}>
                        <div className="flex justify-between gap-2">
                          <span className="text-ink-700">{r.label}</span>
                          <b className="tabular-nums text-ink-950">{r.v}</b>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas-well">
                          <div className={`bar-grow-x h-full rounded-full ${r.cls}`} style={{ width: `${(r.v / cmpMax) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                    <li className="flex justify-between gap-2">
                      <span className="text-ink-700">Avg time to resolve</span>
                      <b className="tabular-nums text-ink-950">{avgHours == null ? '—' : `${avgHours} h`}</b>
                    </li>
                  </ul>
                </div>
                <SegmentBar
                  parts={[
                    { key: 'o', label: 'Open', value: complaints?.open ?? 0, cls: 'bg-signalRed-600' },
                    { key: 'a', label: 'Acknowledged', value: complaints?.acknowledged ?? 0, cls: 'bg-coral-500' },
                    { key: 'r', label: 'Resolved', value: complaints?.resolved ?? 0, cls: 'bg-tealBrand-600' },
                  ]}
                />
                {cats.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-500">Top reasons</div>
                    <ul className="grid gap-1.5">
                      {cats.map((c, i) => (
                        <li key={c.category} className="row-in grid grid-cols-[minmax(0,1fr)_80px_auto] items-center gap-2 text-[12px]" style={{ animationDelay: `${i * 60}ms` }}>
                          <span className="truncate text-ink-700">{c.label}</span>
                          <span className="h-1.5 overflow-hidden rounded-full bg-canvas-well">
                            <span className="bar-grow-x block h-full rounded-full bg-navy-700" style={{ width: `${(c.count / catMax) * 100}%` }} />
                          </span>
                          <b className="tabular-nums text-ink-950">{c.count}</b>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {complaints?.overdue ? (
                  <CardFoot href="/complaints?overdue=1" tone="red">
                    Handle {complaints.overdue} overdue complaint{complaints.overdue === 1 ? '' : 's'}
                  </CardFoot>
                ) : (
                  <CardFoot href="/complaints">Open complaints queue</CardFoot>
                )}
              </>
            )}
          </div>
        </Reveal>
      )}
    </section>
  );
}
