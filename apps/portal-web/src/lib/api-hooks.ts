'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, queryKeys } from '@anexticket/api-client';

export interface PincodeRow {
  pincode: string;
  officeName: string;
  district: string;
  state: string;
  stateCode?: string;
  latitude: number | null;
  longitude: number | null;
  block?: string | null;
  division?: string | null;
  branchType?: string | null;
  deliveryStatus?: string | null;
  source?: 'DB_CACHE' | 'INDIA_POST_LIVE';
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

export function usePublicPincodeLookupQuery(pincode: string, enabled = true) {
  const clean = pincode.trim();
  const isValid = /^\d{6}$/.test(clean);
  return useQuery({
    queryKey: ['geo', 'public', 'pincode', clean] as const,
    queryFn: async () =>
      (await apiRequest<PincodeRow[]>(`/geo/public/pincodes/${clean}`)).data,
    enabled: enabled && isValid,
    staleTime: 10 * 60_000,
    retry: 1,
  });
}
