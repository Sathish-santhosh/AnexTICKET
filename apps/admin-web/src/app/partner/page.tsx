'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileUp,
  Gauge,
  LayoutDashboard,
  MapPin,
  Plus,
  ShieldCheck,
  Star,
  TimerOff,
  UserRoundX,
  Users,
  Wrench,
} from 'lucide-react';
import { PARTNER_STATUS_LABELS } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import {
  EngineerPerformanceTable,
  formatMinutes,
  MonthlyTrendChart,
  Notice,
  pct,
  StatTile,
} from '@/components/partner-desk-ui';
import { PartnerScorecardCard } from '@/components/scorecard-ui';
import { Skeleton } from '@/components/skeleton';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useMyScorecardQuery } from '@/lib/ops-hooks';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

export default function PartnerDashboardPage() {
  const { user, loading, roleHint, hasPermission } = useAuth();
  useRootBackGuard(Boolean(user || (loading && roleHint === 'PARTNER_USER')));
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canDashboard = isPartner && hasPermission('dashboard:partner_read');

  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dash = usePartnerDashboardQuery(canDashboard);
  const scorecard = useMyScorecardQuery(canDashboard);

  const dossier = dossierQuery.data;
  const partner = dossier?.partner ?? user?.partnerSummary;
  const isApproved = partner?.approvalStatus === 'APPROVED';
  const d = dash.data;
  const statusMax = Math.max(1, ...(d?.byStatus.map((s) => s.count) ?? [1]));

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-6">
        <section className="glass-panel relative overflow-hidden p-6 sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-tealBrand-500/15 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                  isApproved
                    ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                    : 'border-coral-500/30 bg-coral-50 text-coral-600'
                }`}
              >
                {isApproved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                {isApproved ? 'Verified Authorized Service Partner' : 'Pending Verification'}
              </div>
              <h1 className="mt-3 flex items-center gap-2.5 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
                <LayoutDashboard className="h-7 w-7 text-navy-900" />
                {user ? (dossier?.partner.tradeName || partner?.legalName || user.fullName) : <Skeleton className="h-8 w-56 rounded-lg" />}
              </h1>
              <p className="mt-1 text-sm text-ink-700">
                Your requests, engineers and results in one place.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold text-ink-700">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas-well px-3 py-2">
                <ShieldCheck className="h-4 w-4 text-navy-900" /> Tier {partner?.tier ?? '—'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas-well px-3 py-2">
                <Gauge className="h-4 w-4 text-navy-900" /> Capacity {partner ? `${partner.openTicketCount} / ${partner.maxOpenTickets}` : '—'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas-well px-3 py-2">
                <MapPin className="h-4 w-4 text-navy-900" /> {d ? `${d.company.coveragePincodes} coverage zones` : dossier ? `${dossier.coverages.length} coverage zones` : '—'}
              </span>
            </div>
          </div>
        </section>

        {/* What needs attention now */}
        <div className="space-y-2">
          {dossier && !dossier.partner.documentsValid && (
            <Notice kind="err" text="A mandatory compliance document has expired. Upload the renewed document to keep receiving requests." />
          )}
          {dossier && dossier.partner.documentsValid && dossier.expiringDocsCount > 0 && (
            <Notice kind="warn" text={`${dossier.expiringDocsCount} compliance document(s) expire within 30 days. Renew them early.`} />
          )}
          {d && d.tickets.awaitingEngineer > 0 && (
            <Link
              href="/partner/requests"
              className="flex items-center gap-2.5 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-bold text-signalRed-700 hover:underline"
            >
              <UserRoundX className="h-4 w-4 shrink-0" />
              {d.tickets.awaitingEngineer} request(s) are waiting for an engineer. Assign now →
            </Link>
          )}
          {d && d.tickets.slaBreachedNow > 0 && (
            <Link
              href="/partner/requests?sla=BREACHED"
              className="flex items-center gap-2.5 rounded-xl border border-coral-500/35 bg-coral-50 p-3 text-xs font-bold text-coral-700 hover:underline"
            >
              <TimerOff className="h-4 w-4 shrink-0" />
              {d.tickets.slaBreachedNow} open request(s) are past their SLA time →
            </Link>
          )}
          {d && d.engineers.pending > 0 && (
            <Link
              href="/partner/engineers"
              className="flex items-center gap-2.5 rounded-xl border border-line bg-canvas-well p-3 text-xs font-semibold text-ink-700 hover:underline"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-coral-600" />
              {d.engineers.pending} engineer(s) are waiting for AnexSECURE verification. Upload their ID documents to speed it up →
            </Link>
          )}
        </div>

        {user && !canDashboard && (
          <Notice kind="err" text="Your role cannot view the company dashboard (needs dashboard:partner_read)." />
        )}
        {dash.isError && <Notice kind="err" text={dash.error.message} />}

        {canDashboard && (
          <>
            <section aria-label="Requests" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {d ? (
                <>
                  <StatTile label="Active requests" value={d.tickets.active} hint={`${d.tickets.inField} in the field · ${d.tickets.onHold} on hold`} icon={ClipboardList} href="/partner/requests" />
                  <StatTile label="Needs an engineer" value={d.tickets.awaitingEngineer} hint={`${d.tickets.pendingConfirmation} waiting for customer OTP`} icon={UserRoundX} tone={d.tickets.awaitingEngineer ? 'red' : 'navy'} href="/partner/requests" />
                  <StatTile label="Completed this month" value={d.tickets.completedThisMonth} hint={`${d.tickets.receivedThisMonth} received · ${d.tickets.completedTotal} completed all time`} icon={CheckCircle2} tone="teal" />
                  <StatTile label="SLA missed this month" value={d.tickets.slaMissedThisMonth} hint={`${d.tickets.slaBreachedNow} past due right now`} icon={TimerOff} tone={d.tickets.slaMissedThisMonth ? 'coral' : 'navy'} href="/partner/requests?sla=MISSED&status=ALL" />
                </>
              ) : (
                Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[108px] rounded-2xl" />)
              )}
            </section>

            <section aria-label="Team and quality" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {d ? (
                <>
                  <StatTile label="Engineers" value={`${d.engineers.verified} / ${d.engineers.total}`} hint={`verified & active · ${d.engineers.pending} pending`} icon={Users} href="/partner/engineers" />
                  <StatTile label="Engineers free now" value={d.engineers.free} hint={`${d.engineers.busy} busy with a job`} icon={Wrench} tone="teal" href="/partner/engineers" />
                  <StatTile label="Customer rating" value={d.quality.ratingAvg === null ? '—' : `${d.quality.ratingAvg.toFixed(1)} ★`} hint={`${d.quality.ratingCount} rating(s)`} icon={Star} tone="coral" href="/partner/performance" />
                  <StatTile label="On time (90 days)" value={pct(d.quality.onTimeRate)} hint={`avg completion ${formatMinutes(d.quality.avgCompletionMinutes)}`} icon={Gauge} href="/partner/performance" />
                </>
              ) : (
                Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[108px] rounded-2xl" />)
              )}
            </section>

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="xl:col-span-7">
                {d ? <MonthlyTrendChart trend={d.trend} /> : <Skeleton className="h-64 rounded-2xl" />}
              </div>
              <section className="at-card rounded-2xl p-5 xl:col-span-5" aria-labelledby="by-status-title">
                <h2 id="by-status-title" className="text-sm font-bold text-ink-950">Requests by status</h2>
                {!d ? (
                  <Skeleton className="mt-3 h-40 rounded-xl" />
                ) : d.byStatus.length === 0 ? (
                  <p className="mt-3 text-xs text-ink-500">No requests allocated to you yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {d.byStatus.map((s) => (
                      <li key={s.status} className="grid grid-cols-[8.5rem_1fr_2.5rem] items-center gap-2 text-xs" title={`${PARTNER_STATUS_LABELS[s.status]}: ${s.count}`}>
                        <span className="truncate text-ink-700">{PARTNER_STATUS_LABELS[s.status]}</span>
                        <span className="h-2.5 rounded-full bg-canvas-muted">
                          <span className="block h-2.5 rounded-full bg-navy-700" style={{ width: `${Math.max(3, (s.count / statusMax) * 100)}%` }} />
                        </span>
                        <span className="text-right font-bold tabular-nums text-ink-950">{s.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {d && d.byProduct.length > 0 && (
                  <div className="mt-4 border-t border-line pt-3">
                    <div className="text-[11px] font-semibold text-ink-500">Last 90 days by product</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {d.byProduct.map((p) => (
                        <span key={p.productLine} className="rounded-lg border border-line bg-canvas-well px-2.5 py-1 text-[11px] font-semibold text-ink-700">
                          {PRODUCT_LABEL[p.productLine] ?? p.productLine} <span className="tabular-nums text-ink-950">{p.count}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>

            <section className="at-card overflow-hidden rounded-2xl" aria-labelledby="eng-top-title">
              <div className="flex items-center justify-between gap-2 px-4 pt-4">
                <h2 id="eng-top-title" className="text-sm font-bold text-ink-950">Engineer workload</h2>
                <Link href="/partner/engineers" className="text-xs font-bold text-navy-700 hover:underline">
                  All engineers →
                </Link>
              </div>
              {d ? <EngineerPerformanceTable rows={d.engineerRows} limit={5} /> : <Skeleton className="m-4 h-40 rounded-xl" />}
            </section>
          </>
        )}

        <section aria-label="Quick actions" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { href: '/partner/requests', label: 'Assign requests', icon: ClipboardList },
            { href: '/partner/engineers', label: 'Add an engineer', icon: Plus },
            { href: '/partner/coverage', label: 'Add coverage area', icon: MapPin },
            { href: '/partner/documents', label: 'Upload a document', icon: FileUp },
          ].map((a) => (
            <Link key={a.href} href={a.href} className="at-card flex items-center gap-3 rounded-2xl p-4 text-xs font-bold text-ink-950 transition hover:border-navy-900/30">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
                <a.icon className="h-4 w-4" />
              </span>
              {a.label}
            </Link>
          ))}
        </section>

        {canDashboard && (scorecard.fetchStatus !== 'idle' || scorecard.data || scorecard.isError) && (
          <PartnerScorecardCard card={scorecard.data} error={scorecard.isError ? scorecard.error.message : null} />
        )}
      </div>
    </AdminShell>
  );
}
