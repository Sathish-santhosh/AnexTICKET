'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BellRing,
  Building2,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  FileText,
  MessageSquareWarning,
  RefreshCw,
  ServerCrash,
  Wrench,
} from 'lucide-react';
import { NEEDS_ACTION_LABELS } from '@anexticket/shared';
import { Skeleton } from '@/components/skeleton';
import {
  NOTIFICATION_GROUP_LABELS,
  NotificationGroup,
  NotificationItem,
  useNotificationCenter,
} from '@/lib/notifications';

const GROUP_ICON: Record<NotificationGroup, React.ComponentType<{ className?: string }>> = {
  PARTNERS: Building2,
  REQUESTS: ClipboardList,
  COMPLAINTS: MessageSquareWarning,
  ENGINEERS: Wrench,
  COMPANY: FileText,
  SYSTEM: ServerCrash,
};

const TONE: Record<NotificationItem['tone'], { icon: string; badge: string }> = {
  red: { icon: 'bg-signalRed-50 text-signalRed-700', badge: 'chip-red' },
  orange: { icon: 'bg-coral-50 text-coral-600', badge: 'chip-org' },
  navy: { icon: 'bg-navy-50 text-navy-900', badge: 'chip-navy' },
  teal: { icon: 'bg-tealBrand-50 text-tealBrand-700', badge: 'chip-teal' },
};

const PRIORITY_DOT: Record<string, string> = {
  CRITICAL: 'var(--red)',
  HIGH: 'var(--orange)',
  NORMAL: 'var(--navy-m)',
  LOW: 'var(--teal)',
};

function since(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 0) return `in ${Math.abs(mins) < 60 ? `${Math.abs(mins)}m` : `${Math.round(Math.abs(mins) / 60)}h`}`;
  if (mins < 60) return `${mins}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

/** Full Action Center page: every live item with a direct link to where it is handled. */
export function NotificationsCenter() {
  const { items, needsAction, isUnread, unreadCount, markAllRead, loading, refetch, apiHealthy, scope } =
    useNotificationCenter();
  const [group, setGroup] = useState<NotificationGroup | 'ALL'>('ALL');

  const groups = useMemo(() => {
    const m = new Map<NotificationGroup, number>();
    for (const i of items) m.set(i.group, (m.get(i.group) ?? 0) + i.count);
    return [...m.entries()];
  }, [items]);
  const visible = group === 'ALL' ? items : items.filter((i) => i.group === group);
  const showQueue = scope === 'ADMIN' && (group === 'ALL' || group === 'REQUESTS') && needsAction.length > 0;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-ink-950">
            <BellRing className="h-6 w-6 text-navy-900" /> Notifications
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Everything that needs attention right now. Click an item to jump straight to it.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={refetch} className="btn-ghost h-10 px-3 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button type="button" onClick={markAllRead} disabled={unreadCount === 0} className="btn-royal h-10 px-3 text-xs disabled:opacity-50">
            <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
          </button>
        </div>
      </div>

      {/* Group filter: scrolls sideways on phones */}
      <div className="chrome-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {(['ALL', ...groups.map(([g]) => g)] as const).map((g) => {
          const count = g === 'ALL' ? items.reduce((n, i) => n + i.count, 0) : (groups.find(([k]) => k === g)?.[1] ?? 0);
          const on = group === g;
          return (
            <button
              key={g}
              type="button"
              onClick={() => setGroup(g)}
              aria-pressed={on}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                on ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/40'
              }`}
            >
              {g === 'ALL' ? 'All' : NOTIFICATION_GROUP_LABELS[g]}
              <span className={`rounded-full px-1.5 text-[10px] ${on ? 'bg-white/20' : 'bg-canvas-well'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] rounded-2xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="at-card flex flex-col items-center gap-2 p-10 text-center">
          <CheckCheck className="h-8 w-8 text-signalGreen-600" />
          <div className="text-sm font-bold text-ink-950">You&apos;re all caught up</div>
          <div className="text-xs text-ink-500">
            {apiHealthy === false ? 'Backend check failed — data may be stale.' : 'No pending actions in this category.'}
          </div>
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {visible.map((i) => {
            const Icon = GROUP_ICON[i.group];
            const unread = isUnread(i);
            return (
              <li key={i.id}>
                <Link
                  href={i.href}
                  className="at-card group flex items-center gap-3.5 p-4 transition hover:-translate-y-px hover:shadow-panel"
                >
                  <span className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${TONE[i.tone].icon}`}>
                    <Icon className="h-5 w-5" />
                    {unread && (
                      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-brandRed ring-2 ring-canvas-card" aria-label="New" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-400">
                      {NOTIFICATION_GROUP_LABELS[i.group]}
                    </span>
                    <span className={`block truncate text-sm ${unread ? 'font-extrabold' : 'font-bold'} text-ink-950`}>{i.title}</span>
                    <span className="block truncate text-xs text-ink-500">{i.detail}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${TONE[i.tone].badge}`}>{i.count}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-400 transition group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {showQueue && (
        <section className="at-card overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-3.5">
            <div>
              <h2 className="text-base font-bold text-ink-950">Requests needing action</h2>
              <p className="text-xs text-ink-500">Most urgent first · from the Control Centre</p>
            </div>
            <Link href="/control-centre" className="inline-flex items-center gap-1 text-[13px] font-bold text-royal-700">
              Control Centre <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
          <ul className="divide-y divide-line-soft">
            {needsAction.slice(0, 15).map((n) => (
              <li key={n.ticketId}>
                <Link href={`/requests/${n.ticketId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition hover:bg-navy-50/60">
                  <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PRIORITY_DOT[n.priority] ?? 'var(--navy-m)' }} aria-hidden="true" />
                  <span className="font-mono text-[12.5px] font-bold text-royal-700">{n.ticketNo}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-ink-700">
                    {n.issueName} · {n.city} {n.pincode}
                    {n.partnerName ? ` · ${n.partnerName}` : ''}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${n.reason === 'SLA_BREACHED' || n.reason === 'COMPLAINT_OVERDUE' ? 'chip-red' : 'chip-org'}`}>
                    {NEEDS_ACTION_LABELS[n.reason]}
                  </span>
                  <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-ink-500">{since(n.since)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
