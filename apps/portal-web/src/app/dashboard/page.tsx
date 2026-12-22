'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  HardDrive,
  MapPin,
  Plus,
  Wrench,
} from 'lucide-react';
import { CoverageSearch } from '@/components/coverage-search';
import { PortalShell } from '@/components/portal-shell';
import { EmptyState, ErrorNote, ProductIcon, PRODUCT_LINE_META, StatusChip, timeAgo } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useCustomerDevices, useCustomerSites, useMyTickets } from '@/lib/customer-api';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

const ROADMAP_CUSTOMER = [
  { phase: 'Phase 4', status: 'Live', title: 'Live engineer status, before/after photos & completion OTP' },
  { phase: 'Phase 4', status: 'Live', title: 'Approve extra-work quotes & rate your visit' },
  { phase: 'Phase 5', status: 'Planned', title: 'Service history, reopen & 30-day workmanship warranty' },
];

const ROADMAP_ENGINEER = [
  { phase: 'Phase 4', status: 'Live', title: 'My jobs: GPS check-in, before/after photos & completion OTP' },
  { phase: 'Phase 4', status: 'Live', title: 'Extra-work quotes & SLA timers' },
  { phase: 'Phase 4', status: 'Live', title: 'Job hand-over between engineers by your service desk' },
  { phase: 'Phase 5', status: 'Planned', title: 'Offline-ready visit sync & job history' },
];

export default function PortalDashboardPage() {
  const { user, loading, roleHint } = useAuth();
  useRootBackGuard(Boolean(user || (loading && roleHint)));

  const effectiveRole = user?.userType ?? roleHint;
  const isCustomer = effectiveRole !== 'ENGINEER';
  const customerReady = Boolean(user && user.userType === 'CUSTOMER');

  return (
    <PortalShell customerOnly={false}>
      <div className="space-y-6">
        {isCustomer ? <CustomerHome enabled={customerReady} fullName={user?.fullName} /> : <EngineerHero name={user?.fullName} />}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <CoverageSearch isCustomer={isCustomer} enabled={Boolean(user)} className="lg:col-span-7" />
          <Roadmap items={isCustomer ? ROADMAP_CUSTOMER : ROADMAP_ENGINEER} isCustomer={isCustomer} />
        </div>
      </div>
    </PortalShell>
  );
}

/* ---------------------------------------------------------------------------
   Customer home: hero + stats, recent requests, sites
   --------------------------------------------------------------------------- */

function CustomerHome({ enabled, fullName }: { enabled: boolean; fullName?: string }) {
  const open = useMyTickets('OPEN', 1, 5, enabled);
  const recent = useMyTickets('ALL', 1, 5, enabled);
  const sites = useCustomerSites(enabled);
  const devices = useCustomerDevices(undefined, enabled);

  const hasSites = (sites.data?.length ?? 0) > 0;
  const firstName = fullName?.split(/\s+/)[0];

  const stats = [
    { label: 'Open requests', value: open.data?.total, href: '/requests', icon: ClipboardList },
    { label: 'Sites', value: sites.data?.length, href: '/sites', icon: Building2 },
    { label: 'Devices', value: devices.data?.reduce((n, d) => n + d.quantity, 0), href: '/sites', icon: HardDrive },
  ];

  return (
    <>
      <section className="hero-spotlight bento-enter relative overflow-hidden rounded-3xl p-6 text-white sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-tealBrand-500/30 blur-3xl" />
        <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-tealBrand-100">
              <CheckCircle2 className="h-3 w-3" /> AnexSECURE Support Portal
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
              {firstName ? `Hi ${firstName}, how can we help?` : <Skeleton className="inline-block h-7 w-56 bg-white/20" />}
            </h1>
            <p className="mt-1 max-w-xl text-sm text-white/75">
              Raise a service request for CCTV, routers, firewalls or OT Shield. A certified AnexSECURE engineer
              is assigned after review — you can follow every step here, live.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                href={hasSites || !sites.isFetched ? '/requests/new' : '/sites?new=1&next=/requests/new'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-hero shadow-soft transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" /> Raise a request
              </Link>
              <Link
                href="/requests"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/15"
              >
                My requests <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5 lg:w-[360px]">
            {stats.map((s) => {
              const Icon = s.icon;
              return (
                <Link
                  key={s.label}
                  href={s.href}
                  className="rounded-2xl border border-white/15 bg-white/10 p-3 transition hover:bg-white/15"
                >
                  <Icon className="h-4 w-4 text-white/70" aria-hidden="true" />
                  <div className="mt-2 text-2xl font-extrabold tabular-nums">
                    {s.value ?? <Skeleton className="inline-block h-6 w-8 bg-white/20" />}
                  </div>
                  <div className="text-[11px] font-semibold text-white/70">{s.label}</div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {sites.isFetched && !hasSites && (
        <section className="glass-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brandOrange-50 text-brandOrange">
              <MapPin className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-ink-950">Add your first site</h2>
              <p className="mt-0.5 text-xs text-ink-500">
                Tell us where your equipment is installed so the engineer reaches the right place.
              </p>
            </div>
          </div>
          <Link href="/sites?new=1" className="btn-royal shrink-0">
            <Plus className="h-4 w-4" /> Add a site
          </Link>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="glass-panel p-5 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink-950">Recent requests</h2>
            <Link href="/requests" className="text-xs font-bold text-navy-700 hover:underline">
              View all
            </Link>
          </div>
          <div className="mt-3">
            {recent.isError && <ErrorNote message={recent.error.message} />}
            {recent.isPending && (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-2xl" />
                ))}
              </div>
            )}
            {recent.data && recent.data.items.length === 0 && (
              <EmptyState
                icon={ClipboardList}
                title="No requests yet"
                body="When something needs attention, raise a request and track it here."
              />
            )}
            {recent.data && recent.data.items.length > 0 && (
              <ul className="divide-y divide-line">
                {recent.data.items.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/requests/${t.id}`}
                      className="flex items-center gap-3 rounded-xl px-2 py-3 transition hover:bg-canvas-muted"
                    >
                      <ProductIcon line={t.productLine} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-ink-950">{t.issueName}</div>
                        <div className="truncate text-[11px] text-ink-500">
                          <span className="font-mono">{t.ticketNo}</span> · {t.siteLabel} · {timeAgo(t.updatedAt)}
                        </div>
                      </div>
                      <StatusChip status={t.status} className="hidden min-[420px]:inline-flex" />
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="glass-panel p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink-950">Your sites</h2>
            <Link href="/sites" className="text-xs font-bold text-navy-700 hover:underline">
              Manage
            </Link>
          </div>
          <div className="mt-3 space-y-2">
            {sites.isPending &&
              [0, 1].map((i) => <Skeleton key={i} className="h-14 w-full rounded-2xl" />)}
            {sites.data?.slice(0, 4).map((s) => (
              <Link
                key={s.id}
                href="/sites"
                className="surface-well flex items-center gap-3 p-3 transition hover:ring-1 hover:ring-navy-100"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
                  <Building2 className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-ink-950">
                    {s.label}
                    {s.isDefault && <span className="ml-1.5 text-[10px] font-bold text-tealBrand-700">DEFAULT</span>}
                  </div>
                  <div className="truncate text-[11px] text-ink-500">
                    {s.city} · {s.pincode} · {s.deviceCount} device{s.deviceCount === 1 ? '' : 's'}
                  </div>
                </div>
                {s.openTicketCount > 0 && (
                  <span className="rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-900">
                    {s.openTicketCount} open
                  </span>
                )}
              </Link>
            ))}
            {sites.data && sites.data.length === 0 && (
              <p className="py-4 text-center text-xs text-ink-500">No sites added yet.</p>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {(Object.keys(PRODUCT_LINE_META) as Array<keyof typeof PRODUCT_LINE_META>).map((line) => (
              <div key={line} className="flex items-center gap-2 rounded-xl bg-canvas-muted p-2">
                <ProductIcon line={line} size="sm" />
                <span className="text-[11px] font-semibold leading-tight text-ink-700">{PRODUCT_LINE_META[line].label}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

function EngineerHero({ name }: { name?: string }) {
  return (
    <section className="hero-spotlight bento-enter relative overflow-hidden rounded-3xl p-6 text-white sm:p-7">
      <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-tealBrand-500/30 blur-3xl" />
      <div className="relative">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-tealBrand-100">
          <CheckCircle2 className="h-3 w-3" /> AnexSECURE Field Engineer Hub
        </div>
        <div className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
          {name ?? <Skeleton className="inline-block h-7 w-40 bg-white/20" />}
        </div>
        <div className="mt-1 text-xs text-white/75">
          Your assigned visits, GPS check-in, photos and completion codes live under My jobs.
        </div>
        <Link
          href="/jobs"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-navy-900 shadow-sm transition hover:bg-white/90"
        >
          Open my jobs <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}

function Roadmap({
  items,
  isCustomer,
}: {
  items: Array<{ phase: string; status: string; title: string }>;
  isCustomer: boolean;
}) {
  return (
    <section className="glass-panel bento-enter stagger-4 p-6 lg:col-span-5">
      <div className="flex items-center gap-2">
        <Wrench className="h-5 w-5 text-tealBrand-700" />
        <h2 className="text-base font-bold text-ink-950">{isCustomer ? 'Coming next' : 'Upcoming module rollout'}</h2>
      </div>
      <div className="relative mt-5 pl-6">
        <span aria-hidden="true" className="absolute bottom-3 left-[9px] top-3 w-px bg-line" />
        <div className="space-y-4">
          {items.map((m, idx) => (
            <div key={m.title} className="surface-well relative p-3.5 text-xs">
              <span
                aria-hidden="true"
                className={`absolute -left-[21px] top-4 h-3 w-3 rounded-full ring-4 ${
                  idx === 0 ? 'bg-tealBrand-500 ring-tealBrand-50' : 'bg-navy-900/60 ring-navy-50'
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-navy-900">{m.phase}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    idx === 0 ? 'bg-tealBrand-50 text-tealBrand-700' : 'bg-canvas-muted text-ink-500'
                  }`}
                >
                  {m.status}
                </span>
              </div>
              <div className="mt-1 text-ink-700">{m.title}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
