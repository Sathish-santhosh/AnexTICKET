import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Camera, Fingerprint, Flame, ShieldCheck } from 'lucide-react';

export default function PortalNotFound() {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-5 sm:p-8">
      {/* Ambient soft-pearl brand blobs */}
      <div className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-navy-900/[0.06] blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-tealBrand-500/10 blur-3xl" />
      <div className="pointer-events-none absolute bottom-1/3 left-1/4 h-56 w-56 rounded-full bg-coral-500/[0.07] blur-3xl" />

      <div className="glass-panel relative w-full max-w-2xl overflow-hidden p-7 sm:p-10">
        {/* Top subtle diagnostic bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-navy-900 to-royal-600 text-white shadow-royal">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-xs font-bold tracking-tight text-ink-950">AnexTicket</span>
            <span className="text-[10px] font-semibold text-ink-500">by AnexGATE</span>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-signalRed-500/25 bg-signalRed-50 px-3 py-1 font-mono text-[10px] font-bold text-signalRed-700">
            <span
              className="h-2 w-2 rounded-full bg-signalRed-600"
              style={{ animation: 'rec-blink 1.1s steps(2, start) infinite' }}
            />
            CAM_04 · NO SIGNAL
          </div>
        </div>

        {/* Animated CCTV + Lost Signal Illustration */}
        <div className="relative mx-auto mt-6 flex flex-col items-center">
          <div className="relative h-48 w-full max-w-md rounded-2xl border border-line-soft bg-gradient-to-b from-navy-50 via-canvas-muted to-tealBrand-50 p-4 shadow-inner">
            <svg
              viewBox="0 0 380 155"
              className="h-full w-full"
              role="img"
              aria-label="Animated CCTV camera panning left and right searching for the missing page"
            >
              {/* Subtle grid */}
              <defs>
                <linearGradient id="scanCone" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--teal)" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="var(--teal)" stopOpacity="0.02" />
                </linearGradient>
                <pattern id="grid404" width="24" height="24" patternUnits="userSpaceOnUse">
                  <path d="M 24 0 L 0 0 0 24" fill="none" stroke="var(--line)" strokeWidth="0.6" strokeOpacity="0.45" />
                </pattern>
              </defs>
              <rect width="380" height="155" fill="url(#grid404)" />

              {/* Wall bracket */}
              <rect x="26" y="42" width="12" height="52" rx="4" fill="rgb(var(--navy-rgb))" />
              <path d="M 38 66 L 78 66 L 86 58" stroke="var(--ink)" strokeWidth="6" strokeLinecap="round" fill="none" />
              <circle cx="88" cy="56" r="8" fill="rgb(var(--navy-100-rgb))" stroke="rgb(var(--navy-rgb))" strokeWidth="2.5" />

              {/* Panning CCTV camera assembly */}
              <g style={{ transformOrigin: '88px 56px', animation: 'cctv-pan 3.8s ease-in-out infinite' }}>
                {/* Scan beam cone */}
                <polygon points="154,54 332,6 332,118" fill="url(#scanCone)" />
                {/* Camera sunshield */}
                <path d="M 76 34 L 154 30 L 160 40 L 76 42 Z" fill="rgb(var(--navy-rgb))" />
                {/* Camera body */}
                <rect x="78" y="38" width="76" height="34" rx="8" fill="rgb(var(--card-rgb))" stroke="rgb(var(--navy-rgb))" strokeWidth="2.5" />
                {/* Royal blue accent stripe */}
                <rect x="86" y="45" width="38" height="6" rx="3" fill="rgb(var(--navy-m-rgb))" />
                {/* Blinking REC LED */}
                <circle
                  cx="138"
                  cy="48"
                  r="3.5"
                  fill="var(--red)"
                  style={{ animation: 'rec-blink 1s ease-in-out infinite' }}
                />
                {/* Lens barrel */}
                <rect x="150" y="43" width="12" height="24" rx="3" fill="var(--ink)" />
                <ellipse cx="162" cy="55" rx="3.5" ry="9" fill="var(--teal)" />
                <ellipse cx="162" cy="55" rx="1.6" ry="4" fill="rgb(var(--navy-rgb))" />
              </g>

              {/* Floating confused question mark bubbles */}
              <g style={{ animation: 'float-bob 2.6s ease-in-out infinite' }}>
                <circle cx="242" cy="58" r="17" fill="var(--card)" stroke="var(--orange)" strokeWidth="2" />
                <text x="242" y="64" textAnchor="middle" fill="var(--orange)" fontSize="19" fontWeight="800" fontFamily="ui-sans-serif, system-ui">
                  ?
                </text>
              </g>
              <g style={{ animation: 'float-bob 3.1s ease-in-out infinite 0.5s' }}>
                <circle cx="292" cy="96" r="13" fill="var(--card)" stroke="var(--teal)" strokeWidth="2" />
                <text x="292" y="101" textAnchor="middle" fill="var(--teal)" fontSize="14" fontWeight="800" fontFamily="ui-sans-serif, system-ui">
                  ?
                </text>
              </g>

              {/* Playful little alarm panel sitting on the bottom right */}
              <g transform="translate(278, 122)">
                <rect x="0" y="8" width="76" height="20" rx="5" fill="var(--ink)" />
                <line x1="16" y1="8" x2="10" y2="-6" stroke="rgb(var(--navy-rgb))" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="60" y1="8" x2="66" y2="-6" stroke="rgb(var(--navy-rgb))" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="14" cy="18" r="2.6" fill="var(--teal)" />
                <circle
                  cx="26"
                  cy="18"
                  r="2.6"
                  fill="var(--teal)"
                  style={{ animation: 'rec-blink 0.9s ease-in-out infinite' }}
                />
                <circle
                  cx="38"
                  cy="18"
                  r="2.6"
                  fill="var(--orange)"
                  style={{ animation: 'rec-blink 0.55s ease-in-out infinite' }}
                />
                <text x="58" y="21" textAnchor="middle" fill="var(--line)" fontSize="7" fontFamily="monospace" fontWeight="700">
                  404
                </text>
              </g>
            </svg>
          </div>

          {/* Big playful 404 with glowing lens "0" */}
          <div className="mt-6 flex items-center justify-center gap-2 font-mono text-6xl font-black tracking-tight text-navy-900 sm:text-7xl">
            <span>4</span>
            <span className="relative inline-flex h-14 w-14 items-center justify-center rounded-full border-4 border-navy-900 bg-gradient-to-br from-tealBrand-50 to-white shadow-soft sm:h-16 sm:w-16">
              <span
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-tealBrand-500/60"
                style={{ animation: 'signal-wave 1.8s ease-out infinite' }}
              />
              <Camera className="h-6 w-6 text-coral-500 sm:h-7 sm:w-7" />
            </span>
            <span>4</span>
          </div>

          <h1 className="mt-4 text-center text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
            Even our CCTV couldn&apos;t spot this page.
          </h1>
          <p className="mt-2 max-w-md text-center text-sm leading-relaxed text-ink-700">
            We panned 360&deg;, tapped every access reader, and even pressed the fire panel test button — it still
            refuses to let this URL exist.
          </p>

          {/* Playful mini status chips */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas-well px-3 py-1 text-ink-700">
              <Camera className="h-3.5 w-3.5 text-navy-900" /> Camera: Sweeping…
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas-well px-3 py-1 text-ink-700">
              <Fingerprint className="h-3.5 w-3.5 text-tealBrand-600" /> Reader: Access denied
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-coral-500/30 bg-coral-50 px-3 py-1 text-coral-600">
              <Flame className="h-3.5 w-3.5" /> Fire panel: &ldquo;All clear!&rdquo;
            </span>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/" className="btn-royal px-5 py-2.5 text-xs">
              <ArrowLeft className="h-4 w-4" /> Take Me Back Safely
            </Link>
            <Link href="/welcome" className="btn-outline px-5 py-2.5 text-xs">
              Product Overview
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
