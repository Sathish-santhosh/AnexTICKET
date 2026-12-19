import React from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton rounded-md ${className}`} />;
}

export function TableRowsSkeleton({
  rows = 5,
  cols = 6,
  columnWidths,
}: {
  rows?: number;
  cols?: number;
  columnWidths?: string[];
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={`sk-row-${rowIdx}`} aria-hidden="true">
          {Array.from({ length: cols }).map((__, colIdx) => (
            <td key={`sk-cell-${rowIdx}-${colIdx}`} className="p-3">
              <Skeleton
                className={`h-4 ${columnWidths?.[colIdx] ?? (colIdx === 0 ? 'w-32' : 'w-20')}`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function PincodeListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={`sk-pin-${idx}`}
          aria-hidden="true"
          className="flex items-center justify-between py-2.5"
        >
          <div className="space-y-1.5">
            <Skeleton className="h-3.5 w-44" />
            <Skeleton className="h-3 w-28" />
          </div>
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </>
  );
}

export function PolicyCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={`sk-policy-${idx}`} aria-hidden="true" className="glass-panel flex flex-col gap-3 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
            <Skeleton className="h-5 w-10 rounded-md" />
          </div>
          <Skeleton className="h-[156px] w-full rounded-xl" />
          <div className="flex justify-end">
            <Skeleton className="h-9 w-28 rounded-xl" />
          </div>
        </div>
      ))}
    </>
  );
}
