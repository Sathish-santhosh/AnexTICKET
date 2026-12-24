'use client';

import React, { useMemo } from 'react';
import { CheckCircle2, Gauge, MessageSquareWarning, Star, TimerOff, Trophy, XCircle } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import {
  EngineerPerformanceTable,
  formatMinutes,
  MonthlyTrendChart,
  Notice,
  PartnerPageHeader,
  pct,
  StatTile,
} from '@/components/partner-desk-ui';
import { PartnerScorecardCard } from '@/components/scorecard-ui';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useMyScorecardQuery } from '@/lib/ops-hooks';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';

export default function PartnerPerformancePage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('dashboard:partner_read'));
  const dash = usePartnerDashboardQuery(canRead);
  const scorecard = useMyScorecardQuery(canRead);
  const d = dash.data;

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

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader
          icon={Trophy}
          title="Performance"
          subtitle="How AnexSECURE scores your company, and how your engineers are doing."
        />
        {user && !canRead && <Notice kind="err" text="Your role cannot view performance (needs dashboard:partner_read)." />}
        {dash.isError && <Notice kind="err" text={dash.error.message} />}

        {canRead && (scorecard.fetchStatus !== 'idle' || scorecard.data || scorecard.isError) && (
          <PartnerScorecardCard card={scorecard.data} error={scorecard.isError ? scorecard.error.message : null} />
        )}

        {canRead && (
          <>
            <section aria-label="Quality" className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              {d ? (
                <>
                  <StatTile label="Customer rating" value={d.quality.ratingAvg === null ? '—' : `${d.quality.ratingAvg.toFixed(1)} ★`} hint={`${d.quality.ratingCount} rating(s)`} icon={Star} tone="coral" />
                  <StatTile label="On time (90 days)" value={pct(d.quality.onTimeRate)} hint="met every SLA step" icon={Gauge} tone="teal" />
                  <StatTile label="Avg completion" value={formatMinutes(d.quality.avgCompletionMinutes)} hint="allocation → done, 90 days" icon={CheckCircle2} />
                  <StatTile label="SLA missed this month" value={d.tickets.slaMissedThisMonth} icon={TimerOff} tone={d.tickets.slaMissedThisMonth ? 'coral' : 'navy'} />
                  <StatTile label="Open complaints" value={d.tickets.disputed} icon={MessageSquareWarning} tone={d.tickets.disputed ? 'red' : 'navy'} />
                  <StatTile label="Cancelled (all time)" value={d.tickets.cancelledTotal} icon={XCircle} />
                </>
              ) : (
                Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-2xl" />)
              )}
            </section>

            {d ? <MonthlyTrendChart trend={d.trend} /> : <Skeleton className="h-64 rounded-2xl" />}

            <section className="at-card overflow-hidden rounded-2xl" aria-labelledby="leaderboard-title">
              <div className="px-4 pt-4">
                <h2 id="leaderboard-title" className="text-sm font-bold text-ink-950">Engineer leaderboard</h2>
                <p className="text-[11px] text-ink-500">Ranked by jobs completed this month, then by customer rating.</p>
              </div>
              {d ? <EngineerPerformanceTable rows={ranked} /> : <Skeleton className="m-4 h-40 rounded-xl" />}
            </section>
          </>
        )}
      </div>
    </AdminShell>
  );
}
