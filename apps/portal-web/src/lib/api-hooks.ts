'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, queryKeys } from '@anexticket/api-client';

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
