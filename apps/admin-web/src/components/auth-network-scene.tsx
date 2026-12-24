'use client';

import React from 'react';
import { Activity, Building2, Camera, Fingerprint, Flame, Lock, Radar, ShieldCheck, Siren } from 'lucide-react';

interface AuthNetworkSceneProps {
  activeRole: 'ADMIN' | 'PARTNER';
}

const HUBS = [
  { name: 'Delhi', x: 185, y: 68, delay: '0s' },
  { name: 'Mumbai', x: 112, y: 158, delay: '0.4s' },
  { name: 'Kolkata', x: 298, y: 136, delay: '0.8s' },
  { name: 'Hyderabad', x: 196, y: 186, delay: '1.1s' },
  { name: 'Bengaluru', x: 168, y: 236, delay: '0.6s', labelLeft: true },
  { name: 'Pune', x: 138, y: 190, delay: '1.4s' },
];

const CENTER = { x: 226, y: 248, name: 'AnexSECURE Hub' };

export function AuthNetworkScene({ activeRole }: AuthNetworkSceneProps) {
  const isPartner = activeRole === 'PARTNER';

  return (
    <div className="auth-panel-bg relative hidden h-full flex-col justify-between overflow-hidden p-10 text-white lg:col-span-6 lg:flex lg:min-h-screen xl:p-12">
      {/* Drifting soft ambient orbs */}
      <div className="pointer-events-none absolute -left-20 -top-20 h-80 w-80 animate-orb-drift rounded-full bg-royal-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-16 bottom-12 h-72 w-72 animate-float-slow rounded-full bg-tealBrand-500/25 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-1/3 h-52 w-64 animate-float-delayed rounded-full bg-coral-500/20 blur-3xl" />

      {/* Subtle technical dot grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Brand header */}
      <div className="relative flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/10 shadow-lg backdrop-blur-md">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight">AnexTicket</div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8BE3DC]">
              {isPartner ? 'Partner Operations Desk' : 'AnexSECURE Command Console'}
            </div>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/90 backdrop-blur-md">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#4ADE80]" />
          Pan-India Live Mesh
        </div>
      </div>

      {/* Central animated telemetry visual */}
      <div className="relative my-6 space-y-6">
        <div className="relative mx-auto max-w-[440px]">
          {/* Floating badge top-left */}
          <div className="animate-float-slow absolute -left-2 top-3 z-10 flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] shadow-lg backdrop-blur-md">
            <Lock className="h-3.5 w-3.5 text-[#7DD3D4]" />
            <div>
              <div className="font-bold leading-none text-white">ES256 + TOTP</div>
              <div className="mt-0.5 text-[10px] text-white/70">Zero-Trust Auth</div>
            </div>
          </div>

          {/* Floating badge bottom-right */}
          <div className="animate-float-delayed absolute -right-1 top-3 z-10 flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] shadow-lg backdrop-blur-md">
            <Radar className="h-3.5 w-3.5 text-[#F4A597]" />
            <div>
              <div className="font-bold leading-none text-white">
                {isPartner ? 'PostGIS Areas' : '10 / 25 / 50 km'}
              </div>
              <div className="mt-0.5 text-[10px] text-white/70">
                {isPartner ? 'Verified Coverage' : 'Partner Search Rings'}
              </div>
            </div>
          </div>

          {/* Animated SVG Network Radar */}
          <svg
            viewBox="0 0 400 300"
            className="h-auto w-full drop-shadow-2xl"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ops-route" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7DD3D4" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#E96B56" stopOpacity="0.95" />
              </linearGradient>
              <radialGradient id="ops-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#439495" stopOpacity="0.45" />
                <stop offset="100%" stopColor="rgb(var(--navy-rgb))" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Concentric radar rings */}
            <circle cx={CENTER.x} cy={CENTER.y} r="130" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <circle cx={CENTER.x} cy={CENTER.y} r="92" fill="none" stroke="rgba(125,211,212,0.16)" strokeWidth="1" strokeDasharray="4 6" />
            <circle cx={CENTER.x} cy={CENTER.y} r="54" fill="url(#ops-glow)" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />

            {/* Subtle rotating sweep arc */}
            <g style={{ transformOrigin: `${CENTER.x}px ${CENTER.y}px` }} className="animate-radar-sweep">
              <path
                d={`M ${CENTER.x} ${CENTER.y} L ${CENTER.x} ${CENTER.y - 128} A 128 128 0 0 1 ${CENTER.x + 76} ${CENTER.y - 103} Z`}
                fill="rgba(125, 211, 212, 0.10)"
              />
            </g>

            {/* Animated dashed flow links from regional hubs to AnexSECURE hub */}
            {HUBS.map((hub) => (
              <g key={hub.name}>
                <path
                  d={`M ${hub.x} ${hub.y} Q ${(hub.x + CENTER.x) / 2 + 12} ${(hub.y + CENTER.y) / 2 - 18} ${CENTER.x} ${CENTER.y}`}
                  fill="none"
                  stroke="rgba(255,255,255,0.15)"
                  strokeWidth="1.4"
                />
                <path
                  d={`M ${hub.x} ${hub.y} Q ${(hub.x + CENTER.x) / 2 + 12} ${(hub.y + CENTER.y) / 2 - 18} ${CENTER.x} ${CENTER.y}`}
                  fill="none"
                  stroke="url(#ops-route)"
                  strokeWidth="1.8"
                  strokeDasharray="6 12"
                  className="animate-dash-flow"
                />
                <circle cx={hub.x} cy={hub.y} r="4.5" fill="#7DD3D4" />
                <circle cx={hub.x} cy={hub.y} r="10" fill="none" stroke="#7DD3D4" strokeOpacity="0.45" className="animate-pulse-ring" style={{ transformOrigin: `${hub.x}px ${hub.y}px`, animationDelay: hub.delay }} />
                <text x={hub.labelLeft ? hub.x - 9 : hub.x + 9} y={hub.y + 4} textAnchor={hub.labelLeft ? 'end' : 'start'} fill="rgba(255,255,255,0.78)" fontSize="10" fontWeight="600">
                  {hub.name}
                </text>
              </g>
            ))}

            {/* Central AnexSECURE node */}
            <circle cx={CENTER.x} cy={CENTER.y} r="20" fill="rgba(233,107,86,0.28)" className="animate-pulse-ring" style={{ transformOrigin: `${CENTER.x}px ${CENTER.y}px` }} />
            <circle cx={CENTER.x} cy={CENTER.y} r="10" fill="#E96B56" stroke="#FFFFFF" strokeWidth="2.5" />
            <text x={CENTER.x - 42} y={CENTER.y + 28} fill="#FFFFFF" fontSize="11" fontWeight="700">
              {CENTER.name}
            </text>
          </svg>
        </div>

        {/* Role-adaptive headline */}
        <div className="max-w-md space-y-3 transition-all duration-300">
          <h1 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            {isPartner ? (
              <>
                Manage Allocated Jobs &amp;{' '}
                <span className="text-[#8CE0E1]">Certified Engineers.</span>
              </>
            ) : (
              <>
                One Control Plane for{' '}
                <span className="text-[#8CE0E1]">AnexGATE &amp; AnexSECURE.</span>
              </>
            )}
          </h1>
          <p className="text-sm leading-relaxed text-white/75">
            {isPartner
              ? 'Receive verified AnexSECURE ticket allocations, assign skilled field technicians, and manage your regional service coverage inside one secure operations workspace.'
              : 'Every CCTV, intrusion alarm, access control and fire alarm ticket lands at AnexSECURE first. Search nearby verified partners, allocate jobs atomically, and maintain immutable audit governance.'}
          </p>
        </div>

        {/* Product line chips */}
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'CCTV', icon: Camera },
            { label: 'Intrusion Alarm', icon: Siren },
            { label: 'Access Control', icon: Fingerprint },
            { label: 'Fire Alarm', icon: Flame },
          ].map((p) => {
            const Icon = p.icon;
            return (
              <span
                key={p.label}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white/90 backdrop-blur-md"
              >
                <Icon className="h-3.5 w-3.5 text-[#8CE0E1]" />
                {p.label}
              </span>
            );
          })}
        </div>
      </div>

      {/* Bottom compliance bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-4 text-[11px] text-white/65">
        <span className="inline-flex items-center gap-1.5">
          {isPartner ? <Building2 className="h-3.5 w-3.5" /> : <Activity className="h-3.5 w-3.5" />}
          {isPartner ? 'PostgreSQL RLS Tenant Isolation' : 'Append-Only SHA-256 Audit Ledger'}
        </span>
        <span>OWASP ASVS 5.0 · DPDP 2023 · CERT-In</span>
      </div>
    </div>
  );
}
