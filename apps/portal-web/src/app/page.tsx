import Link from 'next/link';
import {
  AlertOctagon,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Lock,
  Router,
  Shield,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Wrench,
} from 'lucide-react';

const PRODUCTS = [
  {
    code: 'CCTV',
    title: 'CCTV & Surveillance',
    desc: 'IP/HD cameras, PTZ units, DVR/NVR recorders, storage arrays, PoE power & site cabling.',
    icon: Camera,
    accent: 'text-navy-900 bg-navy-50',
    bar: 'bg-navy-900',
  },
  {
    code: 'ROUTER',
    title: 'Routers & Networking',
    desc: 'Enterprise routers, dual-WAN failover, core/access switches, Wi-Fi APs & fiber links.',
    icon: Router,
    accent: 'text-tealBrand-700 bg-tealBrand-50',
    bar: 'bg-tealBrand-500',
  },
  {
    code: 'FIREWALL',
    title: 'Firewalls & Security',
    desc: 'NGFW & UTM appliances, HA clusters, site-to-site VPN tunnels, IPS/IDS & firmware.',
    icon: Flame,
    accent: 'text-coral-600 bg-coral-50',
    bar: 'bg-coral-500',
  },
  {
    code: 'OT SHIELD',
    title: 'OT Shield & ICS',
    desc: 'Industrial OT gateways, SCADA sensors, ruggedized switches & plant segmentation.',
    icon: Cpu,
    accent: 'text-signalGreen-700 bg-signalGreen-50',
    bar: 'bg-signalGreen-600',
  },
];

/**
 * 100% white-labeled AnexGATE / AnexSECURE customer journey.
 * NEVER exposes third-party partner or vendor fulfilment layers to customers.
 */
const JOURNEY = [
  {
    step: '01',
    title: 'Raise Request',
    desc: 'Select your AnexGATE product line, site location, issue type, and priority in seconds.',
    icon: Shield,
  },
  {
    step: '02',
    title: 'AnexSECURE Triage',
    desc: 'Every ticket lands directly at our central AnexSECURE command desk for immediate review.',
    icon: ShieldCheck,
  },
  {
    step: '03',
    title: 'Engineer Assigned',
    desc: 'Our team dispatches the nearest AnexSECURE certified specialist with verified ID.',
    icon: UserCheck,
  },
  {
    step: '04',
    title: 'On-Site Service Proof',
    desc: 'GPS-checked arrival, before/after photo evidence, and transparent quote approval.',
    icon: Wrench,
  },
  {
    step: '05',
    title: 'OTP Closure',
    desc: 'Confirm completion with your OTP, rate the visit, and stay covered under warranty.',
    icon: CheckCircle2,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen">
      {/* Top Navbar — White frosted glass */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-ink-950">AnexTicket</span>
              <span className="ml-2 hidden rounded-md bg-navy-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-navy-900 sm:inline">
                by AnexGATE
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-semibold text-ink-700 md:flex">
            <a href="#products" className="transition hover:text-navy-900">
              Products
            </a>
            <a href="#workflow" className="transition hover:text-navy-900">
              How It Works
            </a>
            <a href="#portals" className="transition hover:text-navy-900">
              Support Access
            </a>
            <a href="#sla" className="transition hover:text-navy-900">
              SLA &amp; Security
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Link href="/login?tab=CUSTOMER" className="btn-royal">
              Raise a Ticket <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Light Glossy Hero — 60% White/Ice, 30% #0A0A6C + Royal Blue, 10% #439495 + #E96B56 */}
      <section className="relative overflow-hidden border-b border-slate-200/80 bg-gradient-to-br from-white via-[#F4F6FD] to-tealBrand-50/50">
        <div className="pointer-events-none absolute -left-24 top-0 h-96 w-96 rounded-full bg-navy-900/[0.08] blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 right-10 h-80 w-80 rounded-full bg-coral-500/15 blur-3xl" />
        <div className="pointer-events-none absolute right-1/3 top-0 h-64 w-64 rounded-full bg-tealBrand-500/15 blur-3xl" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-tealBrand-500/35 bg-tealBrand-50 px-3.5 py-1.5 text-xs font-bold text-tealBrand-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-tealBrand-500" />
              AnexSECURE Pan-India Enterprise Support Desk
            </div>
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-ink-950 sm:text-5xl lg:text-6xl">
              One Unified Desk for{' '}
              <span className="bg-gradient-to-r from-navy-900 via-royal-700 to-tealBrand-500 bg-clip-text text-transparent">
                AnexGATE Security &amp; Infra.
              </span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-ink-700 sm:text-lg">
              Direct OEM-backed field support for <strong className="text-ink-950">CCTV</strong>,{' '}
              <strong className="text-ink-950">Routers</strong>,{' '}
              <strong className="text-ink-950">Firewalls</strong>, and{' '}
              <strong className="text-ink-950">OT Shield</strong> across India. Every ticket is
              triaged by <strong className="text-navy-900">AnexSECURE</strong> and resolved by our
              certified on-site engineers with photo proof and OTP verification.
            </p>
            <div className="flex flex-wrap gap-3.5 pt-2">
              <Link href="/login?tab=CUSTOMER" className="btn-royal px-6 py-3 text-sm">
                Open Support Request <ArrowRight className="h-4 w-4" />
              </Link>
              <a href="#products" className="btn-outline px-6 py-3 text-sm">
                Supported Products
              </a>
            </div>
          </div>

          {/* Light Frosted SLA Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-navy-900/10 bg-white/90 p-6 shadow-glass backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="font-mono text-[11px] font-bold text-navy-900">
                    ANEXSECURE COMMAND DESK
                  </div>
                  <div className="text-base font-bold text-ink-950">Enterprise Response SLAs</div>
                </div>
                <span className="rounded-full bg-tealBrand-50 px-3 py-1 text-xs font-bold text-tealBrand-700">
                  Pan-India
                </span>
              </div>
              <div className="mt-5 space-y-3">
                {[
                  {
                    label: 'Critical (Firewall / OT / Site Down)',
                    sla: '4h On-Site · 24×7',
                    dot: 'bg-signalRed-600',
                    text: 'text-signalRed-700 bg-signalRed-50',
                  },
                  {
                    label: 'High (VPN / Recording / WAN Fault)',
                    sla: '8h On-Site · 24×7',
                    dot: 'bg-coral-500',
                    text: 'text-coral-600 bg-coral-50',
                  },
                  {
                    label: 'Normal (Single Device / Config)',
                    sla: '24 Business Hrs',
                    dot: 'bg-tealBrand-500',
                    text: 'text-tealBrand-700 bg-tealBrand-50',
                  },
                  {
                    label: 'Verified Resolution',
                    sla: 'Before/After + OTP',
                    dot: 'bg-signalGreen-600',
                    text: 'text-signalGreen-700 bg-signalGreen-50',
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-[#F8FAFD] px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className={`h-2.5 w-2.5 rounded-full ${item.dot}`} />
                      <span className="text-xs font-semibold text-ink-900">{item.label}</span>
                    </div>
                    <span className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${item.text}`}>
                      {item.sla}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Supported AnexGATE Product Lines */}
      <section id="products" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-navy-900">
            Multi-Product Coverage
          </div>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
            Complete AnexGATE Product Ecosystem
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-ink-700">
            Single ticket portal covering physical surveillance, enterprise networking, perimeter
            cybersecurity, and industrial OT infrastructure across India.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.code}
                className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-soft transition hover:-translate-y-1 hover:border-navy-900/25 hover:shadow-glass"
              >
                <span className={`absolute left-0 top-0 h-1 w-full ${p.bar}`} />
                <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${p.accent}`}>
                  <Icon className="h-6 w-6" />
                </div>
                <div className="mt-4 font-mono text-[11px] font-bold text-ink-500">{p.code}</div>
                <h3 className="mt-1 text-base font-bold text-ink-950">{p.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-ink-700">{p.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5-Stage White-Labeled Journey */}
      <section id="workflow" className="border-t border-slate-200 bg-white py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-tealBrand-700">
              End-to-End Service Flow
            </div>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
              Managed Directly by AnexSECURE
            </h2>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {JOURNEY.map((j) => {
              const Icon = j.icon;
              return (
                <div
                  key={j.step}
                  className="group rounded-2xl border border-slate-200 bg-[#F8FAFD] p-5 shadow-soft transition hover:-translate-y-1 hover:border-navy-900/25 hover:bg-white"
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

      {/* Access Portals — Customer & Field Engineer only */}
      <section id="portals" className="border-y border-slate-200 bg-[#F4F7FC] py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-navy-900">
              Unified Access
            </div>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink-950">
              Open Your AnexTicket Workspace
            </h2>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-2">
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 shadow-soft transition hover:border-navy-900/30 hover:shadow-glass">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-royal-600 text-white shadow-royal">
                    <UserCheck className="h-6 w-6" />
                  </div>
                  <span className="rounded-full bg-signalGreen-50 px-3 py-1 text-[11px] font-bold text-signalGreen-700">
                    OTP Login
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-ink-950">Customer Support Portal</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-700">
                  Sign in with your mobile number to raise service tickets for CCTV, Routers,
                  Firewalls, or OT Shield, track your assigned AnexSECURE engineer live, and confirm
                  completion with OTP.
                </p>
              </div>
              <Link href="/login?tab=CUSTOMER" className="btn-royal mt-6 w-full">
                Open Customer Portal <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 shadow-soft transition hover:border-tealBrand-500/40 hover:shadow-glass">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-tealBrand-500 text-white shadow-soft">
                    <Smartphone className="h-6 w-6" />
                  </div>
                  <span className="rounded-full bg-tealBrand-50 px-3 py-1 text-[11px] font-bold text-tealBrand-700">
                    Verified Field ID
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-bold text-ink-950">Field Engineer Workspace</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-700">
                  View assigned site visits, verify arrival via GPS check-in, upload before/after
                  proof photos, capture customer quote approvals, and close tickets securely with
                  OTP.
                </p>
              </div>
              <Link href="/login?tab=ENGINEER" className="btn-dark mt-6 w-full">
                Open Engineer Workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* SLA & Security Strip — Crisp Light cards */}
      <section id="sla" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-coral-500/25 bg-gradient-to-br from-white to-coral-50/70 p-8 shadow-soft">
            <div className="flex items-center gap-2 text-coral-600">
              <AlertOctagon className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Priority Escalation</span>
            </div>
            <h3 className="mt-3 text-2xl font-bold text-ink-950">
              24×7 Triage for Critical Infrastructure
            </h3>
            <p className="mt-2 text-sm text-ink-700">
              Critical Firewall, OT Shield, Router, and full-site CCTV outages run on a 24×7
              AnexSECURE response clock with automatic escalation if delayed.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-signalRed-500/20 bg-white p-3.5 shadow-sm">
                <Clock className="mb-1.5 h-4 w-4 text-signalRed-600" />
                <div className="font-bold text-ink-950">Critical</div>
                <div className="text-ink-500">Remind 1h · Escalate 2h</div>
              </div>
              <div className="rounded-xl border border-navy-900/15 bg-white p-3.5 shadow-sm">
                <Clock className="mb-1.5 h-4 w-4 text-navy-900" />
                <div className="font-bold text-ink-950">Normal</div>
                <div className="text-ink-500">Remind 24h · Escalate 48h</div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-tealBrand-500/25 bg-gradient-to-br from-white to-tealBrand-50/70 p-8 shadow-soft">
            <div className="flex items-center gap-2 text-tealBrand-700">
              <Lock className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Defence in Depth</span>
            </div>
            <h3 className="mt-3 text-2xl font-bold text-ink-950">
              Enterprise Security &amp; India Residency
            </h3>
            <p className="mt-2 text-sm text-ink-700">
              Your site details, device inventories, and contact records are strictly encrypted and
              accessible only to authorized AnexSECURE service personnel during an active ticket.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {['DPDP Act 2023', 'CERT-In 180d Logs', 'PostgreSQL RLS', 'ES256 JWT', 'Argon2id'].map(
                (tag) => (
                  <span
                    key={tag}
                    className="rounded-lg border border-signalGreen-600/20 bg-white px-3 py-1.5 text-xs font-bold text-signalGreen-700 shadow-sm"
                  >
                    {tag}
                  </span>
                ),
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Light Clean Footer */}
      <footer className="border-t border-slate-200 bg-white py-10 text-ink-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 text-xs sm:flex-row sm:px-6 lg:px-8">
          <div className="font-bold text-navy-900">
            AnexTicket by AnexGATE · Supported by AnexSECURE
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <span>Helpline: Mon–Sat 8 AM – 8 PM IST · Critical 24×7 On-Call</span>
            <Link
              href="/login?tab=PARTNER"
              className="text-slate-400 underline-offset-4 transition hover:text-navy-900 hover:underline"
            >
              Authorized Service Desk
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
