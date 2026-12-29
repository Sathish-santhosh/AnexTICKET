'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  Fingerprint,
  Flame,
  Hourglass,
  Layers,
  ListChecks,
  Siren,
  Wrench,
} from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { useChartTooltip } from '@/components/chart-tooltip';
import {
  ReadinessArcGauge,
} from '@/components/command-visuals';
import { DashboardHeader, LiveOpsRow, NeedsActionCard, NetworkPulse, PeopleQuality, Reveal, ServicePerformance } from '@/components/dashboard-ops';
import { DataTable, DataTableColumn } from '@/components/data-table';
import { LinkedMaps } from '@/components/linked-maps';
import { Skeleton } from '@/components/skeleton';
import {
  OverviewResponse,
  useAdminGeoOverviewQuery,
  useAdminOverviewQuery,
  useAdminEngineersQuery,
  useAdminPartnersQuery,
  useApiHealthQuery,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminComplaintSummaryQuery } from '@/lib/complaint-hooks';
import { useControlCentreQuery, useCoverageGapsQuery, useOpsSummaryQuery, useScorecardsQuery } from '@/lib/ops-hooks';


type RecentAuditRow = OverviewResponse['recentAudits'][number];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const CATEGORY_META: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string; bg: string }
> = {
  CCTV: {
    label: 'CCTV & Surveillance',
    icon: Camera,
    color: 'var(--navy-m)',
    bg: 'var(--navy-50)',
  },
  IAS: {
    label: 'Intrusion Alarm System',
    icon: Siren,
    color: 'var(--teal)',
    bg: 'var(--teal-50)',
  },
  ACS: {
    label: 'Access Control & Time Attendance',
    icon: Fingerprint,
    color: 'var(--orange)',
    bg: 'var(--orange-50)',
  },
  AFAS: {
    label: 'Fire Alarm System',
    icon: Flame,
    color: 'var(--red)',
    bg: 'var(--red-50)',
  },
};

function entityChipClass(entity: string): string {
  const e = entity.toLowerCase();
  if (e.includes('partner')) return 'chip-red';
  if (e.includes('pin') || e.includes('geo')) return 'chip-org';
  if (e.includes('ticket') || e.includes('dispatch')) return 'chip-teal';
  return 'chip-navy';
}

/** Command Center dashboard body. Loaded on demand by app/page.tsx only for signed-in admins. */
export default function CommandCenter() {
  const { user, loading, hintChecked, roleHint, sessionOffline, hasPermission } = useAuth();
  // One tooltip binder for every inline dashboard visual (keys are namespaced per chart)
  const { bind: tipBind, activeKey: tipKey } = useChartTooltip();
  const tipActiveIn = (chart: string) => Boolean(tipKey && tipKey.startsWith(`${chart}:`));

  const isAdminSession =
    user?.userType === 'ADMIN' || ((loading || sessionOffline) && roleHint === 'ADMIN');
  const isPartnerSession =
    user?.userType === 'PARTNER_USER' || ((loading || sessionOffline) && roleHint === 'PARTNER_USER');

  const isAuthedAdmin = Boolean(user && user.userType === 'ADMIN');
  const canReadPartners = isAuthedAdmin && hasPermission('partner:read_all');

  const overviewQuery = useAdminOverviewQuery(isAuthedAdmin);
  const geoQuery = useAdminGeoOverviewQuery(isAuthedAdmin);
  const partnersQuery = useAdminPartnersQuery('ALL', canReadPartners);

  // Operations data (each gated by the permission its endpoint checks)
  const canTickets = isAuthedAdmin && hasPermission('ticket:read_all');
  const canDash = isAuthedAdmin && hasPermission('dashboard:admin_read');
  const canReports = isAuthedAdmin && hasPermission('reports:read');
  const canComplaints = isAuthedAdmin && hasPermission('complaint:read_all');
  const [days, setDays] = useState(30);
  const ccQuery = useControlCentreQuery(canTickets);
  const summaryQuery = useOpsSummaryQuery(days, canDash);
  const gapsQuery = useCoverageGapsQuery(days, canDash);
  const engineersQuery = useAdminEngineersQuery('ALL', canReadPartners);
  const scorecardsQuery = useScorecardsQuery('ALL', '', canReports);
  const complaintsQuery = useAdminComplaintSummaryQuery(canComplaints, days);
  const healthQuery = useApiHealthQuery();


  const partnerItems = useMemo(() => partnersQuery.data?.items ?? [], [partnersQuery.data?.items]);

  const pipelineCounts = useMemo(() => {
    const count = (status: string) => partnerItems.filter((p) => p.approvalStatus === status).length;
    const pending = count('PENDING_REVIEW');
    const infoReq = count('INFO_REQUESTED');
    const approved = count('APPROVED');
    const rejected = count('REJECTED');
    return { pending, infoReq, approved, rejected };
  }, [partnerItems]);

  const fleetTiles = useMemo(() => {
    const order: Record<string, number> = {
      APPROVED: 0,
      INFO_REQUESTED: 1,
      PENDING_REVIEW: 2,
      REJECTED: 3,
    };
    return [...partnerItems]
      .sort((a, b) => (order[a.approvalStatus] ?? 4) - (order[b.approvalStatus] ?? 4))
      .slice(0, 30);
  }, [partnerItems]);

  const waitingPartners = useMemo(
    () =>
      partnerItems
        .filter((p) => p.approvalStatus === 'PENDING_REVIEW' || p.approvalStatus === 'INFO_REQUESTED')
        // 3 rows keep this card level with the pipeline card beside it (rest via "Open full queue")
        .slice(0, 3),
    [partnerItems],
  );

  // Where the partner network sits: partners per state, split by the same statuses as the fleet tiles.
  // Same source (partnerItems) as the fleet grid, so the hero's numbers always add up.
  const partnerStates = useMemo(() => {
    const m = new Map<string, { state: string; total: number; approved: number; info: number; pending: number; rejected: number }>();
    let unknown = 0;
    for (const p of partnerItems) {
      const st = (p.state ?? '').trim();
      if (!st) {
        unknown += 1;
        continue;
      }
      const e = m.get(st) ?? { state: st, total: 0, approved: 0, info: 0, pending: 0, rejected: 0 };
      e.total += 1;
      if (p.approvalStatus === 'APPROVED') e.approved += 1;
      else if (p.approvalStatus === 'INFO_REQUESTED') e.info += 1;
      else if (p.approvalStatus === 'PENDING_REVIEW') e.pending += 1;
      else if (p.approvalStatus === 'REJECTED') e.rejected += 1;
      m.set(st, e);
    }
    const all = [...m.values()].sort((a, b) => b.total - a.total || a.state.localeCompare(b.state));
    return { count: all.length, top: all.slice(0, 5), unknown, max: Math.max(1, ...all.map((x) => x.total)) };
  }, [partnerItems]);

  const auditColumns = useMemo<DataTableColumn<RecentAuditRow>[]>(
    () => [
      {
        key: 'id',
        header: '#',
        sortValue: (r) => Number(r.id) || r.id,
        render: (r) => (
          <span className="font-mono text-xs font-medium text-royal-700">#{r.id}</span>
        ),
      },
      {
        key: 'action',
        header: 'Event action',
        sortValue: (r) => r.action,
        render: (r) => (
          <div className="font-mono text-[12.5px] font-medium text-ink-950">{r.action}</div>
        ),
      },
      {
        key: 'actor',
        header: 'Actor',
        sortValue: (r) => r.actor?.fullName ?? 'System',
        render: (r) => <div className="text-ink-950">{r.actor?.fullName ?? 'System'}</div>,
      },
      {
        key: 'entity',
        header: 'Entity',
        sortValue: (r) => r.entity,
        render: (r) => (
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${entityChipClass(r.entity)}`}
          >
            {r.entity}
          </span>
        ),
      },
      {
        key: 'time',
        header: 'Time (IST)',
        align: 'right',
        sortValue: (r) => r.createdAt,
        render: (r) => (
          <span className="tabular-nums whitespace-nowrap font-mono text-xs text-ink-500">
            {new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
          </span>
        ),
      },
    ],
    [],
  );

  // Zero-flash SSR check (roleHint hydrated from HTTP cookie in layout.tsx)
  if (!hintChecked) {
    return null;
  }

  if (!isAdminSession && !isPartnerSession) {
    return null;
  }

  if (isPartnerSession) {
    return null;
  }

  const overview = overviewQuery.data;
  const geo = geoQuery.data;
  const overviewLoading = !user || overviewQuery.isPending;
  const geoLoading = !user || geoQuery.isPending;
  const partnersLoading = !user || (canReadPartners && partnersQuery.isPending);

  const totalPartnersCount = geo?.stats.totalPartners ?? partnerItems.length;
  const activePartnersCount = overview?.counts.activePartners ?? 0;
  const pendingPartnersCount = partnersQuery.data?.pendingCount ?? pipelineCounts.pending;
  const infoReqPartnersCount = partnersQuery.data?.infoRequestedCount ?? pipelineCounts.infoReq;
  const totalAwaitingReview = pendingPartnersCount + infoReqPartnersCount;
  // One total for the headline, the gauge and its tooltip (the list excludes drafts; geo counts them)
  const heroTotal = canReadPartners && partnersQuery.data ? partnerItems.length : totalPartnersCount;
  const activePct = heroTotal > 0 ? Math.min(100, Math.round((activePartnersCount / heroTotal) * 100)) : 0;

  const pipelineTotal =
    pipelineCounts.pending +
    pipelineCounts.infoReq +
    pipelineCounts.approved +
    pipelineCounts.rejected;
  const approvedPct =
    pipelineTotal > 0 ? Math.round((pipelineCounts.approved / pipelineTotal) * 100) : 0;
  const decidedTotal = pipelineCounts.approved + pipelineCounts.rejected;
  const decidedRate =
    decidedTotal > 0 ? Math.round((pipelineCounts.approved / decidedTotal) * 100) : 0;

  const pipelineSegments = [
    { label: 'Pending', count: pipelineCounts.pending, color: 'var(--red)' },
    { label: 'Info request', count: pipelineCounts.infoReq, color: 'var(--orange)' },
    { label: 'Approved', count: pipelineCounts.approved, color: 'var(--teal)' },
    { label: 'Rejected', count: pipelineCounts.rejected, color: 'var(--navy-100)' },
  ];

  const totalPartnersForPct = Math.max(1, geo?.stats.totalPartners ?? 1);
  const maxCategoryCount = Math.max(
    1,
    ...(geo?.stats.categoryBreakdown.map((c) => c.count) ?? [1]),
  );

  const refreshAll = () => {
    void overviewQuery.refetch();
    void geoQuery.refetch();
    if (canReadPartners) {
      void partnersQuery.refetch();
      void engineersQuery.refetch();
    }
    if (canTickets) void ccQuery.refetch();
    if (canDash) {
      void summaryQuery.refetch();
      void gapsQuery.refetch();
    }
    if (canReports) void scorecardsQuery.refetch();
    if (canComplaints) void complaintsQuery.refetch();
  };
  const refreshing =
    overviewQuery.isFetching || geoQuery.isFetching || ccQuery.isFetching || summaryQuery.isFetching || partnersQuery.isFetching;
  const updatedAt = Math.max(overviewQuery.dataUpdatedAt, ccQuery.dataUpdatedAt, summaryQuery.dataUpdatedAt) || null;
  const cc = ccQuery.data;

  return (
    <AdminShell>
      <div className="space-y-5">
        <DashboardHeader
          name={user?.fullName ?? null}
          days={days}
          onDays={setDays}
          onRefresh={refreshAll}
          refreshing={refreshing}
          updatedAt={updatedAt}
          apiUp={typeof healthQuery.data === 'boolean' ? healthQuery.data : null}
          canAddPartner={hasPermission('partner:approve')}
          showDays={canDash}
        />

        {ccQuery.isError && (
          <div className="rounded-2xl border border-brandRed/30 bg-brandRed-50 p-3.5 text-xs font-semibold text-brandRed">
            Unable to load live operations: {ccQuery.error.message}
          </div>
        )}
        {canTickets && <LiveOpsRow data={cc} loading={!cc && ccQuery.isPending} />}
        {canTickets && (
          <Reveal>
            <NeedsActionCard data={cc} loading={!cc && ccQuery.isPending} />
          </Reveal>
        )}

        {/* Row 2: Linked maps — partner network + open tickets (hover a ticket → its 5 nearest partners blink) */}
        <Reveal>
          <LinkedMaps
            geo={geo}
            geoLoading={geoLoading}
            pincodesCached={overview?.counts.pincodesLoaded ?? 0}
            ticketsEnabled={hasPermission('dashboard:admin_read')}
          />
        </Reveal>

        {overviewQuery.isError && (
          <div className="rounded-2xl border border-brandRed/30 bg-brandRed-50 p-3.5 text-xs font-semibold text-brandRed">
            Unable to load live dashboard metrics: {overviewQuery.error.message}
          </div>
        )}

        {/* Partner network hero (5fr) + Network pulse panel (7fr) */}
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="hero-spotlight sheen bento-enter stagger-1 flex flex-col gap-5 rounded-[22px] p-6 text-white">
            <div className="relative flex flex-col-reverse justify-between gap-4 sm:flex-row">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold">
                  <i className="inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" />
                  Live partner network
                </span>
                {overviewLoading || geoLoading || partnersLoading ? (
                  <Skeleton className="mt-3.5 h-8 w-56 bg-white/20" />
                ) : (
                  <h2 className="mt-3.5 text-[26px] font-extrabold leading-tight tracking-[-0.02em]">
                    <span className="tabular-nums">{heroTotal}</span> partner organisation{heroTotal === 1 ? '' : 's'}
                  </h2>
                )}
                <div className="mt-1 text-sm text-white/80">
                  {canReadPartners && partnerStates.count > 0 ? (
                    <>
                      across <strong className="text-white">{partnerStates.count}</strong> state{partnerStates.count === 1 ? '' : 's'} ·{' '}
                    </>
                  ) : (
                    'across India · '
                  )}
                  <strong className="text-white">{activePartnersCount}</strong> active and taking requests
                </div>
              </div>
              {overviewLoading || geoLoading ? (
                <Skeleton className="h-[128px] w-[128px] shrink-0 rounded-full bg-white/15" />
              ) : (
                <ReadinessArcGauge
                  value={activePct}
                  label="Active"
                  dark
                  size={128}
                  tooltip={{
                    title: 'Partner network readiness',
                    rows: [
                      { label: 'Active partners', value: activePartnersCount, color: 'var(--red)' },
                      { label: 'All partners', value: heroTotal },
                      { label: 'Active share', value: `${activePct}%` },
                    ],
                  }}
                />
              )}
            </div>

            {/* Real Partner Fleet Grid */}
            <div className="relative grid gap-2.5">
              <div className="flex justify-between text-[12.5px] font-semibold text-white/75">
                <span>Partner fleet</span>
                <span className="font-medium text-white/60">Hover or click a tile</span>
              </div>
              {partnersLoading ? (
                <div className="grid grid-cols-10 gap-1.5">
                  {Array.from({ length: 20 }).map((_, i) => (
                    <Skeleton key={i} className="aspect-square rounded-[6px] bg-white/15" />
                  ))}
                </div>
              ) : fleetTiles.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-xs text-white/70">
                  No partner organizations onboarded yet.
                </div>
              ) : (
                <div className={`grid grid-cols-10 gap-1.5 ${tipActiveIn('fleet') ? 'chart-dim' : ''}`}>
                  {fleetTiles.map((p, i) => {
                    const bg =
                      p.approvalStatus === 'APPROVED'
                        ? '#FFFFFF'
                        : p.approvalStatus === 'INFO_REQUESTED'
                          ? 'rgba(255,255,255,0.34)'
                          : p.approvalStatus === 'PENDING_REVIEW'
                            ? 'var(--red)'
                            : 'rgba(255,255,255,0.14)';
                    const status = p.approvalStatus.replace(/_/g, ' ').toLowerCase();
                    const place = [p.city, p.state].filter(Boolean).join(', ');
                    const key = `fleet:${p.id}`;
                    return (
                      <Link
                        key={p.id}
                        href={`/partners/${p.id}`}
                        {...tipBind(key, {
                          title: p.legalName,
                          rows: [
                            { label: 'Status', value: status.charAt(0).toUpperCase() + status.slice(1) },
                            { label: 'Tier', value: p.tier },
                            { label: 'Location', value: place || '—' },
                            { label: 'Products', value: p.serviceCategories.length || '—' },
                          ],
                          hint: 'Click to view partner profile',
                        })}
                        aria-label={`${p.legalName} (${status})`}
                        className={`chart-mark aspect-square rounded-[6px] transition-transform duration-150 hover:scale-110 focus-visible:outline-white ${
                          tipKey === key ? 'is-active' : ''
                        }`}
                        style={{
                          background: bg,
                          animationDelay: `${0.15 + i * 0.02}s`,
                        }}
                      />
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-white/85">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-white" />
                  Approved
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-white/35" />
                  Info requested
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-brandRed" />
                  Pending review
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-white/[0.14] ring-1 ring-white/25" />
                  Rejected
                </span>
              </div>
            </div>

            {canReadPartners && (
              <div className="relative grid gap-2">
                <div className="flex justify-between text-[12.5px] font-semibold text-white/75">
                  <span>Where partners are</span>
                  <span>
                    {partnersLoading ? '' : partnerStates.count > partnerStates.top.length ? `Top ${partnerStates.top.length} of ${partnerStates.count} states` : `${partnerStates.count} state${partnerStates.count === 1 ? '' : 's'}`}
                  </span>
                </div>
                {partnersLoading ? (
                  <div className="grid gap-2">
                    {Array.from({ length: 4 }, (_, i) => (
                      <Skeleton key={i} className="h-3.5 rounded bg-white/15" />
                    ))}
                  </div>
                ) : partnerStates.top.length === 0 ? (
                  <p className="text-xs text-white/70">{partnerStates.unknown ? 'No partner has a state set yet.' : 'No partners yet.'}</p>
                ) : (
                  <>
                  <ul className="grid gap-1.5">
                    {partnerStates.top.map((st, i) => (
                      <li
                        key={st.state}
                        className="row-in grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2.5 text-[12px]"
                        style={{ animationDelay: `${0.25 + i * 0.07}s` }}
                        title={`${st.state}: ${st.approved} approved, ${st.pending} pending review, ${st.info} info requested, ${st.rejected} rejected`}
                      >
                        <span className="truncate text-white/85">{st.state}</span>
                        {/* Same colours as the fleet legend above: approved, info requested, pending review, rejected */}
                        <span className="flex h-1.5 gap-px overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                          {(
                            [
                              ['approved', st.approved, '#FFFFFF'],
                              ['info', st.info, 'rgba(255,255,255,0.34)'],
                              ['pending', st.pending, 'var(--red)'],
                              ['rejected', st.rejected, 'rgba(255,255,255,0.14)'],
                            ] as const
                          )
                            .filter(([, v]) => v > 0)
                            .map(([k, v, color], j) => (
                              <span
                                key={k}
                                className="bar-grow-x h-full"
                                style={{ width: `${(v / partnerStates.max) * 100}%`, background: color, animationDelay: `${0.3 + i * 0.08 + j * 0.06}s` }}
                              />
                            ))}
                        </span>
                        <span className="sr-only">
                          {st.approved} approved, {st.pending} pending review, {st.info} info requested, {st.rejected} rejected.
                        </span>
                        <span className="tabular-nums font-bold text-white">{st.total}</span>
                      </li>
                    ))}
                  </ul>
                  {partnerStates.unknown > 0 && (
                    <p className="text-[11px] text-white/60">
                      + {partnerStates.unknown} partner{partnerStates.unknown === 1 ? '' : 's'} without a state on file
                    </p>
                  )}
                  </>
                )}
              </div>
            )}

            <div className="relative mt-auto grid grid-cols-2 gap-2.5">
              <Link
                href="/partners"
                className="flex h-[46px] items-center justify-center gap-2 rounded-xl bg-white text-sm font-bold text-hero transition hover:bg-white/90"
              >
                <Building2 className="h-[18px] w-[18px]" />
                Partners
              </Link>
              <Link
                href="/engineers"
                className="flex h-[46px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 text-sm font-bold text-white transition hover:bg-white/20"
              >
                <Wrench className="h-[18px] w-[18px]" />
                Engineers
              </Link>
            </div>
          </div>

          {/* Right: one Network pulse panel (customers, coverage gaps, partner growth, Smart Coverage) */}
          <NetworkPulse
            days={days}
            customers={{
              total: geo?.stats.totalCustomers ?? 0,
              business: geo?.stats.customerTypeBreakdown.business ?? 0,
              individual: geo?.stats.customerTypeBreakdown.individual ?? 0,
              pincodes: geo?.stats.customerPincodes ?? 0,
              loading: geoLoading,
            }}
            gaps={{ items: gapsQuery.data, loading: canDash && gapsQuery.isPending, enabled: canDash, fetching: gapsQuery.isFetching && gapsQuery.isPlaceholderData }}
            partners={{ items: partnerItems, loading: partnersLoading, enabled: canReadPartners }}
            coverage={{ cachedPins: overview?.counts.pincodesLoaded ?? 0, partnerCentres: geo?.partners.length ?? 0, loading: overviewLoading || geoLoading }}
          />
        </section>

        {canDash && <ServicePerformance data={summaryQuery.data} days={days} fetching={summaryQuery.isFetching && summaryQuery.isPlaceholderData} />}
        {summaryQuery.isError && (
          <div className="rounded-2xl border border-brandRed/30 bg-brandRed-50 p-3.5 text-xs font-semibold text-brandRed">
            Unable to load service performance: {summaryQuery.error.message}
          </div>
        )}


        <PeopleQuality
          days={days}
          scorecardsAsOf={scorecardsQuery.data?.asOf ?? null}
          scorecardBands={scorecardsQuery.data?.rules.bands}
          complaintsFetching={complaintsQuery.isFetching && complaintsQuery.isPlaceholderData}
          engineers={canReadPartners ? (engineersQuery.data ?? null) : null}
          engineersLoading={canReadPartners && engineersQuery.isPending}
          scorecards={canReports ? (scorecardsQuery.data?.items ?? null) : null}
          scorecardsLoading={canReports && scorecardsQuery.isPending}
          complaints={canComplaints ? (complaintsQuery.data ?? null) : null}
          complaintsLoading={canComplaints && complaintsQuery.isPending}
        />

        {/* Row 3: Partner Onboarding Pipeline (7fr) + Waiting for Approval Queue (5fr) */}
        <Reveal>
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="at-card bento-enter stagger-2 flex flex-col p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2.5">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold tracking-[-0.01em] text-ink-950">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-navy-50 text-navy-800"><ListChecks className="h-3.5 w-3.5" aria-hidden="true" /></span>
                  Partner onboarding pipeline
                </h3>
                <p className="text-[13px] text-ink-500">
                  {pipelineTotal} applications · approval rate {decidedRate}% of decided
                </p>
              </div>
              {canReadPartners && (
                <Link
                  href="/partners"
                  className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold text-royal-700"
                >
                  Manage all <ArrowRight className="h-[15px] w-[15px]" />
                </Link>
              )}
            </div>

            {partnersLoading ? (
              <Skeleton className="h-32 w-full rounded-xl" />
            ) : (
              <>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="tabular-nums text-[34px] font-extrabold tracking-[-0.03em] text-ink-950">
                    {pipelineCounts.approved}
                  </span>
                  <span className="text-[15px] font-semibold text-ink-500">approved</span>
                  <span className="chip-teal rounded-full px-2.5 py-0.5 text-xs font-bold">
                    {approvedPct}%
                  </span>
                </div>

                {/* Segmented animated pipeline bar (30px hit area around a 14px bar) */}
                <div
                  role="img"
                  aria-label={`Onboarding pipeline: ${pipelineSegments
                    .map((s) => `${s.label} ${s.count}`)
                    .join(', ')}`}
                  className={`my-2.5 flex h-[30px] items-center gap-1 ${tipActiveIn('pipe') ? 'chart-dim' : ''}`}
                >
                  {pipelineSegments
                    .filter((s) => s.count > 0)
                    .map((s, idx) => {
                      const key = `pipe:${s.label}`;
                      return (
                        <span
                          key={s.label}
                          {...tipBind(key, {
                            title: s.label,
                            rows: [
                              { label: 'Applications', value: s.count, color: s.color },
                              {
                                label: 'Share of pipeline',
                                value: `${Math.round((s.count / Math.max(1, pipelineTotal)) * 100)}%`,
                              },
                            ],
                          })}
                          className={`chart-mark flex h-full items-center ${tipKey === key ? 'is-active' : ''}`}
                          style={{ flex: s.count }}
                        >
                          <i
                            className="bar-grow-x block h-[14px] w-full rounded-[5px]"
                            style={{
                              background: s.color,
                              animationDelay: `${0.2 + idx * 0.1}s`,
                            }}
                          />
                        </span>
                      );
                    })}
                  {pipelineTotal === 0 && (
                    <i className="block h-[14px] flex-1 rounded-[5px] bg-navy-100" />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {pipelineSegments.map((s) => (
                    <div
                      key={s.label}
                      className="rounded-[14px] border border-line bg-canvas-well p-3.5"
                    >
                      <small className="flex items-center gap-2 text-[13px] font-semibold text-ink-500">
                        <i
                          className="inline-block h-[9px] w-[9px] rounded-[3px]"
                          style={{ background: s.color }}
                        />
                        {s.label}
                      </small>
                      <b className="tabular-nums mt-1 block text-2xl font-extrabold text-ink-950">
                        {s.count}
                      </b>
                    </div>
                  ))}
                </div>

                {/* Pinned to the card bottom so a taller neighbour never leaves a gap under it */}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4 text-[13px] text-ink-500">
                  {['Submitted', 'KYB check', 'Info request'].map((step) => (
                    <React.Fragment key={step}>
                      <span className="rounded-[10px] border border-line bg-canvas-well px-3 py-1.5 font-semibold">
                        {step}
                      </span>
                      <span>→</span>
                    </React.Fragment>
                  ))}
                  <span className="chip-teal rounded-[10px] px-3 py-1.5 font-bold">Approved</span>
                </div>
              </>
            )}
          </div>

          <div id="queue" className="at-card bento-enter stagger-3 flex flex-col p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2.5">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold tracking-[-0.01em] text-ink-950">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-navy-50 text-navy-800"><Hourglass className="h-3.5 w-3.5" aria-hidden="true" /></span>
                  Waiting for approval
                </h3>
                <p className="text-[13px] text-ink-500">Pending KYB review queue</p>
              </div>
              {canReadPartners && (
                <span className="chip-red rounded-full px-2.5 py-0.5 text-xs font-bold">
                  {partnersLoading ? '…' : `${totalAwaitingReview} open`}
                </span>
              )}
            </div>

            {!canReadPartners ? (
              <div className="surface-well flex flex-1 items-center justify-center p-6 text-xs text-ink-500">
                Restricted to authorized verification roles.
              </div>
            ) : partnersLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-[62px] rounded-[14px]" />
                ))}
              </div>
            ) : waitingPartners.length === 0 ? (
              <div className="surface-well flex flex-1 flex-col items-center justify-center p-6 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-tealBrand-600 text-white">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div className="mt-2.5 text-sm font-bold text-ink-950">You are all caught up</div>
                <p className="mt-1 text-xs text-ink-500">No pending partner applications.</p>
              </div>
            ) : (
              <>
                <div className="grid gap-2">
                  {waitingPartners.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 rounded-[14px] border border-line bg-canvas-card p-3 transition hover:translate-x-[2px] hover:border-navy-100"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-[13px] font-extrabold text-royal-700">
                        {getInitials(p.legalName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <b className="block truncate text-sm font-bold text-ink-950">
                          {p.legalName}
                        </b>
                        <small className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-500">
                          <span
                            className={`rounded-full px-2 py-0 text-[11px] font-bold ${
                              p.approvalStatus === 'INFO_REQUESTED' ? 'chip-navy' : 'chip-red'
                            }`}
                          >
                            {p.approvalStatus === 'INFO_REQUESTED' ? 'INFO' : 'KYB'}
                          </span>
                          <span className="truncate">
                            {p.city ?? 'India'} · {p.pincode ?? '—'}
                          </span>
                        </small>
                      </div>
                      <Link
                        href={`/partners/${p.id}`}
                        className="ml-auto inline-flex h-9 shrink-0 items-center rounded-[10px] bg-navy-900 px-3.5 text-[13px] font-bold text-white transition hover:bg-brandRed"
                      >
                        Review
                      </Link>
                    </div>
                  ))}
                </div>
                <Link
                  href="/partners?status=PENDING_REVIEW"
                  className="mt-auto inline-flex items-center gap-1.5 pt-3.5 text-[13px] font-bold text-royal-700"
                >
                  {totalAwaitingReview > waitingPartners.length
                    ? `Open full queue (${totalAwaitingReview})`
                    : 'Open full queue'}{' '}
                  <ArrowRight className="h-[15px] w-[15px]" />
                </Link>
              </>
            )}
          </div>
        </section>

        </Reveal>

        {/* Row 4: Partner tier mix + product line coverage */}
        <Reveal>
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="at-card bento-enter stagger-4 flex flex-col p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold tracking-[-0.01em] text-ink-950">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-navy-50 text-navy-800"><Layers className="h-3.5 w-3.5" aria-hidden="true" /></span>
                  Partner tier mix
                </h3>
                <p className="text-[13px] text-ink-500">Capacity priority distribution</p>
              </div>
              <span className="chip-navy rounded-full px-2.5 py-0.5 text-xs font-bold">
                {geoLoading ? '…' : `${geo?.stats.totalPartners ?? 0} orgs`}
              </span>
            </div>
            {/* 3 tiers beside 4 product lines: rows spread over the card height instead of leaving a gap */}
            <div className={`flex flex-1 flex-col divide-y divide-line ${tipActiveIn('tier') ? 'chart-dim' : ''}`}>
              {geoLoading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="py-3">
                      <Skeleton className="h-9 rounded-lg" />
                    </div>
                  ))
                : (geo?.stats.tierBreakdown ?? []).map((t, idx) => {
                    const pct = Math.round((t.count / totalPartnersForPct) * 100);
                    const meta =
                      t.tier === 'A'
                        ? { label: 'Tier A · Priority', sub: '30/50 km', color: 'var(--navy)' }
                        : t.tier === 'B'
                          ? { label: 'Tier B · Standard', sub: '15/25 km', color: 'var(--navy-m)' }
                          : t.tier === 'C'
                            ? { label: 'Tier C · Starter', sub: '5/10 km', color: 'var(--red)' }
                            : { label: `Tier ${t.tier}`, sub: 'Custom tier', color: 'var(--orange)' };
                    const key = `tier:${t.tier}`;
                    return (
                      <div
                        key={t.tier}
                        {...tipBind(key, {
                          title: meta.label,
                          rows: [
                            { label: 'Partners', value: t.count, color: meta.color },
                            { label: 'Share of network', value: `${pct}%` },
                            { label: 'Search radius', value: meta.sub },
                          ],
                        })}
                        className={`chart-mark grid flex-1 content-center gap-2 py-3 first:pt-1 last:pb-0 ${tipKey === key ? 'is-active' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2 text-sm font-semibold text-ink-950">
                          <span>
                            {meta.label}{' '}
                            <span className="font-medium text-ink-500">{meta.sub}</span>
                          </span>
                          <b className="tabular-nums">
                            {t.count} <span className="font-medium text-ink-500">({pct}%)</span>
                          </b>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-canvas-well">
                          <i
                            className="bar-grow-x block h-full rounded-full"
                            style={{
                              width: `${Math.max(t.count > 0 ? 6 : 0, pct)}%`,
                              background: meta.color,
                              animationDelay: `${0.3 + idx * 0.1}s`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
            </div>
          </div>

          <div className="at-card bento-enter stagger-5 p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold tracking-[-0.01em] text-ink-950">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-navy-50 text-navy-800"><Wrench className="h-3.5 w-3.5" aria-hidden="true" /></span>
                  Product line coverage
                </h3>
                <p className="text-[13px] text-ink-500">Partners registered per product</p>
              </div>
              <span className="chip-navy rounded-full px-2.5 py-0.5 text-xs font-bold">4 lines</span>
            </div>
            <div className={`divide-y divide-line ${tipActiveIn('cat') ? 'chart-dim' : ''}`}>
              {geoLoading
                ? Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="py-3">
                      <Skeleton className="h-9 rounded-lg" />
                    </div>
                  ))
                : (geo?.stats.categoryBreakdown ?? []).map((item, idx) => {
                    const meta = CATEGORY_META[item.category] ?? CATEGORY_META.CCTV;
                    const Icon = meta.icon;
                    const widthPct = Math.round((item.count / maxCategoryCount) * 100);
                    const key = `cat:${item.category}`;
                    return (
                      <div
                        key={item.category}
                        {...tipBind(key, {
                          title: meta.label,
                          rows: [
                            { label: 'Partners registered', value: item.count, color: meta.color },
                            {
                              label: 'Of all partners',
                              value: `${Math.round((item.count / totalPartnersForPct) * 100)}%`,
                            },
                          ],
                          hint: 'A partner can serve more than one product line',
                        })}
                        className={`chart-mark flex items-center gap-3 py-3 first:pt-1 last:pb-0 ${
                          tipKey === key ? 'is-active' : ''
                        }`}
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                          style={{ background: meta.bg, color: meta.color }}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <div className="grid min-w-0 flex-1 gap-1.5">
                          <div className="flex justify-between gap-2 text-sm font-semibold text-ink-950">
                            <span className="truncate">{meta.label}</span>
                            <b className="tabular-nums">{item.count}</b>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-canvas-well">
                            <i
                              className="bar-grow-x block h-full rounded-full"
                              style={{
                                width: `${Math.max(item.count > 0 ? 8 : 0, widthPct)}%`,
                                background: meta.color,
                                animationDelay: `${0.3 + idx * 0.1}s`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
            </div>
          </div>
        </section>

        </Reveal>

        {/* Row 5: Recent immutable audit events (full width) */}
        <Reveal>
        <section className="grid grid-cols-1 gap-5">
          <div className="bento-enter stagger-6 min-w-0">
            <DataTable
              rows={overview?.recentAudits ?? []}
              columns={auditColumns}
              getRowId={(r) => r.id}
              loading={overviewLoading}
              skeletonRows={5}
              defaultPageSize={5}
              pageSizeOptions={[5, 10, 20]}
              compact
              minWidthClass="min-w-[640px]"
              title={
                <div>
                  <div className="text-base font-bold tracking-[-0.01em] text-ink-950">
                    Recent immutable audit events
                  </div>
                  <div className="text-xs font-normal text-ink-500">
                    Hash-chained · newest first
                  </div>
                </div>
              }
              searchPlaceholder="Search action, actor…"
              searchFilter={(r, q) =>
                r.action.toLowerCase().includes(q) ||
                r.entity.toLowerCase().includes(q) ||
                (r.actor?.fullName ?? 'system').toLowerCase().includes(q)
              }
              toolbarRight={
                hasPermission('audit:read') ? (
                  <Link
                    href="/audit"
                    className="inline-flex items-center gap-1 text-[13px] font-bold text-royal-700"
                  >
                    Full chain <ArrowRight className="h-[15px] w-[15px]" />
                  </Link>
                ) : null
              }
              emptyTitle="No audit events yet"
              emptyDescription="Security and administrative events will appear here."
            />
          </div>
        </section>
        </Reveal>
      </div>

    </AdminShell>
  );
}
