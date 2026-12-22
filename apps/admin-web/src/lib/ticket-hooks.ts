'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import {
  REALTIME_EVENTS,
  type AdminTicketDetail,
  type AdminTicketRealtimeEvent,
  type AdminTicketSummary,
  type CancelTicketInput,
  type Paginated,
  type Priority,
  type ProductLine,
} from '@anexticket/shared';

/** Admin service-request queue (Phase 3: read-only triage + cancel; allocation is Phase 4). */

export interface AdminTicketFilters {
  status: string; // 'OPEN' | 'ALL' | a TicketStatus
  priority: Priority | '';
  productLine: ProductLine | '';
  q: string;
  page: number;
  pageSize: number;
}

export const adminTicketKeys = {
  all: ['admin', 'tickets'] as const,
  list: (f: AdminTicketFilters) => ['admin', 'tickets', 'list', f] as const,
  detail: (id: string) => ['admin', 'tickets', 'detail', id] as const,
  photo: (ticketId: string, photoId: string) => ['admin', 'tickets', 'photo', ticketId, photoId] as const,
};

function toQuery(f: AdminTicketFilters): string {
  const p = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
  if (f.status && f.status !== 'ALL') p.set('status', f.status);
  if (f.priority) p.set('priority', f.priority);
  if (f.productLine) p.set('productLine', f.productLine);
  if (f.q.trim()) p.set('q', f.q.trim());
  return p.toString();
}

export function useAdminTicketsQuery(filters: AdminTicketFilters, enabled = true) {
  return useQuery({
    queryKey: adminTicketKeys.list(filters),
    queryFn: async () => (await apiRequest<Paginated<AdminTicketSummary>>(`/admin/tickets?${toQuery(filters)}`)).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useAdminTicketQuery(ticketId: string, enabled = true) {
  return useQuery({
    queryKey: adminTicketKeys.detail(ticketId),
    queryFn: async () => (await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}`)).data,
    enabled: enabled && Boolean(ticketId),
  });
}

export function useAdminTicketPhotoUrl(ticketId: string, photoId: string) {
  return useQuery({
    queryKey: adminTicketKeys.photo(ticketId, photoId),
    queryFn: async () =>
      (await apiRequest<{ url: string; expiresInSeconds: number }>(`/admin/tickets/${ticketId}/photos/${photoId}/url`)).data
        .url,
    staleTime: 4 * 60_000,
  });
}

export function useAdminCancelTicket(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CancelTicketInput) =>
      (await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}/cancel`, { method: 'POST', body: JSON.stringify(input) }))
        .data,
    onSuccess: (ticket) => {
      qc.setQueryData(adminTicketKeys.detail(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'list'] });
    },
  });
}

/**
 * Live queue: refetches lists/details when a request is created or changes.
 * Returns the socket status and the ids changed in this session (for row highlights).
 */
export function useLiveAdminTickets(enabled: boolean, onEvent?: (e: AdminTicketRealtimeEvent) => void) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const [recentIds, setRecentIds] = useState<Record<string, number>>({});
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    return connectRealtime({
      onStatus: setStatus,
      onReady: () => void qc.invalidateQueries({ queryKey: adminTicketKeys.all }),
      events: {
        [REALTIME_EVENTS.adminTicketUpdated]: (payload) => {
          const e = payload as AdminTicketRealtimeEvent;
          setRecentIds((m) => ({ ...m, [e.ticketId]: Date.now() }));
          void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'list'] });
          void qc.invalidateQueries({ queryKey: adminTicketKeys.detail(e.ticketId) });
          onEventRef.current?.(e);
        },
      },
    });
  }, [enabled, qc]);

  return { status: enabled ? status : ('offline' as RealtimeStatus), recentIds };
}
