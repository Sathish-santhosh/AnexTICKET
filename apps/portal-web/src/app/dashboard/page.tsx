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
import { usePincodeSearchQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { usePortalUiStore } from '@/lib/ui-store';

export default function PortalDashboardPage() {
  const { user, loading, logout } = useAuth();
  const { pincodeQuery, setPincodeQuery } = usePortalUiStore();
  const router = useRouter();

  const pincodesQuery = usePincodeSearchQuery(pincodeQuery, Boolean(user));

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-600">
        Loading workspace…
      </div>
    );
  }

  const isCustomer = user.userType === 'CUSTOMER';
  const isPartner = user.userType === 'PARTNER_USER';

  // Strict white-label separation: Customers NEVER see partner/vendor wording!
  const workspaceLabel = isCustomer
    ? 'AnexSECURE Support Portal'
    : isPartner
      ? 'Authorized Partner Desk'
      : 'AnexSECURE Field Engineer Hub';

  const roadmapItems = isCustomer
    ? [
        { phase: 'Phase 3', title: 'Register Sites, Devices (CCTV / Routers / Firewalls / OT Shield) & Raise Tickets' },
        { phase: 'Phase 4', title: 'Track AnexSECURE Certified Engineer Live, Approve Quotes & Confirm with OTP' },
        { phase: 'Phase 5', title: 'Service History, Ratings, Reopen & 30-Day Workmanship Warranty' },
      ]
    : isPartner
      ? [
          { phase: 'Phase 2', title: '4-Step KYB Onboarding, Multi-Product Capabilities & Engineer ID Verification' },
          { phase: 'Phase 4', title: 'Receive Admin-Allocated Tickets from AnexSECURE & Assign Certified Engineers' },
          { phase: 'Phase 5', title: 'Performance Scorecards, SLA Metrics & Coverage Management' },
        ]
      : [
          { phase: 'Phase 4', title: 'Assigned Visits for CCTV, Routers, Firewalls & OT Shield' },
          { phase: 'Phase 4', title: 'GPS Arrival Check, Before/After Photos, Quote Capture & Completion OTP' },
          { phase: 'Phase 5', title: 'Offline-Ready Visit Sync & Job History' },
        ];

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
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
              router.replace('/');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-900 hover:bg-navy-50"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <section className="relative overflow-hidden rounded-3xl border border-navy-900/10 bg-gradient-to-r from-white via-navy-50/70 to-tealBrand-50/70 p-7 shadow-glass">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-coral-500/15 blur-3xl" />
          <div className="relative inline-flex items-center gap-2 rounded-full border border-tealBrand-500/30 bg-white px-3 py-1 text-xs font-bold text-tealBrand-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Authenticated Session Active
          </div>
          <h1 className="relative mt-3 text-2xl font-bold text-ink-950">Welcome, {user.fullName}</h1>
          <p className="relative mt-1 text-xs font-medium text-ink-700">
            {isCustomer
              ? 'Unified AnexGATE Support — CCTV, Routers, Firewalls & OT Shield'
              : `${user.email || user.phone} · Roles: ${user.roles.join(', ')}`}
          </p>
        </section>

        {/* Product Line Tiles */}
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
                className="relative flex items-center gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-soft"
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
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft lg:col-span-7">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-royal-700" />
              <h2 className="text-base font-bold text-ink-950">
                {isCustomer
                  ? 'Check AnexSECURE On-Site Coverage'
                  : 'Live PostGIS Pincode Lookup'}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isCustomer
                ? 'Search your city or pincode to confirm AnexSECURE field support availability.'
                : 'Powered by TanStack Query v5 + PostGIS geo.pincodes reference data.'}
            </p>
            <div className="relative mt-4">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                value={pincodeQuery}
                onChange={(e) => setPincodeQuery(e.target.value)}
                placeholder="Search pincode, area, or city (e.g. 600040, Chennai)…"
                className="input-light pl-10"
              />
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {pincodesQuery.data?.map((p) => (
                <div
                  key={`${p.pincode}-${p.officeName}`}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-royal-700">{p.pincode}</span>{' '}
                    <span className="font-semibold text-ink-950">{p.officeName}</span>
                    <div className="text-slate-500">
                      {p.district}, {p.state}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {p.latitude.toFixed(4)}, {p.longitude.toFixed(4)}
                  </div>
                </div>
              ))}
              {pincodesQuery.isPending && (
                <div className="py-4 text-center text-xs text-slate-500">Searching pincodes…</div>
              )}
              {!pincodesQuery.isPending && (pincodesQuery.data?.length ?? 0) === 0 && (
                <div className="py-4 text-center text-xs text-slate-500">
                  No matching pincodes found.
                </div>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft lg:col-span-5">
            <div className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-royal-700" />
              <h2 className="text-base font-bold text-ink-950">
                {isCustomer ? 'Upcoming Service Features' : 'Upcoming Module Rollout'}
              </h2>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              {roadmapItems.map((m) => (
                <div key={m.title} className="flex items-start gap-3 rounded-xl bg-royal-50/70 p-3">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-royal-700" />
                  <div>
                    <div className="font-mono font-bold text-royal-700">{m.phase}</div>
                    <div className="text-slate-700">{m.title}</div>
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
