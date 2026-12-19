'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useApiHealthQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';

const NAV_ITEMS = [
  { href: '/', label: 'Command Center', icon: LayoutDashboard, perm: 'dashboard:admin_read' as const },
  { href: '/users', label: 'Users & Access', icon: Users, perm: 'admin_users:manage' as const },
  { href: '/audit', label: 'Audit Chain', icon: FileSearch, perm: 'audit:read' as const },
  { href: '/settings', label: 'Policy Settings', icon: Settings, perm: 'settings:read' as const },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, hasPermission } = useAuth();
  const { sidebarOpen, setSidebarOpen } = useAdminUiStore();
  const { data: apiHealthy, isPending: healthPending } = useApiHealthQuery();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="glass-panel flex items-center gap-3 px-6 py-4">
          <span className="h-3 w-3 animate-pulse rounded-full bg-navy-900" />
          <span className="text-sm font-medium text-ink-700">Verifying secure Admin session…</span>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(item.perm));

  const renderNav = (onSelect?: () => void) => (
    <nav className="flex flex-col gap-1.5 px-3" aria-label="Admin navigation">
      {visibleNav.map((item) => {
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
                : 'text-ink-700 hover:bg-navy-50 hover:text-navy-900'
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
      {/* Desktop Sidebar — Clean white with #0A0A6C brand highlights */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white/95 backdrop-blur-xl lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-ink-950">AnexTicket</div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-navy-900">
              AnexSECURE Admin
            </div>
          </div>
        </div>
        <div className="flex-1 py-5">{renderNav()}</div>
        <div className="border-t border-slate-200 p-4">
          <div className="rounded-xl border border-navy-900/10 bg-navy-50/60 p-3">
            <div className="text-xs font-bold text-ink-950">{user.fullName}</div>
            <div className="mt-0.5 text-[11px] text-ink-500">{user.email}</div>
            <div className="mt-2 flex flex-wrap gap-1">
              {user.roles.map((r) => (
                <span
                  key={r}
                  className="rounded-md bg-navy-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white"
                >
                  {r.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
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
            className="relative z-10 flex w-64 flex-col overflow-y-auto border-r border-slate-200 bg-white shadow-xl"
          >
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-bold text-navy-900">AnexTicket Admin</span>
              <button
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1 text-ink-500 hover:bg-slate-100 hover:text-ink-950"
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
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200/90 bg-white/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 bg-white p-2 text-ink-900 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden items-center gap-2 text-xs font-medium text-ink-700 sm:flex">
              <Activity className="h-3.5 w-3.5 text-tealBrand-500" />
              <span>AnexGATE · Admin-First Triage &amp; Partner Allocation</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                healthPending
                  ? 'border-slate-200 bg-slate-50 text-ink-500'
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
                router.replace('/login');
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
