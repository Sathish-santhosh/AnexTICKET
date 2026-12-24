'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type { AccountSettings, AccountUpdateInput, ChangePasswordInput } from '@anexticket/shared';

/** Account settings any signed-in portal user (customer or engineer) can change. */

export const accountKeys = { settings: ['account', 'settings'] as const };

export function useAccountSettings(enabled = true) {
  return useQuery({
    queryKey: accountKeys.settings,
    queryFn: async () => (await apiRequest<AccountSettings>('/account/settings')).data,
    enabled,
  });
}

export function useUpdateAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AccountUpdateInput) =>
      (await apiRequest<AccountSettings>('/account/settings', { method: 'PATCH', body: JSON.stringify(input) })).data,
    onSuccess: (data) => {
      qc.setQueryData(accountKeys.settings, data);
      // The customer profile shows the same name and language
      void qc.invalidateQueries({ queryKey: ['customer', 'profile'] });
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (input: ChangePasswordInput) =>
      (await apiRequest<{ signedOut: true }>('/account/password', { method: 'POST', body: JSON.stringify(input) })).data,
  });
}
