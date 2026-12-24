import Link from 'next/link';
import { MobileSectionMenu } from '@/components/landing-mobile-menu';
import {
  AlertOctagon,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Fingerprint,
  Flame,
  Lock,
  MapPin,
  Shield,
  ShieldCheck,
  Siren,
  Smartphone,
  Sparkles,
  UserCheck,
  Wrench,
} from 'lucide-react';

const PRODUCTS = [
  {
    code: 'CCTV',
    title: 'CCTV & Surveillance',
    desc: 'IP/HD cameras, PTZ domes, DVR/NVR recorders, PoE switches, RAID storage arrays & structured cabling.',
    tags: ['IP / PTZ', 'NVR / DVR', 'PoE'],
    icon: Camera,
    accent: 'text-navy-900 bg-navy-50',
    bar: 'bg-navy-900',
  },
  {
    code: 'IAS',
    title: 'Intrusion Alarm System',
    desc: 'Burglar alarm panels, PIR motion sensors, door & window contacts, glass-break detectors, sirens & keypads.',
    tags: ['Alarm panel', 'PIR / contacts', 'Sirens'],
    icon: Siren,
    accent: 'text-tealBrand-700 bg-tealBrand-50',
    bar: 'bg-tealBrand-500',
  },
  {
    code: 'ACS',
    title: 'Access Control & Time Attendance',
    desc: 'Biometric & card readers, door controllers, EM locks, boom barriers, turnstiles & attendance terminals.',
    tags: ['Biometric', 'EM lock', 'Attendance'],
    icon: Fingerprint,
    accent: 'text-signalGreen-700 bg-signalGreen-50',
    bar: 'bg-signalGreen-600',
  },
  {
    code: 'AFAS',
    title: 'Fire Alarm System',
    desc: 'Addressable & conventional fire panels, smoke & heat detectors, manual call points, hooters & loop wiring.',
    tags: ['Fire panel', 'Detectors', 'MCP / hooter'],
    icon: Flame,
    accent: 'text-coral-600 bg-coral-50',
    bar: 'bg-coral-500',
  },
];

/**
 * 100% white-labeled AnexGATE / AnexSECURE customer journey.
 * Zero partner/vendor terminology anywhere in this portal.
 */
const JOURNEY = [
  {
    step: '01',
    title: 'Raise Request',
    desc: 'Pick your product line, site pincode, issue type, and urgency in under a minute.',
    icon: Shield,
  },
  {
    step: '02',
    title: 'AnexSECURE Triage',
    desc: 'Every ticket reaches our central AnexSECURE command desk immediately for review.',
    icon: ShieldCheck,
  },
  {
    step: '03',
    title: 'Engineer Dispatched',
    desc: 'Our desk dispatches the nearest verified AnexSECURE specialist to your site.',
    icon: UserCheck,
  },
  {
    step: '04',
    title: 'Verified Site Proof',
    desc: 'GPS check-in on arrival, before/after photo evidence & transparent quote approval.',
    icon: Wrench,
  },
  {
    step: '05',
    title: 'OTP Closure',
    desc: 'Confirm completion with your OTP, rate the visit, and stay covered under warranty.',
    icon: CheckCircle2,
  },
];

const LANDING_SECTIONS = [
  { href: '#products', label: 'Products' },
  { href: '#workflow', label: 'How It Works' },
  { href: '#access', label: 'Access Portal' },
  { href: '#sla', label: 'SLA & Security' },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      {/* Frosted soft-pearl navbar */}
      <header className="glass-header sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-xl">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-tealBrand ring-2 ring-white" />
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-base font-bold tracking-tight text-ink-950">AnexTicket</span>
              <span className="hidden rounded-md bg-navy-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-navy-900 sm:inline">
                by AnexGATE
              </span>
            </div>
          </Link>

          <nav aria-label="Page sections" className="hidden items-center gap-5 text-sm font-semibold md:flex lg:gap-7">
            {LANDING_SECTIONS.map((s) => (
              <a key={s.href} href={s.href} className="chrome-link">
                {s.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link href="/login?tab=CUSTOMER&mode=register" className="chrome-btn hidden sm:inline-flex">
              Create Account
            </Link>
            <Link href="/login?tab=CUSTOMER" className="chrome-cta">
              Sign In <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <MobileSectionMenu sections={LANDING_SECTIONS} />
          </div>
        </div>
      </header>

      {/* Elevated Enterprise Hero — Soft pearl backdrop + animated command preview */}
      <section className="relative overflow-hidden border-b border-line bg-gradient-to-br from-canvas via-navy-50 to-tealBrand-50">
        <div className="pointer-events-none absolute -left-24 top-0 h-96 w-96 animate-orb-drift rounded-full bg-navy-900/[0.06] blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 right-10 h-80 w-80 animate-float-slow rounded-full bg-coral-500/12 blur-3xl" />
        <div className="pointer-events-none absolute right-1/3 top-0 h-64 w-64 animate-float-delayed rounded-full bg-tealBrand-500/12 blur-3xl" />

        {/* Subtle geometric grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage: 'radial-gradient(rgb(var(--navy-100-rgb)) 0.85px, transparent 0.85px)',
            backgroundSize: '28px 28px',
          }}
        />

        <div className="relative mx-auto grid grid-cols-1 max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-tealBrand-500/35 bg-canvas-card/90 px-3.5 py-1.5 text-xs font-bold text-tealBrand-700 shadow-soft backdrop-blur">
              <span className="h-2 w-2 animate-pulse rounded-full bg-tealBrand-500" />
              AnexSECURE Pan-India Enterprise Support Desk
            </div>

            <h1 className="text-4xl font-bold leading-[1.12] tracking-tight text-ink-950 sm:text-5xl lg:text-[54px]">
              One Unified Desk for{' '}
              <span className="bg-gradient-to-r from-navy-900 via-royal-700 to-tealBrand-500 bg-clip-text text-transparent">
                AnexGATE Security &amp; Infra.
              </span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-ink-700">
              OEM-backed field service across India for <strong className="text-ink-950">CCTV</strong>,{' '}
              <strong className="text-ink-950">Intrusion Alarm</strong>,{' '}
              <strong className="text-ink-950">Access Control &amp; Time Attendance</strong>, and{' '}
              <strong className="text-ink-950">Fire Alarm</strong> systems. Every ticket is triaged directly by{' '}
              <strong className="text-navy-900">AnexSECURE</strong> and resolved by certified
              on-site engineers with GPS check-in, photo proof, and OTP sign-off.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/login?tab=CUSTOMER" className="btn-royal px-6 py-3">
                Open Support Request <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login?tab=CUSTOMER&mode=register" className="btn-outline px-6 py-3">
                New Customer? Register
              </Link>
            </div>

            {/* Quiet enterprise trust metrics */}
            <div className="grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6">
              {[
                { val: '4 Lines', label: 'Unified Product Care' },
                { val: '24 × 7', label: 'Critical SLA Clock' },
                { val: 'OTP + GPS', label: 'Verified Field Proof' },
              ].map((stat) => (
                <div key={stat.label}>
                  <div className="text-lg font-bold tracking-tight text-navy-900">{stat.val}</div>
                  <div className="text-[11px] font-medium text-ink-500">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Animated Live Service Card Preview */}
          <div className="lg:col-span-5">
            <div className="relative rounded-3xl border border-line bg-canvas-card/95 p-6 shadow-panel backdrop-blur-xl">
              <div className="animate-float-slow absolute -right-3 -top-4 hidden items-center gap-1.5 rounded-full border border-signalGreen-600/30 bg-signalGreen-50 px-3 py-1 text-[11px] font-bold text-signalGreen-700 shadow-soft sm:inline-flex">
                <Sparkles className="h-3 w-3" /> Live SLA Tracking
              </div>

              <div className="flex items-center justify-between border-b border-line-soft pb-4">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-navy-900">
                    AnexSECURE Command Desk
                  </div>
                  <div className="text-base font-bold text-ink-950">Enterprise Response SLAs</div>
                </div>
                <span className="rounded-full border border-tealBrand-500/30 bg-tealBrand-50 px-3 py-1 text-[11px] font-bold text-tealBrand-700">
                  Pan-India
                </span>
              </div>

              <div className="mt-5 space-y-2.5">
                {[
                  {
                    label: 'Critical (Fire Panel / Lockout / Site Down)',
                    sla: '4h On-Site · 24×7',
                    dot: 'bg-signalRed-600',
                    badge: 'text-signalRed-700 bg-signalRed-50',
                  },
                  {
                    label: 'High (VPN / Recording / WAN Fault)',
                    sla: '8h On-Site · 24×7',
                    dot: 'bg-coral-500',
                    badge: 'text-coral-600 bg-coral-50',
                  },
                  {
                    label: 'Normal (Single Device / Config)',
                    sla: '24 Business Hrs',
                    dot: 'bg-tealBrand-500',
                    badge: 'text-tealBrand-700 bg-tealBrand-50',
                  },
                  {
                    label: 'Verified Closure Proof',
                    sla: 'Photos + OTP',
                    dot: 'bg-signalGreen-600',
                    badge: 'text-signalGreen-700 bg-signalGreen-50',
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 rounded-xl border border-line-soft bg-canvas-well px-3.5 py-3 transition hover:border-royal-600/25 hover:bg-white"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.dot}`} />
                      <span className="text-xs font-semibold text-ink-900">{item.label}</span>
                    </div>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${item.badge}`}>
                      {item.sla}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex items-center justify-between rounded-xl border border-navy-900/10 bg-navy-50/75 px-4 py-3 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-navy-900">
                  <MapPin className="h-4 w-4 text-tealBrand-600" />
                  PostGIS Pincode Dispatch Ready
                </span>
                <span className="font-mono text-[11px] font-bold text-tealBrand-700">ACTIVE</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Supported AnexGATE Product Lines */}
      <section id="products" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-navy-900">
            Multi-Product Ecosystem
          </div>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
            Complete AnexGATE Coverage
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-ink-700">
            One portal covering video surveillance, intrusion alarms, access control &amp; time
            attendance, and fire alarm systems across India.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.code}
                className="glass-card group relative flex flex-col justify-between overflow-hidden p-6"
              >
                <span className={`absolute left-0 top-0 h-1 w-full ${p.bar}`} />
                <div>
                  <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${p.accent} transition group-hover:scale-105`}>
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="mt-4 font-mono text-[11px] font-bold text-ink-500">{p.code}</div>
                  <h3 className="mt-1 text-base font-bold text-ink-950">{p.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-ink-700">{p.desc}</p>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line-soft pt-3">
                  {p.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-canvas-well px-2 py-0.5 text-[10px] font-semibold text-ink-700"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5-Stage Connected Journey */}
      <section id="workflow" className="border-y border-line bg-canvas-muted py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-tealBrand-700">
              Transparent Service Flow
            </div>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
              Managed End-to-End by AnexSECURE
            </h2>
          </div>

          <div className="relative mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {JOURNEY.map((j) => {
              const Icon = j.icon;
              return (
                <div
                  key={j.step}
                  className="group relative rounded-2xl border border-line bg-canvas-card p-5 shadow-soft transition hover:-translate-y-1 hover:border-royal-600/30 hover:bg-white hover:shadow-glass"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-50 text-navy-900 transition group-hover:bg-navy-900 group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="font-mono text-xs font-bold text-coral-500">{j.step}</span>
                  </div>
                  <h3 className="mt-4 text-sm font-bold text-ink-950">{j.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-700">{j.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Unified Customer & Field Engineer Access Cards */}
      <section id="access" className="mx-auto max-w-5xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-navy-900">
            Role-Aware Portal Access
          </div>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
            Open Your AnexTicket Workspace
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-ink-700">
            Sign in with Mobile OTP or Email. Your workspace adapts automatically to your account role.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="glass-card flex flex-col justify-between p-7">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-royal-600 text-white shadow-royal">
                  <UserCheck className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-signalGreen-50 px-3 py-1 text-[11px] font-bold text-signalGreen-700">
                  OTP &amp; Email
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-ink-950">Customer Support Portal</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">
                Raise service tickets for CCTV, intrusion alarm, access control or fire alarm, track your assigned
                AnexSECURE engineer live, and approve completion securely with OTP.
              </p>
              <ul className="mt-4 space-y-1.5 text-xs text-ink-700">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-tealBrand-600" /> Self-registration with instant OTP verification
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-tealBrand-600" /> Password reset &amp; multi-device history
                </li>
              </ul>
            </div>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <Link href="/login?tab=CUSTOMER" className="btn-royal flex-1">
                Sign In <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login?tab=CUSTOMER&mode=register" className="btn-outline flex-1">
                Create Account
              </Link>
            </div>
          </div>

          <div className="glass-card flex flex-col justify-between p-7">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-tealBrand-700 to-tealBrand-500 text-white shadow-soft">
                  <Smartphone className="h-6 w-6" />
                </div>
                <span className="rounded-full bg-tealBrand-50 px-3 py-1 text-[11px] font-bold text-tealBrand-700">
                  Verified Field ID
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-ink-950">Field Engineer Workspace</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700">
                View assigned site visits, verify arrival via GPS check-in, upload before/after proof
                photos, capture customer quote approvals, and close jobs with OTP.
              </p>
              <ul className="mt-4 space-y-1.5 text-xs text-ink-700">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-tealBrand-600" /> Geofenced arrival &amp; photo proof workflow
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-tealBrand-600" /> Onboarded by AnexSECURE Operations
                </li>
              </ul>
            </div>
            <Link href="/login?tab=ENGINEER" className="btn-dark mt-6 w-full">
              Open Engineer Workspace <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* SLA & Enterprise Trust */}
      <section id="sla" className="border-t border-line bg-canvas-muted/60">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border border-coral-500/20 bg-gradient-to-br from-canvas-card to-coral-50/75 p-8 shadow-soft">
              <div className="flex items-center gap-2 text-coral-600">
                <AlertOctagon className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wider">Priority Escalation</span>
              </div>
              <h3 className="mt-3 text-2xl font-bold text-ink-950">
                24×7 Triage for Critical Infrastructure
              </h3>
              <p className="mt-2 text-sm text-ink-700">
                Critical fire panel faults, door lockouts, alarm panel failures and full-site CCTV outages run on a 24×7
                AnexSECURE SLA clock with automated escalation if delayed.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-3 text-xs">
                <div className="surface-well p-3.5">
                  <Clock className="mb-1.5 h-4 w-4 text-signalRed-600" />
                  <div className="font-bold text-ink-950">Critical</div>
                  <div className="text-ink-500">Remind 1h · Escalate 2h</div>
                </div>
                <div className="surface-well p-3.5">
                  <Clock className="mb-1.5 h-4 w-4 text-navy-900" />
                  <div className="font-bold text-ink-950">Normal</div>
                  <div className="text-ink-500">Remind 24h · Escalate 48h</div>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-tealBrand-500/20 bg-gradient-to-br from-canvas-card to-tealBrand-50/75 p-8 shadow-soft">
              <div className="flex items-center gap-2 text-tealBrand-700">
                <Lock className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wider">Defence in Depth</span>
              </div>
              <h3 className="mt-3 text-2xl font-bold text-ink-950">
                Enterprise Security &amp; India Residency
              </h3>
              <p className="mt-2 text-sm text-ink-700">
                Your site details, device inventories, and contact records are strictly encrypted and
                accessible only to authorized AnexSECURE personnel during active tickets.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {['DPDP Act 2023', 'CERT-In 180d Logs', 'ES256 JWT', 'Argon2id', 'Tamper-Evident Audit'].map(
                  (tag) => (
                    <span
                      key={tag}
                      className="rounded-lg border border-signalGreen-600/20 bg-canvas-card px-3 py-1.5 text-xs font-bold text-signalGreen-700 shadow-sm"
                    >
                      {tag}
                    </span>
                  ),
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean White-Labeled Footer — zero partner/vendor links */}
      <footer className="border-t border-line bg-canvas-card py-9 text-ink-700">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 text-xs sm:flex-row sm:px-6 lg:px-8">
          <div className="font-bold text-navy-900">
            AnexTicket by AnexGATE · Supported by AnexSECURE
          </div>
          <div className="flex flex-wrap items-center gap-5 text-ink-500">
            <span>Helpline: Mon–Sat 8 AM – 8 PM IST · Critical 24×7 On-Call</span>
            <Link href="/login?tab=CUSTOMER" className="font-semibold text-navy-900 hover:underline">
              Customer Sign In
            </Link>
            <Link href="/login?tab=ENGINEER" className="font-semibold text-tealBrand-700 hover:underline">
              Engineer Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
