'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NeedsActionItem } from '@anexticket/shared';
import { useAdminEngineersQuery, useAdminPartnersQuery, useApiHealthQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useControlCentreQuery } from '@/lib/ops-hooks';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';
import { useUiPrefs } from '@/lib/ui-prefs';

/**
 * Action Center: live "needs attention" items derived from existing queues (no notification table yet).
 * Read state is per browser (localStorage): an item is "new" when its count grew since the last "mark all read".
 */

export type NotificationGroup = 'PARTNERS' | 'REQUESTS' | 'COMPLAINTS' | 'ENGINEERS' | 'COMPANY' | 'SYSTEM';
export type NotificationTone = 'red' | 'orange' | 'navy' | 'teal';

export interface NotificationItem {
  id: string;
  group: NotificationGroup;
  title: string;
  detail: string;
  count: number;
  href: string;
  tone: NotificationTone;
}

export const NOTIFICATION_GROUP_LABELS: Record<NotificationGroup, string> = {
  PARTNERS: 'Partners',
  REQUESTS: 'Service requests',
  COMPLAINTS: 'Complaints',
  ENGINEERS: 'Engineers',
  COMPANY: 'Company',
  SYSTEM: 'System',
};

const SEEN_KEY = 'at_notif_seen_v1';

function readSeen(): Record<string, number> {
  try {
    return JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `respectMute`: hide categories switched off in Settings → Notifications (used by the bell). */
export function useNotificationCenter(enabled = true, opts: { respectMute?: boolean } = {}) {
  const { prefs } = useUiPrefs();
  const muted = opts.respectMute ? prefs.mutedGroups : null;
  const { user, hasPermission } = useAuth();
  const isAdmin = Boolean(enabled && user?.userType === 'ADMIN');
  const isPartner = Boolean(enabled && user?.userType === 'PARTNER_USER');
  const canPartners = isAdmin && hasPermission('partner:read_all');
  const canTickets = isAdmin && hasPermission('ticket:read_all');
  const canEngineers = isAdmin && hasPermission('engineer:verify');
  const canComplaints = isAdmin && hasPermission('complaint:read_all');

  const partners = useAdminPartnersQuery('ALL', canPartners);
  const cc = useControlCentreQuery(canTickets);
  const engineers = useAdminEngineersQuery('PENDING', canEngineers);
  const desk = usePartnerDashboardQuery(isPartner);
  const health = useApiHealthQuery();

  const [seen, setSeen] = useState<Record<string, number>>({});
  useEffect(() => {
    setSeen(readSeen());
    const onStorage = (e: StorageEvent) => {
      if (e.key === SEEN_KEY) setSeen(readSeen());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const items = useMemo<NotificationItem[]>(() => {
    const out: NotificationItem[] = [];
    const add = (i: NotificationItem) => {
      if (i.count > 0) out.push(i);
    };

    if (isAdmin) {
      const p = partners.data;
      if (p) {
        const pending = p.pendingCount ?? 0;
        const info = p.infoRequestedCount ?? 0;
        add({ id: 'partners.pending', group: 'PARTNERS', title: `${plural(pending, 'partner')} pending approval`, detail: 'Review KYB documents and assign a tier', count: pending, href: '/partners?status=PENDING_REVIEW', tone: 'red' });
        add({ id: 'partners.info', group: 'PARTNERS', title: `${plural(info, 'info request')} open`, detail: 'Waiting for the partner to resubmit', count: info, href: '/partners?status=INFO_REQUESTED', tone: 'orange' });
      }
      const c = cc.data?.counters;
      if (c) {
        add({ id: 'requests.waiting', group: 'REQUESTS', title: `${plural(c.waitingAllocation, 'request')} waiting for a partner`, detail: 'Triage and allocate the nearest partner', count: c.waitingAllocation, href: '/requests?status=ADMIN_TRIAGE', tone: 'red' });
        add({ id: 'requests.breached', group: 'REQUESTS', title: `${plural(c.slaBreached, 'request')} past SLA`, detail: 'Running SLA clock is overdue right now', count: c.slaBreached, href: '/requests?sla=BREACHED', tone: 'red' });
        add({ id: 'requests.dueSoon', group: 'REQUESTS', title: `${plural(c.slaDueSoon, 'request')} due soon`, detail: 'SLA step ends shortly', count: c.slaDueSoon, href: '/control-centre', tone: 'orange' });
        add({ id: 'requests.otp', group: 'REQUESTS', title: `${plural(c.awaitingOtp, 'job')} awaiting customer OTP`, detail: 'Work submitted, customer has not confirmed', count: c.awaitingOtp, href: '/requests?status=PENDING_CONFIRMATION', tone: 'navy' });
        add({ id: 'requests.hold', group: 'REQUESTS', title: `${plural(c.onHold, 'request')} on hold`, detail: 'Parked by the engineer', count: c.onHold, href: '/requests?status=ON_HOLD', tone: 'navy' });
        if (canComplaints) {
          add({ id: 'complaints.overdue', group: 'COMPLAINTS', title: `${plural(c.complaintsOverdue, 'complaint')} overdue`, detail: 'Past the acknowledge / resolve window', count: c.complaintsOverdue, href: '/complaints?overdue=1', tone: 'red' });
          add({ id: 'complaints.disputed', group: 'COMPLAINTS', title: `${plural(c.disputed, 'disputed request')}`, detail: 'Customer raised a complaint on the job', count: c.disputed, href: '/complaints', tone: 'orange' });
        }
      }
      const eng = engineers.data?.length ?? 0;
      add({ id: 'engineers.pending', group: 'ENGINEERS', title: `${plural(eng, 'engineer')} to verify`, detail: 'Check ID / KYC and approve field access', count: eng, href: '/engineers?tab=PENDING', tone: 'orange' });
    }

    if (isPartner && desk.data) {
      const d = desk.data;
      add({ id: 'desk.assign', group: 'REQUESTS', title: `${plural(d.tickets.awaitingEngineer, 'request')} need an engineer`, detail: 'Allocated to you — assign an engineer', count: d.tickets.awaitingEngineer, href: '/partner/requests?status=ALLOCATED', tone: 'red' });
      add({ id: 'desk.breached', group: 'REQUESTS', title: `${plural(d.tickets.slaBreachedNow, 'request')} past SLA`, detail: 'Running SLA clock is overdue', count: d.tickets.slaBreachedNow, href: '/partner/requests?sla=BREACHED', tone: 'red' });
      add({ id: 'desk.otp', group: 'REQUESTS', title: `${plural(d.tickets.pendingConfirmation, 'job')} awaiting customer OTP`, detail: 'Ask the customer to confirm completion', count: d.tickets.pendingConfirmation, href: '/partner/requests?status=ACTIVE', tone: 'navy' });
      add({ id: 'desk.hold', group: 'REQUESTS', title: `${plural(d.tickets.onHold, 'job')} on hold`, detail: 'Resume when parts or access are ready', count: d.tickets.onHold, href: '/partner/requests?status=ACTIVE', tone: 'navy' });
      add({ id: 'desk.disputed', group: 'COMPLAINTS', title: `${plural(d.tickets.disputed, 'complaint')} open`, detail: 'AnexSECURE support is reviewing', count: d.tickets.disputed, href: '/partner/requests', tone: 'orange' });
      add({ id: 'desk.engineers', group: 'ENGINEERS', title: `${plural(d.engineers.pending, 'engineer')} awaiting verification`, detail: 'Upload ID documents to speed it up', count: d.engineers.pending, href: '/partner/engineers', tone: 'orange' });
      add({ id: 'desk.docs', group: 'COMPANY', title: 'Company documents need attention', detail: 'A KYB document is missing, rejected or expired', count: d.company.documentsValid ? 0 : 1, href: '/partner/documents', tone: 'red' });
    }

    if ((isAdmin || isPartner) && health.data === false) {
      add({ id: 'system.api', group: 'SYSTEM', title: 'Backend not reachable', detail: 'API, PostgreSQL or PostGIS readiness check failed', count: 1, href: isPartner ? '/partner' : '/', tone: 'red' });
    }
    return muted ? out.filter((i) => !muted.includes(i.group)) : out;
  }, [isAdmin, isPartner, canComplaints, partners.data, cc.data, engineers.data, desk.data, health.data, muted]);

  const needsAction: NeedsActionItem[] = cc.data?.needsAction ?? [];
  const isUnread = useCallback((i: NotificationItem) => i.count > (seen[i.id] ?? 0), [seen]);
  /** How many of an item's count arrived since it was last read. */
  const newSince = useCallback((i: NotificationItem) => Math.max(0, i.count - (seen[i.id] ?? 0)), [seen]);
  const unreadCount = items.filter(isUnread).reduce((n, i) => n + i.count - (seen[i.id] ?? 0), 0);

  const markAllRead = useCallback(() => {
    const next = Object.fromEntries(items.map((i) => [i.id, i.count]));
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    setSeen(next);
  }, [items]);

  const markRead = useCallback(
    (id: string) => {
      const item = items.find((i) => i.id === id);
      if (!item) return;
      const next = { ...readSeen(), [id]: item.count };
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      setSeen(next);
    },
    [items],
  );

  const loading =
    (canPartners && partners.isPending) || (canTickets && cc.isPending) || (isPartner && desk.isPending);
  const fetching = partners.isFetching || cc.isFetching || engineers.isFetching || desk.isFetching || health.isFetching;
  /** Newest successful fetch across the feeding queues (0 before the first one). */
  const updatedAt = Math.max(
    canPartners ? partners.dataUpdatedAt : 0,
    canTickets ? cc.dataUpdatedAt : 0,
    canEngineers ? engineers.dataUpdatedAt : 0,
    isPartner ? desk.dataUpdatedAt : 0,
  );
  const refetch = () => {
    if (canPartners) void partners.refetch();
    if (canTickets) void cc.refetch();
    if (canEngineers) void engineers.refetch();
    if (isPartner) void desk.refetch();
    void health.refetch();
  };

  return {
    items,
    needsAction,
    unreadCount,
    isUnread,
    newSince,
    markAllRead,
    markRead,
    loading,
    fetching,
    updatedAt,
    refetch,
    apiHealthy: health.data,
    scope: isPartner ? ('PARTNER' as const) : ('ADMIN' as const),
  };
}
