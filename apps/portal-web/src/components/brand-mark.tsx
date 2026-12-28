/* eslint-disable @next/next/no-img-element -- static brand PNGs; next/image is unoptimized in this app */
import React from 'react';

const MARK_SIZE = { xs: 'h-7 w-7', sm: 'h-9 w-9', md: 'h-10 w-10', lg: 'h-11 w-11' } as const;

/** AnexGATE symbol as a round badge. White tile keeps the mark legible on dark / navy backgrounds. */
export function BrandMark({ size = 'md', className = '' }: { size?: keyof typeof MARK_SIZE; className?: string }) {
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-black/5 ${MARK_SIZE[size]} ${className}`}
    >
      <img src="/brand/anexgate-symbol-192.png" alt="" className="h-full w-full object-contain" />
    </span>
  );
}

/** Full AnexGATE logo with a product caption (expanded sidebar, drawers, auth pages). */
export function BrandLockup({ subtitle, small = false }: { subtitle?: string; small?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="inline-flex w-fit items-center rounded-lg bg-white px-1.5 py-1 dark:ring-1 dark:ring-line">
        <img src="/brand/anexgate-logo-full.png" alt="AnexGATE" className={small ? 'h-6 w-auto' : 'h-7 w-auto'} />
      </span>
      {subtitle && (
        <span className={`truncate font-semibold text-ink-500 ${small ? 'text-[10.5px]' : 'text-[11px]'}`}>
          {subtitle}
        </span>
      )}
    </span>
  );
}
