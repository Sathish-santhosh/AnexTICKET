'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, MapPin, AlertCircle } from 'lucide-react';
import { PincodeRow, usePublicPincodeLookupQuery } from '@/lib/api-hooks';

interface PincodeLookupFeedbackProps {
  pincode: string;
  onResolved?: (record: PincodeRow) => void;
  onOfficeSelected?: (record: PincodeRow) => void;
  compact?: boolean;
}

export function PincodeLookupFeedback({
  pincode,
  onResolved,
  onOfficeSelected,
  compact = false,
}: PincodeLookupFeedbackProps) {
  const clean = pincode.trim();
  const isSixDigits = /^\d{6}$/.test(clean);
  const query = usePublicPincodeLookupQuery(clean, isSixDigits);
  const [selectedOffice, setSelectedOffice] = useState('');
  const lastAppliedPinRef = useRef('');

  useEffect(() => {
    if (!isSixDigits) {
      lastAppliedPinRef.current = '';
      setSelectedOffice('');
      return;
    }
    if (query.data && query.data.length > 0 && lastAppliedPinRef.current !== clean) {
      lastAppliedPinRef.current = clean;
      const primary = query.data[0];
      setSelectedOffice(primary.officeName);
      onResolved?.(primary);
    }
  }, [clean, isSixDigits, query.data, onResolved]);

  if (!isSixDigits) return null;

  if (query.isFetching) {
    return (
      <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-navy-900">
        <Loader2 className="h-3 w-3 animate-spin" />
        Fetching exact address from India Post…
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-coral-600">
        <AlertCircle className="h-3 w-3 shrink-0" />
        Postal lookup unreachable — you can still enter City &amp; State manually.
      </div>
    );
  }

  if (query.data && query.data.length === 0) {
    return (
      <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-signalRed-600">
        <AlertCircle className="h-3 w-3 shrink-0" />
        Pincode {clean} was not found in India Post records.
      </div>
    );
  }

  const offices = query.data ?? [];
  if (offices.length === 0) return null;

  const active = offices.find((o) => o.officeName === selectedOffice) ?? offices[0];

  return (
    <div
      className={`mt-1.5 rounded-lg border border-signalGreen-500/30 bg-signalGreen-50 ${
        compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
      } text-[10px] text-ink-800`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-semibold text-signalGreen-700">
          <CheckCircle2 className="h-3 w-3 shrink-0 text-signalGreen-600" />
          {active.officeName}, {active.district}, {active.state}
          {offices.length > 1 ? ` · ${offices.length} areas found` : ''}
        </span>
        {active.latitude != null && active.longitude != null && (
          <span className="inline-flex items-center gap-0.5 font-mono text-[9px] text-ink-500">
            <MapPin className="h-2.5 w-2.5" />
            {active.latitude.toFixed(3)}, {active.longitude.toFixed(3)}
          </span>
        )}
      </div>

      {offices.length > 1 && (
        <div className="mt-1.5 flex items-center gap-2">
          <label className="shrink-0 font-semibold text-ink-600">Area:</label>
          <select
            value={selectedOffice || active.officeName}
            onChange={(e) => {
              const name = e.target.value;
              setSelectedOffice(name);
              const match = offices.find((o) => o.officeName === name);
              if (match) onOfficeSelected?.(match);
            }}
            className="w-full rounded-md border border-line bg-canvas-card px-2 py-1 text-[10px] font-medium text-ink-900 focus:border-navy-900 focus:outline-none"
          >
            {offices.map((o) => (
              <option key={o.officeName} value={o.officeName}>
                {o.officeName}
                {o.branchType ? ` (${o.branchType.replace(' Post Office', '')})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
