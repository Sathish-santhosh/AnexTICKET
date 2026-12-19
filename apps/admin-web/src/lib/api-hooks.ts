'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminPartnerRow } from '@anexticket/shared';
import { apiRequest, checkApiReady, queryKeys } from '@anexticket/api-client';

export interface OverviewResponse {
  counts: {
    users: number;
    activePartners: number;
    serviceCategories: number;
    issueTypes: number;
    pincodesLoaded: number;
    auditRecords: number;
  };
  recentAudits: Array<{
    id: string;
    action: string;
    entity: string;
    entityId: string | null;
    createdAt: string;
    actor: { fullName: string; userType: string } | null;
  }>;
}

export interface SettingItem {
  key: string;
  description: string | null;
  value: Record<string, unknown>;
  version: number;
}

export interface MasterDataResponse {
  slaPolicies: Array<{
    id: string;
    priority: string;
    assignWithinMinutes: number;
    reachWithinMinutes: number;
    completeWithinMinutes: number;
    reminderAfterMinutes: number;
    escalateAfterMinutes: number;
    calendar: string;
  }>;
  dispatchPolicies: Array<{
    id: string;
    waveNo: number;
    minRadiusKm: number;
    maxRadiusKm: number;
    maxPartners: number;
    windowMinutes: number;
  }>;
  settings: SettingItem[];
}

export interface AuditRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  reason: string | null;
  ipAddress: string | null;
  prevHash: string;
  rowHash: string;
  createdAt: string;
  actor: { fullName: string; email: string | null } | null;
}

export interface UserRow {
  id: string;
  userType: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  status: string;
  mfaEnabled: boolean;
  sessionEpoch: number;
  roles: string[];
  partner: { legalName: string; tier: string } | null;
}

export function useApiHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health.ready,
    queryFn: checkApiReady,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}

export function useAdminOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.admin.overview,
    queryFn: async () => (await apiRequest<OverviewResponse>('/admin/overview')).data,
    enabled,
  });
}

export function useMasterDataQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.settings.masterData,
    queryFn: async () => (await apiRequest<MasterDataResponse>('/settings/master-data')).data,
    enabled,
  });
}

export function useAuditLogsQuery(action = '', page = 1, limit = 50, enabled = true) {
  const qs = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    ...(action.trim() ? { action: action.trim() } : {}),
  }).toString();

  return useQuery({
    queryKey: queryKeys.admin.auditLogs(page, limit, action),
    queryFn: async () => (await apiRequest<AuditRow[]>(`/admin/audit-logs?${qs}`)).data,
    enabled,
  });
}

export function useVerifyAuditChainMutation() {
  return useMutation({
    mutationFn: async () =>
      (await apiRequest<{ valid: boolean; checked: number }>('/admin/audit-logs/verify')).data,
  });
}

export function useAdminUsersQuery(page = 1, limit = 50, enabled = true) {
  return useQuery({
    queryKey: queryKeys.admin.users(page, limit),
    queryFn: async () =>
      (await apiRequest<UserRow[]>(`/admin/users?page=${page}&limit=${limit}`)).data,
    enabled,
  });
}

export function useSuspendUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) =>
      (
        await apiRequest(`/admin/users/${userId}/suspend`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useReactivateUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      (await apiRequest(`/admin/users/${userId}/reactivate`, { method: 'POST' })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useUpdateSettingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: Record<string, unknown> }) =>
      (
        await apiRequest(`/admin/settings/${key}`, {
          method: 'PUT',
          body: JSON.stringify({ value }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.settings.masterData });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export interface PincodeRow {
  pincode: string;
  officeName: string;
  district: string;
  state: string;
  latitude: number;
  longitude: number;
}

export function usePincodeSearchQuery(query: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.geo.pincodes(query),
    queryFn: async () =>
      (await apiRequest<PincodeRow[]>(`/geo/pincodes?q=${encodeURIComponent(query.trim())}`)).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useAdminPartnersQuery(status = 'ALL', enabled = true) {
  const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  return useQuery({
    queryKey: ['admin', 'partners', status] as const,
    queryFn: async () =>
      (
        await apiRequest<{ items: AdminPartnerRow[]; pendingCount: number }>(
          `/admin/partners${qs}`,
        )
      ).data,
    enabled,
  });
}

export function useCreatePartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Record<string, unknown>) =>
      (
        await apiRequest<AdminPartnerRow>('/admin/partners', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useApprovePartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      partnerId,
      tier = 'C',
      maxOpenTickets = 10,
      maxRadiusKm,
    }: {
      partnerId: string;
      tier?: 'A' | 'B' | 'C';
      maxOpenTickets?: number;
      maxRadiusKm?: number;
    }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/approve`, {
          method: 'POST',
          body: JSON.stringify({ tier, maxOpenTickets, maxRadiusKm }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useRejectPartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ partnerId, reason }: { partnerId: string; reason: string }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}
