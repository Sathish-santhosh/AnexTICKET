'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileSearch,
  MapPin,
  Radar,
  RefreshCw,
  ShieldCheck,
  Users,
  Wrench,
} from 'lucide-react';
import OpsLoginPage from '@/app/login/page';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton, TableRowsSkeleton } from '@/components/skeleton';
import {
  useAdminOverviewQuery,
  useMasterDataQuery,
  useVerifyAuditChainMutation,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

function fmtMins(m: number): string {
  if (m < 60) return `${m}m`;
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
}

export default function AdminIndexOrDashboardPage() {
  const { user, loading, roleHint, hasPermission } = useAuth();
  const router = useRouter();

  const isAdminSession = user?.userType === 'ADMIN' || (loading && roleHint === 'ADMIN');
  const isPartnerSession =
    user?.userType === 'PARTNER_USER' || (loading && roleHint === 'PARTNER_USER');

  const overviewQuery = useAdminOverviewQuery(Boolean(user && user.userType === 'ADMIN'));
  const masterQuery = useMasterDataQuery(Boolean(user && user.userType === 'ADMIN'));
  const verifyChain = useVerifyAuditChainMutation();

  useEffect(() => {
    if (!loading && user?.userType === 'PARTNER_USER') {
      router.replace('/partner');
    }
  }, [loading, user, router]);

  // Index route is the Login page when unauthenticated (never shows dashboard skeleton)
  if (!isAdminSession && !isPartnerSession) {
    return <OpsLoginPage />;
  }

  if (isPartnerSession) {
    return null;
  }

  const overview = overviewQuery.data;
  const master = masterQuery.data;
  const overviewLoading = !user || overviewQuery.isPending;
  const masterLoading = !user || masterQuery.isPending;

  const kpis = [
    { label: 'Total Users', value: overview?.counts.users ?? '—', icon: Users, accent: 'text-navy-900', bg: 'bg-navy-50', bar: 'bg-navy-900' },
    { label: 'Verified Partners', value: overview?.counts.activePartners ?? '—', icon: Building2, accent: 'text-tealBrand-700', bg: 'bg-tealBrand-50', bar: 'bg-tealBrand-500' },
    { label: 'Product Categories', value: overview?.counts.serviceCategories ?? '—', icon: Wrench, accent: 'text-coral-600', bg: 'bg-coral-50', bar: 'bg-coral-500' },
    { label: 'PostGIS Pincodes', value: overview?.counts.pincodesLoaded ?? '—', icon: MapPin, accent: 'text-signalGreen-700', bg: 'bg-signalGreen-50', bar: 'bg-signalGreen-600' },
  ];

  return (
    <AdminShell>
      <div className="space-y-6">
        <section className="glass-panel relative overflow-hidden p-6 sm:p-8">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-tealBrand-500/15 blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 left-1/3 h-32 w-48 rounded-full bg-coral-500/10 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-tealBrand-500/30 bg-tealBrand-50 px-3 py-1 text-xs font-semibold text-tealBrand-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Phase 1 Security Baseline Active
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
                Welcome back,{' '}
                {user ? (
                  user.fullName
                ) : (
                  <Skeleton className="inline-block h-7 w-40 align-middle" />
                )}
              </h1>
              <p className="mt-1 text-sm text-ink-700">
                AnexGATE Multi-Product Desk (CCTV · Routers · Firewalls · OT Shield) — Customer
                tickets arrive here first for nearby partner search &amp; allocation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => {
                  void overviewQuery.refetch();
                  void masterQuery.refetch();
                }}
                className="btn-ghost"
                disabled={overviewLoading || overviewQuery.isFetching}
              >
                <RefreshCw className={`h-4 w-4 ${overviewQuery.isFetching ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              {hasPermission('audit:read') && (
                <>
                  <button
                    onClick={() => verifyChain.mutate()}
                    disabled={verifyChain.isPending}
                    className="btn-royal"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {verifyChain.isPending ? 'Verifying…' : 'Verify Audit Hash Chain'}
                  </button>
                  {verifyChain.data && (
                    <span
                      className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                        verifyChain.data.valid
                          ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                          : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
                      }`}
                    >
                      {verifyChain.data.valid
                        ? `INTACT (${verifyChain.data.checked} rows)`
                        : 'INTEGRITY ERROR'}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </section>

        {overviewQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Unable to load live dashboard metrics: {overviewQuery.error.message}
          </div>
        )}

        {/* KPI Cards — labels/icons static, numeric values skeletonized only while fetching */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="glass-card relative overflow-hidden p-5">
                <span className={`absolute left-0 top-0 h-1 w-full ${kpi.bar}`} />
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                    {kpi.label}
                  </span>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${kpi.bg}`}>
                    <Icon className={`h-4 w-4 ${kpi.accent}`} />
                  </div>
                </div>
                <div className="mt-3 text-3xl font-bold tracking-tight text-ink-950">
                  {overviewLoading ? <Skeleton className="h-9 w-16 rounded-lg" /> : kpi.value}
                </div>
              </div>
            );
          })}
        </section>

        {/* SLA Matrix & Search Rings */}
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="glass-panel p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-navy-900" />
                <h2 className="text-base font-bold text-ink-950">Priority SLA Policy Matrix</h2>
              </div>
              <Link href="/settings" className="text-xs font-semibold text-navy-900 hover:underline">
                Manage →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-canvas-well text-[11px] uppercase tracking-wider text-ink-500">
                  <tr>
                    <th className="p-2.5">Priority</th>
                    <th className="p-2.5">Assign</th>
                    <th className="p-2.5">On Site</th>
                    <th className="p-2.5">Escalate</th>
                    <th className="p-2.5">Clock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {masterLoading ? (
                    <TableRowsSkeleton
                      rows={4}
                      cols={5}
                      columnWidths={['w-20', 'w-12', 'w-12', 'w-12', 'w-20']}
                    />
                  ) : (
                    master?.slaPolicies.map((sla) => {
                      const isCritical = sla.priority === 'CRITICAL';
                      const isHigh = sla.priority === 'HIGH';
                      return (
                        <tr key={sla.id} className="hover:bg-navy-50/40">
                          <td className="p-3">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-bold ${
                                isCritical
                                  ? 'bg-signalRed-50 text-signalRed-700'
                                  : isHigh
                                    ? 'bg-coral-50 text-coral-600'
                                    : sla.priority === 'NORMAL'
                                      ? 'bg-tealBrand-50 text-tealBrand-700'
                                      : 'bg-signalGreen-50 text-signalGreen-700'
                              }`}
                            >
                              {isCritical && <AlertTriangle className="h-3 w-3" />}
                              {sla.priority}
                            </span>
                          </td>
                          <td className="p-3 font-mono font-medium text-ink-900">
                            {fmtMins(sla.assignWithinMinutes)}
                          </td>
                          <td className="p-3 font-mono font-medium text-ink-900">
                            {fmtMins(sla.reachWithinMinutes)}
                          </td>
                          <td className="p-3 font-mono font-medium text-ink-900">
                            {fmtMins(sla.escalateAfterMinutes)}
                          </td>
                          <td className="p-3 text-ink-700">
                            {sla.calendar === 'ALWAYS_24X7' ? '24 × 7' : 'Business Hrs'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="glass-panel p-6 lg:col-span-5">
            <div className="mb-4 flex items-center gap-2.5">
              <Radar className="h-5 w-5 text-tealBrand-500" />
              <h2 className="text-base font-bold text-ink-950">Partner Allocation Search Rings</h2>
            </div>
            <div className="space-y-3">
              {masterLoading
                ? Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={`sk-ring-${idx}`}
                      aria-hidden="true"
                      className="surface-well flex items-center justify-between p-3.5"
                    >
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-20" />
                        <Skeleton className="h-3 w-40" />
                      </div>
                      <Skeleton className="h-7 w-16 rounded-lg" />
                    </div>
                  ))
                : master?.dispatchPolicies.map((w) => (
                    <div
                      key={w.id}
                      className="surface-well flex items-center justify-between p-3.5"
                    >
                      <div>
                        <div className="text-sm font-bold text-ink-950">Ring {w.waveNo}</div>
                        <div className="text-xs text-ink-500">
                          {w.minRadiusKm} – {w.maxRadiusKm} km · Up to {w.maxPartners} partners
                        </div>
                      </div>
                      <div className="rounded-lg bg-navy-900 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                        {w.windowMinutes} min
                      </div>
                    </div>
                  ))}
            </div>
          </section>
        </div>

        {/* Recent Audit Trail */}
        <section className="glass-panel p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <FileSearch className="h-5 w-5 text-navy-900" />
              <h2 className="text-base font-bold text-ink-950">Recent Immutable Audit Events</h2>
            </div>
            {hasPermission('audit:read') && (
              <Link href="/audit" className="text-xs font-semibold text-navy-900 hover:underline">
                View full log →
              </Link>
            )}
          </div>
          <div className="divide-y divide-line-soft">
            {overviewLoading
              ? Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={`sk-audit-${idx}`}
                    aria-hidden="true"
                    className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-5 w-10 rounded-md" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-44" />
                        <Skeleton className="h-3 w-32" />
                      </div>
                    </div>
                    <Skeleton className="h-3 w-36" />
                  </div>
                ))
              : overview?.recentAudits.map((row) => (
                  <div
                    key={row.id}
                    className="flex flex-col justify-between gap-1 py-3 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-center gap-3">
                      <span className="rounded-md bg-navy-50 px-2 py-0.5 font-mono text-[11px] font-bold text-navy-900">
                        #{row.id}
                      </span>
                      <div>
                        <div className="font-mono text-xs font-bold text-ink-950">{row.action}</div>
                        <div className="text-[11px] text-ink-500">
                          {row.actor?.fullName ?? 'System'} · {row.entity}
                          {row.entityId ? ` (${row.entityId.slice(0, 12)})` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-ink-500">
                      {new Date(row.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </div>
                  </div>
                ))}
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
