'use client';

import React from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import type { PartnerDashboard, PartnerDashboardEngineerRow } from '@anexticket/shared';
import { VIZ } from '@/components/charts';
import { PRODUCT_LABEL } from '@/components/ticket-ui';

/** Shared pieces of the partner desk pages. */

/** Ticket statuses grouped the way partners think about them (dashboard + performance donuts). */
export const PARTNER_STATUS_BUCKETS: Array<{ key: string; label: string; statuses: string[]; color: string }> = [
  { key: 'assign', label: 'Needs an engineer', statuses: ['ALLOCATED'], color: VIZ[1] },
  { key: 'field', label: 'Engineer working', statuses: ['ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS'], color: VIZ[0] },
  { key: 'hold', label: 'On hold', statuses: ['ON_HOLD'], color: VIZ[3] },
  { key: 'otp', label: 'Waiting for customer OTP', statuses: ['PENDING_CONFIRMATION'], color: VIZ[4] },
  { key: 'done', label: 'Completed', statuses: ['COMPLETED', 'CLOSED'], color: VIZ[2] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['CANCELLED'], color: VIZ[5] },
];

export function PartnerPageHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
          <Icon className="h-6 w-6 text-navy-900" /> {title}
        </h1>
        <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>
      </div>
      {actions}
    </div>
  );
}

export function Notice({ kind, text }: { kind: 'ok' | 'err' | 'warn'; text: string }) {
  const tone =
    kind === 'ok'
      ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
      : kind === 'warn'
        ? 'border-coral-500/35 bg-coral-50 text-coral-700'
        : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700';
  return (
    <div role={kind === 'err' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-xs font-medium ${tone}`}>
      {text}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'navy',
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'navy' | 'teal' | 'coral' | 'red';
  href?: string;
}) {
  const tint = {
    navy: 'bg-navy-50 text-navy-900',
    teal: 'bg-tealBrand-50 text-tealBrand-700',
    coral: 'bg-coral-50 text-coral-600',
    red: 'bg-signalRed-50 text-signalRed-700',
  }[tone];
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-ink-500">{label}</span>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tint}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-extrabold tabular-nums tracking-tight text-ink-950">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-500">{hint}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="at-card block rounded-2xl p-4 transition hover:border-navy-900/30">
      {body}
    </Link>
  ) : (
    <div className="at-card rounded-2xl p-4">{body}</div>
  );
}

export function formatMinutes(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min`;
  return `${Math.round(h / 24)} days`;
}

export function pct(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
}

export function Stars({ value, count }: { value: number | null; count?: number }) {
  if (value === null) return <span className="text-ink-500">No ratings</span>;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <Star className="h-3.5 w-3.5 fill-coral-500 text-coral-500" aria-hidden="true" />
      <span className="font-bold text-ink-950">{value.toFixed(1)}</span>
      {count !== undefined && <span className="text-ink-500">({count})</span>}
    </span>
  );
}

/** Received vs completed per month, as paired bars (SVG, matches the admin reports chart). */
export function MonthlyTrendChart({ trend }: { trend: PartnerDashboard['trend'] }) {
  const max = Math.max(1, ...trend.map((x) => Math.max(x.received, x.completed)));
  const W = 600;
  const H = 160;
  const step = W / trend.length;
  const bar = Math.min(28, step / 2 - 6);
  return (
    <section className="at-card rounded-2xl p-5" aria-labelledby="partner-trend-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="partner-trend-title" className="text-sm font-bold text-ink-950">
          Requests received and completed, last 6 months
        </h2>
        <div className="flex gap-3 text-[11px] text-ink-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-navy-700" /> Received
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-tealBrand-600" /> Completed
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H + 24}`}
        className="mt-3 h-auto w-full"
        role="img"
        aria-label={trend.map((x) => `${monthLabel(x.month)}: ${x.received} received, ${x.completed} completed`).join('; ')}
      >
        <line x1={0} x2={W} y1={H} y2={H} className="stroke-line" />
        {trend.map((x, i) => {
          const cx = i * step + step / 2;
          const h1 = (x.received / max) * (H - 18);
          const h2 = (x.completed / max) * (H - 18);
          return (
            <g key={x.month}>
              <title>{`${monthLabel(x.month)}: ${x.received} received, ${x.completed} completed`}</title>
              {/* Wide invisible hit target so the tooltip is easy to reach */}
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              <rect x={cx - bar - 1} y={H - h1} width={bar} height={h1} rx={4} className="fill-navy-700" />
              <rect x={cx + 1} y={H - h2} width={bar} height={h2} rx={4} className="fill-tealBrand-600" />
              <text x={cx} y={H + 16} textAnchor="middle" className="fill-ink-500 text-[11px]">
                {monthLabel(x.month)}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>Monthly requests</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Received</th>
            <th>Completed</th>
          </tr>
        </thead>
        <tbody>
          {trend.map((x) => (
            <tr key={x.month}>
              <td>{x.month}</td>
              <td>{x.received}</td>
              <td>{x.completed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const VERIFICATION_TONE: Record<string, string> = {
  VERIFIED: 'chip-teal',
  PENDING: 'bg-coral-50 text-coral-700',
  REJECTED: 'bg-signalRed-50 text-signalRed-700',
  SUSPENDED: 'bg-signalRed-50 text-signalRed-700',
};

export function VerificationChip({ status, active = true }: { status: string; active?: boolean }) {
  const label = !active && status === 'VERIFIED' ? 'Inactive' : status.charAt(0) + status.slice(1).toLowerCase();
  const tone = !active ? 'bg-canvas-muted text-ink-500' : (VERIFICATION_TONE[status] ?? 'bg-canvas-muted text-ink-700');
  return <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${tone}`}>{label}</span>;
}

/** Engineer workload and results; `limit` shows only the top rows. */
export function EngineerPerformanceTable({
  rows,
  limit,
  docsCount,
  emptyText = 'No engineers added yet.',
}: {
  rows: PartnerDashboardEngineerRow[];
  limit?: number;
  /** When given, adds a "Docs" column with the documents on file per engineer. */
  docsCount?: Map<string, number>;
  emptyText?: string;
}) {
  const shown = limit ? rows.slice(0, limit) : rows;
  if (shown.length === 0) return <p className="p-4 text-xs text-ink-500">{emptyText}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-xs">
        <thead className="text-left text-[11px] text-ink-500">
          <tr className="border-b border-line">
            <th className="px-4 py-2 font-semibold">Engineer</th>
            <th className="px-2 py-2 font-semibold">Status</th>
            <th className="px-2 py-2 font-semibold">Skills</th>
            {docsCount && <th className="px-2 py-2 text-right font-semibold">Docs</th>}
            <th className="px-2 py-2 text-right font-semibold">Jobs in hand</th>
            <th className="px-2 py-2 text-right font-semibold">Done this month</th>
            <th className="px-2 py-2 text-right font-semibold">Done total</th>
            <th className="px-4 py-2 text-right font-semibold">Rating</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {shown.map((e) => (
            <tr key={e.id}>
              <td className="px-4 py-2.5">
                <div className="font-bold text-ink-950">{e.fullName}</div>
                <div className="font-mono text-[10px] text-ink-500">
                  {e.anexEngineerId} · {e.phone}
                </div>
              </td>
              <td className="px-2 py-2.5">
                <VerificationChip status={e.verificationStatus} active={e.isActive} />
              </td>
              <td className="px-2 py-2.5 text-ink-700">
                {e.skills.length ? e.skills.map((s) => PRODUCT_LABEL[s] ?? s).join(', ') : '—'}
              </td>
              {docsCount && (
                <td className={`px-2 py-2.5 text-right tabular-nums ${docsCount.get(e.id) ? 'text-ink-950' : 'font-bold text-coral-700'}`}>
                  {docsCount.get(e.id) ?? 0}
                </td>
              )}
              <td className={`px-2 py-2.5 text-right tabular-nums ${e.activeJobs ? 'font-bold text-ink-950' : 'text-ink-500'}`}>
                {e.activeJobs}
              </td>
              <td className="px-2 py-2.5 text-right tabular-nums text-ink-950">{e.completedThisMonth}</td>
              <td className="px-2 py-2.5 text-right tabular-nums text-ink-700">{e.completedTotal}</td>
              <td className="px-4 py-2.5 text-right">
                <Stars value={e.ratingAvg} count={e.ratingCount || undefined} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
