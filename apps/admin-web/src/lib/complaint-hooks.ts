'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type {
  AcknowledgeComplaintInput,
  AdminComplaintDto,
  AdminComplaintSummary,
  Paginated,
  ResolveComplaintInput,
} from '@anexticket/shared';
import { adminTicketKeys } from '@/lib/ticket-hooks';

/** Phase 4f: AnexSECURE support complaint queue (acknowledge in 48 h, resolve in 7 days). */

export type ComplaintStatusFilter = 'UNRESOLVED' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'ALL';

export interface ComplaintFilters {
  status: ComplaintStatusFilter;
  overdue: boolean;
  q?: string;
  category?: string;
  page: number;
  pageSize: number;
}

export const complaintKeys = {
  all: ['admin', 'complaints'] as const,
  list: (f: ComplaintFilters) => ['admin', 'complaints', 'list', f] as const,
};

export function useAdminComplaintsQuery(filters: ComplaintFilters, enabled = true) {
  return useQuery({
    queryKey: complaintKeys.list(filters),
    queryFn: async () => {
      const p = new URLSearchParams({
        status: filters.status,
        page: String(filters.page),
        pageSize: String(filters.pageSize),
      });
      if (filters.overdue) p.set('overdue', 'true');
      if (filters.q) p.set('q', filters.q);
      if (filters.category) p.set('category', filters.category);
      return (await apiRequest<Paginated<AdminComplaintDto>>(`/admin/complaints?${p.toString()}`)).data;
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

/** `days` adds the dashboard window block (`period`); the complaints page leaves it out. */
export function useAdminComplaintSummaryQuery(enabled = true, days?: number) {
  return useQuery({
    queryKey: [...complaintKeys.all, 'summary', days ?? null] as const,
    queryFn: async () => (await apiRequest<AdminComplaintSummary>(`/admin/complaints/summary${days ? `?days=${days}` : ''}`)).data,
    enabled,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

function useComplaintMutation<TVars>(
  ticketId: string,
  request: (vars: TVars) => Promise<AdminComplaintDto>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: complaintKeys.all });
      void qc.invalidateQueries({ queryKey: adminTicketKeys.detail(ticketId) });
      void qc.invalidateQueries({ queryKey: ['admin', 'tickets', 'list'] });
    },
  });
}

export function useAcknowledgeComplaint(ticketId: string) {
  return useComplaintMutation(ticketId, async ({ id, input }: { id: string; input: AcknowledgeComplaintInput }) =>
    (
      await apiRequest<AdminComplaintDto>(`/admin/complaints/${id}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data,
  );
}

export function useResolveComplaint(ticketId: string) {
  return useComplaintMutation(ticketId, async ({ id, input }: { id: string; input: ResolveComplaintInput }) =>
    (
      await apiRequest<AdminComplaintDto>(`/admin/complaints/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data,
  );
}
