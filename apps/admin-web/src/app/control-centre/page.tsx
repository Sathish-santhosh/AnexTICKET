'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Gauge, Radio } from 'lucide-react';
import { NEEDS_ACTION_LABELS, NEEDS_ACTION_REASONS, type NeedsActionItem, type NeedsActionReason } from '@anexticket/shared';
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

  const items = useMemo(
    () => (cc.data?.needsAction ?? []).filter((i) => filter === 'ALL' || i.reasons.includes(filter)),
    [cc.data, filter],
  );
  const counts = useMemo(() => {
    const c: Partial<Record<NeedsActionReason, number>> = {};
    for (const i of cc.data?.needsAction ?? []) for (const r of i.reasons) c[r] = (c[r] ?? 0) + 1;
    return c;
  }, [cc.data]);
  const now = cc.data ? new Date(cc.data.generatedAt).getTime() : 0;
  const k = cc.data?.counters;

  const tiles = k
    ? [
        { label: 'Open requests', value: k.open, tone: 'text-ink-950' },
        { label: 'Waiting for a partner', value: k.waitingAllocation, tone: 'text-navy-700' },
        { label: 'In the field', value: k.inField, tone: 'text-navy-700' },
        { label: 'SLA missed', value: k.slaBreached, tone: k.slaBreached ? 'text-signalRed-700' : 'text-ink-950' },
        { label: 'Due within the hour', value: k.slaDueSoon, tone: k.slaDueSoon ? 'text-brandOrange' : 'text-ink-950' },
        { label: 'On hold', value: k.onHold, tone: 'text-ink-950' },
        { label: 'Waiting for OTP', value: k.awaitingOtp, tone: 'text-ink-950' },
        { label: 'Disputed', value: k.disputed, tone: k.disputed ? 'text-signalRed-700' : 'text-ink-950' },
        { label: 'Complaints overdue', value: k.complaintsOverdue, tone: k.complaintsOverdue ? 'text-signalRed-700' : 'text-ink-950' },
        { label: 'Raised today', value: k.createdToday, tone: 'text-ink-950' },
        { label: 'Completed today', value: k.completedToday, tone: 'text-tealBrand-700' },
      ]
    : [];

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <Gauge className="h-6 w-6 text-navy-900" /> Control Centre
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Every open request that needs a person now: missed or close SLAs, unallocated requests, complaints, long holds
              and pending OTPs.
            </p>
          </div>
          {canRead && (
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-[11px] font-bold sm:self-auto ${
                live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
              }`}
            >
              <Radio className="h-3 w-3" aria-hidden="true" />
              {live.status === 'live' ? 'Live' : 'Connecting…'}
              {cc.data && <span className="font-normal">· updated {new Date(cc.data.generatedAt).toLocaleTimeString('en-IN')}</span>}
            </span>
          )}
        </div>

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view the control centre (needs ticket:read_all).
          </div>
        )}
        {cc.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            {cc.error.message}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6" aria-label="Live counters">
          {cc.isPending && canRead
            ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[74px] rounded-2xl" />)
            : tiles.map((t) => (
                <div key={t.label} className="at-card rounded-2xl p-3.5">
                  <div className="text-[11px] font-semibold text-ink-500">{t.label}</div>
                  <div className={`mt-1 text-2xl font-extrabold tabular-nums ${t.tone}`}>{t.value}</div>
                </div>
              ))}
        </section>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <section className="at-card rounded-2xl p-5 xl:col-span-7" aria-labelledby="needs-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="needs-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <AlertTriangle className="h-4 w-4 text-signalRed-700" aria-hidden="true" /> Needs action now
                <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[11px] text-ink-700">{cc.data?.needsAction.length ?? 0}</span>
              </h2>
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
              {items.map((i) => (
                <NeedsActionRow key={i.ticketId} i={i} now={now} />
              ))}
              {cc.data && items.length === 0 && (
                <li className="py-10 text-center text-xs text-ink-500">Nothing needs action right now.</li>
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

          <section className="at-card space-y-3 rounded-2xl p-5 xl:col-span-5" aria-labelledby="map-title">
            <h2 id="map-title" className="text-sm font-bold text-ink-950">
              Open requests across India
            </h2>
            {canMap ? (
              <>
                <OpsMap data={map.data} />
                <div className="flex flex-wrap gap-3 text-[11px] text-ink-500">
                  <Legend className="bg-navy-700" label="Open" />
                  <Legend className="bg-signalRed-600" label="SLA late" />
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

function NeedsActionRow({ i, now }: { i: NeedsActionItem; now: number }) {
  return (
    <li>
      <Link href={`/requests/${i.ticketId}`} className="group flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:gap-3">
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
