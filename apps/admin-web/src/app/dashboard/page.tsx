'use client';

import React from 'react';
import { Building2, LayoutDashboard, Lock, ShieldCheck } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

export default function SampleDashboardPage() {
  const { user, loading, roleHint } = useAuth();
  useRootBackGuard(Boolean(user || (loading && roleHint !== null)));

  const effectiveRole = user?.userType ?? roleHint;
  const isPartner = effectiveRole === 'PARTNER_USER';

  const roleBadge = isPartner ? 'Authorized Service Partner' : 'AnexSECURE Admin';
  const roleLabel = user
    ? user.roles[0]?.replace(/_/g, ' ') ?? roleBadge
    : roleBadge;

  return (
    <AdminShell scope="ANY">
      <div className="space-y-5">
        <section className="at-card p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-navy-50 text-navy-900">
                <LayoutDashboard className="h-6 w-6" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-tealBrand-50 px-2.5 py-0.5 text-[11px] font-bold text-tealBrand-700">
                  Sample Dashboard
                </div>
                <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink-950">
                  Dashboard
                </h1>
                <p className="mt-1.5 max-w-2xl text-sm text-ink-500">
                  Welcome to the AnexTicket Dashboard. This is a sample landing page shown after
                  sign-in — the header and sidebar remain visible, sidebar items are disabled, and
                  Sign out in the header works normally.
                </p>
              </div>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl border border-line bg-canvas-well px-3.5 py-2 text-xs font-semibold text-ink-700">
              {isPartner ? (
                <Building2 className="h-4 w-4 text-tealBrand-700" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-navy-900" />
              )}
              <span>{roleBadge}</span>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="at-card p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-ink-400">
              Signed-in Account
            </div>
            <div className="mt-2 text-lg font-bold text-ink-950">
              {user ? user.fullName : <Skeleton className="h-6 w-40 rounded-md" />}
            </div>
            <div className="mt-1 text-sm text-ink-500">
              {user ? (
                user.email || user.phone || '—'
              ) : (
                <Skeleton className="mt-1 h-4 w-48 rounded" />
              )}
            </div>
            <div className="mt-3 inline-flex items-center rounded-full bg-navy-50 px-3 py-1 text-xs font-bold capitalize text-navy-900">
              {user ? roleLabel.toLowerCase() : <Skeleton className="h-3.5 w-24 rounded" />}
            </div>
          </div>

          <div className="at-card p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-400">
              <Lock className="h-3.5 w-3.5" /> Navigation Status
            </div>
            <div className="mt-2 text-lg font-bold text-ink-950">
              Dashboard Preview Active
            </div>
            <p className="mt-1 text-sm text-ink-500">
              Sidebar links are locked on this sample Dashboard page. Use{' '}
              <strong className="text-ink-950">Sign out</strong> in the top-right header to return
              to the login page.
            </p>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
