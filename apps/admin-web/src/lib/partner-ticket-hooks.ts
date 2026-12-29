'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import {
  REALTIME_EVENTS,
  type AssignEngineerInput,
  type ChangeEngineerInput,
  type ReturnToAdminInput,
  type Paginated,
  type PartnerTicketDetail,
  type PartnerTicketFilter,
  type PartnerTicketListQuery,
  type PartnerTicketRealtimeEvent,
  type PartnerTicketSummary,
} from '@anexticket/shared';

/** Partner desk (Phase 4b): requests allocated to this company and engineer assignment. */

export const partnerTicketKeys = {
  all: ['partner', 'tickets'] as const,
  list: (status: PartnerTicketFilter, page: number, filters: PartnerTicketExtraFilters = {}, pageSize = 25) =>
    ['partner', 'tickets', 'list', status, page, filters, pageSize] as const,
  detail: (id: string) => ['partner', 'tickets', 'detail', id] as const,
  photo: (ticketId: string, photoId: string) =>
    // Outside the ['…','tickets'] prefix: ticket invalidations must not refetch every signed URL.
    ['photo-url', 'partner', ticketId, photoId] as const,
};

/** Optional list filters beyond the status tab (all map 1:1 to API query params). */
export type PartnerTicketExtraFilters = Partial<
  Pick<PartnerTicketListQuery, 'q' | 'priority' | 'productLine' | 'engineerId' | 'sla' | 'from' | 'to'>
>;

export function partnerTicketsPath(
  status: PartnerTicketFilter,
  page: number,
  filters: PartnerTicketExtraFilters = {},
  pageSize = 25,
): string {
  const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
  for (const [k, v] of Object.entries(filters)) {
    if (v) params.set(k, String(v));
  }
  return `/partner/me/tickets?${params.toString()}`;
}

export function usePartnerTicketsQuery(
  status: PartnerTicketFilter,
  page: number,
  enabled = true,
  filters: PartnerTicketExtraFilters = {},
  pageSize = 25,
) {
  return useQuery({
    queryKey: partnerTicketKeys.list(status, page, filters, pageSize),
    queryFn: async () =>
      (await apiRequest<Paginated<PartnerTicketSummary>>(partnerTicketsPath(status, page, filters, pageSize))).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

/** Every matching row (page by page, 100 at a time) for a CSV download; stops at `cap`. */
export async function fetchAllPartnerTickets(
  status: PartnerTicketFilter,
  filters: PartnerTicketExtraFilters,
  cap = 2000,
): Promise<PartnerTicketSummary[]> {
  const rows: PartnerTicketSummary[] = [];
  for (let page = 1; rows.length < cap; page += 1) {
    const res = (await apiRequest<Paginated<PartnerTicketSummary>>(partnerTicketsPath(status, page, filters, 100))).data;
    rows.push(...res.items);
    if (res.items.length === 0 || page * res.pageSize >= res.total) break;
  }
  return rows.slice(0, cap);
}

export function usePartnerTicketQuery(ticketId: string, enabled = true) {
  return useQuery({
    queryKey: partnerTicketKeys.detail(ticketId),
    queryFn: async () =>
      (await apiRequest<PartnerTicketDetail>(`/partner/me/tickets/${ticketId}`)).data,
    enabled: enabled && Boolean(ticketId),
  });
}

export function usePartnerTicketPhotoUrl(ticketId: string, photoId: string) {
  return useQuery({
    queryKey: partnerTicketKeys.photo(ticketId, photoId),
    queryFn: async () =>
      (
        await apiRequest<{ url: string; expiresInSeconds: number }>(
          `/partner/me/tickets/${ticketId}/photos/${photoId}/url`,
        )
      ).data.url,
    staleTime: 4 * 60_000,
  });
}

export function useAssignEngineer(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AssignEngineerInput) =>
      (
        await apiRequest<PartnerTicketDetail>(`/partner/me/tickets/${ticketId}/assign-engineer`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(partnerTicketKeys.detail(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: ['partner', 'tickets', 'list'] });
    },
    onError: () => void qc.invalidateQueries({ queryKey: partnerTicketKeys.detail(ticketId) }),
  });
}

/** Phase 4e: hand the job to another engineer of your company. */
export function useChangeEngineer(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ChangeEngineerInput) =>
      (
        await apiRequest<PartnerTicketDetail>(`/partner/me/tickets/${ticketId}/change-engineer`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(partnerTicketKeys.detail(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: ['partner', 'tickets', 'list'] });
    },
    onError: () => void qc.invalidateQueries({ queryKey: partnerTicketKeys.detail(ticketId) }),
  });
}

/** Phase 4e: give the request back to AnexSECURE (you lose access to it). */
export function useReturnToAdmin(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ReturnToAdminInput) =>
      (
        await apiRequest<{ ticketId: string; returned: boolean }>(`/partner/me/tickets/${ticketId}/return`, {
          method: 'POST',
          body: JSON.stringify(input),
        })
      ).data,
    onSuccess: () => {
      qc.removeQueries({ queryKey: partnerTicketKeys.detail(ticketId) });
      void qc.invalidateQueries({ queryKey: ['partner', 'tickets', 'list'] });
    },
  });
}

/** Live desk: refetches when AnexSECURE allocates a request to you or one of yours changes. */
export function useLivePartnerTickets(enabled: boolean) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const [recentIds, setRecentIds] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!enabled) return;
    return connectRealtime({
      onStatus: setStatus,
      onReady: () => void qc.invalidateQueries({ queryKey: partnerTicketKeys.all }),
      events: {
        [REALTIME_EVENTS.partnerTicketUpdated]: (payload) => {
          const e = payload as PartnerTicketRealtimeEvent;
          if (e.eventType !== 'TICKET_REMOVED') setRecentIds((m) => ({ ...m, [e.ticketId]: Date.now() }));
          void qc.invalidateQueries({ queryKey: ['partner', 'tickets', 'list'] });
          void qc.invalidateQueries({ queryKey: partnerTicketKeys.detail(e.ticketId) });
        },
      },
    });
  }, [enabled, qc]);

  return { status: enabled ? status : ('offline' as RealtimeStatus), recentIds };
}
