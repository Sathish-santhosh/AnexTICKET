'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';

const STEPS = ['Checking your sign-in', 'Loading your workspace', 'Almost there'] as const;

/**
 * Full-screen "verifying session" splash shown while the shell restores the signed-in user
 * (hard refresh / first load). Brand mark in an orbiting ring, step text that moves on, and an
 * indeterminate progress bar. Every motion stops under prefers-reduced-motion / .reduce-motion.
 */
export function SessionSplash({ label = 'Verifying session' }: { label?: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 1400);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div className="splash-root relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-canvas" role="status" aria-live="polite">
      <div className="splash-orb splash-orb-a" aria-hidden="true" />
      <div className="splash-orb splash-orb-b" aria-hidden="true" />
      <div className="splash-grid" aria-hidden="true" />

      <div className="splash-card relative flex w-[min(92vw,340px)] flex-col items-center gap-5 rounded-[28px] border border-line bg-canvas-card/80 px-8 py-9 text-center shadow-panel backdrop-blur-xl">
        <div className="relative flex h-[104px] w-[104px] items-center justify-center">
          <span className="splash-ring" aria-hidden="true" />
          <span className="splash-ring splash-ring-2" aria-hidden="true" />
          <span className="splash-pulse" aria-hidden="true" />
          <BrandMark size="lg" className="splash-mark relative h-16 w-16 ring-4 ring-canvas-card" />
        </div>
        <div>
          <div className="text-[15px] font-extrabold tracking-[-0.01em] text-ink-950">{label}</div>
          <div key={step} className="splash-step mt-1 text-[12.5px] font-semibold text-ink-500">
            {STEPS[step]}…
          </div>
        </div>
        <div className="splash-bar h-1.5 w-full overflow-hidden rounded-full bg-canvas-well" aria-hidden="true">
          <span className="splash-bar-fill block h-full w-2/5 rounded-full" />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-400">
          <ShieldCheck className="h-3.5 w-3.5 text-tealBrand-600" aria-hidden="true" /> Encrypted connection · AnexSECURE
        </div>
      </div>
    </div>
  );
}
