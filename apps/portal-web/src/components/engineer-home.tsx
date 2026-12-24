'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  Gauge,
  PauseCircle,
  Star,
  Trophy,
  Wrench,
} from 'lucide-react';
import { ENGINEER_STATUS_LABELS, PREFERRED_SLOT_LABELS, type EngineerStats } from '@anexticket/shared';
import { ErrorNote, formatDate, formatMinutes, PriorityChip, ProductIcon, SlaChip, StatusChip, timeAgo } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useEngineerProfile, useEngineerStats, useMyJobs } from '@/lib/engineer-api';

function monthShort(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
}

function Tile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'navy',
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'navy' | 'teal' | 'orange';
}) {
  const tint = { navy: 'bg-navy-50 text-navy-900', teal: 'bg-tealBrand-50 text-tealBrand-700', orange: 'bg-brandOrange-50 text-brandOrange' }[tone];
  return (
    <div className="glass-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-500">{label}</span>
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tint}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-extrabold tabular-nums text-ink-950">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-500">{hint}</div>}
    </div>
  );
}

/** Completed jobs per month: one series, so direct labels instead of a legend. */
function MonthlyBars({ trend }: { trend: EngineerStats['trend'] }) {
  const max = Math.max(1, ...trend.map((t) => t.completed));
  return (
    <section className="glass-panel p-5" aria-labelledby="eng-trend-title">
      <h2 id="eng-trend-title" className="text-base font-bold text-ink-950">
        Jobs completed, last 6 months
      </h2>
      <div className="mt-4 flex h-36 items-end gap-3" role="img" aria-label={trend.map((t) => `${monthShort(t.month)} ${t.completed}`).join(', ')}>
        {trend.map((t) => (
          <div key={t.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${monthShort(t.month)}: ${t.completed} completed`}>
            <span className="text-xs font-bold tabular-nums text-ink-950">{t.completed}</span>
            <span className="w-full max-w-[36px] rounded-t bg-tealBrand-600" style={{ height: `${Math.max(2, (t.completed / max) * 100)}%` }} />
            <span className="text-[11px] text-ink-500">{monthShort(t.month)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function EngineerHome({ enabled, name }: { enabled: boolean; name?: string }) {
  const stats = useEngineerStats(enabled);
  const profile = useEngineerProfile(enabled);
  const next = useMyJobs('ACTIVE', 1, enabled);
  const s = stats.data;
  const p = profile.data;
  const notReady = p && (p.verificationStatus !== 'VERIFIED' || !p.isActive);
  const upcoming = next.data?.items.slice(0, 3) ?? [];

  return (
    <>
      <section className="hero-spotlight bento-enter relative overflow-hidden rounded-3xl p-6 text-white sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-tealBrand-500/30 blur-3xl" />
        <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-tealBrand-100">
              <CheckCircle2 className="h-3 w-3" /> AnexSECURE Field Engineer Hub
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
              {name ?? <Skeleton className="inline-block h-7 w-40 bg-white/20" />}
            </h1>
            <p className="mt-1 text-xs text-white/75">
              {p ? `${p.anexEngineerId} · ${p.partner.name}` : 'Your visits, GPS check-in, photos and completion codes.'}
            </p>
            <Link
              href="/jobs"
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-navy-900 shadow-sm transition hover:bg-white/90"
            >
              Open my jobs <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-3 gap-2.5 lg:w-[360px]">
            {[
              { label: 'Today', value: s?.todayJobs },
              { label: 'Active', value: s?.activeJobs },
              { label: 'Done today', value: s?.completedToday },
            ].map((t) => (
              <Link key={t.label} href="/jobs" className="rounded-2xl border border-white/15 bg-white/10 p-3 transition hover:bg-white/15">
                <div className="text-2xl font-extrabold tabular-nums">{t.value ?? <Skeleton className="inline-block h-6 w-8 bg-white/20" />}</div>
                <div className="text-[11px] font-semibold text-white/70">{t.label}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {notReady && (
        <div role="status" className="rounded-2xl bg-brandOrange-50 p-3.5 text-sm text-ink-700 ring-1 ring-brandOrange/20">
          <b className="text-ink-950">
            {p.verificationStatus === 'PENDING' ? 'Verification pending.' : !p.isActive ? 'Your account is inactive.' : `Account ${p.verificationStatus.toLowerCase()}.`}
          </b>{' '}
          You get jobs once AnexSECURE verifies you. Ask {p.partner.name} if this takes long.
        </div>
      )}
      {stats.isError && <ErrorNote message={stats.error.message} />}

      <section aria-label="Your numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {s ? (
          <>
            <Tile label="Completed this month" value={s.completedThisMonth} hint={`${s.completedTotal} all time`} icon={Trophy} tone="teal" />
            <Tile label="On hold" value={s.onHold} hint="waiting on parts or customer" icon={PauseCircle} tone={s.onHold ? 'orange' : 'navy'} />
            <Tile label="Customer rating" value={s.ratingAvg === null ? '—' : `${s.ratingAvg.toFixed(1)} ★`} hint={`${s.ratingCount} rating(s)`} icon={Star} tone="orange" />
            <Tile
              label="Reached on time"
              value={s.onTimeRate === null ? '—' : `${s.onTimeRate}%`}
              hint={s.avgWorkMinutes === null ? 'last 90 days' : `avg ${formatMinutes(s.avgWorkMinutes)} on site`}
              icon={Gauge}
            />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[104px] rounded-2xl" />)
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="glass-panel p-5 sm:p-6 lg:col-span-7" aria-labelledby="next-jobs-title">
          <div className="flex items-center justify-between gap-2">
            <h2 id="next-jobs-title" className="text-base font-bold text-ink-950">
              Up next
            </h2>
            <Link href="/jobs" className="text-xs font-bold text-navy-700 hover:underline">
              All jobs →
            </Link>
          </div>
          {!next.data ? (
            <Skeleton className="mt-3 h-32 rounded-2xl" />
          ) : upcoming.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-ink-500">
              <CalendarCheck className="h-4 w-4" /> No active jobs. New assignments appear here and you get an SMS.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {upcoming.map((j) => (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className="flex items-start gap-3 rounded-2xl p-3 ring-1 ring-line transition hover:bg-canvas-muted">
                    <ProductIcon line={j.productLine} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-ink-500">{j.ticketNo}</span>
                        <StatusChip status={j.status} label={ENGINEER_STATUS_LABELS[j.status]} />
                        <PriorityChip priority={j.priority} />
                        <SlaChip sla={j.sla} />
                      </div>
                      <div className="mt-0.5 truncate text-sm font-bold text-ink-950">{j.issueName}</div>
                      <div className="mt-0.5 text-xs text-ink-500">
                        {j.siteLabel}, {j.city} · {formatDate(j.preferredDate)} {PREFERRED_SLOT_LABELS[j.preferredSlot].split(' (')[0]}
                      </div>
                    </div>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-ink-400" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass-panel p-5 sm:p-6 lg:col-span-5" aria-labelledby="ratings-title">
          <h2 id="ratings-title" className="text-base font-bold text-ink-950">
            Recent customer ratings
          </h2>
          {!s ? (
            <Skeleton className="mt-3 h-32 rounded-2xl" />
          ) : s.recentRatings.length === 0 ? (
            <p className="mt-3 text-sm text-ink-500">No ratings yet. Customers rate after the job is closed.</p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {s.recentRatings.map((r) => (
                <li key={`${r.ticketNo}-${r.ratedAt}`} className="text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-ink-500">{r.ticketNo}</span>
                    <span className="inline-flex items-center gap-1 font-bold text-ink-950" aria-label={`${r.stars} out of 5`}>
                      <Star className="h-3.5 w-3.5 fill-brandOrange text-brandOrange" aria-hidden="true" /> {r.stars}
                    </span>
                  </div>
                  {r.comment && <p className="mt-0.5 line-clamp-2 text-xs text-ink-700">“{r.comment}”</p>}
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-500">
                    <Clock className="h-3 w-3" /> {timeAgo(r.ratedAt)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {s && <MonthlyBars trend={s.trend} />}

      <Link href="/profile" className="glass-panel flex items-center gap-3 p-4 text-sm font-bold text-ink-950 transition hover:ring-1 hover:ring-navy-100">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
          <Wrench className="h-4 w-4" />
        </span>
        My profile, skills and documents
        <ChevronRight className="ml-auto h-4 w-4 text-ink-400" />
      </Link>
    </>
  );
}
