'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useIsFetching } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Building2,
  ChevronRight,
  FileSearch,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { useAdminPartnersQuery, useApiHealthQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';

const ADMIN_NAV_ITEMS = [
  { href: '/', label: 'Command Center', shortLabel: 'Home', icon: LayoutDashboard, perm: 'dashboard:admin_read' as const },
  { href: '/partners', label: 'Partners', shortLabel: 'Partners', icon: Building2, perm: 'partner:read_all' as const },
  { href: '/engineers', label: 'Engineers', shortLabel: 'Engineers', icon: Wrench, perm: 'engineer:verify' as const },
  { href: '/users', label: 'Users & Access', shortLabel: 'Users', icon: Users, perm: 'admin_users:manage' as const },
  { href: '/audit', label: 'Audit Chain', shortLabel: 'Audit', icon: FileSearch, perm: 'audit:read' as const },
  { href: '/settings', label: 'Policy Settings', shortLabel: 'Settings', icon: Settings, perm: 'settings:read' as const },
];

const PARTNER_NAV_ITEMS = [
  { href: '/partner', label: 'Partner Desk', shortLabel: 'Desk', icon: Building2 },
  { href: '/partner#coverage', label: 'Coverage Areas', shortLabel: 'Coverage', icon: MapPin },
];

const PUBLIC_PATHS = ['/login', '/apply'];

export function PersistentOpsShell({ children }: { children: React.ReactNode }) {
  const { user, loading, roleHint, logout, hasPermission } = useAuth();
  const {
    sidebarOpen,
    setSidebarOpen,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    navLayout,
    setNavLayout,
  } = useAdminUiStore();
  const isFetching = useIsFetching();
  const healthQuery = useApiHealthQuery();
  const { data: apiHealthy, isPending: healthPending } = healthQuery;
  const router = useRouter();
  const pathname = usePathname();

  const { resolved: resolvedTheme, setPreference: setThemePreference } = useTheme();

  const [quickQuery, setQuickQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState('Ctrl K');
  const notifRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    setSidebarOpen(false);
    setNotifOpen(false);
  }, [pathname, setSidebarOpen]);

  const isSampleDashboard = pathname === '/dashboard';
  const showSidebar = isSampleDashboard || navLayout === 'sidebar';
  const showDock = !isSampleDashboard && navLayout === 'dock';

  // Keyboard: Ctrl/⌘+K focuses quick jump, Escape closes any open overlay
  useEffect(() => {
    if (/Mac|iPhone|iPad/i.test(window.navigator.userAgent)) setShortcutLabel('⌘K');
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (isSampleDashboard) return;
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
        setSearchFocused(false);
        setSidebarOpen(false);
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [setSidebarOpen, isSampleDashboard]);

  const isPublicPath = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isKnownSession = Boolean(user) || (loading && roleHint !== null);
  const shouldShowChrome = !isPublicPath && (pathname !== '/' || isKnownSession);

  const effectiveRole = user?.userType ?? roleHint;
  const isPartner =
    effectiveRole === 'PARTNER_USER' ||
    (pathname.startsWith('/partner') && !pathname.startsWith('/partners'));
  const canReadPartners = Boolean(
    shouldShowChrome &&
      !isSampleDashboard &&
      user &&
      user.userType === 'ADMIN' &&
      hasPermission('partner:read_all'),
  );

  const pendingQuery = useAdminPartnersQuery('ALL', canReadPartners);
  const pendingCount = pendingQuery.data?.pendingCount ?? 0;
  const infoReqCount = pendingQuery.data?.infoRequestedCount ?? 0;
  const totalAlerts = pendingCount + infoReqCount + (apiHealthy === false ? 1 : 0);

  useEffect(() => {
    if (!shouldShowChrome || loading) return;
    if (!user && pathname !== '/') {
      router.replace('/');
    }
  }, [shouldShowChrome, loading, user, pathname, router]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const visibleAdminNav = user
    ? ADMIN_NAV_ITEMS.filter((item) => hasPermission(item.perm))
    : ADMIN_NAV_ITEMS;

  const baseNavList = isPartner ? PARTNER_NAV_ITEMS : visibleAdminNav;
  const activeNavList = isSampleDashboard
    ? baseNavList.map((item, idx) =>
        idx === 0 ? { ...item, href: '/dashboard', label: 'Dashboard', shortLabel: 'Dashboard' } : item,
      )
    : baseNavList;
  const matchesPath = (href: string) =>
    href === '/'
      ? pathname === '/'
      : href.includes('#')
        ? pathname === href.split('#')[0]
        : pathname === href || pathname.startsWith(`${href}/`);
  const activeItem = activeNavList.find((item) => matchesPath(item.href));
  // Title/breadcrumb resolve against every route: a page can be open without being in this role's nav.
  const pageItem = isSampleDashboard
    ? { label: 'Dashboard' }
    : (activeItem ??
      (isPartner ? PARTNER_NAV_ITEMS : ADMIN_NAV_ITEMS).find((item) => matchesPath(item.href)));

  const searchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const list = activeNavList.map((i) => ({ href: i.href, label: i.label, icon: i.icon }));
    if (!q) return list;
    return list.filter((i) => i.label.toLowerCase().includes(q));
  }, [activeNavList, quickQuery]);

  if (!shouldShowChrome) {
    return <>{children}</>;
  }

  if (!loading && !user && pathname !== '/') {
    return null;
  }

  const isRouteActive = (href: string) => {
    if (isSampleDashboard) return href === '/dashboard';
    if (isPartner) return pathname === '/partner' && href === '/partner';
    return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
  };

  const isDark = resolvedTheme === 'dark';

  const renderSidebarNav = (collapsed: boolean, onSelect?: () => void) => (
    <nav
      className="flex flex-col gap-1 px-3"
      aria-label={isPartner ? 'Partner navigation' : 'Admin navigation'}
    >
      {!collapsed && (
        <div className="mb-1.5 px-3 text-xs font-semibold text-ink-400">
          {isPartner ? 'Workspace' : 'Operations'}
        </div>
      )}
      {activeNavList.map((item) => {
        const active = isRouteActive(item.href);
        const Icon = item.icon;
        const badge =
          !isSampleDashboard && !isPartner && item.href === '/partners' && pendingCount > 0
            ? pendingCount
            : 0;
        if (isSampleDashboard) {
          return (
            <button
              key={item.href}
              type="button"
              disabled
              aria-disabled="true"
              title={collapsed ? item.label : undefined}
              aria-label={collapsed ? item.label : undefined}
              aria-current={active ? 'page' : undefined}
              className={`chrome-nav-item relative flex min-h-[44px] w-full items-center rounded-xl text-left text-[14px] font-semibold ${
                collapsed ? 'justify-center px-0' : 'gap-3 px-3'
              } ${active ? '' : 'opacity-60'}`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
            </button>
          );
        }
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onSelect}
            title={collapsed ? item.label : undefined}
            aria-label={collapsed ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            className={`chrome-nav-item group relative flex min-h-[44px] items-center rounded-xl text-[14px] font-semibold active:scale-[0.98] ${
              collapsed ? 'justify-center px-0' : 'gap-3 px-3'
            }`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
            {!collapsed && badge > 0 && (
              <span className="rounded-full bg-brandRed px-2 py-0.5 text-[11px] font-bold leading-none text-white">
                {badge}
              </span>
            )}
            {collapsed && badge > 0 && (
              <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-brandRed ring-2 ring-chrome" />
            )}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-canvas">
      {showSidebar && (
        <aside
          className={`glass-sidebar z-30 hidden h-full shrink-0 flex-col lg:flex ${
            !isSampleDashboard && sidebarCollapsed ? 'w-[76px]' : 'w-64'
          }`}
        >
          {/* Brand */}
          <div
            className={`flex h-[70px] shrink-0 items-center ${
              !isSampleDashboard && sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-5'
            }`}
          >
            {isSampleDashboard ? (
              <div className="flex items-center gap-3 rounded-xl" aria-label="AnexTicket">
                <BrandMark isPartner={isPartner} />
                <div className="min-w-0">
                  <div className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink-950">
                    AnexTicket
                  </div>
                  <div className="truncate text-xs font-semibold text-ink-500">
                    {isPartner ? 'Partner Desk' : 'AnexSECURE Ops'}
                  </div>
                </div>
              </div>
            ) : (
              <Link
                href={isPartner ? '/partner' : '/'}
                className="flex items-center gap-3 rounded-xl"
                aria-label="AnexTicket home"
              >
                <BrandMark isPartner={isPartner} />
                {!sidebarCollapsed && (
                  <div className="min-w-0">
                    <div className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-ink-950">
                      AnexTicket
                    </div>
                    <div className="truncate text-xs font-semibold text-ink-500">
                      {isPartner ? 'Partner Desk' : 'AnexSECURE Ops'}
                    </div>
                  </div>
                )}
              </Link>
            )}
          </div>

          {/* Nav links */}
          <div data-lenis-prevent className="chrome-scrollbar flex-1 overflow-y-auto py-3">
            {renderSidebarNav(!isSampleDashboard && sidebarCollapsed)}
          </div>

          {/* Bottom: pending-review card, signed-in user + collapse toggle */}
          <div className="shrink-0 space-y-3 p-3">
            {!isSampleDashboard && !sidebarCollapsed && canReadPartners && pendingCount > 0 && (
              <PendingPartnersCard count={pendingCount} />
            )}

            <div
              className={`flex items-center border-t border-line pt-3 ${
                !isSampleDashboard && sidebarCollapsed ? 'flex-col gap-2' : 'gap-2'
              }`}
            >
              {(isSampleDashboard || !sidebarCollapsed) && <SidebarUser user={user} />}
              <button
                type="button"
                disabled={isSampleDashboard}
                aria-disabled={isSampleDashboard || undefined}
                onClick={isSampleDashboard ? undefined : toggleSidebarCollapsed}
                title={
                  isSampleDashboard
                    ? 'Sidebar locked on sample Dashboard'
                    : sidebarCollapsed
                      ? 'Expand sidebar'
                      : 'Collapse sidebar'
                }
                aria-label={
                  !isSampleDashboard && sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
                }
                className="chrome-btn h-10 w-10 shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {!isSampleDashboard && sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Mobile / tablet drawer */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-scrim/55 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <div
            data-lenis-prevent
            className="glass-sidebar relative z-10 flex h-full w-[min(18rem,86vw)] flex-col shadow-panel"
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <BrandMark isPartner={isPartner} small />
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-ink-950">AnexTicket</div>
                  <div className="truncate text-[11px] font-semibold text-ink-500">
                    {isPartner ? 'Partner Desk' : 'AnexSECURE Ops'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="chrome-btn h-10 w-10 shrink-0"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="chrome-scrollbar flex-1 overflow-y-auto py-4">
              {renderSidebarNav(false, () => setSidebarOpen(false))}
            </div>
            <div className="shrink-0 space-y-3 p-3">
              {canReadPartners && pendingCount > 0 && (
                <PendingPartnersCard count={pendingCount} onNavigate={() => setSidebarOpen(false)} />
              )}
              <div className="flex items-center gap-2 border-t border-line pt-3">
                <SidebarUser user={user} />
              </div>
              <ThemeSwitch
                isDark={isDark}
                onSelect={setThemePreference}
                labels
                className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
              />
            </div>
          </div>
        </div>
      )}

      {/* Right Column */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="glass-header relative z-20 flex h-16 shrink-0 items-center justify-between gap-2 px-3 sm:h-[70px] sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="chrome-btn h-11 w-11 shrink-0 lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* Brand shows here whenever the sidebar is not visible (mobile, or dock layout) */}
            {isSampleDashboard ? (
              <div
                className="flex shrink-0 items-center gap-2 rounded-xl lg:hidden"
                aria-label="AnexTicket"
              >
                <BrandMark isPartner={isPartner} small />
              </div>
            ) : (
              <Link
                href={isPartner ? '/partner' : '/'}
                className={`shrink-0 items-center gap-2 rounded-xl ${showDock ? 'flex' : 'flex lg:hidden'}`}
                aria-label="AnexTicket home"
              >
                <BrandMark isPartner={isPartner} small />
                <span className="hidden text-sm font-extrabold text-ink-950 lg:inline">AnexTicket</span>
              </Link>
            )}
            {/* Mobile: current page title */}
            <b className="truncate text-sm font-extrabold text-ink-950 sm:hidden">
              {pageItem?.label ?? (isPartner ? 'Partner Desk' : 'Command Center')}
            </b>
            {/* Tablet/Desktop: breadcrumb */}
            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 text-sm text-ink-500 sm:flex">
              <span className="hidden truncate lg:inline">{isPartner ? 'Partner Portal' : 'AnexSECURE'}</span>
              <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-ink-400 lg:block" aria-hidden="true" />
              <b className="truncate text-ink-950" aria-current="page">
                {pageItem?.label ?? (isPartner ? 'Partner Desk' : 'Command Center')}
              </b>
            </nav>
          </div>

          {/* Quick jump (Ctrl/⌘ + K) */}
          <div ref={searchRef} className="relative ml-auto hidden max-w-[420px] flex-1 md:block">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-400" aria-hidden="true" />
            <input
              ref={searchInputRef}
              value={quickQuery}
              disabled={isSampleDashboard}
              onFocus={() => {
                if (!isSampleDashboard) setSearchFocused(true);
              }}
              onChange={(e) => setQuickQuery(e.target.value)}
              onKeyDown={(e) => {
                if (!isSampleDashboard && e.key === 'Enter' && searchResults[0]) {
                  e.preventDefault();
                  router.push(searchResults[0].href);
                  setSearchFocused(false);
                  setQuickQuery('');
                  searchInputRef.current?.blur();
                }
              }}
              placeholder={isSampleDashboard ? 'Navigation locked on sample page' : 'Jump to partners, audit, settings…'}
              className="chrome-search h-11 pr-4 disabled:cursor-not-allowed disabled:opacity-55 lg:pr-[76px]"
              aria-label="Quick jump to a page"
              role="combobox"
              aria-expanded={!isSampleDashboard && searchFocused}
              aria-controls="quick-jump-results"
              aria-autocomplete="list"
            />
            <kbd className="pointer-events-none absolute right-3 top-3 hidden rounded-md lg:block border border-line bg-canvas-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-500">
              {shortcutLabel}
            </kbd>
            {!isSampleDashboard && searchFocused && (
              <div
                id="quick-jump-results"
                role="listbox"
                className="at-card absolute left-0 right-0 top-[52px] z-40 rounded-2xl p-1.5"
              >
                {searchResults.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-ink-500">No matching pages. Try “partners” or “audit”.</div>
                ) : (
                  searchResults.map((res, idx) => {
                    const Icon = res.icon;
                    return (
                      <Link
                        key={res.href}
                        href={res.href}
                        role="option"
                        aria-selected={idx === 0}
                        onClick={() => {
                          setSearchFocused(false);
                          setQuickQuery('');
                        }}
                        className={`flex min-h-[40px] items-center justify-between rounded-xl px-3 text-[13px] font-semibold text-ink-950 transition hover:bg-navy-50 ${
                          idx === 0 && quickQuery ? 'bg-navy-50' : ''
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 text-royal-700" />
                          {res.label}
                        </span>
                        {idx === 0 && quickQuery ? (
                          <span className="text-[11px] font-semibold text-ink-500">Enter ↵</span>
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-ink-400" />
                        )}
                      </Link>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Right Action Buttons */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {showDock && (
              <button
                type="button"
                onClick={() => setNavLayout('sidebar')}
                className="chrome-btn hidden h-11 px-3 text-xs font-bold lg:inline-flex"
                title="Switch back to sidebar layout"
              >
                <PanelLeft className="h-4 w-4" />
                <span>Sidebar</span>
              </button>
            )}

            <ThemeSwitch
              isDark={isDark}
              onSelect={setThemePreference}
              labels={false}
              className="hidden sm:inline-flex xl:hidden"
            />
            <ThemeSwitch isDark={isDark} onSelect={setThemePreference} labels className="hidden xl:inline-flex" /> 

            <div ref={notifRef} className="relative">
              <button
                type="button"
                disabled={isSampleDashboard}
                aria-disabled={isSampleDashboard || undefined}
                onClick={isSampleDashboard ? undefined : () => setNotifOpen((o) => !o)}
                className="chrome-icon-btn relative h-11 w-11 disabled:cursor-not-allowed disabled:opacity-45"
                aria-label={totalAlerts > 0 ? `Notifications, ${totalAlerts} new` : 'Notifications'}
                aria-haspopup="dialog"
                aria-expanded={!isSampleDashboard && notifOpen}
              >
                <Bell className="h-[18px] w-[18px]" />
                {!isSampleDashboard && totalAlerts > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-chrome bg-brandRed px-1 text-[10px] font-bold text-white">
                    {totalAlerts}
                  </span>
                )}
              </button>
              {!isSampleDashboard && notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  className="at-card fixed inset-x-3 top-[72px] z-40 overflow-hidden rounded-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-[56px] sm:w-80"
                >
                  <div className="hero-spotlight p-4 text-white">
                    <div className="relative flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-white/70">
                        Action Center
                      </span>
                      <Activity className="h-3.5 w-3.5 text-[#8BE3DC]" />
                    </div>
                    <div className="relative mt-1.5 text-sm font-bold">
                      {totalAlerts > 0
                        ? `${totalAlerts} item${totalAlerts === 1 ? '' : 's'} need attention`
                        : 'All systems running clean'}
                    </div>
                    <div className="relative mt-0.5 text-[11px] text-white/70">
                      {apiHealthy ? 'API, PostgreSQL & PostGIS online' : 'Check backend readiness'}
                    </div>
                  </div>
                  <div className="divide-y divide-line p-2 text-xs">
                    {canReadPartners && pendingCount > 0 && (
                      <Link
                        href="/partners"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-center justify-between rounded-xl px-3 py-2.5 transition hover:bg-navy-50"
                      >
                        <div>
                          <div className="font-bold text-ink-950">
                            {pendingCount} Partner{pendingCount === 1 ? '' : 's'} Pending Approval
                          </div>
                          <div className="text-[10px] text-ink-500">Review KYB &amp; assign tier</div>
                        </div>
                        <span className="chip-red rounded-full px-2 py-0.5 text-[10px] font-bold">
                          Review
                        </span>
                      </Link>
                    )}
                    {canReadPartners && infoReqCount > 0 && (
                      <Link
                        href="/partners"
                        onClick={() => setNotifOpen(false)}
                        className="flex items-center justify-between rounded-xl px-3 py-2.5 transition hover:bg-navy-50"
                      >
                        <div>
                          <div className="font-bold text-ink-950">
                            {infoReqCount} Info Request{infoReqCount === 1 ? '' : 's'} Open
                          </div>
                          <div className="text-[10px] text-ink-500">Awaiting partner resubmission</div>
                        </div>
                        <ChevronRight className="h-3.5 w-3.5 text-ink-400" />
                      </Link>
                    )}
                    {totalAlerts === 0 && (
                      <div className="px-3 py-4 text-center text-ink-500">
                        You are all caught up — no pending alerts.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                await logout();
                window.location.replace('/');
              }}
              className="chrome-btn h-11 min-w-[44px] px-3 text-sm font-bold sm:px-3.5"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>

          {isFetching > 0 && (
            <div aria-hidden="true" className="top-fetch-bar pointer-events-none absolute inset-x-0 bottom-0 h-[2px]" />
          )}
        </header>

        <main
          ref={mainRef}
          data-lenis-prevent
          className={`custom-scrollbar flex-1 overflow-y-auto overflow-x-hidden scroll-smooth ${
            showDock ? 'pb-24' : ''
          }`}
        >
          <div key={pathname} className="page-enter mx-auto w-full max-w-[1480px] p-4 sm:p-7">
            {children}
          </div>
        </main>
      </div>

      {/* Responsive Floating Dock */}
      {showDock && (
        <nav
          aria-label="Floating navigation dock"
          className="floating-dock no-scrollbar fixed bottom-3 left-1/2 z-40 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto sm:bottom-4 sm:gap-1.5"
        >
          {activeNavList.map((item) => {
            const active = isRouteActive(item.href);
            const Icon = item.icon;
            const badge = !isPartner && item.href === '/partners' && pendingCount > 0 ? pendingCount : 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all duration-200 ease-out active:scale-[0.96] sm:px-3.5 lg:px-4 ${
                  active
                    ? 'bg-navy-50 text-navy-700'
                    : 'text-ink-500 hover:bg-canvas-muted hover:text-ink-950'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">{item.shortLabel}</span>
                {badge > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brandRed px-1 text-[9px] font-bold leading-none text-white sm:static sm:h-auto sm:min-w-0 sm:py-0.5">
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      )}

      {/* Floating Connection Banner */}
      {!healthPending && apiHealthy === false && (
        <div className="at-card fixed bottom-5 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 items-center justify-between gap-4 border-brandRed/40 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signalRed-50 text-brandRed">
              <WifiOff className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-ink-950">
                Connection to AnexTicket API degraded
              </div>
              <div className="text-[11px] text-ink-500">
                Changes may pause until backend readiness recovers.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void healthQuery.refetch()}
            className="btn-red rounded-full px-3.5 py-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${healthQuery.isFetching ? 'animate-spin' : ''}`} />
            Retry now
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Chrome building blocks (render on the white / card header + sidebar)
   --------------------------------------------------------------------------- */

function ThemeSwitch({
  isDark,
  onSelect,
  labels,
  className = '',
}: {
  isDark: boolean;
  onSelect: (mode: 'light' | 'dark') => void;
  labels: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Colour theme" className={`theme-switch ${className}`}>
      <button
        type="button"
        onClick={() => onSelect('light')}
        aria-pressed={!isDark}
        aria-label={labels ? undefined : 'Light theme'}
        title="Light theme"
      >
        <Sun className="h-4 w-4" />
        {labels && <span>Light</span>}
      </button>
      <button
        type="button"
        onClick={() => onSelect('dark')}
        aria-pressed={isDark}
        aria-label={labels ? undefined : 'Dark theme'}
        title="Dark theme"
      >
        <Moon className="h-4 w-4" />
        {labels && <span>Dark</span>}
      </button>
    </div>
  );
}

function BrandMark({ isPartner, small = false }: { isPartner: boolean; small?: boolean }) {
  const Icon = isPartner ? Building2 : ShieldCheck;
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white shadow-royal dark:bg-navy-700 ${
        small ? 'h-9 w-9' : 'h-10 w-10'
      }`}
    >
      <Icon className={small ? 'h-[18px] w-[18px]' : 'h-5 w-5'} />
      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-chrome" />
    </span>
  );
}

function PendingPartnersCard({ count, onNavigate }: { count: number; onNavigate?: () => void }) {
  return (
    <div className="rounded-2xl bg-signalRed-50 p-3.5">
      <div className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <span className="h-2 w-2 shrink-0 rounded-full bg-brandRed" aria-hidden="true" />
        {count} partner{count === 1 ? '' : 's'} waiting
      </div>
      <p className="mt-1 text-xs leading-snug text-ink-500">
        KYB review pending — inspect documents &amp; assign tiers.
      </p>
      <Link
        href="/partners"
        onClick={onNavigate}
        className="btn-red mt-3 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-xl text-xs"
      >
        Open review queue <ChevronRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function SidebarUser({ user }: { user: ReturnType<typeof useAuth>['user'] }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      {user ? (
        <>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-50 text-sm font-extrabold text-navy-900 ring-1 ring-navy-100">
            {user.fullName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-bold text-ink-950">{user.fullName}</div>
            <div className="truncate text-[11px] capitalize text-ink-500">
              {user.roles[0]?.replace(/_/g, ' ').toLowerCase() ?? user.email}
            </div>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2.5" aria-busy="true" aria-label="Loading profile">
          <span className="h-9 w-9 animate-pulse rounded-full bg-canvas-muted" />
          <span className="space-y-1.5">
            <span className="block h-3 w-24 animate-pulse rounded bg-canvas-muted" />
            <span className="block h-2.5 w-16 animate-pulse rounded bg-canvas-muted" />
          </span>
        </div>
      )}
    </div>
  );
}

export function AdminShell({
  children,
  scope = 'ADMIN',
}: {
  children: React.ReactNode;
  scope?: 'ADMIN' | 'PARTNER' | 'ANY';
}) {
  const { user, loading, roleHint } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading || !user) return;
    if (scope === 'ADMIN' && user.userType !== 'ADMIN') {
      router.replace('/partner');
    } else if (scope === 'PARTNER' && user.userType !== 'PARTNER_USER' && user.userType !== 'ADMIN') {
      router.replace('/');
    }
  }, [loading, user, scope, router]);

  if (user && scope === 'ADMIN' && user.userType !== 'ADMIN') return null;
  if (loading && scope === 'ADMIN' && roleHint === 'PARTNER_USER') return null;

  return <>{children}</>;
}
