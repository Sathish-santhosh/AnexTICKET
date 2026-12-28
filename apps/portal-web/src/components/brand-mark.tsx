/* eslint-disable @next/next/no-img-element -- static brand PNGs; next/image is unoptimized in this app */
import React from 'react';

const MARK_SIZE = { xs: 'h-7 w-7', sm: 'h-9 w-9', md: 'h-10 w-10', lg: 'h-11 w-11' } as const;

/** AnexGATE symbol as a round badge. White tile keeps the mark legible on dark / navy backgrounds.
 *  96 px source (≈9 KB) covers every size here at 2× density. */
export function BrandMark({ size = 'md', className = '' }: { size?: keyof typeof MARK_SIZE; className?: string }) {
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-black/5 ${MARK_SIZE[size]} ${className}`}
    >
      <img
        src="/brand/anexgate-symbol-96.png"
        alt=""
        width={96}
        height={96}
        decoding="async"
        className="h-full w-full object-contain"
      />
    </span>
  );
}

/** Full AnexGATE logo, optional caption (expanded sidebar, drawers, auth pages).
 *  355×96 source (≈22 KB, was 122 KB) is 2× the largest display height. */
export function BrandLockup({ subtitle, small = false }: { subtitle?: string; small?: boolean }) {
  // Without a caption the logo carries the header on its own, so it gets a little more height.
  const h = subtitle ? (small ? 'h-6' : 'h-7') : small ? 'h-7' : 'h-9';
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="inline-flex w-fit items-center rounded-lg bg-white px-2 py-1 dark:ring-1 dark:ring-line">
        <img
          src="/brand/anexgate-logo-96.png"
          alt="AnexGATE"
          width={355}
          height={96}
          decoding="async"
          className={`${h} w-auto`}
        />
      </span>
      {subtitle && (
        <span className={`truncate font-semibold text-ink-500 ${small ? 'text-[10.5px]' : 'text-[11px]'}`}>
          {subtitle}
        </span>
      )}
    </span>
  );
}
