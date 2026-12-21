'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Menu, X } from 'lucide-react';

export interface LandingSection {
  href: string;
  label: string;
}

/** Compact section menu for phones/tablets (the inline nav shows from `md` up). */
export function MobileSectionMenu({ sections }: { sections: readonly LandingSection[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative md:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="chrome-btn h-10 w-10 px-0"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="landing-mobile-menu"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
      {open && (
        <div
          id="landing-mobile-menu"
          className="absolute right-0 top-12 z-50 w-[min(16rem,calc(100vw-1.5rem))] animate-fade-up rounded-2xl border border-line bg-canvas-card p-2 shadow-panel"
        >
          <nav aria-label="Page sections">
            {sections.map((s) => (
              <a
                key={s.href}
                href={s.href}
                onClick={() => setOpen(false)}
                className="flex min-h-[44px] items-center justify-between rounded-xl px-3 text-sm font-semibold text-ink-900 transition hover:bg-sapphire-50"
              >
                {s.label}
                <ChevronRight className="h-4 w-4 text-ink-500" />
              </a>
            ))}
          </nav>
          <div className="my-1.5 border-t border-line" />
          <Link
            href="/login?tab=CUSTOMER&mode=register"
            onClick={() => setOpen(false)}
            className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-sapphire-900 transition hover:bg-sapphire-50"
          >
            Create Account
          </Link>
        </div>
      )}
    </div>
  );
}
