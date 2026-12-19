'use client';

import React from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  MapPin,
  Router,
  Search,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { PincodeListSkeleton, Skeleton } from '@/components/skeleton';
import { usePincodeSearchQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

export default function PartnerDeskPage() {
  const { user, loading, roleHint } = useAuth();
  const { partnerPincodeQuery, setPartnerPincodeQuery } = useAdminUiStore();
  const debouncedPartnerQuery = useDebouncedValue(partnerPincodeQuery, 280);
  useRootBackGuard(Boolean(user || (loading && roleHint === 'PARTNER_USER')));
  const pincodesQuery = usePincodeSearchQuery(debouncedPartnerQuery, Boolean(user));

  const partner = user?.partnerSummary;
  const isApproved = partner?.approvalStatus === 'APPROVED';

  const stats = [
    {
      label: 'Approval Status',
      value: (partner?.approvalStatus ?? 'PENDING').replace(/_/g, ' '),
      icon: isApproved ? CheckCircle2 : Clock,
      bar: isApproved ? 'bg-signalGreen-600' : 'bg-coral-500',
      tint: isApproved ? 'bg-signalGreen-50 text-signalGreen-700' : 'bg-coral-50 text-coral-600',
    },
    {
      label: 'Partner Tier',
      value: partner ? `Tier ${partner.tier}` : 'Tier C',
      icon: ShieldCheck,
      bar: 'bg-navy-900',
      tint: 'bg-navy-50 text-navy-900',
    },
    {
      label: 'Active Capacity',
      value: partner ? `${partner.openTicketCount} / ${partner.maxOpenTickets}` : '0 / 0',
      icon: Wrench,
      bar: 'bg-tealBrand-500',
      tint: 'bg-tealBrand-50 text-tealBrand-700',
    },
    {
      label: 'Max Radius',
      value: partner ? `${partner.maxRadiusKm} km` : '10 km',
      icon: MapPin,
      bar: 'bg-royal-600',
      tint: 'bg-royal-50 text-royal-700',
    },
  ];

  const capabilities = [
    { label: 'CCTV & Surveillance', icon: Camera, color: 'text-navy-900 bg-navy-50', bar: 'bg-navy-900' },
    { label: 'Routers & Networking', icon: Router, color: 'text-tealBrand-700 bg-tealBrand-50', bar: 'bg-tealBrand-500' },
    { label: 'Firewalls & Security', icon: Flame, color: 'text-coral-600 bg-coral-50', bar: 'bg-coral-500' },
    { label: 'OT Shield & ICS', icon: Cpu, color: 'text-signalGreen-700 bg-signalGreen-50', bar: 'bg-signalGreen-600' },
  ];

  const roadmap = [
    {
      phase: 'Phase 2',
      title: '4-Step KYB Onboarding, Financial Review & Verified Engineer Profiles',
    },
    {
      phase: 'Phase 4',
      title: 'Receive AnexSECURE-Allocated Jobs & Assign Certified Field Engineers',
    },
    {
      phase: 'Phase 5',
      title: 'SLA Performance Scorecards, Capacity Tuning & Regional Coverage Gaps',
    },
  ];

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-6">
        <section className="glass-panel relative overflow-hidden p-6 sm:p-8">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-tealBrand-500/15 blur-3xl" />
          <div className="pointer-events-none absolute bottom-0 left-1/3 h-32 w-48 rounded-full bg-coral-500/10 blur-3xl" />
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
                {isApproved
                  ? 'Verified Authorized Service Partner'
                  : 'Pending KYB Verification (Phase 2 Queue)'}
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
                {user ? (
                  (partner?.legalName ?? user.fullName)
                ) : (
                  <Skeleton className="h-8 w-56 rounded-lg" />
                )}
              </h1>
              <p className="mt-1 text-sm text-ink-700">
                Unified AnexGATE Partner Operations Desk — manage coverage, engineer readiness, and
                jobs allocated directly by AnexSECURE Command Console.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas-well px-3.5 py-2 text-xs font-semibold text-ink-700">
              <Building2 className="h-4 w-4 text-navy-900" />
              Tenant Isolation: RLS Active
            </div>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.label} className="glass-card relative overflow-hidden p-5">
                <span className={`absolute left-0 top-0 h-1 w-full ${s.bar}`} />
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                    {s.label}
                  </span>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${s.tint}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-3 text-xl font-bold tracking-tight text-ink-950">
                  {user ? s.value : <Skeleton className="h-6 w-24 rounded-md" />}
                </div>
              </div>
            );
          })}
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {capabilities.map((prod) => {
            const Icon = prod.icon;
            return (
              <div
                key={prod.label}
                className="glass-card relative flex items-center gap-3 overflow-hidden p-4"
              >
                <span className={`absolute left-0 top-0 h-full w-1 ${prod.bar}`} />
                <div
                  className={`ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${prod.color}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="text-xs font-bold text-ink-950">{prod.label}</div>
              </div>
            );
          })}
        </section>

        <div id="coverage" className="grid gap-6 lg:grid-cols-12">
          <section className="glass-panel p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-navy-900" />
              <h2 className="text-base font-bold text-ink-950">PostGIS Coverage Pincode Lookup</h2>
            </div>
            <p className="mt-1 text-xs text-ink-500">
              Preview active Indian service pincodes backed by PostGIS spatial reference data.
            </p>
            <div className="relative mt-4">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-ink-500" />
              <input
                value={partnerPincodeQuery}
                onChange={(e) => setPartnerPincodeQuery(e.target.value)}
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
                    <span className="font-mono font-bold text-navy-900">{p.pincode}</span>{' '}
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
              <h2 className="text-base font-bold text-ink-950">Partner Module Rollout</h2>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              {roadmap.map((m) => (
                <div
                  key={m.title}
                  className="surface-well flex items-start gap-3 p-3.5"
                >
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
      </div>
    </AdminShell>
  );
}
