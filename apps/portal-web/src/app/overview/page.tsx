'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useIsFetching } from '@tanstack/react-query';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Flame,
  LogOut,
  MapPin,
  Router,
  Search,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { PincodeListSkeleton, Skeleton } from '@/components/skeleton';
import { usePincodeSearchQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { usePortalUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

export default function PortalDashboardPage() {
  const { user, loading, roleHint, logout } = useAuth();
  const { pincodeQuery, setPincodeQuery } = usePortalUiStore();
  const debouncedPincodeQuery = useDebouncedValue(pincodeQuery, 280);
  const [pinPage, setPinPage] = useState(1);
  const [pinPageSize, setPinPageSize] = useState(5);
  const router = useRouter();
  const isFetching = useIsFetching();
  useRootBackGuard(Boolean(user || (loading && roleHint)));

  const pincodesQuery = usePincodeSearchQuery(debouncedPincodeQuery, Boolean(user));

  useEffect(() => {
    setPinPage(1);
  }, [debouncedPincodeQuery]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/');
    }
  }, [loading, user, router]);

  // Never show dashboard chrome to unauthenticated users
  if (!loading && !user) {
    return null;
  }

  const effectiveRole = user?.userType ?? roleHint;
  const isCustomer = effectiveRole !== 'ENGINEER';

  const workspaceLabel = isCustomer
    ? 'AnexSECURE Support Portal'
    : 'AnexSECURE Field Engineer Hub';

  const roadmapItems = isCustomer
    ? [
        {
          phase: 'Phase 3',
          status: 'Next',
          title: 'Register Sites, Devices (CCTV / Routers / Firewalls / OT Shield) & Raise Tickets',
        },
        {
          phase: 'Phase 4',
          status: 'Planned',
          title: 'Track AnexSECURE Certified Engineer Live, Approve Quotes & Confirm with OTP',
        },
        {
          phase: 'Phase 5',
          status: 'Planned',
          title: 'Service History, Ratings, Reopen & 30-Day Workmanship Warranty',
        },
      ]
    : [
        {
          phase: 'Phase 4',
          status: 'Next',
          title: 'Assigned Visits for CCTV, Routers, Firewalls & OT Shield',
        },
        {
          phase: 'Phase 4',
          status: 'Planned',
          title: 'GPS Arrival Check, Before/After Photos, Quote Capture & Completion OTP',
        },
        {
          phase: 'Phase 5',
          status: 'Planned',
          title: 'Offline-Ready Visit Sync & Job History',
        },
      ];

  const products = [
    {
      label: 'CCTV & Surveillance',
      desc: 'NVR, IP cameras & health checks',
      icon: Camera,
      color: 'text-navy-900 bg-navy-50',
      bar: 'from-navy-900 to-royal-600',
    },
    {
      label: 'Routers & Networking',
      desc: 'Enterprise links & switch uptime',
      icon: Router,
      color: 'text-tealBrand-700 bg-tealBrand-50',
      bar: 'from-tealBrand-700 to-tealBrand-500',
    },
    {
      label: 'Firewalls & Security',
      desc: 'Perimeter rules & threat shield',
      icon: Flame,
      color: 'text-coral-600 bg-coral-50',
      bar: 'from-coral-600 to-coral-500',
    },
    {
      label: 'OT Shield & ICS',
      desc: 'Industrial telemetry & defense',
      icon: Cpu,
      color: 'text-signalGreen-700 bg-signalGreen-50',
      bar: 'from-signalGreen-600 to-tealBrand-500',
    },
  ];

  const pinRows = pincodesQuery.data ?? [];
  const pinTotalPages = Math.max(1, Math.ceil(pinRows.length / pinPageSize));
  const safePinPage = Math.min(pinPage, pinTotalPages);
  const pagedPins = pinRows.slice((safePinPage - 1) * pinPageSize, safePinPage * pinPageSize);

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Locked frosted glass top bar with slim API fetch bar */}
      <header className="glass-header relative z-30 shrink-0">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 rounded-xl">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-ink-950">AnexTicket</div>
              <div className="truncate text-[10px] font-bold uppercase tracking-wider text-ink-500">
                {workspaceLabel}
              </div>
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-tealBrand-100 bg-tealBrand-50 px-3 py-1 text-[11px] font-semibold text-tealBrand-700 sm:inline-flex">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-tealBrand" />
              All-India Service Live
            </span>
            <button
              type="button"
              onClick={async () => {
                await logout();
                window.location.replace('/');
              }}
              className="chrome-btn"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" /> <span className="hidden min-[380px]:inline">Sign Out</span>
            </button>
          </div>
        </div>
        {(isFetching > 0 || loading) && (
          <div aria-hidden="true" className="top-fetch-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px]" />
        )}
      </header>

      <main data-lenis-prevent className="custom-scrollbar flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:py-8">
        {/* Compact glossy spotlight banner */}
        <section className="hero-spotlight bento-enter relative overflow-hidden rounded-3xl p-6 text-white sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-tealBrand-500/30 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-tealBrand-100">
                <CheckCircle2 className="h-3 w-3" /> {workspaceLabel}
              </div>
              <div className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
                {user ? user.fullName : <Skeleton className="inline-block h-7 w-40 bg-white/20" />}
              </div>
              <div className="mt-1 text-xs text-white/75">
                {isCustomer
                  ? 'Single-window AnexSECURE support for CCTV, Routers, Firewalls & OT Shield across 19,000+ Indian pincodes.'
                  : `${user?.phone || user?.email || ''} · AnexSECURE Certified Field Engineer`}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">
                24×7 Critical SLA
              </span>
              <span className="rounded-full bg-white px-3 py-1.5 text-navy-900 shadow-soft">
                19,000+ Pincodes Live
              </span>
            </div>
          </div>
        </section>

        {/* Product Line Bento Tiles */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((prod, idx) => {
            const Icon = prod.icon;
            return (
              <div
                key={prod.label}
                className={`glass-card bento-enter stagger-${idx + 1} relative overflow-hidden p-4`}
              >
                <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${prod.bar}`} />
                <div className="flex items-start gap-3 pt-1">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${prod.color}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink-950">{prod.label}</div>
                    <div className="mt-0.5 text-[11px] text-ink-500">{prod.desc}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* Coverage Search + MediCore Vertical Roadmap Stepper */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="glass-panel bento-enter stagger-3 p-6 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-royal-700" />
                <h2 className="text-base font-bold text-ink-950">
                  {isCustomer
                    ? 'Check AnexSECURE On-Site Coverage'
                    : 'Assigned Area Pincode Lookup'}
                </h2>
              </div>
              {pincodesQuery.data && pincodesQuery.data.length > 0 && (
                <span className="rounded-full bg-navy-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-navy-900">
                  {pincodesQuery.data.length} found
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-ink-500">
              {isCustomer
                ? 'Type any 6-digit Indian pincode or city to confirm AnexSECURE field support availability.'
                : 'Search any Indian pincode, locality, or city with live postal verification.'}
            </p>
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                value={pincodeQuery}
                onChange={(e) => setPincodeQuery(e.target.value)}
                placeholder="Search pincode, area, or city (e.g. 560001, Bengaluru, Jaipur)…"
                className="search-pill"
              />
            </div>
            <div className="mt-4 overflow-hidden rounded-2xl border border-line-soft/80 bg-white/50">
              <div className="divide-y divide-line-soft">
                {pagedPins.map((p) => (
                  <div
                    key={`${p.pincode}-${p.officeName}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition hover:bg-white/80"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-royal-700">{p.pincode}</span>{' '}
                      <span className="font-semibold text-ink-950">{p.officeName}</span>
                      <div className="text-ink-500">
                        {p.district}, {p.state}
                      </div>
                    </div>
                    <div className="shrink-0 rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[10px] text-ink-500 ring-1 ring-line-soft">
                      {p.latitude != null && p.longitude != null
                        ? `${p.latitude.toFixed(3)}, ${p.longitude.toFixed(3)}`
                        : 'India Post'}
                    </div>
                  </div>
                ))}
                {pincodesQuery.isError && (
                  <div className="p-3 text-xs font-medium text-signalRed-700">
                    Unable to load coverage pincodes: {pincodesQuery.error.message}
                  </div>
                )}
                {(!user || pincodesQuery.isPending) && (
                  <div className="p-3">
                    <PincodeListSkeleton rows={4} />
                  </div>
                )}
                {user &&
                  !pincodesQuery.isPending &&
                  !pincodesQuery.isError &&
                  pinRows.length === 0 && (
                    <div className="py-6 text-center text-xs text-ink-500">
                      No matching pincodes found.
                    </div>
                  )}
              </div>
              {pinRows.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft bg-white/60 px-3.5 py-2 text-[11px] text-ink-500">
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums">
                      Page <strong className="text-ink-950">{safePinPage}</strong> / {pinTotalPages} ({pinRows.length})
                    </span>
                    <select
                      value={pinPageSize}
                      onChange={(e) => {
                        setPinPageSize(Number(e.target.value));
                        setPinPage(1);
                      }}
                      aria-label="Rows per page"
                      className="rounded-md border border-line bg-white px-1.5 py-0.5 text-[11px] font-semibold text-ink-900"
                    >
                      {[5, 10, 20].map((s) => (
                        <option key={s} value={s}>
                          {s}/page
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safePinPage <= 1}
                      onClick={() => setPinPage((p) => Math.max(1, p - 1))}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white text-ink-700 disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safePinPage >= pinTotalPages}
                      onClick={() => setPinPage((p) => Math.min(pinTotalPages, p + 1))}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white text-ink-700 disabled:opacity-40"
                      aria-label="Next page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* MediCore-style Vertical Roadmap Stepper */}
          <section className="glass-panel bento-enter stagger-4 p-6 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-tealBrand-700" />
              <h2 className="text-base font-bold text-ink-950">
                {isCustomer ? 'Upcoming Service Features' : 'Upcoming Module Rollout'}
              </h2>
            </div>
            <div className="relative mt-5 pl-6">
              <span
                aria-hidden="true"
                className="absolute bottom-3 left-[9px] top-3 w-px bg-line"
              />
              <div className="space-y-4">
                {roadmapItems.map((m, idx) => (
                  <div key={m.title} className="surface-well relative p-3.5 text-xs">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[21px] top-4 h-3 w-3 rounded-full ring-4 ${
                        idx === 0
                          ? 'bg-tealBrand-500 ring-tealBrand-50'
                          : 'bg-navy-900/60 ring-navy-50'
                      }`}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-navy-900">{m.phase}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          idx === 0
                            ? 'bg-tealBrand-50 text-tealBrand-700'
                            : 'bg-canvas-muted text-ink-500'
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
        </div>
      </div>
      </main>
    </div>
  );
}
