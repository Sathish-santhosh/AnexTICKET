'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import {
  REALTIME_EVENTS,
  type AdminCompletionOverrideInput,
  type AdminTicketDetail,
  type AdminTicketRealtimeEvent,
  type AdminTicketSummary,
  type AllocateTicketInput,
  type CancelTicketInput,
  type PartnerCandidatesResponse,
  type Paginated,
  type Priority,
  type ProductLine,
  type ReallocateTicketInput,
} from '@anexticket/shared';

/** Admin service-request queue: triage, partner allocation (Phase 4a) and cancel. */

export interface AdminTicketFilters {
  status: string; // 'OPEN' | 'ALL' | a TicketStatus
  priority: Priority | '';
  productLine: ProductLine | '';
  /** BREACHED: only requests whose running SLA clock is past due. */
  sla?: '' | 'BREACHED';
  q: string;
  page: number;
  pageSize: number;
}

export const adminTicketKeys = {
  all: ['admin', 'tickets'] as const,
  list: (f: AdminTicketFilters) => ['admin', 'tickets', 'list', f] as const,
  detail: (id: string) => ['admin', 'tickets', 'detail', id] as const,
  // Outside the ['…','tickets'] prefix: ticket invalidations must not refetch every signed URL.
  photo: (ticketId: string, photoId: string) => ['photo-url', 'admin', ticketId, photoId] as const,
  candidates: (id: string, includeIneligible: boolean) =>
    ['admin', 'tickets', 'candidates', id, includeIneligible] as const,
};

function toQuery(f: AdminTicketFilters): string {
  const p = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
  if (f.status && f.status !== 'ALL') p.set('status', f.status);
  if (f.priority) p.set('priority', f.priority);
  if (f.productLine) p.set('productLine', f.productLine);
  if (f.sla) p.set('sla', f.sla);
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

/**
 * After a ticket mutation: refresh queue lists plus the views that aggregate tickets
 * (Control Centre, ops dashboard/map, home overview), otherwise they show stale counts.
 */
function invalidateTicketViews(qc: ReturnType<typeof useQueryClient>): void {
  void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'list'] });
  void qc.invalidateQueries({ queryKey: ['admin', 'ops'] });
  void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
}

export function useAdminCancelTicket(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CancelTicketInput) =>
      (await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}/cancel`, { method: 'POST', body: JSON.stringify(input) }))
        .data,
    onSuccess: (ticket) => {
      qc.setQueryData(adminTicketKeys.detail(ticketId), ticket);
      invalidateTicketViews(qc);
    },
  });
}

/** Completes a request awaiting the customer OTP without it (Phase 4c; reason audited). */
export function useCompleteOverride(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminCompletionOverrideInput) =>
      (
        await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}/complete-override`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(adminTicketKeys.detail(ticketId), ticket);
      invalidateTicketViews(qc);
    },
  });
}

/** Nearby partners for a request in triage (eligible first; ineligible with reasons on request). */
export function usePartnerCandidates(ticketId: string, includeIneligible: boolean, enabled = true) {
  return useQuery({
    queryKey: adminTicketKeys.candidates(ticketId, includeIneligible),
    queryFn: async () =>
      (
        await apiRequest<PartnerCandidatesResponse>(
          `/admin/tickets/${ticketId}/partner-candidates?includeIneligible=${includeIneligible}`,
        )
      ).data,
    enabled: enabled && Boolean(ticketId),
    // Capacity changes as other admins allocate: keep it fresh
    staleTime: 15_000,
  });
}

/** Phase 4e: move an allocated request to another partner. */
export function useReallocateTicket(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ReallocateTicketInput) =>
      (
        await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}/reallocate`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(adminTicketKeys.detail(ticketId), ticket);
      invalidateTicketViews(qc);
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'candidates'] });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: adminTicketKeys.detail(ticketId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'candidates', ticketId] });
    },
  });
}

export function useAllocateTicket(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AllocateTicketInput) =>
      (
        await apiRequest<AdminTicketDetail>(`/admin/tickets/${ticketId}/allocate`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(adminTicketKeys.detail(ticketId), ticket);
      invalidateTicketViews(qc);
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'candidates'] });
    },
    onError: () => {
      // Someone else may have allocated it, or the partner filled up: show fresh data
      void qc.invalidateQueries({ queryKey: adminTicketKeys.detail(ticketId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'candidates', ticketId] });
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
