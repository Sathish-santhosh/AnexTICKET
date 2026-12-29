'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  ClipboardList,
  Gauge,
  KeyRound,
  MessageSquareWarning,
  Pause,
  PlusCircle,
  RefreshCw,
  Scale,
  Settings,
  Share2,
  Timer,
  Truck,
} from 'lucide-react';
import {
  NEEDS_ACTION_LABELS,
  NEEDS_ACTION_REASONS,
  PRIORITIES,
  type NeedsActionItem,
  type NeedsActionReason,
} from '@anexticket/shared';
import { useCountUp } from '@/components/command-visuals';
import { FilterSelect, PageHeader, StatTiles, type StatTile } from '@/components/list-kit';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge, StatusBadge } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import { opsKeys, useControlCentreQuery, useOpsMapQuery } from '@/lib/ops-hooks';
import { useLiveAdminTickets } from '@/lib/ticket-hooks';

const OpsMap = dynamic(() => import('@/components/ops-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-[380px] w-full rounded-[14px]" />,
});

const REASON_CHIP: Record<NeedsActionReason, string> = {
  SLA_BREACHED: 'bg-signalRed-50 text-signalRed-700',
  SLA_DUE_SOON: 'chip-org',
  WAITING_ALLOCATION: 'chip-navy',
  COMPLAINT_OVERDUE: 'bg-signalRed-50 text-signalRed-700',
  COMPLAINT_OPEN: 'chip-org',
  ON_HOLD_LONG: 'bg-canvas-muted text-ink-700',
  OTP_PENDING_LONG: 'bg-canvas-muted text-ink-700',
};

const REASON_RAIL: Record<NeedsActionReason, string> = {
  SLA_BREACHED: 'bg-signalRed-600',
  COMPLAINT_OVERDUE: 'bg-signalRed-600',
  SLA_DUE_SOON: 'bg-coral-500',
  COMPLAINT_OPEN: 'bg-coral-500',
  WAITING_ALLOCATION: 'bg-navy-900',
  ON_HOLD_LONG: 'bg-ink-400',
  OTP_PENDING_LONG: 'bg-ink-400',
};

type SortKey = 'urgent' | 'oldest' | 'newest';

function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

/** "Late 2h 10m" / "in 35m" relative to now. */
function relative(iso: string, now: number): string {
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000);
  const abs = Math.abs(mins);
  const text = abs >= 1440 ? `${Math.floor(abs / 1440)}d ${Math.floor((abs % 1440) / 60)}h` : abs >= 60 ? `${Math.floor(abs / 60)}h ${abs % 60}m` : `${abs}m`;
  return mins >= 0 ? `${text} ago` : `in ${text}`;
}

export default function ControlCentrePage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('ticket:read_all'));
  const canMap = canRead && hasPermission('dashboard:admin_read');
  const qc = useQueryClient();
  const cc = useControlCentreQuery(canRead);
  const map = useOpsMapQuery(canMap);
  const live = useLiveAdminTickets(canRead, () => {
    void qc.invalidateQueries({ queryKey: opsKeys.controlCentre });
  });
  const [filter, setFilter] = useState<NeedsActionReason | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [sort, setSort] = useState<SortKey>('urgent');

  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = (cc.data?.needsAction ?? []).filter(
      (i) =>
        (filter === 'ALL' || i.reasons.includes(filter)) &&
        (!priority || i.priority === priority) &&
        (!needle ||
          [i.ticketNo, i.issueName, i.city, i.pincode, i.partnerName ?? ''].some((v) => v.toLowerCase().includes(needle))),
    );
    const t = (i: NeedsActionItem) => new Date(i.since).getTime();
    const rank = (i: NeedsActionItem) => NEEDS_ACTION_REASONS.indexOf(i.reason);
    return [...list].sort((a, b) =>
      sort === 'oldest' ? t(a) - t(b) : sort === 'newest' ? t(b) - t(a) : rank(a) - rank(b) || t(a) - t(b),
    );
  }, [cc.data, filter, search, priority, sort]);
  const filtersOn = filter !== 'ALL' || Boolean(search) || Boolean(priority);
  const counts = useMemo(() => {
    const c: Partial<Record<NeedsActionReason, number>> = {};
    for (const i of cc.data?.needsAction ?? []) for (const r of i.reasons) c[r] = (c[r] ?? 0) + 1;
    return c;
  }, [cc.data]);
  const now = cc.data ? new Date(cc.data.generatedAt).getTime() : 0;
  const k = cc.data?.counters;

  const need = (r: NeedsActionReason) => `${counts[r] ?? 0} need action`;
  const tiles: StatTile[] = k
    ? [
        { key: 'ALL', label: 'Open requests', value: <Num value={k.open} />, hint: `${cc.data?.needsAction.length ?? 0} need action`, icon: ClipboardList, tone: 'navy' },
        { key: 'WAITING_ALLOCATION', label: 'Waiting for a partner', value: <Num value={k.waitingAllocation} />, hint: need('WAITING_ALLOCATION'), icon: Share2, tone: 'navy' },
        { key: 'SLA_BREACHED', label: 'Target missed', value: <Num value={k.slaBreached} />, hint: need('SLA_BREACHED'), icon: AlarmClock, tone: k.slaBreached ? 'red' : 'ink' },
        { key: 'SLA_DUE_SOON', label: 'Due within the hour', value: <Num value={k.slaDueSoon} />, hint: need('SLA_DUE_SOON'), icon: Timer, tone: k.slaDueSoon ? 'orange' : 'ink' },
        { key: 'COMPLAINT_OVERDUE', label: 'Complaints overdue', value: <Num value={k.complaintsOverdue} />, hint: need('COMPLAINT_OVERDUE'), icon: MessageSquareWarning, tone: k.complaintsOverdue ? 'red' : 'ink' },
        { key: 'OTP_PENDING_LONG', label: 'Waiting for OTP', value: <Num value={k.awaitingOtp} />, hint: need('OTP_PENDING_LONG'), icon: KeyRound, tone: 'ink' },
      ]
    : [];
  const today = k
    ? [
        { label: 'Raised today', value: k.createdToday, icon: PlusCircle, cls: 'text-navy-700' },
        { label: 'Completed today', value: k.completedToday, icon: CheckCircle2, cls: 'text-tealBrand-700' },
        { label: 'In the field', value: k.inField, icon: Truck, cls: 'text-navy-700' },
        { label: 'On hold', value: k.onHold, icon: Pause, cls: 'text-ink-700' },
        { label: 'Disputed', value: k.disputed, icon: Scale, cls: k.disputed ? 'text-signalRed-700' : 'text-ink-700' },
      ]
    : [];
  const donePct = k && k.createdToday > 0 ? Math.min(100, Math.round((k.completedToday / k.createdToday) * 100)) : null;

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Gauge}
          title="Control Centre"
          subtitle="Everything that needs a person right now: missed or near target times, requests without a partner, complaints, long holds and pending OTPs. Updates live."
          badge={
            canRead ? (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'live-dot bg-tealBrand' : 'bg-ink-400'}`} />
                {live.status === 'live' ? 'Live' : 'Connecting…'}
                {cc.data && (
                  <span className="font-normal">· {new Date(cc.data.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                )}
              </span>
            ) : undefined
          }
          actions={[
            { label: 'Refresh now', icon: RefreshCw, onClick: () => void cc.refetch() },
            { label: 'All open requests', icon: ClipboardList, href: '/requests' },
            { label: 'Requests that missed target time', icon: AlarmClock, href: '/requests?sla=BREACHED' },
            { label: 'Complaints', icon: MessageSquareWarning, href: '/complaints' },
            { label: 'Change the rules', hint: 'Settings → Operations', icon: Settings, href: '/settings' },
          ]}
        />

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role can&apos;t view the control centre (needs request access).
          </div>
        )}
        {cc.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            {cc.error.message}
          </div>
        )}

        <StatTiles
          items={tiles.length ? tiles : Array.from({ length: 6 }, (_, i) => ({ key: `s${i}`, label: ' ', value: '' }))}
          loading={cc.isPending && canRead}
          active={filter}
          onSelect={(key) => {
            if (!tiles.length) return;
            setFilter((cur) => (cur === key || key === 'ALL' ? 'ALL' : (key as NeedsActionReason)));
          }}
        />

        {k && (
          <section className="at-card bento-enter stagger-3 flex flex-col gap-4 rounded-2xl p-4 lg:flex-row lg:items-center" aria-label="Today">
            <div className="min-w-[220px] lg:w-1/4">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Today&apos;s progress</span>
                {donePct !== null && <span className="text-sm font-bold tabular-nums text-ink-950">{donePct}%</span>}
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas-well" role="img" aria-label={`${k.completedToday} completed of ${k.createdToday} raised today`}>
                <div className="bar-grow-x h-full rounded-full bg-tealBrand-600" style={{ width: `${donePct ?? 0}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-ink-500">
                {k.completedToday} completed of {k.createdToday} raised today
              </p>
            </div>
            <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-5">
              {today.map((d) => {
                const Icon = d.icon;
                return (
                  <div key={d.label} className="rounded-xl bg-canvas-well px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {d.label}
                    </div>
                    <div className={`mt-0.5 text-lg font-bold tabular-nums ${d.cls}`}>
                      <Num value={d.value} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <section className="at-card rounded-2xl p-5 xl:col-span-7" aria-labelledby="needs-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="needs-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <AlertTriangle className="h-4 w-4 text-signalRed-700" aria-hidden="true" /> Needs action now
                <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[11px] text-ink-700">
                  {filtersOn ? `${items.length} of ${cc.data?.needsAction.length ?? 0}` : (cc.data?.needsAction.length ?? 0)}
                </span>
              </h2>
              {filtersOn && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('ALL');
                    setSearch('');
                    setPriority('');
                  }}
                  className="text-[11px] font-bold text-navy-700 hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search request no., issue, city, PIN or partner"
                aria-label="Search needs-action list"
                className="h-8 w-full rounded-xl border border-line bg-canvas-muted px-3 text-xs text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none sm:w-72"
              />
              <FilterSelect
                label="Priority"
                value={priority}
                onChange={setPriority}
                options={PRIORITIES.map((p) => ({
                  value: p,
                  label: p.charAt(0) + p.slice(1).toLowerCase(),
                  count: (cc.data?.needsAction ?? []).filter((i) => i.priority === p).length,
                }))}
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">
                <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  aria-label="Sort"
                  className="h-8 rounded-xl border border-line bg-canvas-card px-2 text-[11px] font-bold text-ink-950"
                >
                  <option value="urgent">Most urgent first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="newest">Newest first</option>
                </select>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <FilterChip active={filter === 'ALL'} onClick={() => setFilter('ALL')} label="All" />
              {NEEDS_ACTION_REASONS.filter((r) => counts[r]).map((r) => (
                <FilterChip
                  key={r}
                  active={filter === r}
                  onClick={() => setFilter(r)}
                  label={`${NEEDS_ACTION_LABELS[r]} · ${counts[r]}`}
                />
              ))}
            </div>
            <ul className="mt-3 divide-y divide-line">
              {cc.isPending &&
                canRead &&
                Array.from({ length: 4 }, (_, n) => (
                  <li key={n} className="py-3">
                    <Skeleton className="h-12 w-full rounded-xl" />
                  </li>
                ))}
              {items.map((i, n) => (
                <NeedsActionRow key={i.ticketId} i={i} now={now} index={n} />
              ))}
              {cc.data && items.length === 0 && (
                <li className="flex flex-col items-center gap-2 py-10 text-center text-xs text-ink-500">
                  <CheckCircle2 className="h-8 w-8 text-tealBrand-600" aria-hidden="true" />
                  {filtersOn ? 'Nothing matches these filters.' : 'All clear. Nothing needs action right now.'}
                </li>
              )}
            </ul>
            {cc.data && (
              <p className="mt-3 text-[11px] text-ink-500">
                New requests count as waiting after {cc.data.rules.newWaitingMinutes} min; &ldquo;due soon&rdquo; is within{' '}
                {cc.data.rules.dueSoonMinutes} min; holds after {cc.data.rules.holdLongHours} h; OTPs after{' '}
                {cc.data.rules.otpPendingHours} h. Change these in Settings → Operations.
              </p>
            )}
          </section>

          {/* Sized to its content and kept in view while the list scrolls: no empty stretch under the map */}
          <section
            className="at-card space-y-3 rounded-2xl p-5 xl:sticky xl:top-4 xl:col-span-5 xl:self-start"
            aria-labelledby="map-title"
          >
            <h2 id="map-title" className="text-sm font-bold text-ink-950">
              Open requests across India
            </h2>
            {canMap ? (
              <>
                <OpsMap data={map.data} heightClass="h-[380px] xl:h-[520px]" />
                <div className="flex flex-wrap gap-3 text-[11px] text-ink-500">
                  <Legend className="bg-navy-700" label="Open" />
                  <Legend className="bg-signalRed-600" label="Target missed" />
                  <Legend className="border border-tealBrand bg-transparent" label="Partner coverage" />
                </div>
              </>
            ) : (
              <p className="text-xs text-ink-500">The map needs dashboard access (dashboard:admin_read).</p>
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
        active ? 'bg-navy-900 text-white' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50 hover:text-ink-950'
      }`}
    >
      {label}
    </button>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-full ${className}`} aria-hidden="true" /> {label}
    </span>
  );
}

function NeedsActionRow({ i, now, index }: { i: NeedsActionItem; now: number; index: number }) {
  return (
    <li className="animate-fade-up" style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}>
      <Link
        href={`/requests/${i.ticketId}`}
        className="group relative -mx-2 flex flex-col gap-1.5 rounded-xl py-3 pl-5 pr-2 transition hover:bg-canvas-well sm:flex-row sm:items-center sm:gap-3"
      >
        <span className={`absolute bottom-3 left-2 top-3 w-1 rounded-full ${REASON_RAIL[i.reason]}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-navy-700 group-hover:underline">{i.ticketNo}</span>
            <PriorityBadge priority={i.priority} />
            <StatusBadge status={i.status} />
          </div>
          <div className="mt-0.5 truncate text-[13px] font-semibold text-ink-950">{i.issueName}</div>
          <div className="truncate text-[11px] text-ink-500">
            {i.city} · {i.pincode}
            {i.partnerName ? ` · ${i.partnerName}` : ''}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:max-w-[45%] sm:justify-end">
          {i.reasons.map((r) => (
            <span key={r} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${REASON_CHIP[r]}`}>
              {NEEDS_ACTION_LABELS[r]}
            </span>
          ))}
          <span className="w-full text-right text-[11px] text-ink-500 sm:w-auto">{relative(i.since, now)}</span>
        </div>
      </Link>
    </li>
  );
}
