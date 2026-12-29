'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileUp,
  Gauge,
  KeyRound,
  LayoutDashboard,
  MapPin,
  PieChart,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  TimerOff,
  TrendingUp,
  Trophy,
  Truck,
  UserRoundX,
  Users,
  Wrench,
  Boxes,
} from 'lucide-react';
import type { PartnerTicketSummary } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { AreaTrend, ChartCard, Donut, RankedBars, SimpleTable, VIZ, VIZ_CRITICAL, type Part, type TrendVariant } from '@/components/charts';
import { ChartVariantToggle, DeadlineChip, JourneyFlow, Reveal, Ring, SectionTitle, useNow, useStoredChoice, type FlowStage } from '@/components/dashboard-ops';
import { useCountUp } from '@/components/command-visuals';
import { Banner, PageHeader, ViewButton } from '@/components/list-kit';
import { EngineerPerformanceTable, formatMinutes, PARTNER_STATUS_BUCKETS, pct } from '@/components/partner-desk-ui';
import { PartnerScorecardCard } from '@/components/scorecard-ui';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge } from '@/components/ticket-ui';
import { usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useMyScorecardQuery } from '@/lib/ops-hooks';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';
import { usePartnerTicketsQuery } from '@/lib/partner-ticket-hooks';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

/** Where a request stands, in the partner's words (fixed order = fixed colour). */

function Num({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

/** Why a request is in the "needs action" list, most urgent first. */
function urgency(t: PartnerTicketSummary): { rank: number; label: string; tone: string } | null {
  if (t.sla.breached) return { rank: 0, label: 'Target missed', tone: 'bg-signalRed-50 text-signalRed-700' };
  if (t.status === 'ALLOCATED') return { rank: 1, label: 'Assign an engineer', tone: 'chip-org' };
  if (t.sla.minutesLeft !== null && t.sla.minutesLeft <= 60) return { rank: 2, label: 'Near target', tone: 'chip-org' };
  if (t.status === 'ON_HOLD') return { rank: 3, label: 'On hold', tone: 'bg-canvas-muted text-ink-700' };
  return null;
}

export default function PartnerDashboardPage() {
  const { user, loading, roleHint, hasPermission } = useAuth();
  useRootBackGuard(Boolean(user || (loading && roleHint === 'PARTNER_USER')));
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canDashboard = isPartner && hasPermission('dashboard:partner_read');
  const canTickets = isPartner && hasPermission('ticket:assign_engineer');
  const canManage = isPartner && hasPermission('partner:manage_own');
  const canAddEngineer = isPartner && hasPermission('engineer:manage_own_partner');

  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dash = usePartnerDashboardQuery(canDashboard);
  const scorecard = useMyScorecardQuery(canDashboard);
  const active = usePartnerTicketsQuery('ACTIVE', 1, canTickets);

  const dossier = dossierQuery.data;
  const partner = dossier?.partner ?? user?.partnerSummary;
  const isApproved = partner?.approvalStatus === 'APPROVED';
  const d = dash.data;
  const now = useNow();
  const [trendVariant, setTrendVariant] = useStoredChoice<TrendVariant>('partner.trend.variant', 'area', ['area', 'line', 'bar'] as const);

  const needs = useMemo(
    () =>
      (active.data?.items ?? [])
        .map((t) => ({ t, u: urgency(t) }))
        .filter((x): x is { t: PartnerTicketSummary; u: NonNullable<ReturnType<typeof urgency>> } => x.u !== null)
        .sort((a, b) => a.u.rank - b.u.rank || (b.t.minutesSinceAllocation ?? 0) - (a.t.minutesSinceAllocation ?? 0))
        .slice(0, 6),
    [active.data],
  );

  const capacity = partner ? Math.min(100, Math.round((partner.openTicketCount / Math.max(1, partner.maxOpenTickets)) * 100)) : 0;

  const tk = d?.tickets;
  const stages: FlowStage[] = [
    {
      key: 'assign',
      label: 'Needs an engineer',
      hint: tk?.awaitingEngineer ? 'assign now' : 'all assigned',
      value: tk?.awaitingEngineer ?? 0,
      icon: UserRoundX,
      tone: tk?.awaitingEngineer ? 'red' : 'ink',
      href: '/partner/requests?status=ALLOCATED',
      pulse: true,
    },
    { key: 'field', label: 'In the field', hint: 'on the way or working', value: tk?.inField ?? 0, icon: Truck, tone: 'teal', href: '/partner/requests' },
    { key: 'otp', label: 'Waiting for OTP', hint: 'customer confirms the work', value: tk?.pendingConfirmation ?? 0, icon: KeyRound, tone: 'navy', href: '/partner/requests' },
    { key: 'done', label: 'Completed', hint: `this month · ${tk?.completedTotal ?? 0} all time`, value: tk?.completedThisMonth ?? 0, icon: CheckCircle2, tone: 'green', href: '/partner/requests?status=DONE' },
  ];

  const statusParts: Part[] = PARTNER_STATUS_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    color: b.color,
    value: (d?.byStatus ?? []).filter((s) => b.statuses.includes(s.status)).reduce((n, s) => n + s.count, 0),
  }));
  const statusTotal = statusParts.reduce((n, p) => n + p.value, 0);

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={LayoutDashboard}
          title={user ? dossier?.partner.tradeName || partner?.legalName || user.fullName : 'Dashboard'}
          subtitle="Your requests, engineers and results in one place. Numbers refresh every minute."
          badge={
            partner ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  isApproved ? 'chip-teal' : 'chip-org'
                }`}
              >
                {isApproved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                {isApproved ? 'Verified partner' : 'Waiting for verification'}
              </span>
            ) : undefined
          }
          primary={
            canTickets ? (
              <Link href="/partner/requests?status=ALLOCATED" className="btn-royal inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold">
                <ClipboardList className="h-4 w-4" />
                Assign requests
                {d && d.tickets.awaitingEngineer > 0 && (
                  <span className="rounded-full bg-white/25 px-1.5 text-[10px] tabular-nums">{d.tickets.awaitingEngineer}</span>
                )}
              </Link>
            ) : undefined
          }
          actions={[
            { label: 'Add an engineer', icon: Plus, href: '/partner/engineers/new', hidden: !canAddEngineer },
            { label: 'Add a coverage area', icon: MapPin, href: '/partner/coverage', hidden: !canManage },
            { label: 'Upload a document', icon: FileUp, href: '/partner/documents', hidden: !canManage },
            { label: 'See performance', icon: Trophy, href: '/partner/performance' },
            {
              label: 'Refresh',
              icon: RefreshCw,
              onClick: () => {
                void dash.refetch();
                void active.refetch();
                void dossierQuery.refetch();
              },
            },
          ]}
        />

        {/* Company strip: tier, capacity, coverage, documents */}
        <section className="at-card bento-enter grid grid-cols-2 gap-3 rounded-2xl p-4 lg:grid-cols-4" aria-label="Company">
          <div className="rounded-xl bg-canvas-well px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
              <ShieldCheck className="h-3.5 w-3.5" /> Tier
            </div>
            <div className="mt-0.5 text-lg font-bold text-ink-950">{partner?.tier ?? '-'}</div>
            <div className="text-[11px] text-ink-500">Decides how many requests you can hold</div>
          </div>
          <div className="rounded-xl bg-canvas-well px-3 py-2.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-ink-400">
              <span className="flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5" /> Capacity in use
              </span>
              <span className="tabular-nums text-ink-700">{partner ? `${partner.openTicketCount} / ${partner.maxOpenTickets}` : '-'}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas-muted" role="img" aria-label={`${capacity}% of capacity in use`}>
              <div
                className={`bar-grow-x h-full rounded-full ${capacity >= 90 ? 'bg-signalRed-600' : capacity >= 70 ? 'bg-coral-500' : 'bg-tealBrand-600'}`}
                style={{ width: `${capacity}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] text-ink-500">
              {capacity >= 90 ? 'Almost full: new requests may go to others' : `${capacity}% used`}
            </div>
          </div>
          <Link href="/partner/coverage" className="lift rounded-xl bg-canvas-well px-3 py-2.5 transition hover:ring-1 hover:ring-navy-900/20">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
              <MapPin className="h-3.5 w-3.5" /> Coverage areas
            </div>
            <div className="mt-0.5 text-lg font-bold text-ink-950">{d ? d.company.coveragePincodes : (dossier?.coverages.length ?? '-')}</div>
            <div className="text-[11px] text-ink-500">Pincodes you take requests in</div>
          </Link>
          <Link href="/partner/documents" className="lift rounded-xl bg-canvas-well px-3 py-2.5 transition hover:ring-1 hover:ring-navy-900/20">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
              <FileUp className="h-3.5 w-3.5" /> Documents
            </div>
            <div className={`mt-0.5 text-lg font-bold ${dossier && !dossier.partner.documentsValid ? 'text-signalRed-700' : 'text-ink-950'}`}>
              {!dossier ? '-' : !dossier.partner.documentsValid ? 'Expired' : dossier.expiringDocsCount > 0 ? `${dossier.expiringDocsCount} expiring` : 'All valid'}
            </div>
            <div className="text-[11px] text-ink-500">Expired documents stop new requests</div>
          </Link>
        </section>

        {/* Alerts */}
        {dossier && !dossier.partner.documentsValid && (
          <Banner kind="err">A mandatory compliance document has expired. Upload the renewed document to keep receiving requests.</Banner>
        )}
        {dossier && dossier.partner.documentsValid && dossier.expiringDocsCount > 0 && (
          <Banner kind="info">{dossier.expiringDocsCount} compliance document(s) expire within 30 days. Renew them early.</Banner>
        )}
        {d && d.engineers.pending > 0 && (
          <Link href="/partner/engineers?tab=PENDING" className="flex items-center gap-2.5 rounded-xl border border-line bg-canvas-well p-3 text-xs font-semibold text-ink-700 hover:underline">
            <AlertTriangle className="h-4 w-4 shrink-0 text-coral-600" />
            {d.engineers.pending} engineer(s) are waiting for you to verify them. Check their KYC and approve →
          </Link>
        )}
        {user && !canDashboard && <Banner kind="err">Your role can&apos;t view the company dashboard.</Banner>}
        {dash.isError && <Banner kind="err">{dash.error.message}</Banner>}

        {canDashboard && (
          <>
            {/* Request journey (replaces the six number tiles) */}
            <Reveal>
              <section aria-label="Your request journey" className="at-card relative overflow-hidden p-5">
                <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-tealBrand/10 blur-3xl" aria-hidden="true" />
                <div className="pointer-events-none absolute -bottom-28 left-1/4 h-56 w-56 rounded-full bg-navy-700/10 blur-3xl" aria-hidden="true" />
                <div className="relative">
                  <SectionTitle
                    icon={Activity}
                    title="Your request journey"
                    subtitle={
                      tk ? (
                        <>
                          <b className="tabular-nums text-ink-950">
                            <Num value={tk.active} />
                          </b>{' '}
                          active · {tk.receivedThisMonth} received this month
                        </>
                      ) : (
                        'Loading…'
                      )
                    }
                    aside={
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-2.5 py-1 text-[11px] font-semibold text-ink-500">
                        <i className="live-dot inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" /> live
                      </span>
                    }
                  />
                  <JourneyFlow stages={stages} loading={dash.isPending} />
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
                    <Link
                      href="/partner/requests"
                      className={`lift inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${tk?.onHold ? 'border-coral-500/30 bg-coral-50 text-coral-700' : 'border-line bg-canvas-card text-ink-500'}`}
                    >
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <b className="tabular-nums">{tk?.onHold ?? '…'}</b> on hold
                    </Link>
                    <Link
                      href="/partner/requests?sla=MISSED&status=ALL"
                      className={`lift inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${tk?.slaMissedThisMonth ? 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700' : 'border-line bg-canvas-card text-ink-500'}`}
                    >
                      <TimerOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <b className="tabular-nums">{tk?.slaMissedThisMonth ?? '…'}</b> target missed this month
                      {tk && tk.slaBreachedNow > 0 && <span className="font-normal">· {tk.slaBreachedNow} late right now</span>}
                    </Link>
                  </div>
                </div>
              </section>
            </Reveal>

            <Reveal>
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Needs action now */}
              <section className="at-card rounded-2xl p-5 xl:col-span-8" aria-labelledby="needs-title">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id="needs-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
                    <AlertTriangle className="h-4 w-4 text-signalRed-700" aria-hidden="true" /> Needs action now
                    <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[11px] text-ink-700">{needs.length}</span>
                  </h2>
                  <Link href="/partner/requests" className="text-xs font-bold text-navy-700 hover:underline">
                    All requests →
                  </Link>
                </div>
                {!canTickets ? (
                  <p className="mt-3 text-xs text-ink-500">Your role can&apos;t open requests.</p>
                ) : active.isPending ? (
                  <div className="mt-3 space-y-2">
                    {Array.from({ length: 3 }, (_, i) => (
                      <Skeleton key={i} className="h-14 rounded-xl" />
                    ))}
                  </div>
                ) : needs.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-ink-500">
                    <CheckCircle2 className="h-8 w-8 text-tealBrand-600" aria-hidden="true" />
                    All clear. Every request has an engineer and nothing is late.
                  </div>
                ) : (
                  <ul className="mt-3 divide-y divide-line">
                    {needs.map(({ t, u }, i) => (
                      <li key={t.id} className="animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
                        <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-navy-700">{t.ticketNo}</span>
                              <PriorityBadge priority={t.priority} />
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.tone}`}>{u.label}</span>
                            </div>
                            <div className="mt-0.5 truncate text-[13px] font-semibold text-ink-950">{t.issueName}</div>
                            <div className="truncate text-[11px] text-ink-500">
                              {PRODUCT_LABEL[t.productLine] ?? t.productLine} · {t.city} {t.pincode}
                              {t.engineer ? ` · ${t.engineer.fullName}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 sm:justify-end">
                            {t.sla.dueAt && !t.sla.paused ? <DeadlineChip dueAt={t.sla.dueAt} now={now} stage={t.sla.stageLabel} /> : <SlaBadge sla={t.sla} compact />}
                            <ViewButton href={`/partner/requests/${t.id}`} label={t.status === 'ALLOCATED' ? 'Assign' : 'View'} />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Team */}
              <section className="at-card rounded-2xl p-5 xl:col-span-4" aria-labelledby="team-title">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="team-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
                    <Users className="h-4 w-4 text-navy-900" aria-hidden="true" /> Your team
                  </h2>
                  <Link href="/partner/engineers" className="text-xs font-bold text-navy-700 hover:underline">
                    Engineers →
                  </Link>
                </div>
                {!d ? (
                  <Skeleton className="mt-3 h-40 rounded-xl" />
                ) : (
                  <>
                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-3xl font-bold tabular-nums text-ink-950">
                        <Num value={d.engineers.verified} />
                      </span>
                      <span className="text-xs text-ink-500">of {d.engineers.total} verified and active</span>
                    </div>
                    <ul className="mt-4 space-y-2.5">
                      {[
                        { label: 'Free now', value: d.engineers.free, color: 'bg-tealBrand-600', icon: Wrench },
                        { label: 'Busy with a job', value: d.engineers.busy, color: 'bg-navy-700', icon: Truck },
                        { label: 'Waiting for verification', value: d.engineers.pending, color: 'bg-coral-500', icon: Clock },
                        { label: 'Inactive', value: d.engineers.inactive, color: 'bg-ink-400', icon: UserRoundX },
                      ].map((r) => (
                        <li key={r.label} className="grid grid-cols-[9.5rem_1fr_2rem] items-center gap-2 text-xs">
                          <span className="flex items-center gap-1.5 text-ink-700">
                            <r.icon className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" /> {r.label}
                          </span>
                          <span className="h-2 rounded-full bg-canvas-muted">
                            <span
                              className={`bar-grow-x block h-2 rounded-full ${r.color}`}
                              style={{ width: `${d.engineers.total ? Math.max(r.value ? 4 : 0, (r.value / d.engineers.total) * 100) : 0}%` }}
                            />
                          </span>
                          <span className="text-right font-bold tabular-nums text-ink-950">{r.value}</span>
                        </li>
                      ))}
                    </ul>
                    {canAddEngineer && (
                      <Link
                        href="/partner/engineers/new"
                        className="btn-ghost mt-4 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold"
                      >
                        <Plus className="h-4 w-4" /> Add an engineer
                      </Link>
                    )}
                  </>
                )}
              </section>
            </div>
            </Reveal>

            {/* Charts */}
            <Reveal>
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <ChartCard
                className="xl:col-span-7"
                title="Received and completed per month"
                subtitle="Last 6 months · hover a month for its numbers"
                icon={TrendingUp}
                aside={<ChartVariantToggle value={trendVariant} onChange={setTrendVariant} />}
                table={
                  d ? (
                    <SimpleTable head={['Month', 'Received', 'Completed']} rows={d.trend.map((m) => [monthLabel(m.month), m.received, m.completed])} />
                  ) : undefined
                }
              >
                {d ? (
                  <AreaTrend
                    height={260}
                    variant={trendVariant}
                    unit="months"
                    data={d.trend.map((m) => ({ key: m.month, label: monthLabel(m.month), values: [m.received, m.completed] }))}
                    series={[
                      { name: 'Received', color: VIZ[0] },
                      { name: 'Completed', color: VIZ[2] },
                    ]}
                  />
                ) : (
                  <Skeleton className="h-60 rounded-xl" />
                )}
              </ChartCard>
              <ChartCard
                className="xl:col-span-5"
                title="Where your requests stand"
                subtitle="Every request allocated to you, by current stage"
                icon={PieChart}
                table={<SimpleTable head={['Stage', 'Requests']} rows={statusParts.map((p) => [p.label, p.value])} />}
              >
                {d ? (
                  statusTotal === 0 ? (
                    <p className="py-10 text-center text-xs text-ink-500">No requests allocated to you yet.</p>
                  ) : (
                    <Donut parts={statusParts} centerLabel="requests" />
                  )
                ) : (
                  <Skeleton className="h-48 rounded-xl" />
                )}
              </ChartCard>
            </div>
            </Reveal>

            <Reveal>
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <ChartCard
                className="xl:col-span-5"
                title="Requests by product"
                subtitle="Last 90 days, most first"
                icon={Boxes}
                table={d ? <SimpleTable head={['Product', 'Requests']} rows={d.byProduct.map((p) => [PRODUCT_LABEL[p.productLine] ?? p.productLine, p.count])} /> : undefined}
              >
                {d ? (
                  <RankedBars
                    rows={d.byProduct.map((p) => ({ key: p.productLine, label: PRODUCT_LABEL[p.productLine] ?? p.productLine, value: p.count }))}
                    emptyText="No requests in the last 90 days."
                  />
                ) : (
                  <Skeleton className="h-32 rounded-xl" />
                )}
              </ChartCard>
              <section className="at-card rounded-2xl p-5 xl:col-span-7" aria-labelledby="quality-title">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="quality-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
                    <Star className="h-4 w-4 text-coral-500" aria-hidden="true" /> Service quality
                  </h2>
                  <Link href="/partner/performance" className="text-xs font-bold text-navy-700 hover:underline">
                    Full performance →
                  </Link>
                </div>
                {!d ? (
                  <Skeleton className="mt-3 h-28 rounded-xl" />
                ) : (
                  <div className="mt-4 grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="flex flex-col items-center gap-1.5 py-3 text-center sm:py-1">
                      <div className="flex gap-0.5" role="img" aria-label={d.quality.ratingAvg === null ? 'No ratings yet' : `${d.quality.ratingAvg.toFixed(1)} out of 5 stars`}>
                        {Array.from({ length: 5 }, (_, i) => {
                          const fill = Math.max(0, Math.min(1, (d.quality.ratingAvg ?? 0) - i));
                          return (
                            <span key={i} className="relative inline-block h-5 w-5">
                              <Star className="absolute inset-0 h-5 w-5 text-line" aria-hidden="true" />
                              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                                <Star className="star-pop h-5 w-5 fill-coral-500 text-coral-500" style={{ animationDelay: `${i * 80}ms` }} aria-hidden="true" />
                              </span>
                            </span>
                          );
                        })}
                      </div>
                      <b className="tabular-nums text-xl text-ink-950">{d.quality.ratingAvg === null ? '-' : d.quality.ratingAvg.toFixed(1)}</b>
                      <span className="text-[11px] text-ink-500">Customer rating · {d.quality.ratingCount} rating(s)</span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5 py-3 text-center sm:py-1">
                      <Ring pct={d.quality.onTimeRate ?? 0} size={78} stroke={8} color="var(--teal)" label={`On time ${pct(d.quality.onTimeRate)}`}>
                        <b className="tabular-nums text-[17px] font-extrabold text-ink-950">{pct(d.quality.onTimeRate)}</b>
                      </Ring>
                      <span className="text-[11px] text-ink-500">On time (90 days) · met every target time</span>
                    </div>
                    <div className="flex flex-col items-center justify-center gap-1.5 py-3 text-center sm:py-1">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-navy-50 text-navy-800">
                        <Clock className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <b className="tabular-nums text-xl text-ink-950">{formatMinutes(d.quality.avgCompletionMinutes)}</b>
                      <span className="text-[11px] text-ink-500">Average time to finish · allocation to completion</span>
                    </div>
                  </div>
                )}
                {d && d.tickets.disputed > 0 && (
                  <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-signalRed-700">
                    <AlertTriangle className="h-3.5 w-3.5" style={{ color: VIZ_CRITICAL }} /> {d.tickets.disputed} request(s) have an open customer complaint.
                  </p>
                )}
              </section>
            </div>
            </Reveal>

            <Reveal>
            <section className="at-card overflow-hidden rounded-2xl" aria-labelledby="eng-top-title">
              <div className="flex items-center justify-between gap-2 px-4 pt-4">
                <h2 id="eng-top-title" className="text-sm font-bold text-ink-950">
                  Engineer workload
                </h2>
                <Link href="/partner/engineers" className="text-xs font-bold text-navy-700 hover:underline">
                  All engineers →
                </Link>
              </div>
              {d ? <EngineerPerformanceTable rows={d.engineerRows} limit={5} /> : <Skeleton className="m-4 h-40 rounded-xl" />}
            </section>
            </Reveal>

            {(scorecard.fetchStatus !== 'idle' || scorecard.data || scorecard.isError) && (
              <PartnerScorecardCard card={scorecard.data} error={scorecard.isError ? scorecard.error.message : null} />
            )}
          </>
        )}

      </div>
    </AdminShell>
  );
}
