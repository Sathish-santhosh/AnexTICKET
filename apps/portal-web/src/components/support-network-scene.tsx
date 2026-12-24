'use client';

import React from 'react';
import Link from 'next/link';
import {
  Camera,
  CheckCircle2,
  Fingerprint,
  Flame,
  ShieldCheck,
  Siren,
  Smartphone,
  UserCheck,
} from 'lucide-react';

/**
 * 100% white-labeled AnexGATE / AnexSECURE animated illustration.
 * Shows direct OEM support journey only.
 */
export function SupportNetworkScene() {
  return (
    <div className="auth-panel-bg relative hidden h-full flex-col justify-between overflow-hidden p-10 text-white lg:col-span-6 lg:flex lg:min-h-screen xl:p-12">
      <div className="pointer-events-none absolute -left-20 -top-20 h-80 w-80 animate-orb-drift rounded-full bg-royal-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-12 bottom-16 h-72 w-72 animate-float-slow rounded-full bg-tealBrand-500/25 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-1/4 h-52 w-60 animate-float-delayed rounded-full bg-coral-500/20 blur-3xl" />

      <div
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.65) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      <div className="relative flex items-center justify-between">
        <Link href="/welcome" className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/10 shadow-lg backdrop-blur-md">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight">AnexTicket</div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8BE3DC]">
              by AnexGATE · AnexSECURE
            </div>
          </div>
        </Link>
        <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/90 backdrop-blur-md">
          <span className="h-2 w-2 animate-pulse rounded-full bg-tealBrand" />
          24×7 Critical Care
        </div>
      </div>

      {/* Animated Service Journey Orbit */}
      <div className="relative my-6 space-y-6">
        <div className="relative mx-auto max-w-[430px]">
          <div className="animate-float-slow absolute left-0 top-4 z-10 flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] shadow-lg backdrop-blur-md">
            <UserCheck className="h-3.5 w-3.5 text-[#8BE3DC]" />
            <div>
              <div className="font-bold leading-none">Verified Specialist</div>
              <div className="mt-0.5 text-[10px] text-white/70">AnexSECURE ID Checked</div>
            </div>
          </div>

          <div className="animate-float-delayed absolute bottom-6 right-0 z-10 flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] shadow-lg backdrop-blur-md">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#FFC59E]" />
            <div>
              <div className="font-bold leading-none">OTP Closure</div>
              <div className="mt-0.5 text-[10px] text-white/70">Before/After Photo Proof</div>
            </div>
          </div>

          <svg viewBox="0 0 400 280" className="h-auto w-full" aria-hidden="true">
            <defs>
              <linearGradient id="care-flow" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#8BE3DC" />
                <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.9" />
                <stop offset="100%" stopColor="var(--orange)" />
              </linearGradient>
              <radialGradient id="care-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="var(--teal)" stopOpacity="0.45" />
                <stop offset="100%" stopColor="rgb(var(--navy-rgb))" stopOpacity="0" />
              </radialGradient>
            </defs>

            <circle cx="200" cy="142" r="118" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
            <circle cx="200" cy="142" r="82" fill="none" stroke="rgba(140,224,225,0.22)" strokeWidth="1" strokeDasharray="5 6" />
            <circle cx="200" cy="142" r="46" fill="url(#care-glow)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />

            <path
              d="M 60 156 C 110 80, 150 205, 200 142 C 250 78, 290 200, 342 126"
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="2"
            />
            <path
              d="M 60 156 C 110 80, 150 205, 200 142 C 250 78, 290 200, 342 126"
              fill="none"
              stroke="url(#care-flow)"
              strokeWidth="2.5"
              strokeDasharray="7 11"
              className="animate-dash-flow"
            />

            <circle cx="60" cy="156" r="14" fill="rgba(140,224,225,0.22)" className="animate-pulse-ring" style={{ transformOrigin: '60px 156px' }} />
            <circle cx="60" cy="156" r="8" fill="#8BE3DC" stroke="#FFFFFF" strokeWidth="2" />
            <text x="38" y="182" fill="rgba(255,255,255,0.82)" fontSize="10" fontWeight="600">
              Site Ticket
            </text>

            <circle cx="200" cy="142" r="24" fill="rgba(255,255,255,0.14)" className="animate-pulse-ring" style={{ transformOrigin: '200px 142px', animationDelay: '0.5s' }} />
            <circle cx="200" cy="142" r="12" fill="#FFFFFF" stroke="var(--teal)" strokeWidth="3" />
            <text x="160" y="172" fill="#FFFFFF" fontSize="11" fontWeight="700">
              AnexSECURE Desk
            </text>

            <circle cx="342" cy="126" r="16" fill="rgba(233,107,86,0.28)" className="animate-pulse-ring" style={{ transformOrigin: '342px 126px', animationDelay: '1s' }} />
            <circle cx="342" cy="126" r="8" fill="var(--orange)" stroke="#FFFFFF" strokeWidth="2" />
            <text x="314" y="152" fill="rgba(255,255,255,0.82)" fontSize="10" fontWeight="600">
              On-Site Fix
            </text>
          </svg>
        </div>

        <div className="max-w-md space-y-3">
          <h1 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Direct OEM Care for{' '}
            <span className="text-[#8BE3DC]">Every AnexGATE Device.</span>
          </h1>
          <p className="text-sm leading-relaxed text-white/75">
            Raise and track support tickets for CCTV, intrusion alarm, access control and fire alarm systems across India.
            Every service request is handled directly by AnexSECURE certified teams.
          </p>
        </div>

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
                <Icon className="h-3.5 w-3.5 text-[#8BE3DC]" />
                {p.label}
              </span>
            );
          })}
        </div>
      </div>

      <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-4 text-[11px] text-white/65">
        <span className="inline-flex items-center gap-1.5">
          <Smartphone className="h-3.5 w-3.5" />
          OTP-Secured Sessions &amp; Argon2id Password Hashing
        </span>
        <span>India Data Residency · DPDP 2023</span>
      </div>
    </div>
  );
}
