'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Camera,
  CheckCircle2,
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
  const router = useRouter();
  useRootBackGuard(Boolean(user || (loading && roleHint)));

  const pincodesQuery = usePincodeSearchQuery(debouncedPincodeQuery, Boolean(user));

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
        { phase: 'Phase 3', title: 'Register Sites, Devices (CCTV / Routers / Firewalls / OT Shield) & Raise Tickets' },
        { phase: 'Phase 4', title: 'Track AnexSECURE Certified Engineer Live, Approve Quotes & Confirm with OTP' },
        { phase: 'Phase 5', title: 'Service History, Ratings, Reopen & 30-Day Workmanship Warranty' },
      ]
    : [
        { phase: 'Phase 4', title: 'Assigned Visits for CCTV, Routers, Firewalls & OT Shield' },
        { phase: 'Phase 4', title: 'GPS Arrival Check, Before/After Photos, Quote Capture & Completion OTP' },
        { phase: 'Phase 5', title: 'Offline-Ready Visit Sync & Job History' },
      ];

  return (
    <div className="min-h-screen">
      {/* Static header chrome — never skeletonized */}
      <header className="sticky top-0 z-30 border-b border-line bg-[#F1F4F9]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink-950">AnexTicket</div>
              <div className="text-[11px] font-semibold text-navy-900">{workspaceLabel}</div>
            </div>
          </Link>

          <button
            onClick={async () => {
              await logout();
              window.location.replace('/');
            }}
            className="btn-outline px-3.5 py-2 text-xs"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <section className="glass-panel relative overflow-hidden p-7">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-coral-500/12 blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 left-1/3 h-32 w-48 rounded-full bg-tealBrand-500/12 blur-3xl" />
          <div className="relative inline-flex items-center gap-2 rounded-full border border-tealBrand-500/30 bg-tealBrand-50 px-3 py-1 text-xs font-bold text-tealBrand-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Authenticated Session Active
          </div>
          <h1 className="relative mt-3 text-2xl font-bold text-ink-950">
            Welcome,{' '}
            {user ? (
              user.fullName
            ) : (
              <Skeleton className="inline-block h-7 w-40 align-middle" />
            )}
          </h1>
          <div className="relative mt-1 text-xs font-medium text-ink-700">
            {!user ? (
              <Skeleton className="mt-1 h-4 w-64" />
            ) : isCustomer ? (
              'Unified AnexGATE Support — CCTV, Routers, Firewalls & OT Shield'
            ) : (
              `${user.phone || user.email} · AnexSECURE Certified Field Engineer`
            )}
          </div>
        </section>

        {/* Static product line tiles */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'CCTV & Surveillance', icon: Camera, color: 'text-navy-900 bg-navy-50', bar: 'bg-navy-900' },
            { label: 'Routers & Networking', icon: Router, color: 'text-tealBrand-700 bg-tealBrand-50', bar: 'bg-tealBrand-500' },
            { label: 'Firewalls & Security', icon: Flame, color: 'text-coral-600 bg-coral-50', bar: 'bg-coral-500' },
            { label: 'OT Shield & ICS', icon: Cpu, color: 'text-signalGreen-700 bg-signalGreen-50', bar: 'bg-signalGreen-600' },
          ].map((prod) => {
            const Icon = prod.icon;
            return (
              <div
                key={prod.label}
                className="glass-card relative flex items-center gap-3 overflow-hidden p-4"
              >
                <span className={`absolute left-0 top-0 h-full w-1 ${prod.bar}`} />
                <div className={`ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${prod.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="text-xs font-bold text-ink-950">{prod.label}</div>
              </div>
            );
          })}
        </section>

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="glass-panel p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-royal-700" />
              <h2 className="text-base font-bold text-ink-950">
                {isCustomer
                  ? 'Check AnexSECURE On-Site Coverage'
                  : 'Assigned Area Pincode Lookup'}
              </h2>
            </div>
            <p className="mt-1 text-xs text-ink-500">
              {isCustomer
                ? 'Search your city or pincode to confirm AnexSECURE field support availability.'
                : 'Powered by PostGIS geo.pincodes reference data.'}
            </p>
            <div className="relative mt-4">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-ink-500" />
              <input
                value={pincodeQuery}
                onChange={(e) => setPincodeQuery(e.target.value)}
                placeholder="Search pincode, area, or city (e.g. 560001, Bengaluru)…"
                className="input-light pl-10"
              />
            </div>
            <div className="mt-4 divide-y divide-line-soft">
              {pincodesQuery.data?.map((p) => (
                <div
                  key={`${p.pincode}-${p.officeName}`}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-royal-700">{p.pincode}</span>{' '}
                    <span className="font-semibold text-ink-950">{p.officeName}</span>
                    <div className="text-ink-500">
                      {p.district}, {p.state}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-ink-500">
                    {p.latitude.toFixed(4)}, {p.longitude.toFixed(4)}
                  </div>
                </div>
              ))}
              {pincodesQuery.isError && (
                <div className="py-3 text-xs font-medium text-signalRed-700">
                  Unable to load coverage pincodes: {pincodesQuery.error.message}
                </div>
              )}
              {(!user || pincodesQuery.isPending) && <PincodeListSkeleton rows={4} />}
              {user && !pincodesQuery.isPending && !pincodesQuery.isError && (pincodesQuery.data?.length ?? 0) === 0 && (
                <div className="py-4 text-center text-xs text-ink-500">
                  No matching pincodes found.
                </div>
              )}
            </div>
          </section>

          <section className="glass-panel p-6 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-tealBrand-700" />
              <h2 className="text-base font-bold text-ink-950">
                {isCustomer ? 'Upcoming Service Features' : 'Upcoming Module Rollout'}
              </h2>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              {roadmapItems.map((m) => (
                <div key={m.title} className="surface-well flex items-start gap-3 p-3.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-navy-900" />
                  <div>
                    <div className="font-mono font-bold text-navy-900">{m.phase}</div>
                    <div className="text-ink-700">{m.title}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
