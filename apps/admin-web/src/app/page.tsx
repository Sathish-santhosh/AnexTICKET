'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  Cpu,
  Download,
  Flame,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Router as RouterIcon,
  Users,
  Wrench,
} from 'lucide-react';
import OpsLoginPage from '@/app/login/page';
import { AdminShell } from '@/components/admin-shell';
import { useChartTooltip } from '@/components/chart-tooltip';
import {
  CoverageHoneycomb,
  DispatchRingsClock,
  ReadinessArcGauge,
  SlaWindowBars,
  useCountUp,
} from '@/components/command-visuals';
import { DataTable, DataTableColumn } from '@/components/data-table';
import { Skeleton } from '@/components/skeleton';
import {
  OverviewResponse,
  useAdminGeoOverviewQuery,
  useAdminOverviewQuery,
  useAdminPartnersQuery,
  useMasterDataQuery,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

const IndiaGeoMap = dynamic(() => import('@/components/india-geo-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[360px]" />,
});

type RecentAuditRow = OverviewResponse['recentAudits'][number];
type PartnerMapFilter = 'ALL' | 'APPROVED' | 'PENDING';

function fmtMins(m: number): string {
  if (m < 60) return `${m}m`;
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function safeCsvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '');
  // Neutralize spreadsheet formula injection
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function AnimatedCount({
  value,
  loading,
  className = '',
}: {
  value: number | undefined;
  loading: boolean;
  className?: string;
}) {
  const count = useCountUp(value ?? 0, 750);
  if (loading) return <Skeleton className="inline-block h-9 w-16 rounded-lg align-middle" />;
  return <span className={`tabular-nums ${className}`}>{count.toLocaleString('en-IN')}</span>;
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
  ROUTER: {
    label: 'Routers & Networking',
    icon: RouterIcon,
    color: 'var(--teal)',
    bg: 'var(--teal-50)',
  },
  FIREWALL: {
    label: 'Firewalls & Security',
    icon: Flame,
    color: 'var(--red)',
    bg: 'var(--red-50)',
  },
  OT_SHIELD: {
    label: 'OT Shield & ICS',
    icon: Cpu,
    color: 'var(--orange)',
    bg: 'var(--orange-50)',
  },
};

const SLA_DOT_COLOR: Record<string, string> = {
  CRITICAL: 'var(--red)',
  HIGH: 'var(--orange)',
  NORMAL: 'var(--navy-m)',
  LOW: 'var(--teal)',
};

function entityChipClass(entity: string): string {
  const e = entity.toLowerCase();
  if (e.includes('partner')) return 'chip-red';
  if (e.includes('pin') || e.includes('geo')) return 'chip-org';
  if (e.includes('ticket') || e.includes('dispatch')) return 'chip-teal';
  return 'chip-navy';
}

export default function AdminIndexOrDashboardPage() {
  const { user, loading, hintChecked, roleHint, hasPermission } = useAuth();
  const router = useRouter();
  const [geoTab, setGeoTab] = useState<'RINGS' | 'HONEYCOMB'>('RINGS');
  const [partnerMapFilter, setPartnerMapFilter] = useState<PartnerMapFilter>('ALL');
  const [partnerMapReset, setPartnerMapReset] = useState(0);
  const [customerMapReset, setCustomerMapReset] = useState(0);
  const [fullscreenMap, setFullscreenMap] = useState<'partner' | 'customer' | null>(null);
  const [todayLabel, setTodayLabel] = useState('');
  // One tooltip binder for every inline dashboard visual (keys are namespaced per chart)
  const { bind: tipBind, activeKey: tipKey } = useChartTooltip();
  const tipActiveIn = (chart: string) => Boolean(tipKey && tipKey.startsWith(`${chart}:`));

  useEffect(() => {
    setTodayLabel(
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    );
  }, []);

  useEffect(() => {
    if (!fullscreenMap) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenMap(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenMap]);

  const isAdminSession = user?.userType === 'ADMIN' || (loading && roleHint === 'ADMIN');
  const isPartnerSession =
    user?.userType === 'PARTNER_USER' || (loading && roleHint === 'PARTNER_USER');

  const isAuthedAdmin = Boolean(user && user.userType === 'ADMIN');
  const canReadPartners = isAuthedAdmin && hasPermission('partner:read_all');

  const overviewQuery = useAdminOverviewQuery(isAuthedAdmin);
  const geoQuery = useAdminGeoOverviewQuery(isAuthedAdmin);
  const masterQuery = useMasterDataQuery(isAuthedAdmin);
  const partnersQuery = useAdminPartnersQuery('ALL', canReadPartners);

  useEffect(() => {
    if (!loading && user?.userType === 'PARTNER_USER') {
      router.replace('/partner');
    }
  }, [loading, user, router]);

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
        .slice(0, 4),
    [partnerItems],
  );

  const filteredPartnerPins = useMemo(() => {
    const pins = geoQuery.data?.partners ?? [];
    if (partnerMapFilter === 'APPROVED') return pins.filter((p) => p.approvalStatus === 'APPROVED');
    if (partnerMapFilter === 'PENDING') return pins.filter((p) => p.approvalStatus !== 'APPROVED');
    return pins;
  }, [geoQuery.data?.partners, partnerMapFilter]);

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

  const exportPartnersCsv = () => {
    if (!partnerItems.length) return;
    const headers = [
      'ID',
      'Legal Name',
      'Approval Status',
      'Status',
      'Tier',
      'Max Open Tickets',
      'City',
      'State',
      'Pincode',
      'Created At',
    ];
    const lines = [
      headers.map(safeCsvCell).join(','),
      ...partnerItems.map((p) =>
        [
          p.id,
          p.legalName,
          p.approvalStatus,
          p.status,
          p.tier,
          p.maxOpenTickets,
          p.city ?? '',
          p.state ?? '',
          p.pincode ?? '',
          p.createdAt,
        ]
          .map(safeCsvCell)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anexticket-partners-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Zero-flash SSR check (roleHint hydrated from HTTP cookie in layout.tsx)
  if (!hintChecked) {
    return null;
  }

  if (!isAdminSession && !isPartnerSession) {
    return <OpsLoginPage />;
  }

  if (isPartnerSession) {
    return null;
  }

  const overview = overviewQuery.data;
  const geo = geoQuery.data;
  const master = masterQuery.data;
  const overviewLoading = !user || overviewQuery.isPending;
  const geoLoading = !user || geoQuery.isPending;
  const masterLoading = !user || masterQuery.isPending;
  const partnersLoading = !user || (canReadPartners && partnersQuery.isPending);

  const totalPartnersCount = geo?.stats.totalPartners ?? partnerItems.length;
  const activePartnersCount = overview?.counts.activePartners ?? 0;
  const pendingPartnersCount = partnersQuery.data?.pendingCount ?? pipelineCounts.pending;
  const infoReqPartnersCount = partnersQuery.data?.infoRequestedCount ?? pipelineCounts.infoReq;
  const totalAwaitingReview = pendingPartnersCount + infoReqPartnersCount;
  const activePct =
    totalPartnersCount > 0
      ? Math.min(100, Math.round((activePartnersCount / totalPartnersCount) * 100))
      : 0;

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

  // Real proportional micro-bars for KPI cards (derived strictly from live DB counts)
  const kpiCards = [
    {
      label: 'Total users',
      value: overview?.counts.users,
      loading: overviewLoading,
      sub: `${overview?.counts.auditRecords ?? 0} audit ledger events`,
      chip: 'Verified',
      chipCls: 'chip-navy',
      icon: Users,
      iconColor: 'var(--navy-m)',
      iconBg: 'var(--navy-50)',
      footer: 'Manage access',
      href: '/users',
      bars: [
        { label: 'Users', v: overview?.counts.users ?? 0, hi: true },
        { label: 'Active partners', v: activePartnersCount, hi: false },
        { label: 'Customers', v: geo?.stats.totalCustomers ?? 0, hi: false },
        { label: 'Categories', v: overview?.counts.serviceCategories ?? 0, hi: false },
      ],
      hiColor: 'var(--navy-m)',
    },
    {
      label: 'Verified partners',
      value: overview?.counts.activePartners,
      loading: overviewLoading,
      sub: `${geo?.stats.mappedPartners ?? 0} plotted on map`,
      chip: totalAwaitingReview > 0 ? `${totalAwaitingReview} pending` : 'All verified',
      chipCls: totalAwaitingReview > 0 ? 'chip-red' : 'chip-teal',
      icon: Building2,
      iconColor: 'var(--red)',
      iconBg: 'var(--red-50)',
      footer: 'Review partners',
      href: '/partners',
      bars: [
        { label: 'Approved', v: pipelineCounts.approved, hi: true },
        { label: 'Pending', v: pipelineCounts.pending, hi: true },
        { label: 'Info request', v: pipelineCounts.infoReq, hi: false },
        { label: 'Rejected', v: pipelineCounts.rejected, hi: false },
      ],
      hiColor: 'var(--red)',
    },
    {
      label: 'Customers',
      value: geo?.stats.totalCustomers,
      loading: geoLoading,
      sub: `${geo?.stats.customerPincodes ?? 0} active PIN code${(geo?.stats.customerPincodes ?? 0) === 1 ? '' : 's'}`,
      chip: `${geo?.stats.customerPincodes ?? 0} PIN`,
      chipCls: 'chip-teal',
      icon: MapPin,
      iconColor: 'var(--teal)',
      iconBg: 'var(--teal-50)',
      footer: 'View on map',
      href: '#maps',
      bars: [
        { label: 'Business', v: geo?.stats.customerTypeBreakdown.business ?? 0, hi: true },
        { label: 'Individual', v: geo?.stats.customerTypeBreakdown.individual ?? 0, hi: true },
        { label: 'Mapped', v: geo?.stats.mappedCustomerCount ?? 0, hi: false },
        { label: 'PIN zones', v: geo?.stats.customerPincodes ?? 0, hi: false },
      ],
      hiColor: 'var(--teal)',
    },
    {
      label: 'PostGIS PIN codes',
      value: overview?.counts.pincodesLoaded,
      loading: overviewLoading,
      sub: 'Cached + live India Post API',
      chip: 'Live API',
      chipCls: 'chip-org',
      icon: Layers,
      iconColor: 'var(--orange-ink)',
      iconBg: 'var(--orange-50)',
      footer: 'Open coverage',
      href: '/partners',
      bars: [
        { label: 'Cached PINs', v: overview?.counts.pincodesLoaded ?? 0, hi: true },
        { label: 'Partner pins', v: geo?.partners.length ?? 0, hi: false },
        { label: 'Customer PINs', v: geo?.stats.customerPincodes ?? 0, hi: false },
        { label: 'Issue types', v: overview?.counts.issueTypes ?? 0, hi: false },
      ],
      hiColor: 'var(--orange)',
    },
  ];

  return (
    <AdminShell>
      <div className="space-y-5">
        {overviewQuery.isError && (
          <div className="rounded-2xl border border-brandRed/30 bg-brandRed-50 p-3.5 text-xs font-semibold text-brandRed">
            Unable to load live dashboard metrics: {overviewQuery.error.message}
          </div>
        )}

        {/* Headline Strip (matches HTML .head) */}
        <section className="bento-enter flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[clamp(26px,3.2vw,38px)] font-extrabold leading-[1.06] tracking-[-0.03em] text-ink-950">
              {overviewLoading || geoLoading ? (
                <Skeleton className="h-10 w-[min(560px,90vw)] rounded-xl" />
              ) : totalAwaitingReview > 0 ? (
                <>
                  Partner network is {activePct}% live — {totalAwaitingReview} KYB review
                  {totalAwaitingReview === 1 ? '' : 's'} need you today
                </>
              ) : (
                <>Partner network is {activePct}% live — all KYB reviews caught up</>
              )}
            </h1>
            <div className="mt-2 text-sm text-ink-500">
              {overviewLoading || geoLoading ? (
                <Skeleton className="h-4 w-72 rounded" />
              ) : (
                <>
                  {todayLabel ? `${todayLabel} · ` : ''}
                  {totalPartnersCount} partner{totalPartnersCount === 1 ? '' : 's'} across India ·{' '}
                  {overview?.counts.pincodesLoaded ?? 0} PIN codes cached
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="chip-teal inline-flex h-11 items-center gap-2 rounded-xl px-3.5 text-[13.5px] font-bold">
              <i className="live-dot inline-block h-2 w-2 rounded-full bg-tealBrand" />
              Live
            </span>
            {canReadPartners && (
              <>
                <button
                  type="button"
                  onClick={exportPartnersCsv}
                  disabled={partnersLoading || partnerItems.length === 0}
                  className="btn-ghost h-11 px-4 text-sm font-bold disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Export
                </button>
                <Link href="/partners" className="btn-red h-11 px-4 text-sm font-bold">
                  <Plus className="h-4 w-4" />
                  Onboard partner
                </Link>
              </>
            )}
          </div>
        </section>

        {/* Row 1: Navy Hero Card (5fr) + 2x2 KPI Tiles (7fr) */}
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="hero-spotlight bento-enter stagger-1 flex flex-col gap-5 rounded-[22px] p-6 text-white">
            <div className="relative flex flex-col-reverse justify-between gap-4 sm:flex-row">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold">
                  <i className="inline-block h-[7px] w-[7px] rounded-full bg-tealBrand" />
                  Live partner network
                </span>
                <h2 className="mt-3.5 text-[26px] font-extrabold leading-tight tracking-[-0.02em]">
                  AnexGATE Service Hub
                </h2>
                <div className="mt-1 text-sm text-white/80">
                  {overviewLoading || geoLoading ? (
                    <Skeleton className="mt-1 h-4 w-48 bg-white/20" />
                  ) : (
                    <>
                      <strong className="text-white">{activePartnersCount}</strong> of{' '}
                      <strong className="text-white">{totalPartnersCount}</strong> partners active
                      across India
                    </>
                  )}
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
                      { label: 'All partners', value: totalPartnersCount },
                      { label: 'Active share', value: `${activePct}%` },
                    ],
                  }}
                />
              )}
            </div>

            <div className="relative grid grid-cols-3 gap-2.5">
              <div className="rounded-[14px] border border-white/15 bg-white/10 p-3.5">
                <small className="text-xs font-semibold text-white/70">Active</small>
                <b className="tabular-nums mt-0.5 block text-2xl font-extrabold sm:text-[26px]">
                  {overviewLoading ? (
                    <Skeleton className="mt-1 h-7 w-10 bg-white/25" />
                  ) : (
                    <AnimatedCount value={activePartnersCount} loading={false} />
                  )}
                </b>
              </div>
              <div className="rounded-[14px] border border-white/15 bg-white/10 p-3.5">
                <small className="text-xs font-semibold text-white/70">Pending KYB</small>
                <b className="tabular-nums mt-0.5 block text-2xl font-extrabold text-[#FFB27F] sm:text-[26px]">
                  {partnersLoading ? (
                    <Skeleton className="mt-1 h-7 w-10 bg-white/25" />
                  ) : (
                    <AnimatedCount value={totalAwaitingReview} loading={false} />
                  )}
                </b>
              </div>
              <div className="rounded-[14px] border border-white/15 bg-white/10 p-3.5">
                <small className="text-xs font-semibold text-white/70">Mapped pins</small>
                <b className="tabular-nums mt-0.5 block text-2xl font-extrabold sm:text-[26px]">
                  {geoLoading ? (
                    <Skeleton className="mt-1 h-7 w-10 bg-white/25" />
                  ) : (
                    <AnimatedCount value={geo?.partners.length ?? 0} loading={false} />
                  )}
                </b>
              </div>
            </div>

            {/* Real Partner Fleet Grid */}
            <div className="relative grid gap-2.5">
              <div className="flex justify-between text-[12.5px] font-semibold text-white/75">
                <span>Partner fleet</span>
                <span>{totalPartnersCount} orgs</span>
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
                          hint: 'Click to open the partner dossier',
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
                  Approved {pipelineCounts.approved}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-white/35" />
                  Info req {pipelineCounts.infoReq}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2 w-2 rounded-[2px] bg-brandRed" />
                  Pending {pipelineCounts.pending}
                </span>
              </div>
            </div>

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

          {/* Right 2x2 KPI Grid */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {kpiCards.map((kpi, idx) => {
              const Icon = kpi.icon;
              const maxBar = Math.max(1, ...kpi.bars.map((b) => b.v));
              return (
                <div
                  key={kpi.label}
                  className={`at-card bento-enter flex flex-col gap-1.5 p-5 stagger-${idx + 1}`}
                >
                  <div className="flex items-center justify-between text-[13.5px] font-semibold text-ink-500">
                    <span>{kpi.label}</span>
                    <span
                      className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px]"
                      style={{ background: kpi.iconBg, color: kpi.iconColor }}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <b className="text-[36px] font-extrabold leading-[1.1] tracking-[-0.03em] text-ink-950">
                      <AnimatedCount value={kpi.value} loading={kpi.loading} />
                    </b>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${kpi.chipCls}`}
                    >
                      {kpi.loading ? '…' : kpi.chip}
                    </span>
                  </div>
                  <div className="text-[13px] text-ink-500">{kpi.sub}</div>

                  {/* Proportional live breakdown bars (no fake historical trend data).
                      Hover/tap a bar for its figure; keyboard focus shows the whole breakdown. */}
                  <div
                    {...tipBind(
                      `kpi-${idx}:all`,
                      {
                        title: `${kpi.label} breakdown`,
                        rows: kpi.bars.map((b) => ({
                          label: b.label,
                          value: b.v.toLocaleString('en-IN'),
                          color: b.v > 0 && b.hi ? kpi.hiColor : 'var(--navy-100)',
                        })),
                      },
                      { focusOnly: true },
                    )}
                    className={`chart-group mt-2 flex h-[42px] items-end gap-1.5 ${
                      tipActiveIn(`kpi-${idx}`) && tipKey !== `kpi-${idx}:all` ? 'chart-dim' : ''
                    }`}
                  >
                    {kpi.bars.map((b, j) => {
                      const heightPct = b.v > 0 ? Math.max(14, Math.round((b.v / maxBar) * 100)) : 8;
                      const color = b.v > 0 && b.hi ? kpi.hiColor : 'var(--navy-100)';
                      const key = `kpi-${idx}:${b.label}`;
                      return (
                        <div
                          key={b.label}
                          {...tipBind(key, {
                            title: kpi.label,
                            rows: [{ label: b.label, value: b.v.toLocaleString('en-IN'), color }],
                          })}
                          className={`chart-mark flex h-full flex-1 items-end rounded-[4px] ${
                            tipKey === key ? 'is-active' : ''
                          }`}
                        >
                          <i
                            className="bar-rise block w-full rounded-[4px]"
                            style={{
                              height: `${heightPct}%`,
                              background: color,
                              animationDelay: `${0.2 + j * 0.05}s`,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2.5 border-t border-line pt-3">
                    <Link
                      href={kpi.href}
                      className="inline-flex items-center gap-1.5 text-[13px] font-bold text-royal-700 transition hover:gap-2"
                    >
                      {kpi.footer}
                      <ArrowRight className="h-[15px] w-[15px]" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <p className="-mt-2 text-xs text-ink-400">
          All counts, fleet tiles and breakdown bars reflect live PostgreSQL &amp; PostGIS data —
          hover (or tap) any bar, tile, ring or map pin for exact figures.
        </p>

        {/* Row 2: Partner Onboarding Pipeline (7fr) + Waiting for Approval Queue (5fr) */}
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="at-card bento-enter stagger-2 p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2.5">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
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

                <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-500">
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
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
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
                  href="/partners"
                  className="mt-3.5 inline-flex items-center gap-1.5 text-[13px] font-bold text-royal-700"
                >
                  Open full queue <ArrowRight className="h-[15px] w-[15px]" />
                </Link>
              </>
            )}
          </div>
        </section>

        {/* Row 3: Dual Real Interactive Leaflet India Maps */}
        <section id="maps" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="at-card bento-enter stagger-3 flex flex-col p-5">
            <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  Partner network map
                </h3>
                <p className="text-[13px] text-ink-500">
                  Partner HQs and PostGIS coverage zones
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-xl border border-line bg-canvas-well p-1">
                  {(['ALL', 'APPROVED', 'PENDING'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setPartnerMapFilter(f)}
                      className={`rounded-[9px] px-3 py-1 text-[12.5px] font-bold transition ${
                        partnerMapFilter === f
                          ? 'bg-navy-900 text-white'
                          : 'text-ink-500 hover:text-ink-950'
                      }`}
                    >
                      {f === 'ALL' ? 'All' : f === 'APPROVED' ? 'Approved' : 'Pending'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setPartnerMapReset((n) => n + 1)}
                  title="Reset India view"
                  aria-label="Reset Partner India map view"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenMap('partner')}
                  title="Open fullscreen map"
                  aria-label="Open Partner India map fullscreen"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-canvas-well rounded-[14px]">
              {geoLoading ? (
                <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[360px]" />
              ) : (
                <IndiaGeoMap
                  variant="partner"
                  partnerPins={filteredPartnerPins}
                  resetSignal={partnerMapReset}
                />
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-500">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-full bg-royal-700" />
                  Approved
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-full bg-brandRed" />
                  Pending KYB
                </span>
                <span className="text-ink-400">
                  · {geoLoading ? '…' : `${filteredPartnerPins.length} pins plotted`}
                </span>
              </div>
              {geo && geo.stats.unmappedPartners > 0 && (
                <Link href="/partners" className="chip-red rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                  +{geo.stats.unmappedPartners} without PIN →
                </Link>
              )}
            </div>
          </div>

          <div className="at-card bento-enter stagger-4 flex flex-col p-5">
            <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  Customer presence map
                </h3>
                <p className="text-[13px] text-ink-500">
                  Customers clustered by PIN code (privacy-safe)
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="chip-teal rounded-full px-2.5 py-1 text-xs font-bold">
                  {geoLoading ? '…' : `${geo?.stats.totalCustomers ?? 0} total`}
                </span>
                <button
                  type="button"
                  onClick={() => setCustomerMapReset((n) => n + 1)}
                  title="Reset India view"
                  aria-label="Reset Customer India map view"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas-card text-ink-500 transition hover:bg-tealBrand-50 hover:text-tealBrand-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenMap('customer')}
                  title="Open fullscreen map"
                  aria-label="Open Customer India map fullscreen"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas-card text-ink-500 transition hover:bg-tealBrand-50 hover:text-tealBrand-700"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="bg-canvas-well rounded-[14px]">
              {geoLoading ? (
                <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[360px]" />
              ) : (
                <IndiaGeoMap
                  variant="customer"
                  customerClusters={geo?.customers ?? []}
                  resetSignal={customerMapReset}
                />
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <i className="inline-block h-2.5 w-2.5 rounded-full bg-tealBrand" />
                {geoLoading ? (
                  '…'
                ) : (
                  `${geo?.stats.mappedCustomerCount ?? 0} mapped · ${geo?.stats.customerPincodes ?? 0} active PIN${(geo?.stats.customerPincodes ?? 0) === 1 ? '' : 's'} · ${overview?.counts.pincodesLoaded ?? 0} cached`
                )}
              </span>
              <div className="flex items-center gap-1.5 font-bold">
                <span className="chip-navy rounded-full px-2 py-0.5 text-[11px]">
                  {geo?.stats.customerTypeBreakdown.business ?? 0} Business
                </span>
                <span className="chip-teal rounded-full px-2 py-0.5 text-[11px]">
                  {geo?.stats.customerTypeBreakdown.individual ?? 0} Individual
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Row 4: 3-column Mix & SLA Strip */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          <div className="at-card bento-enter stagger-4 p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  Partner tier mix
                </h3>
                <p className="text-[13px] text-ink-500">Capacity priority distribution</p>
              </div>
              <span className="chip-navy rounded-full px-2.5 py-0.5 text-xs font-bold">
                {geoLoading ? '…' : `${geo?.stats.totalPartners ?? 0} orgs`}
              </span>
            </div>
            <div className={`divide-y divide-line ${tipActiveIn('tier') ? 'chart-dim' : ''}`}>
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
                          : { label: 'Tier C · Starter', sub: '5/10 km', color: 'var(--red)' };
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
                        className={`chart-mark grid gap-2 py-3 first:pt-1 last:pb-0 ${tipKey === key ? 'is-active' : ''}`}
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
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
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

          <div className="at-card bento-enter stagger-6 p-5 md:col-span-2 lg:col-span-1">
            <div className="mb-3.5 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  Priority SLA windows
                </h3>
                <p className="text-[13px] text-ink-500">Assign vs on-site arrival targets</p>
              </div>
              <Link href="/settings" className="btn-ghost h-9 px-3 text-[13px] font-bold">
                Configure
              </Link>
            </div>
            {masterLoading ? (
              <Skeleton className="h-[170px] w-full rounded-xl" />
            ) : (
              master?.slaPolicies && (
                <SlaWindowBars
                  items={master.slaPolicies.map((s) => ({
                    priority: s.priority,
                    assignMinutes: s.assignWithinMinutes,
                    reachMinutes: s.reachWithinMinutes,
                    calendar: s.calendar,
                  }))}
                />
              )
            )}
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              {masterLoading
                ? Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 rounded-xl" />
                  ))
                : master?.slaPolicies.map((sla) => (
                    <div
                      key={sla.id}
                      className="rounded-xl bg-canvas-well px-3 py-2.5 text-[12.5px] text-ink-500"
                    >
                      <b className="flex items-center gap-1.5 text-[13px] font-bold capitalize text-ink-950">
                        <i
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ background: SLA_DOT_COLOR[sla.priority] ?? 'var(--navy-m)' }}
                        />
                        {sla.priority.toLowerCase()}
                      </b>
                      <span className="tabular-nums">
                        {fmtMins(sla.assignWithinMinutes)} → {fmtMins(sla.reachWithinMinutes)} ·{' '}
                        {sla.calendar === 'ALWAYS_24X7' ? '24×7' : 'business hrs'}
                      </span>
                    </div>
                  ))}
            </div>
          </div>
        </section>

        {/* Row 5: Dispatch Search Rings (4fr) + Recent Immutable Audit Events (8fr) */}
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <div className="at-card bento-enter stagger-5 flex flex-col p-5">
            <div className="mb-3.5 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  {geoTab === 'RINGS' ? 'Dispatch search rings' : 'PostGIS cache density'}
                </h3>
                <p className="text-[13px] text-ink-500">
                  {geoTab === 'RINGS'
                    ? 'Nearest engineer search radius'
                    : 'Cached postal zone matrix'}
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-line bg-canvas-well p-1">
                <button
                  type="button"
                  onClick={() => setGeoTab('RINGS')}
                  className={`rounded-[9px] px-2.5 py-1 text-xs font-bold transition ${
                    geoTab === 'RINGS' ? 'bg-navy-900 text-white' : 'text-ink-500'
                  }`}
                >
                  Rings
                </button>
                <button
                  type="button"
                  onClick={() => setGeoTab('HONEYCOMB')}
                  className={`rounded-[9px] px-2.5 py-1 text-xs font-bold transition ${
                    geoTab === 'HONEYCOMB' ? 'bg-navy-900 text-white' : 'text-ink-500'
                  }`}
                >
                  Density
                </button>
              </div>
            </div>

            {geoTab === 'RINGS' ? (
              masterLoading ? (
                <Skeleton className="h-[220px] w-full rounded-[14px]" />
              ) : (
                master?.dispatchPolicies && (
                  <DispatchRingsClock
                    rings={master.dispatchPolicies.map((w) => ({
                      waveNo: w.waveNo,
                      minRadiusKm: w.minRadiusKm,
                      maxRadiusKm: w.maxRadiusKm,
                      windowMinutes: w.windowMinutes,
                    }))}
                  />
                )
              )
            ) : (
              <CoverageHoneycomb
                pincodesLoaded={overview?.counts.pincodesLoaded ?? 0}
                activePartners={overview?.counts.activePartners ?? 0}
              />
            )}

            <div className="mt-3 grid grid-cols-3 gap-2">
              {masterLoading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 rounded-xl" />
                  ))
                : master?.dispatchPolicies.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-xl border border-line p-2.5 text-[12px] text-ink-500"
                    >
                      <b className="flex items-center justify-between gap-1 text-[13px] font-bold text-ink-950">
                        <span>Ring {w.waveNo}</span>
                        <em className="rounded-full bg-navy-900 px-1.5 py-0.5 text-[10px] font-bold not-italic text-white">
                          {w.windowMinutes}m
                        </em>
                      </b>
                      <span>
                        {w.minRadiusKm}–{w.maxRadiusKm} km
                      </span>
                    </div>
                  ))}
            </div>
          </div>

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
      </div>

      {/* Fullscreen Interactive India Map Modal */}
      {fullscreenMap && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            fullscreenMap === 'partner'
              ? 'Fullscreen Partner Network India Map'
              : 'Fullscreen Customer Presence India Map'
          }
          className="fixed inset-0 z-[90] flex flex-col bg-canvas/95 p-3 backdrop-blur-2xl sm:p-5"
        >
          <div className="at-card flex flex-1 flex-col overflow-hidden p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
                  style={{
                    background: fullscreenMap === 'partner' ? 'var(--navy)' : 'var(--teal)',
                  }}
                >
                  {fullscreenMap === 'partner' ? (
                    <Building2 className="h-4 w-4" />
                  ) : (
                    <Users className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-ink-950 sm:text-base">
                    {fullscreenMap === 'partner'
                      ? 'Partner network map (India)'
                      : 'Customer presence map (India)'}
                  </h2>
                  <p className="text-[11px] text-ink-500">
                    {fullscreenMap === 'partner'
                      ? `${filteredPartnerPins.length} pins plotted · Scroll or pinch to zoom · Press Esc to exit`
                      : `${geo?.stats.mappedCustomerCount ?? 0} customers across ${geo?.stats.customerPincodes ?? 0} PIN codes · Press Esc to exit`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {fullscreenMap === 'partner' && (
                  <div className="inline-flex rounded-xl border border-line bg-canvas-well p-1 text-xs font-bold">
                    {(['ALL', 'APPROVED', 'PENDING'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setPartnerMapFilter(f)}
                        className={`rounded-lg px-3 py-1 transition ${
                          partnerMapFilter === f
                            ? 'bg-navy-900 text-white'
                            : 'text-ink-500 hover:text-ink-950'
                        }`}
                      >
                        {f === 'ALL' ? 'All' : f === 'APPROVED' ? 'Approved' : 'Pending'}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    fullscreenMap === 'partner'
                      ? setPartnerMapReset((n) => n + 1)
                      : setCustomerMapReset((n) => n + 1)
                  }
                  className="btn-ghost h-9 px-3 text-xs font-bold"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset India
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenMap(null)}
                  className="btn-red h-9 px-3.5 text-xs font-bold"
                >
                  <Minimize2 className="h-3.5 w-3.5" /> Exit Fullscreen
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <IndiaGeoMap
                variant={fullscreenMap}
                partnerPins={filteredPartnerPins}
                customerClusters={geo?.customers ?? []}
                heightClass="h-[calc(100vh-11rem)]"
                resetSignal={fullscreenMap === 'partner' ? partnerMapReset : customerMapReset}
              />
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
