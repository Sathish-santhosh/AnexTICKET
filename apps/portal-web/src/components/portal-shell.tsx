'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useIsFetching } from '@tanstack/react-query';
import { BellRing, Building2, ClipboardList, LayoutDashboard, LogOut, RefreshCw, Settings, ShieldCheck, UserRound, WifiOff, Wrench, X } from 'lucide-react';
import { ENGINEER_STATUS_LABELS, type CustomerTicketRealtimeEvent, type EngineerJobRealtimeEvent } from '@anexticket/shared';
import { useLiveJobs } from '@/lib/engineer-api';
import { useOutboxSync } from '@/lib/offline-sync';
import { useAuth } from '@/lib/auth-context';
import { useLiveTickets } from '@/lib/use-live-tickets';
import { statusShortLabel } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';

const CUSTOMER_NAV = [
  { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
  { href: '/requests', label: 'Requests', icon: ClipboardList },
  { href: '/sites', label: 'Sites & devices', short: 'Sites', icon: Building2 },
  { href: '/profile', label: 'Profile', icon: UserRound },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

const ENGINEER_NAV = [
  { href: '/dashboard', label: 'Home', icon: LayoutDashboard },
  { href: '/jobs', label: 'My jobs', short: 'Jobs', icon: Wrench },
  { href: '/profile', label: 'My profile', short: 'Profile', icon: UserRound },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

interface ToastItem {
  ticketNo: string;
  title: string;
  body: string;
  href: string;
}

function isActive(pathname: string, href: string): boolean {
  return href === '/dashboard' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Signed-in portal chrome: white header, section nav (bottom tabs on phones),
 * live-update status and a toast when one of the customer's requests changes.
 */
export function PortalShell({
  children,
  customerOnly = true,
  engineerOnly = false,
}: {
  children: React.ReactNode;
  /** Pages for customers only (requests, sites, profile). Engineers are sent to the dashboard. */
  customerOnly?: boolean;
  /** Pages for field engineers only (jobs). Customers are sent to the dashboard. */
  engineerOnly?: boolean;
}) {
  const { user, loading, roleHint, sessionOffline, retrySession, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isFetching = useIsFetching();
  const [toast, setToast] = useState<ToastItem | null>(null);

  const effectiveRole = user?.userType ?? roleHint;
  const isCustomer = effectiveRole !== 'ENGINEER';
  const navItems = isCustomer ? CUSTOMER_NAV : ENGINEER_NAV;
  const wrongAudience = Boolean(
    user && ((customerOnly && user.userType !== 'CUSTOMER') || (engineerOnly && user.userType !== 'ENGINEER')),
  );
  const workspaceLabel = isCustomer ? 'AnexSECURE Support Portal' : 'AnexSECURE Field Engineer Hub';

  useEffect(() => {
    if (loading) return;
    if (!user) {
      if (sessionOffline && roleHint !== null) return;
      // keep the deep link (e.g. an SMS link to /jobs/abc) so login can return there
      const target = `${window.location.pathname}${window.location.search}`;
      router.replace(target && target !== '/' ? `/?next=${encodeURIComponent(target)}` : '/');
    }
    // Temporary-password sign-in: the API refuses everything until a new password is set
    else if (user.mustChangePassword) router.replace('/set-password');
    else if (wrongAudience) router.replace('/dashboard');
  }, [loading, user, sessionOffline, roleHint, wrongAudience, router]);

  const onCustomerUpdate = useCallback(
    (e: CustomerTicketRealtimeEvent) =>
      setToast({ ticketNo: e.ticketNo, title: statusShortLabel(e.status), body: e.statusLabel, href: `/requests/${e.ticketId}` }),
    [],
  );
  const onJobUpdate = useCallback(
    (e: EngineerJobRealtimeEvent) =>
      setToast(
        e.eventType === 'JOB_REMOVED'
          ? { ticketNo: e.ticketNo, title: 'Job moved', body: 'Your service desk gave this job to another engineer', href: '/jobs' }
          : {
              ticketNo: e.ticketNo,
              title: ENGINEER_STATUS_LABELS[e.status],
              body: e.eventType === 'ENGINEER_ASSIGNED' ? 'New job assigned to you' : 'Job updated',
              href: `/jobs/${e.ticketId}`,
            },
      ),
    [],
  );
  const customerLive = useLiveTickets(Boolean(user && user.userType === 'CUSTOMER'), onCustomerUpdate);
  const engineerLive = useLiveJobs(Boolean(user && user.userType === 'ENGINEER'), onJobUpdate);
  // Phase 4f: replay the engineer's offline outbox on reconnect / every 20 s while it has work
  useOutboxSync(Boolean(user && user.userType === 'ENGINEER'));
  const liveStatus = isCustomer ? customerLive : engineerLive;

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!user) {
    if (sessionOffline && roleHint !== null) {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-canvas p-6">
          <div className="at-card w-full max-w-md space-y-4 p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-signalRed-50 text-brandRed">
              <WifiOff className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink-950">Connection to AnexTicket API paused</h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">
                Your session is still safe. We&apos;ll automatically reconnect and reopen this page once the API is back online.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={() => void retrySession()} className="btn-royal px-4 py-2 text-xs">
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Retry Connection
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  window.location.replace('/');
                }}
                className="btn-ghost px-4 py-2 text-xs"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (loading) {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-canvas">
          <div className="flex flex-col items-center gap-3 text-xs font-semibold text-ink-500">
            <RefreshCw className="h-5 w-5 animate-spin text-navy-900" />
            Verifying session…
          </div>
        </div>
      );
    }
    return null;
  }
  if (user.mustChangePassword || wrongAudience) return null;

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="glass-header relative z-30 shrink-0">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 rounded-xl" aria-label="AnexTicket home">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-ink-950">AnexTicket</div>
              <div className="hidden truncate text-[10px] font-bold uppercase tracking-wider text-ink-500 min-[400px]:block">
                {workspaceLabel}
              </div>
            </div>
          </Link>

          {(isCustomer || user) && (
            <nav aria-label="Portal sections" className="hidden items-center gap-1 md:flex">
              {navItems.map((item) => {
                const active = isActive(pathname, item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
                      active ? 'bg-navy-50 text-navy-900' : 'text-ink-500 hover:bg-canvas-muted hover:text-ink-950'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-2">
            {user && (
              <span
                role="status"
                title={liveStatus === 'live' ? (isCustomer ? 'Your requests update live' : 'Your jobs update live') : 'Reconnecting live updates…'}
                className={`hidden items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ring-1 sm:inline-flex ${
                  liveStatus === 'live'
                    ? 'bg-tealBrand-50 text-tealBrand-700 ring-tealBrand-100'
                    : 'bg-canvas-muted text-ink-500 ring-line'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${liveStatus === 'live' ? 'animate-pulse bg-tealBrand' : 'bg-ink-400'}`}
                />
                {liveStatus === 'live' ? 'Live' : 'Connecting…'}
              </span>
            )}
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
        {sessionOffline && (
          <div className="border-b border-brandRed/30 bg-signalRed-50 px-4 py-2 text-center text-xs font-semibold text-signalRed-700">
            API temporarily unreachable — your session stays active. Reconnecting…{' '}
            <button type="button" onClick={() => void retrySession()} className="underline">
              Retry now
            </button>
          </div>
        )}
        <div className={`mx-auto max-w-6xl p-4 sm:p-6 lg:py-8 ${isCustomer || user ? 'pb-24 md:pb-8' : ''}`}>{user ? (
            children
          ) : (
            // Pages fire their queries on mount: wait for the session so they do not all go out
            // without a token, hit 401 and queue behind the refresh.
            <div className="space-y-4" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-8 w-56" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          )}</div>
      </main>

      {/* Phone / small tablet: bottom tab bar */}
      {(isCustomer || user) && (
        <nav
          aria-label="Portal sections"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        >
          <div className={`mx-auto grid max-w-md ${navItems.length === 4 ? 'grid-cols-4' : 'grid-cols-2'}`}>
            {navItems.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-h-[58px] flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                    active ? 'text-navy-900' : 'text-ink-500'
                  }`}
                >
                  {active && <span className="absolute inset-x-6 top-0 h-[3px] rounded-b-full bg-brandRed" aria-hidden="true" />}
                  <Icon className="h-5 w-5" />
                  {'short' in item ? item.short : item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {/* Live update toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-line bg-canvas-card p-3.5 shadow-panel animate-fade-up md:bottom-6 md:right-6 md:left-auto md:mx-0"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
            <BellRing className="h-4 w-4" />
          </span>
          <Link href={toast.href} onClick={() => setToast(null)} className="min-w-0 flex-1">
            <div className="text-xs font-bold text-ink-950">
              {toast.ticketNo} · {toast.title}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-500">{toast.body}</div>
          </Link>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded-lg p-1 text-ink-400 hover:bg-canvas-muted hover:text-ink-950"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
