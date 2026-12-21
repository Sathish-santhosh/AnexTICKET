import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, MapPinOff, Radar, ShieldCheck } from 'lucide-react';

export default function AdminNotFound() {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-5 sm:p-8">
      <div className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-navy-900/[0.06] blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-tealBrand-500/10 blur-3xl" />
      <div className="pointer-events-none absolute right-1/4 top-1/4 h-56 w-56 rounded-full bg-coral-500/[0.07] blur-3xl" />

      <div className="glass-panel relative w-full max-w-2xl overflow-hidden p-7 sm:p-10">
        {/* Top console status bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-navy-900 to-royal-600 text-white shadow-royal">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-xs font-bold tracking-tight text-ink-950">AnexTicket Ops</span>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-coral-500/30 bg-coral-50 px-3 py-1 font-mono text-[10px] font-bold text-coral-600">
            TICKET #404 · ETA: NEVER
          </div>
        </div>

        {/* Animated Radar Sweep Illustration */}
        <div className="mx-auto mt-6 flex flex-col items-center">
          <div className="relative h-48 w-full max-w-md rounded-2xl border border-line-soft bg-gradient-to-b from-navy-50 via-canvas-muted to-tealBrand-50 p-4 shadow-inner">
            <svg
              viewBox="0 0 380 155"
              className="h-full w-full"
              role="img"
              aria-label="Animated operations radar scanning for a missing route"
            >
              <defs>
                <radialGradient id="radarFill" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="var(--teal)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="rgb(var(--navy-rgb))" stopOpacity="0.08" />
                </radialGradient>
              </defs>

              {/* Radar circles centered at (190, 78) */}
              <g transform="translate(190, 78)">
                <circle r="64" fill="url(#radarFill)" stroke="rgb(var(--navy-rgb))" strokeWidth="1.5" strokeOpacity="0.28" />
                <circle r="44" fill="none" stroke="var(--teal)" strokeWidth="1" strokeDasharray="4 4" strokeOpacity="0.55" />
                <circle r="24" fill="none" stroke="rgb(var(--navy-rgb))" strokeWidth="1" strokeOpacity="0.25" />
                <line x1="-64" y1="0" x2="64" y2="0" stroke="rgb(var(--navy-rgb))" strokeOpacity="0.16" />
                <line x1="0" y1="-64" x2="0" y2="64" stroke="rgb(var(--navy-rgb))" strokeOpacity="0.16" />

                {/* Sweeping wedge */}
                <g style={{ animation: 'radar-spin 3.4s linear infinite' }}>
                  <path d="M 0 0 L 0 -64 A 64 64 0 0 1 55 -32 Z" fill="var(--teal)" fillOpacity="0.26" />
                  <line x1="0" y1="0" x2="0" y2="-64" stroke="rgb(var(--navy-rgb))" strokeWidth="2.2" strokeLinecap="round" />
                </g>

                {/* Center Hub */}
                <circle r="6" fill="rgb(var(--navy-rgb))" />
                <circle r="2.5" fill="var(--card)" />
              </g>

              {/* Elusive blinking lost-route blip */}
              <g transform="translate(232, 46)" style={{ animation: 'blip-pop 1.9s ease-in-out infinite' }}>
                <circle r="10" fill="var(--orange)" fillOpacity="0.22" />
                <circle r="4" fill="var(--orange)" />
              </g>

              {/* Floating "?" markers */}
              <g style={{ animation: 'float-bob 2.5s ease-in-out infinite' }}>
                <rect x="64" y="34" width="66" height="24" rx="8" fill="var(--card)" stroke="var(--line)" />
                <text x="97" y="50" textAnchor="middle" fill="rgb(var(--navy-rgb))" fontSize="10" fontWeight="700" fontFamily="monospace">
                  10 km: 0
                </text>
              </g>
              <g style={{ animation: 'float-bob 3s ease-in-out infinite 0.6s' }}>
                <rect x="52" y="96" width="72" height="24" rx="8" fill="var(--card)" stroke="var(--line)" />
                <text x="88" y="112" textAnchor="middle" fill="var(--teal)" fontSize="10" fontWeight="700" fontFamily="monospace">
                  50 km: 0
                </text>
              </g>
              <g style={{ animation: 'float-bob 2.8s ease-in-out infinite 0.3s' }}>
                <rect x="262" y="88" width="78" height="24" rx="8" fill="var(--red-50)" stroke="var(--orange)" strokeOpacity="0.55" />
                <text x="301" y="104" textAnchor="middle" fill="var(--red-ink)" fontSize="10" fontWeight="700" fontFamily="monospace">
                  500 km: ??
                </text>
              </g>
            </svg>
          </div>

          {/* Big 404 with spinning radar "0" */}
          <div className="mt-6 flex items-center justify-center gap-2 font-mono text-6xl font-black tracking-tight text-navy-900 sm:text-7xl">
            <span>4</span>
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border-4 border-navy-900 bg-gradient-to-br from-tealBrand-50 to-white shadow-soft sm:h-16 sm:w-16">
              <Radar
                className="h-7 w-7 text-tealBrand-600 sm:h-8 sm:w-8"
                style={{ animation: 'radar-spin 6s linear infinite' }}
              />
            </span>
            <span>4</span>
          </div>

          <h1 className="mt-4 text-center text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
            We scanned a 500 km radius. Still no page found.
          </h1>
          <p className="mt-2 max-w-md text-center text-sm leading-relaxed text-ink-700">
            Looks like this route was dispatched to the Bermuda Triangle. Don&apos;t worry — it has
            been logged in our imaginary audit ledger.
          </p>

          <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-line bg-canvas-well px-3.5 py-2 text-xs font-medium text-ink-700">
            <MapPinOff className="h-4 w-4 text-coral-500" />
            <span>
              Escalation Status: <strong className="font-mono text-navy-900">AUTO_CONFUSED</strong>
            </span>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/" className="btn-royal px-5 py-2.5 text-xs">
              <ArrowLeft className="h-4 w-4" /> Back to Command Center
            </Link>
            <Link href="/partner" className="btn-ghost px-5 py-2.5 text-xs">
              <Building2 className="h-4 w-4" /> Partner Desk
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
