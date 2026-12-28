'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import {
  PRODUCT_LINES,
  PRODUCT_LINE_LABELS,
  PRODUCT_LINE_SHORT_LABELS,
  productLineLabel,
  productLineShortLabel,
  type ProductLineOption,
} from '@anexticket/shared';

/** Built-in lines, shown until the live catalogue loads (or if it cannot be reached). */
const FALLBACK: ProductLineOption[] = PRODUCT_LINES.map((code, i) => ({
  code,
  name: PRODUCT_LINE_LABELS[code] ?? code,
  shortName: PRODUCT_LINE_SHORT_LABELS[code] ?? code,
  description: null,
  sortOrder: i + 1,
  isActive: true,
}));

export const productLinesKey = ['catalog', 'product-lines'] as const;

/** Names of admin-added lines, filled whenever the catalogue loads (read by PRODUCT_LABEL). */
const liveNames = new Map<string, string>();

export function liveProductName(code: string): string | undefined {
  return liveNames.get(code);
}

/**
 * Active product lines from Settings → Products. Every picker and filter uses this,
 * so a line an admin adds or switches off shows up (or disappears) everywhere.
 */
export function useProductLines() {
  const query = useQuery({
    queryKey: productLinesKey,
    queryFn: async () => {
      const lines = (await apiRequest<ProductLineOption[]>('/catalog/product-lines')).data;
      for (const l of lines) liveNames.set(l.code, l.name);
      return lines;
    },
    staleTime: 60_000,
  });
  const lines = query.data && query.data.length > 0 ? query.data : FALLBACK;
  return useMemo(
    () => ({
      lines,
      codes: lines.map((l) => l.code),
      isLoading: query.isPending,
      label: (code: string | null | undefined) => productLineLabel(code, lines),
      shortLabel: (code: string | null | undefined) => productLineShortLabel(code, lines),
    }),
    [lines, query.isPending],
  );
}

const DEFAULT_RANGES = [10, 25, 50];

/** Service range options (km) from Settings → Partner tiers & range. */
export function useServiceRanges(): number[] {
  const query = useQuery({
    queryKey: ['catalog', 'service-ranges'] as const,
    queryFn: async () => (await apiRequest<number[]>('/catalog/service-ranges')).data,
    staleTime: 60_000,
  });
  return query.data && query.data.length > 0 ? query.data : DEFAULT_RANGES;
}
