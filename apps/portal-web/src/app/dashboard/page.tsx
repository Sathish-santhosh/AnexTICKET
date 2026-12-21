'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarCheck,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Settings,
  ShieldCheck,
  Ticket,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
}

/**
 * 100% white-labeled AnexGATE / AnexSECURE sidebar items for Customers.
 * Zero partner/vendor terminology anywhere in portal-web.
 */
const CUSTOMER_SIDEBAR_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, active: true },
  { id: 'tickets', label: 'My Tickets', icon: Ticket },
  { id: 'sites', label: 'Sites & Devices', icon: MapPin },
  { id: 'history', label: 'Service History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const ENGINEER_SIDEBAR_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, active: true },
  { id: 'visits', label: 'Assigned Visits', icon: CalendarCheck },
  { id: 'checkin', label: 'Route & Check-In', icon: MapPin },
  { id: 'completed', label: 'Completed Jobs', icon: Wrench },
  { id: 'profile', label: 'Profile', icon: User },
];

export default function PortalDashboardPage() {
  const { user, loading, roleHint, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const router = useRouter();
  useRootBackGuard(Boolean(user || (loading && roleHint !== null)));

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/');
    }
  }, [loading, user, router]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSidebarOpen(false);
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, []);

  // Never show dashboard chrome to unauthenticated users
  if (!loading && !user) {
    return null;
  }

  const effectiveRole = user?.userType ?? roleHint;
  const isEngineer = effectiveRole === 'ENGINEER';

  const workspaceLabel = isEngineer
    ? 'AnexSECURE Field Engineer Hub'
    : 'AnexSECURE Support Portal';
  const roleBadge = isEngineer ? 'Field Engineer' : 'Customer';
  const navItems = isEngineer ? ENGINEER_SIDEBAR_ITEMS : CUSTOMER_SIDEBAR_ITEMS;

  const renderSidebarNav = () => (
    <nav className="flex flex-col gap-1 px-3" aria-label="Portal navigation">
      <div className="mb-1.5 px-3 text-xs font-semibold text-ink-500">
        {isEngineer ? 'Field Desk' : 'Support Menu'}
      </div>
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            disabled
            aria-disabled="true"
            aria-current={item.active ? 'page' : undefined}
            className={`relative flex min-h-[44px] w-full cursor-not-allowed items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold ${
              item.active
                ? 'bg-navy-50 text-navy-900 before:absolute before:bottom-2 before:left-[-12px] before:top-2 before:w-[3px] before:rounded-r before:bg-brandRed'
                : 'text-ink-500 opacity-60'
            }`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            <span className="flex-1 truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const renderUserCard = () => (
    <div className="flex min-w-0 items-center gap-2.5 border-t border-line pt-3">
      {user ? (
        <>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-50 text-sm font-extrabold text-navy-900 ring-1 ring-navy-100">
            {user.fullName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-bold text-ink-950">{user.fullName}</div>
            <div className="truncate text-[11px] text-ink-500">{roleBadge}</div>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2.5" aria-busy="true" aria-label="Loading profile">
          <Skeleton className="h-9 w-9 rounded-full" />
          <span className="space-y-1.5">
            <Skeleton className="h-3 w-24 rounded" />
            <Skeleton className="h-2.5 w-16 rounded" />
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-canvas">
      {/* Desktop Locked Sidebar */}
      <aside className="z-30 hidden h-full w-64 shrink-0 flex-col border-r border-line bg-canvas-card lg:flex">
        <div className="flex h-[70px] shrink-0 items-center gap-3 border-b border-line-soft px-5">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white shadow-royal">
            <ShieldCheck className="h-5 w-5" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink-950">
              AnexTicket
            </div>
            <div className="truncate text-[11px] font-semibold text-ink-500">{roleBadge}</div>
          </div>
        </div>

        <div data-lenis-prevent className="custom-scrollbar flex-1 overflow-y-auto py-4">
          {renderSidebarNav()}
        </div>

        <div className="shrink-0 p-3">{renderUserCard()}</div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-ink-950/40 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <div
            data-lenis-prevent
            className="relative z-10 flex h-full w-[min(18rem,86vw)] flex-col border-r border-line bg-canvas-card shadow-panel"
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white shadow-royal">
                  <ShieldCheck className="h-[18px] w-[18px]" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-ink-950">AnexTicket</div>
                  <div className="truncate text-[11px] font-semibold text-ink-500">{roleBadge}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="chrome-btn h-10 w-10 shrink-0 px-0"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto py-4">{renderSidebarNav()}</div>
            <div className="shrink-0 p-3">{renderUserCard()}</div>
          </div>
        </div>
      )}

      {/* Right Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="glass-header relative z-20 flex h-16 shrink-0 items-center justify-between gap-3 px-3 sm:h-[70px] sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="chrome-btn h-11 w-11 shrink-0 px-0 lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 shadow-royal lg:hidden">
                <ShieldCheck className="h-5 w-5 text-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-extrabold text-ink-950">Dashboard</div>
                <div className="hidden truncate text-[11px] font-semibold text-ink-500 sm:block">
                  {workspaceLabel}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              await logout();
              window.location.replace('/');
            }}
            className="chrome-btn h-11 min-w-[44px] px-3.5 text-sm font-bold"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </header>

        <main data-lenis-prevent className="custom-scrollbar flex-1 overflow-y-auto overflow-x-hidden">
          <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-7">
            <section className="glass-panel p-6 sm:p-8">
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
                      Welcome to the AnexTicket Dashboard. This is a sample landing page shown
                      after sign-in — the header and sidebar remain visible, sidebar items are
                      disabled, and Sign Out in the header works normally.
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 rounded-xl border border-line bg-canvas-well px-3.5 py-2 text-xs font-semibold text-ink-700">
                  {isEngineer ? (
                    <Wrench className="h-4 w-4 text-tealBrand-700" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-navy-900" />
                  )}
                  <span>{roleBadge}</span>
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-line bg-canvas-card p-5 shadow-glass">
                <div className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                  Signed-in Account
                </div>
                <div className="mt-2 text-lg font-bold text-ink-950">
                  {user ? user.fullName : <Skeleton className="h-6 w-40 rounded-md" />}
                </div>
                <div className="mt-1 text-sm text-ink-500">
                  {user ? (
                    user.phone || user.email || '—'
                  ) : (
                    <Skeleton className="mt-1 h-4 w-48 rounded" />
                  )}
                </div>
                <div className="mt-3 inline-flex items-center rounded-full bg-navy-50 px-3 py-1 text-xs font-bold text-navy-900">
                  {user ? roleBadge : <Skeleton className="h-3.5 w-20 rounded" />}
                </div>
              </div>

              <div className="rounded-2xl border border-line bg-canvas-card p-5 shadow-glass">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
                  <Lock className="h-3.5 w-3.5" /> Navigation Status
                </div>
                <div className="mt-2 text-lg font-bold text-ink-950">
                  Dashboard Preview Active
                </div>
                <p className="mt-1 text-sm text-ink-500">
                  Sidebar items are locked on this sample Dashboard page. Use{' '}
                  <strong className="text-ink-950">Sign Out</strong> in the top-right header to
                  return to the login page.
                </p>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
