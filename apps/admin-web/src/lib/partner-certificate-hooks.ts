'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type { PartnerCertificateDto } from '@anexticket/shared';

/** Authorized Service Partner certificates: admin (any partner) and partner desk (own). */

export type CertificateScope = { kind: 'admin'; partnerId: string } | { kind: 'partner' };

const basePath = (scope: CertificateScope) =>
  scope.kind === 'admin' ? `/admin/partners/${scope.partnerId}/certificates` : '/partner/me/certificates';

export const certificateKeys = {
  list: (scope: CertificateScope) =>
    scope.kind === 'admin' ? (['admin', 'partners', scope.partnerId, 'certificates'] as const) : (['partner', 'me', 'certificates'] as const),
};

export function usePartnerCertificatesQuery(scope: CertificateScope, enabled: boolean) {
  return useQuery({
    queryKey: certificateKeys.list(scope),
    queryFn: async () => (await apiRequest<PartnerCertificateDto[]>(basePath(scope))).data,
    enabled,
    staleTime: 30_000,
  });
}

export async function getPartnerCertificateDownloadUrl(scope: CertificateScope, certificateId: string) {
  return (await apiRequest<{ url: string; expiresInSeconds: number }>(`${basePath(scope)}/${certificateId}/download`)).data;
}

export function useReissuePartnerCertificate(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await apiRequest<PartnerCertificateDto>(`/admin/partners/${partnerId}/certificates`, { method: 'POST', body: '{}' })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: certificateKeys.list({ kind: 'admin', partnerId }) }),
  });
}
