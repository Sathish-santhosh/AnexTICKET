'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BellOff,
  BellRing,
  Building2,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileText,
  Inbox,
  Info,
  MapPin,
  MessageSquareWarning,
  RefreshCw,
  Search,
  ServerCrash,
  Settings2,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import type { NeedsActionItem } from '@anexticket/shared';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import {
  NOTIFICATION_GROUP_LABELS,
  NotificationGroup,
  NotificationItem,
  NotificationTone,
  useNotificationCenter,
} from '@/lib/notifications';
import { useUiPrefs } from '@/lib/ui-prefs';

type IconType = React.ComponentType<{ className?: string }>;

const GROUP_ICON: Record<NotificationGroup, IconType> = {
  PARTNERS: Building2,
  REQUESTS: ClipboardList,
  COMPLAINTS: MessageSquareWarning,
  ENGINEERS: Wrench,
  COMPANY: FileText,
  SYSTEM: ServerCrash,
};

const TONE: Record<NotificationTone, { icon: string; badge: string; stripe: string }> = {
  red: { icon: 'bg-signalRed-50 text-signalRed-700', badge: 'chip-red', stripe: 'bg-brandRed' },
  orange: { icon: 'bg-coral-50 text-coral-600', badge: 'chip-org', stripe: 'bg-coral-500' },
  navy: { icon: 'bg-navy-50 text-navy-900', badge: 'chip-navy', stripe: 'bg-navy-900' },
  teal: { icon: 'bg-tealBrand-50 text-tealBrand-700', badge: 'chip-teal', stripe: 'bg-tealBrand' },
};

/** Sections, most urgent first. Tone decides the section. */
const SEVERITY = [
  { key: 'URGENT', label: 'Urgent now', hint: 'Act on these first', icon: ShieldAlert, tones: ['red'], dot: 'bg-brandRed' },
  { key: 'ATTENTION', label: 'Needs attention', hint: 'Today', icon: AlertTriangle, tones: ['orange'], dot: 'bg-coral-500' },
  { key: 'INFO', label: 'Keep an eye on', hint: 'Waiting on someone else', icon: Info, tones: ['navy', 'teal'], dot: 'bg-navy-900' },
] as const satisfies ReadonlyArray<{
  key: string;
  label: string;
  hint: string;
  icon: IconType;
  tones: readonly NotificationTone[];
  dot: string;
}>;

const PRIORITY_DOT: Record<string, string> = {
  CRITICAL: 'var(--red)',
  HIGH: 'var(--orange)',
  NORMAL: 'var(--navy-m)',
  LOW: 'var(--teal)',
};

const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function since(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 0) return `in ${Math.abs(mins) < 60 ? `${Math.abs(mins)}m` : `${Math.round(Math.abs(mins) / 60)}h`}`;
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

/** Re-render every `ms` so relative times ("2m ago") stay honest. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

function SummaryTile({
  label,
  value,
  icon: Icon,
  tone,
  sub,
}: {
  label: string;
  value: number;
  icon: IconType;
  tone: 'navy' | 'red' | 'orange' | 'teal';
  sub: string;
}) {
  const cls = {
    navy: 'bg-navy-50 text-navy-900',
    red: 'bg-signalRed-50 text-signalRed-700',
    orange: 'bg-coral-50 text-coral-600',
    teal: 'bg-tealBrand-50 text-tealBrand-700',
  }[tone];
  return (
    <div className="at-card flex items-center gap-3 p-3.5 sm:p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cls}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="text-[11.5px] font-semibold text-ink-500">{label}</div>
        <div className="text-xl font-extrabold leading-tight tabular-nums text-ink-950 sm:text-2xl">
          {value.toLocaleString('en-IN')}
        </div>
        <div className="truncate text-[11px] text-ink-400">{sub}</div>
      </div>
    </div>
  );
}

function NotificationCard({
  item,
  unread,
  fresh,
  onMarkRead,
}: {
  item: NotificationItem;
  unread: boolean;
  fresh: number;
  onMarkRead: () => void;
}) {
  const Icon = GROUP_ICON[item.group];
  const tone = TONE[item.tone];
  return (
    <li className={`at-card group relative flex items-stretch overflow-hidden ${unread ? '' : 'opacity-[0.92]'}`}>
      <span aria-hidden="true" className={`w-1 shrink-0 ${tone.stripe}`} />
      <Link
        href={item.href}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 pr-2 transition hover:bg-navy-50/50 sm:gap-3.5 sm:py-3.5 sm:pl-4"
      >
        <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${tone.icon}`}>
          <Icon className="h-5 w-5" />
          {unread && (
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-brandRed ring-2 ring-canvas-card" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-ink-400">
              {NOTIFICATION_GROUP_LABELS[item.group]}
            </span>
            {unread && fresh > 0 && (
              <span className="rounded-full bg-brandRed px-1.5 py-px text-[9.5px] font-extrabold text-white">
                {fresh === item.count ? 'NEW' : `+${fresh} NEW`}
              </span>
            )}
          </span>
          <span className={`block text-[13.5px] leading-snug text-ink-950 sm:text-sm ${unread ? 'font-extrabold' : 'font-bold'}`}>
            {item.title}
          </span>
          <span className="block text-xs leading-snug text-ink-500">{item.detail}</span>
        </span>
        <span className={`hidden shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums sm:inline-flex ${tone.badge}`}>
          {item.count}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-400 transition group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
      <div className="flex shrink-0 items-center border-l border-line-soft px-1.5">
        {unread ? (
          <button
            type="button"
            onClick={onMarkRead}
            title="Mark as read"
            aria-label={`Mark "${item.title}" as read`}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
          >
            <Check className="h-4 w-4" />
          </button>
        ) : (
          <span className="flex h-9 w-9 items-center justify-center text-signalGreen-600" title="Read">
            <CheckCheck className="h-4 w-4" />
            <span className="sr-only">Read</span>
          </span>
        )}
      </div>
    </li>
  );
}

function NeedsActionTable({ rows }: { rows: NeedsActionItem[] }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : rows.slice(0, 10);
  const urgentReason = (r: NeedsActionItem) => r.reason === 'SLA_BREACHED' || r.reason === 'COMPLAINT_OVERDUE';
  return (
    <section className="at-card overflow-hidden" aria-labelledby="needs-action-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 id="needs-action-title" className="text-base font-bold text-ink-950">
            Requests needing action
          </h2>
          <p className="text-xs text-ink-500">Most urgent first · live from the Control Centre</p>
        </div>
        <Link href="/control-centre" className="inline-flex items-center gap-1 text-[13px] font-bold text-royal-700 hover:underline">
          Open Control Centre <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Phones: stacked cards */}
      <ul className="divide-y divide-line-soft md:hidden">
        {visible.map((n) => (
          <li key={n.ticketId}>
            <Link href={`/requests/${n.ticketId}`} className="block px-4 py-3 transition hover:bg-navy-50/60">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PRIORITY_DOT[n.priority] ?? 'var(--navy-m)' }} />
                  <span className="truncate font-mono text-[13px] font-bold text-royal-700">{n.ticketNo}</span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-ink-500">{since(n.since)}</span>
              </div>
              <div className="mt-1 text-[12.5px] font-semibold text-ink-950">{n.issueName}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-500">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> {n.city} {n.pincode}
                </span>
                {n.partnerName && <span>· {n.partnerName}</span>}
              </div>
              <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold ${urgentReason(n) ? 'chip-red' : 'chip-org'}`}>
                {n.reasonLabel}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* Tablet / desktop: table */}
      <div className="hidden md:block">
        <table className="w-full table-fixed text-left text-[12.5px]">
          <thead className="bg-canvas-well/60 text-[11px] font-bold uppercase tracking-wider text-ink-500">
            <tr>
              <th scope="col" className="w-[195px] px-5 py-2.5">Ticket</th>
              <th scope="col" className="px-3 py-2.5">Issue &amp; site</th>
              <th scope="col" className="hidden w-[180px] px-3 py-2.5 lg:table-cell">Partner</th>
              <th scope="col" className="w-[170px] px-3 py-2.5">Why</th>
              <th scope="col" className="w-[96px] px-5 py-2.5 text-right">Waiting</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {visible.map((n) => (
              <tr key={n.ticketId} className="transition hover:bg-navy-50/60">
                <td className="px-5 py-2.5">
                  <Link href={`/requests/${n.ticketId}`} className="flex items-center gap-2 font-mono font-bold text-royal-700 hover:underline">
                    <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PRIORITY_DOT[n.priority] ?? 'var(--navy-m)' }} />
                    <span className="truncate">{n.ticketNo}</span>
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <div className="truncate font-semibold text-ink-950">{n.issueName}</div>
                  <div className="truncate text-[11.5px] text-ink-500">
                    {n.city} {n.pincode} · {humanize(n.status)}
                  </div>
                </td>
                <td className="hidden truncate px-3 py-2.5 text-ink-700 lg:table-cell">{n.partnerName ?? <span className="text-ink-400">Not assigned</span>}</td>
                <td className="px-3 py-2.5">
                  <span className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 text-[10.5px] font-bold ${urgentReason(n) ? 'chip-red' : 'chip-org'}`}>
                    {n.reasonLabel}
                  </span>
                </td>
                <td className="px-5 py-2.5 text-right text-[11.5px] tabular-nums text-ink-500">{since(n.since)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length > 10 && (
        <div className="border-t border-line-soft px-4 py-2.5 text-center sm:px-5">
          <button type="button" onClick={() => setShowAll((v) => !v)} className="inline-flex items-center gap-1 text-[12.5px] font-bold text-royal-700">
            {showAll ? 'Show fewer' : `Show all ${rows.length}`}
            <ChevronDown className={`h-4 w-4 transition ${showAll ? 'rotate-180' : ''}`} />
          </button>
        </div>
      )}
    </section>
  );
}

/** Full Action Center page: every live item with a direct link to where it is handled. */
export function NotificationsCenter() {
  const {
    items,
    needsAction,
    isUnread,
    newSince,
    unreadCount,
    markAllRead,
    markRead,
    loading,
    fetching,
    updatedAt,
    refetch,
    apiHealthy,
    scope,
  } = useNotificationCenter();
  const { hasPermission } = useAuth();
  const { prefs } = useUiPrefs();
  const now = useNow(30_000);
  const [tab, setTab] = useState<'ALL' | 'UNREAD'>('ALL');
  const [group, setGroup] = useState<NotificationGroup | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  const isPartner = scope === 'PARTNER';
  const settingsHref = isPartner ? '/partner/settings#alerts' : '/settings#alerts';

  const groups = useMemo(() => {
    const m = new Map<NotificationGroup, number>();
    for (const i of items) m.set(i.group, (m.get(i.group) ?? 0) + i.count);
    return [...m.entries()];
  }, [items]);

  const totals = useMemo(() => {
    let urgent = 0;
    let attention = 0;
    let open = 0;
    for (const i of items) {
      open += i.count;
      if (i.tone === 'red') urgent += i.count;
      else if (i.tone === 'orange') attention += i.count;
    }
    return { urgent, attention, open };
  }, [items]);

  const q = query.trim().toLowerCase();
  const visible = items.filter(
    (i) =>
      (tab === 'ALL' || isUnread(i)) &&
      (group === 'ALL' || i.group === group) &&
      (!q || `${i.title} ${i.detail} ${NOTIFICATION_GROUP_LABELS[i.group]}`.toLowerCase().includes(q)),
  );
  const sections = SEVERITY.map((s) => ({
    ...s,
    items: visible.filter((i) => (s.tones as readonly NotificationTone[]).includes(i.tone)),
  })).filter((s) => s.items.length > 0);
  const filtered = tab !== 'ALL' || group !== 'ALL' || q !== '';
  const showQueue = scope === 'ADMIN' && (group === 'ALL' || group === 'REQUESTS') && needsAction.length > 0;

  const quickLinks = isPartner
    ? [
        { href: '/partner/requests?status=ALLOCATED', label: 'Assign engineers', icon: ClipboardList },
        { href: '/partner/engineers', label: 'My engineers', icon: Wrench },
        { href: '/partner/documents', label: 'Company documents', icon: FileText },
        { href: '/partner/coverage', label: 'Coverage zones', icon: MapPin },
      ]
    : [
        { href: '/partners?status=PENDING_REVIEW', label: 'Partner approvals', icon: Building2, perm: 'partner:read_all' as const },
        { href: '/requests?status=ADMIN_TRIAGE', label: 'Request triage', icon: ClipboardList, perm: 'ticket:read_all' as const },
        { href: '/control-centre', label: 'Control Centre', icon: ShieldAlert, perm: 'ticket:read_all' as const },
        { href: '/complaints', label: 'Complaints', icon: MessageSquareWarning, perm: 'complaint:read_all' as const },
      ].filter((l) => hasPermission(l.perm));

  const updatedLabel = updatedAt ? since(new Date(Math.min(updatedAt, now)).toISOString()) : 'not yet';

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-white shadow-panel">
            <BellRing className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-brandRed px-1 text-center text-[10.5px] font-extrabold leading-5 text-white ring-2 ring-canvas">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-ink-950 sm:text-2xl">Notifications</h1>
            <p className="flex items-center gap-1.5 text-[12.5px] text-ink-500">
              <span className={`inline-block h-2 w-2 rounded-full ${apiHealthy === false ? 'bg-brandRed' : 'bg-signalGreen-600'}`} />
              Live from your queues · updated {updatedLabel}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-[auto_1fr_auto] gap-2 sm:flex sm:items-center">
          <button type="button" onClick={refetch} className="btn-ghost h-10 px-3 text-xs" aria-label="Refresh notifications">
            <RefreshCw className={`h-3.5 w-3.5 ${fetching ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={markAllRead}
            disabled={unreadCount === 0}
            className="btn-royal h-10 px-3 text-xs disabled:opacity-50"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
          </button>
          <Link href={settingsHref} className="btn-ghost h-10 px-3 text-xs" aria-label="Notification settings" title="Notification settings">
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Settings</span>
          </Link>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label="Unread" value={unreadCount} icon={BellRing} tone="navy" sub="New since you last read" />
        <SummaryTile label="Urgent" value={totals.urgent} icon={ShieldAlert} tone="red" sub="Act on these first" />
        <SummaryTile label="Needs attention" value={totals.attention} icon={AlertTriangle} tone="orange" sub="Handle today" />
        <SummaryTile label="Open items" value={totals.open} icon={Inbox} tone="teal" sub={`${items.length} live alert types`} />
      </div>

      {/* Toolbar: stays visible while scrolling */}
      <div className="sticky top-0 z-10 -mx-1 rounded-2xl border border-line bg-canvas-card/95 p-2.5 shadow-sm backdrop-blur sm:p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="flex items-center gap-2">
            <div role="tablist" aria-label="Show" className="inline-flex shrink-0 rounded-xl bg-canvas-well p-1">
              {(['ALL', 'UNREAD'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    tab === t ? 'bg-canvas-card text-ink-950 shadow-sm' : 'text-ink-500 hover:text-ink-950'
                  }`}
                >
                  {t === 'ALL' ? 'All' : 'Unread'}
                  {t === 'UNREAD' && unreadCount > 0 && (
                    <span className="ml-1.5 rounded-full bg-brandRed px-1.5 text-[10px] text-white">{unreadCount}</span>
                  )}
                </button>
              ))}
            </div>
            {/* Category: dropdown on phones */}
            <label className="relative min-w-0 flex-1 md:hidden">
              <span className="sr-only">Category</span>
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value as NotificationGroup | 'ALL')}
                className="h-9 w-full appearance-none rounded-xl border border-line bg-canvas-card pl-3 pr-8 text-xs font-bold text-ink-950"
              >
                <option value="ALL">All categories</option>
                {groups.map(([g, n]) => (
                  <option key={g} value={g}>
                    {NOTIFICATION_GROUP_LABELS[g]} ({n})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-ink-500" />
            </label>
          </div>

          {/* Category: chips from tablet up */}
          <div className="chrome-scrollbar hidden min-w-0 flex-1 gap-1.5 overflow-x-auto md:flex">
            {(['ALL', ...groups.map(([g]) => g)] as const).map((g) => {
              const count = g === 'ALL' ? totals.open : (groups.find(([k]) => k === g)?.[1] ?? 0);
              const on = group === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroup(g)}
                  aria-pressed={on}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                    on ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/40'
                  }`}
                >
                  {g === 'ALL' ? 'All categories' : NOTIFICATION_GROUP_LABELS[g]}
                  <span className={`rounded-full px-1.5 text-[10px] ${on ? 'bg-white/20' : 'bg-canvas-well'}`}>{count}</span>
                </button>
              );
            })}
          </div>

          <label className="relative block lg:w-64">
            <span className="sr-only">Search notifications</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search alerts…"
              className="input-light h-9 w-full !pl-9 text-xs"
            />
          </label>
        </div>
      </div>

      {/* Body: alerts + side column */}
      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          {loading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-[74px] rounded-2xl" />
              ))}
            </div>
          ) : sections.length === 0 ? (
            <div className="at-card flex flex-col items-center gap-2 px-6 py-12 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-signalGreen-50 text-signalGreen-600">
                {filtered ? <Search className="h-7 w-7" /> : <CheckCheck className="h-7 w-7" />}
              </span>
              <div className="mt-1 text-base font-bold text-ink-950">
                {filtered ? 'Nothing matches these filters' : 'You’re all caught up'}
              </div>
              <div className="max-w-sm text-[12.5px] text-ink-500">
                {apiHealthy === false
                  ? 'The backend check failed, so this list may be out of date.'
                  : filtered
                    ? 'Try another category, switch to All, or clear the search.'
                    : 'Nothing needs your attention right now. New items appear here automatically.'}
              </div>
              {filtered && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('ALL');
                    setGroup('ALL');
                    setQuery('');
                  }}
                  className="btn-ghost mt-2 h-9 px-3 text-xs"
                >
                  <X className="h-3.5 w-3.5" /> Clear filters
                </button>
              )}
            </div>
          ) : (
            sections.map((s) => {
              const SIcon = s.icon;
              return (
                <section key={s.key} aria-labelledby={`sev-${s.key}`}>
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <SIcon className="h-4 w-4 text-ink-500" />
                    <h2 id={`sev-${s.key}`} className="text-[13px] font-bold text-ink-950">
                      {s.label}
                    </h2>
                    <span className="rounded-full bg-canvas-well px-2 text-[11px] font-bold text-ink-500">{s.items.length}</span>
                    <span className="hidden text-[11.5px] text-ink-400 sm:inline">· {s.hint}</span>
                  </div>
                  <ul className="space-y-2">
                    {s.items.map((i) => (
                      <NotificationCard
                        key={i.id}
                        item={i}
                        unread={isUnread(i)}
                        fresh={newSince(i)}
                        onMarkRead={() => markRead(i.id)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>

        {/* Side column (below the list on phones / tablets) */}
        <aside className="grid gap-4 sm:grid-cols-2 lg:sticky lg:top-24 lg:grid-cols-1">
          {quickLinks.length > 0 && (
            <div className="at-card p-4">
              <h3 className="text-sm font-bold text-ink-950">Quick links</h3>
              <ul className="mt-2.5 space-y-1">
                {quickLinks.map((l) => {
                  const LIcon = l.icon;
                  return (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="flex items-center gap-2.5 rounded-xl px-2 py-2 text-[13px] font-semibold text-ink-700 transition hover:bg-navy-50 hover:text-ink-950"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-900">
                          <LIcon className="h-4 w-4" />
                        </span>
                        <span className="flex-1 truncate">{l.label}</span>
                        <ChevronRight className="h-4 w-4 text-ink-400" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="at-card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink-950">Alert settings</h3>
              <Link href={settingsHref} className="text-[12px] font-bold text-royal-700 hover:underline">
                Manage
              </Link>
            </div>
            <dl className="mt-2.5 space-y-2 text-[12.5px]">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-500">Browser pop-ups</dt>
                <dd className={`font-bold ${prefs.browserAlerts ? 'text-signalGreen-600' : 'text-ink-400'}`}>
                  {prefs.browserAlerts ? 'On' : 'Off'}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-2">
                <dt className="shrink-0 text-ink-500">Muted in the bell</dt>
                <dd className="flex flex-wrap justify-end gap-1">
                  {prefs.mutedGroups.length === 0 ? (
                    <span className="font-bold text-ink-400">None</span>
                  ) : (
                    prefs.mutedGroups.map((g) => (
                      <span key={g} className="inline-flex items-center gap-1 rounded-full bg-canvas-well px-2 py-0.5 text-[11px] font-bold text-ink-700">
                        <BellOff className="h-3 w-3" /> {NOTIFICATION_GROUP_LABELS[g]}
                      </span>
                    ))
                  )}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-400">
              This page always lists everything. Muting only hides a category from the bell badge.
            </p>
          </div>
        </aside>
      </div>

      {showQueue && <NeedsActionTable rows={needsAction} />}
    </div>
  );
}
