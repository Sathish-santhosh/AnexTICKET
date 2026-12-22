'use client';

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin, Search } from 'lucide-react';
import { PincodeListSkeleton } from '@/components/skeleton';
import { usePincodeSearchQuery } from '@/lib/api-hooks';
import { usePortalUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';

/** Pincode coverage lookup (India Post + PostGIS cache) shown on the portal dashboard. */
export function CoverageSearch({
  isCustomer,
  enabled,
  className = '',
}: {
  isCustomer: boolean;
  enabled: boolean;
  className?: string;
}) {
  const { pincodeQuery, setPincodeQuery } = usePortalUiStore();
  const debouncedPincodeQuery = useDebouncedValue(pincodeQuery, 280);
  const [pinPage, setPinPage] = useState(1);
  const [pinPageSize, setPinPageSize] = useState(5);
  const pincodesQuery = usePincodeSearchQuery(debouncedPincodeQuery, enabled);

  useEffect(() => {
    setPinPage(1);
  }, [debouncedPincodeQuery]);

  const pinRows = pincodesQuery.data ?? [];
  const pinTotalPages = Math.max(1, Math.ceil(pinRows.length / pinPageSize));
  const safePinPage = Math.min(pinPage, pinTotalPages);
  const pagedPins = pinRows.slice((safePinPage - 1) * pinPageSize, safePinPage * pinPageSize);

  return (
    <section className={`glass-panel bento-enter stagger-3 p-6 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-5 w-5 text-royal-700" />
          <h2 className="text-base font-bold text-ink-950">
            {isCustomer ? 'Check AnexSECURE On-Site Coverage' : 'Assigned Area Pincode Lookup'}
          </h2>
        </div>
        {pincodesQuery.data && pincodesQuery.data.length > 0 && (
          <span className="rounded-full bg-navy-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-navy-900">
            {pincodesQuery.data.length} found
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-500">
        {isCustomer
          ? 'Type any 6-digit Indian pincode or city to confirm AnexSECURE field support availability.'
          : 'Search any Indian pincode, locality, or city with live postal verification.'}
      </p>
      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
        <input
          value={pincodeQuery}
          onChange={(e) => setPincodeQuery(e.target.value)}
          placeholder="Search pincode, area, or city (e.g. 560001, Bengaluru, Jaipur)…"
          className="search-pill"
        />
      </div>
      <div className="mt-4 overflow-hidden rounded-2xl border border-line-soft/80 bg-white/50">
        <div className="divide-y divide-line-soft">
          {pagedPins.map((p) => (
            <div
              key={`${p.pincode}-${p.officeName}`}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition hover:bg-white/80"
            >
              <div className="min-w-0">
                <span className="font-mono font-bold text-royal-700">{p.pincode}</span>{' '}
                <span className="font-semibold text-ink-950">{p.officeName}</span>
                <div className="text-ink-500">
                  {p.district}, {p.state}
                </div>
              </div>
              <div className="shrink-0 rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-[10px] text-ink-500 ring-1 ring-line-soft">
                {p.latitude != null && p.longitude != null
                  ? `${p.latitude.toFixed(3)}, ${p.longitude.toFixed(3)}`
                  : 'India Post'}
              </div>
            </div>
          ))}
          {pincodesQuery.isError && (
            <div className="p-3 text-xs font-medium text-signalRed-700">
              Unable to load coverage pincodes: {pincodesQuery.error.message}
            </div>
          )}
          {(!enabled || pincodesQuery.isPending) && (
            <div className="p-3">
              <PincodeListSkeleton rows={4} />
            </div>
          )}
          {enabled && !pincodesQuery.isPending && !pincodesQuery.isError && pinRows.length === 0 && (
            <div className="py-6 text-center text-xs text-ink-500">No matching pincodes found.</div>
          )}
        </div>
        {pinRows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft bg-white/60 px-3.5 py-2 text-[11px] text-ink-500">
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                Page <strong className="text-ink-950">{safePinPage}</strong> / {pinTotalPages} (
                {pinRows.length})
              </span>
              <select
                value={pinPageSize}
                onChange={(e) => {
                  setPinPageSize(Number(e.target.value));
                  setPinPage(1);
                }}
                aria-label="Rows per page"
                className="rounded-md border border-line bg-white px-1.5 py-0.5 text-[11px] font-semibold text-ink-900"
              >
                {[5, 10, 20].map((s) => (
                  <option key={s} value={s}>
                    {s}/page
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePinPage <= 1}
                onClick={() => setPinPage((p) => Math.max(1, p - 1))}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white text-ink-700 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={safePinPage >= pinTotalPages}
                onClick={() => setPinPage((p) => Math.min(pinTotalPages, p + 1))}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white text-ink-700 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
