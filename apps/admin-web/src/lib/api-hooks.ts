'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

export function useAuditLogsQuery(action = '', page = 1, limit = 50) {
  const qs = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    ...(action.trim() ? { action: action.trim() } : {}),
  }).toString();

  return useQuery({
    queryKey: queryKeys.admin.auditLogs(page, limit, action),
    queryFn: async () => (await apiRequest<AuditRow[]>(`/admin/audit-logs?${qs}`)).data,
  });
}

export function useVerifyAuditChainMutation() {
  return useMutation({
    mutationFn: async () =>
      (await apiRequest<{ valid: boolean; checked: number }>('/admin/audit-logs/verify')).data,
  });
}

export function useAdminUsersQuery(page = 1, limit = 50) {
  return useQuery({
    queryKey: queryKeys.admin.users(page, limit),
    queryFn: async () =>
      (await apiRequest<UserRow[]>(`/admin/users?page=${page}&limit=${limit}`)).data,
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
