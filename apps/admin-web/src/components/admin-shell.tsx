'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Building2,
  FileSearch,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { Skeleton } from '@/components/skeleton';
import { useApiHealthQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';

const ADMIN_NAV_ITEMS = [
  { href: '/', label: 'Command Center', icon: LayoutDashboard, perm: 'dashboard:admin_read' as const },
  { href: '/partners', label: 'Partners', icon: Building2, perm: 'partner:read_all' as const },
  { href: '/users', label: 'Users & Access', icon: Users, perm: 'admin_users:manage' as const },
  { href: '/audit', label: 'Audit Chain', icon: FileSearch, perm: 'audit:read' as const },
  { href: '/settings', label: 'Policy Settings', icon: Settings, perm: 'settings:read' as const },
];

const PARTNER_NAV_ITEMS = [
  { href: '/partner', label: 'Partner Desk', icon: Building2 },
  { href: '/partner#coverage', label: 'Coverage Areas', icon: MapPin },
];

interface AdminShellProps {
  children: React.ReactNode;
  scope?: 'ADMIN' | 'PARTNER' | 'ANY';
}

export function AdminShell({ children, scope = 'ADMIN' }: AdminShellProps) {
  const { user, loading, roleHint, logout, hasPermission } = useAuth();
  const { sidebarOpen, setSidebarOpen } = useAdminUiStore();
  const { data: apiHealthy, isPending: healthPending } = useApiHealthQuery();
  const router = useRouter();
  const pathname = usePathname();

  const effectiveRole = user?.userType ?? roleHint;
  const isPartner = effectiveRole === 'PARTNER_USER';

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace('/');
      return;
    }
    if (scope === 'ADMIN' && user.userType !== 'ADMIN') {
      router.replace('/partner');
    } else if (scope === 'PARTNER' && user.userType !== 'PARTNER_USER' && user.userType !== 'ADMIN') {
      router.replace('/');
    }
  }, [loading, user, scope, router]);

  // Never show sidebar/header/dashboard chrome to unauthenticated or mismatched role users
  if ((!loading && !user) || (user && scope === 'ADMIN' && user.userType !== 'ADMIN')) {
    return null;
  }
  if (loading && scope === 'ADMIN' && roleHint === 'PARTNER_USER') {
    return null;
  }

  // Keep static sidebar links visible immediately; apply fine-grained permission filter once user resolves
  const visibleAdminNav = user
    ? ADMIN_NAV_ITEMS.filter((item) => hasPermission(item.perm))
    : ADMIN_NAV_ITEMS;

  const renderNav = (onSelect?: () => void) => (
    <nav
      className="flex flex-col gap-1.5 px-3"
      aria-label={isPartner ? 'Partner navigation' : 'Admin navigation'}
    >
      {isPartner
        ? PARTNER_NAV_ITEMS.map((item) => {
            const active = pathname === '/partner' && item.href === '/partner';
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onSelect}
                className={`group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-navy-900 to-royal-700 text-white shadow-royal'
                    : 'text-ink-700 hover:bg-canvas-card hover:text-navy-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-white' : 'text-ink-500 group-hover:text-navy-900'}`}
                />
                {item.label}
              </Link>
            );
          })
        : visibleAdminNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onSelect}
                className={`group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-navy-900 to-royal-700 text-white shadow-royal'
                    : 'text-ink-700 hover:bg-canvas-card hover:text-navy-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-white' : 'text-ink-500 group-hover:text-navy-900'}`}
                />
                {item.label}
              </Link>
            );
          })}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Static sidebar chrome — never skeletonized */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-[#E8EDF5]/90 backdrop-blur-lg lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-line px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
            {isPartner ? (
              <Building2 className="h-5 w-5 text-white" />
            ) : (
              <ShieldCheck className="h-5 w-5 text-white" />
            )}
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-ink-950">AnexTicket</div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-navy-900">
              {isPartner ? 'Partner Desk' : 'AnexSECURE Admin'}
            </div>
          </div>
        </div>
        <div className="flex-1 py-5">{renderNav()}</div>
        <div className="border-t border-line p-4">
          <div className="rounded-xl border border-line bg-canvas-card p-3 shadow-soft">
            {user ? (
              <>
                <div className="truncate text-xs font-bold text-ink-950">{user.fullName}</div>
                <div className="mt-0.5 truncate text-[11px] text-ink-500">
                  {user.email || user.phone}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {user.roles.map((r) => (
                    <span
                      key={r}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        isPartner ? 'bg-tealBrand-100 text-tealBrand-700' : 'bg-navy-900 text-white'
                      }`}
                    >
                      {r.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3 w-36" />
                <Skeleton className="h-4 w-20 rounded-md" />
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink-950/30 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <div
            data-lenis-prevent
            className="relative z-10 flex w-64 flex-col overflow-y-auto border-r border-line bg-[#E8EDF5] shadow-panel"
          >
            <div className="flex h-16 items-center justify-between border-b border-line px-5">
              <span className="font-bold text-navy-900">
                {isPartner ? 'Partner Desk' : 'AnexTicket Admin'}
              </span>
              <button
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1 text-ink-500 hover:bg-canvas-card hover:text-ink-950"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 py-5">{renderNav(() => setSidebarOpen(false))}</div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Static top header chrome — never skeletonized */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-[#F1F4F9]/88 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-line bg-canvas-card p-2 text-ink-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden items-center gap-2 text-xs font-medium text-ink-700 sm:flex">
              <Activity className="h-3.5 w-3.5 text-tealBrand-500" />
              <span>
                {isPartner
                  ? `Authorized Partner Operations · ${user?.partnerSummary?.legalName ?? 'AnexGATE Network'}`
                  : 'AnexGATE · Admin-First Triage & Partner Allocation'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                healthPending
                  ? 'border-line bg-canvas-well text-ink-500'
                  : apiHealthy
                    ? 'border-tealBrand-500/35 bg-tealBrand-50 text-tealBrand-700'
                    : 'border-coral-500/35 bg-coral-50 text-signalRed-600'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  healthPending
                    ? 'bg-slate-400'
                    : apiHealthy
                      ? 'animate-pulse bg-tealBrand-500'
                      : 'bg-signalRed-600'
                }`}
              />
              {healthPending ? 'Checking API' : apiHealthy ? 'API & DB Live' : 'API Degraded'}
            </div>
            <button
              onClick={async () => {
                await logout();
                window.location.replace('/');
              }}
              className="btn-ghost"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
