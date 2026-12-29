'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type {
  AccountSettings,
  AccountUpdateInput,
  ChangePasswordInput,
  PartnerChangeRequestInput,
  PartnerContactUpdateInput,
  AdminEngineerDetail,
  PartnerDashboard,
  PartnerInfoMessageRow,
  PartnerInsights,
  PartnerVerifyEngineerInput,
} from '@anexticket/shared';

/** Partner self-service: dashboard, company profile and account settings. */

export const partnerSelfKeys = {
  dashboard: ['partner', 'me', 'dashboard'] as const,
  dossier: ['partner', 'me', 'dossier'] as const,
  account: ['account', 'settings'] as const,
  insights: (days: number) => ['partner', 'me', 'insights', days] as const,
  engineer: (id: string) => ['partner', 'me', 'engineer', id] as const,
};

/** Performance charts for the last 7, 30 or 90 days. */
export function usePartnerInsightsQuery(days: number, enabled: boolean) {
  return useQuery({
    queryKey: partnerSelfKeys.insights(days),
    queryFn: async () => (await apiRequest<PartnerInsights>(`/partner/me/insights?days=${days}`)).data,
    enabled,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
}

/** Approve or reject one of your own engineers. */
export function usePartnerVerifyEngineer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ engineerId, ...body }: PartnerVerifyEngineerInput & { engineerId: string }) =>
      send<{ id: string; verificationStatus: string }>(`/partner/me/engineers/${engineerId}/verify`, 'POST', body),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: partnerSelfKeys.engineer(v.engineerId) });
      void qc.invalidateQueries({ queryKey: partnerSelfKeys.dashboard });
      void qc.invalidateQueries({ queryKey: partnerSelfKeys.dossier });
    },
  });
}

/** One of your engineers in full (KYC masked). */
export function usePartnerEngineerDetailQuery(id: string | null) {
  return useQuery({
    queryKey: partnerSelfKeys.engineer(id ?? ''),
    queryFn: async () => (await apiRequest<AdminEngineerDetail>(`/partner/me/engineers/${id}`)).data,
    enabled: Boolean(id),
  });
}

const send = async <T>(path: string, method: 'POST' | 'PATCH', body: unknown) =>
  (await apiRequest<T>(path, { method, body: JSON.stringify(body) })).data;

export function usePartnerDashboardQuery(enabled: boolean) {
  return useQuery({
    queryKey: partnerSelfKeys.dashboard,
    queryFn: async () => (await apiRequest<PartnerDashboard>('/partner/me/dashboard')).data,
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useUpdatePartnerContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PartnerContactUpdateInput) => send('/partner/me/contact', 'PATCH', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: partnerSelfKeys.dossier }),
  });
}

export function usePartnerChangeRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PartnerChangeRequestInput) =>
      send<PartnerInfoMessageRow>('/partner/me/change-requests', 'POST', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: partnerSelfKeys.dossier }),
  });
}

export function useAccountSettingsQuery(enabled: boolean) {
  return useQuery({
    queryKey: partnerSelfKeys.account,
    queryFn: async () => (await apiRequest<AccountSettings>('/account/settings')).data,
    enabled,
  });
}

export function useUpdateAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AccountUpdateInput) => send<AccountSettings>('/account/settings', 'PATCH', input),
    onSuccess: (data) => qc.setQueryData(partnerSelfKeys.account, data),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: ChangePasswordInput) => send<{ signedOut: true }>('/account/password', 'POST', input),
  });
}

/** Delivery result returned after adding an engineer or resending the invite (no password). */
export interface EngineerOnboardingEmailResult {
  sent: boolean;
  email: string;
  expiresAt: string;
}

/** Emails a fresh temporary password to an engineer who has not set their own password yet. */
export function useResendEngineerOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (engineerId: string) =>
      send<EngineerOnboardingEmailResult>(`/partner/me/engineers/${engineerId}/onboarding-email`, 'POST', {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: partnerSelfKeys.dashboard }),
  });
}
