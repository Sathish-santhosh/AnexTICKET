'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type {
  AccountSettings,
  AccountUpdateInput,
  ChangePasswordInput,
  PartnerChangeRequestInput,
  PartnerContactUpdateInput,
  PartnerDashboard,
  PartnerInfoMessageRow,
} from '@anexticket/shared';

/** Partner self-service: dashboard, company profile and account settings. */

export const partnerSelfKeys = {
  dashboard: ['partner', 'me', 'dashboard'] as const,
  dossier: ['partner', 'me', 'dossier'] as const,
  account: ['account', 'settings'] as const,
};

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
