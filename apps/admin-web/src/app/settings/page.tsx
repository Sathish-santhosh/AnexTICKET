'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Boxes,
  CalendarDays,
  ChevronRight,
  Clock3,
  KeyRound,
  Layers,
  MessageSquareText,
  Palette,
  Settings,
  SlidersHorizontal,
  UserRound,
  Workflow,
} from 'lucide-react';
import { AccountSettingsSections } from '@/components/account-settings';
import { AdminShell } from '@/components/admin-shell';
import { PlatformPolicies } from '@/components/settings/platform-policies';
import { HolidaySection, RulesSection, SlaSection, TemplateSection } from '@/components/settings/ops-sections';
import { ProductsSection } from '@/components/settings/products-section';
import { TiersSection } from '@/components/settings/tiers-section';
import { PolicyCardsSkeleton, Skeleton } from '@/components/skeleton';
import { useMasterDataQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useOpsSettingsQuery } from '@/lib/ops-hooks';

type Icon = React.ComponentType<{ className?: string }>;
type SectionId =
  | 'profile'
  | 'security'
  | 'alerts'
  | 'appearance'
  | 'products'
  | 'tiers'
  | 'sla'
  | 'rules'
  | 'holidays'
  | 'templates'
  | 'policies';

interface SectionDef {
  id: SectionId;
  label: string;
  blurb: string;
  icon: Icon;
  group: 'account' | 'platform';
  /** Needs the operations settings feed (admin with dashboard access). */
  ops?: boolean;
}

const SECTIONS: SectionDef[] = [
  { id: 'profile', label: 'Profile', blurb: 'Name, email and language', icon: UserRound, group: 'account' },
  { id: 'security', label: 'Password & security', blurb: 'Password and sign-out', icon: KeyRound, group: 'account' },
  { id: 'alerts', label: 'Notifications', blurb: 'What shows in the bell', icon: BellRing, group: 'account' },
  { id: 'appearance', label: 'Appearance', blurb: 'Theme and layout', icon: Palette, group: 'account' },
  { id: 'products', label: 'Products', blurb: 'CCTV, IAS, ACS, AFAS and more', icon: Boxes, group: 'platform', ops: true },
  { id: 'tiers', label: 'Partner tiers & range', blurb: 'Tier limits and service km', icon: Layers, group: 'platform', ops: true },
  { id: 'sla', label: 'Target times', blurb: 'Assign, reach and fix targets', icon: Clock3, group: 'platform', ops: true },
  { id: 'rules', label: 'Alerts & scoring rules', blurb: 'Control centre, complaints, scores', icon: Workflow, group: 'platform', ops: true },
  { id: 'holidays', label: 'Holidays', blurb: 'Days target-time clocks pause', icon: CalendarDays, group: 'platform', ops: true },
  { id: 'templates', label: 'Message templates', blurb: 'SMS, email and WhatsApp text', icon: MessageSquareText, group: 'platform', ops: true },
  { id: 'policies', label: 'Platform policies', blurb: 'Business hours, request rules', icon: SlidersHorizontal, group: 'platform' },
];

/** Panel header copy: what the section controls, in plain words. */
const INTRO: Record<SectionId, { title: string; text: string }> = {
  profile: { title: 'Profile', text: 'How you appear to your team, and the language used for your SMS and email.' },
  security: { title: 'Password & security', text: 'Keep your account safe. Changing your password signs you out on every device.' },
  alerts: { title: 'Notifications', text: 'Choose which alerts reach the bell and your browser. Saved on this browser only.' },
  appearance: { title: 'Appearance', text: 'Light or dark theme and the navigation layout for this device.' },
  products: { title: 'Products', text: 'Add or retire the product lines partners service and customers raise requests for.' },
  tiers: { title: 'Partner tiers & service range', text: 'Starting limits for partners on each tier, and the distances partners can choose to cover.' },
  sla: { title: 'Target times', text: 'How fast each priority must be assigned, reached and fixed, and when reminders and escalations fire.' },
  rules: { title: 'Alerts & scoring rules', text: 'When the control centre flags a request, complaint deadlines, auto-close and how partner scores are calculated.' },
  holidays: { title: 'Holidays', text: 'National and state holidays. Business-hours target-time clocks pause on these days.' },
  templates: { title: 'Message templates', text: 'The text sent to customers, partners and engineers. Use {{placeholders}} for names, numbers and links.' },
  policies: { title: 'Platform policies', text: 'Business hours, request timers and partner ranking. Every save is versioned and written to the audit chain.' },
};

function readHash(): SectionId | null {
  if (typeof window === 'undefined') return null;
  const h = window.location.hash.replace('#', '');
  if (h === 'platform') return 'policies';
  return SECTIONS.some((s) => s.id === h) ? (h as SectionId) : null;
}

export default function SettingsPage() {
  const { user, hasPermission } = useAuth();
  const canEdit = hasPermission('settings:write');
  const canOps = Boolean(user && user.userType === 'ADMIN' && hasPermission('dashboard:admin_read'));
  const visible = useMemo(() => SECTIONS.filter((s) => !s.ops || canOps), [canOps]);
  const [active, setActive] = useState<SectionId>('profile');

  useEffect(() => {
    const fromHash = readHash();
    if (fromHash) setActive(fromHash);
    const onHash = () => {
      const h = readHash();
      if (h) setActive(h);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const choose = (id: SectionId) => {
    setActive(id);
    window.history.replaceState(null, '', `#${id}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const current = visible.find((s) => s.id === active) ?? visible[0];
  const intro = INTRO[current.id];
  const CurrentIcon = current.icon;

  return (
    <AdminShell>
      <div className="space-y-5">
        <header className="at-card relative overflow-hidden rounded-2xl p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-navy-500/10 blur-3xl" />
          <div className="relative flex flex-wrap items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-navy-900 text-white shadow-royal">
              <Settings className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-extrabold tracking-tight text-ink-950">Settings</h1>
              <p className="mt-0.5 text-sm text-ink-500">Your account, and how the platform runs: products, tiers, response times, rules and messages.</p>
            </div>
            {!canEdit && canOps && (
              <span className="chip-org rounded-full px-3 py-1 text-[11px] font-bold">View only · a Super Admin can edit platform settings</span>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[272px_minmax(0,1fr)]">
          {/* Phones and tablets: one picker */}
          <label className="block lg:hidden">
            <span className="sr-only">Settings section</span>
            <select value={current.id} onChange={(e) => choose(e.target.value as SectionId)} className="input-light w-full text-sm font-semibold">
              <optgroup label="Your account">
                {visible.filter((s) => s.group === 'account').map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </optgroup>
              {visible.some((s) => s.group === 'platform') && (
                <optgroup label="Platform">
                  {visible.filter((s) => s.group === 'platform').map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>

          {/* Desktop: grouped side menu */}
          <nav aria-label="Settings sections" className="hidden lg:block">
            <div className="at-card sticky top-4 space-y-4 rounded-2xl p-3">
              <NavGroup title="Your account" items={visible.filter((s) => s.group === 'account')} active={current.id} onChoose={choose} />
              <NavGroup title="Platform" items={visible.filter((s) => s.group === 'platform')} active={current.id} onChoose={choose} />
            </div>
          </nav>

          <section className="min-w-0" aria-labelledby="settings-panel-title">
            <div key={current.id} className="animate-fade-up space-y-4">
              <div className="flex items-start gap-3 px-1">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy-900">
                  <CurrentIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-500">{current.group === 'account' ? 'Your account' : 'Platform'}</p>
                  <h2 id="settings-panel-title" className="text-lg font-extrabold text-ink-950">{intro.title}</h2>
                  <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-ink-500">{intro.text}</p>
                </div>
              </div>
              <Panel id={current.id} canEdit={canEdit} canOps={canOps} />
            </div>
          </section>
        </div>
      </div>
    </AdminShell>
  );
}

function NavGroup({ title, items, active, onChoose }: { title: string; items: SectionDef[]; active: SectionId; onChoose: (id: SectionId) => void }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-500">{title}</p>
      <ul className="space-y-0.5">
        {items.map((s) => {
          const on = s.id === active;
          const ItemIcon = s.icon;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onChoose(s.id)}
                aria-current={on ? 'page' : undefined}
                className={`group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${on ? 'bg-navy-900 text-white shadow-royal' : 'text-ink-700 hover:bg-navy-50'}`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${on ? 'bg-white/15' : 'bg-canvas-muted text-navy-900'}`}>
                  <ItemIcon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold">{s.label}</span>
                  <span className={`block truncate text-[10.5px] ${on ? 'text-white/70' : 'text-ink-500'}`}>{s.blurb}</span>
                </span>
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition ${on ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'}`} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Panel({ id, canEdit, canOps }: { id: SectionId; canEdit: boolean; canOps: boolean }) {
  if (id === 'profile' || id === 'security' || id === 'alerts' || id === 'appearance') {
    return <AccountSettingsSections scope="ADMIN" only={id} />;
  }
  if (id === 'policies') return <PoliciesPanel canEdit={canEdit} />;
  return <OpsPanel id={id} canEdit={canEdit && canOps} canOps={canOps} />;
}

function PoliciesPanel({ canEdit }: { canEdit: boolean }) {
  const { user } = useAuth();
  const master = useMasterDataQuery(Boolean(user));
  if (master.isError) return <ErrorBox text={`Couldn't load platform policies: ${master.error.message}`} />;
  if (!master.data) {
    return (
      <div className="grid gap-4">
        <PolicyCardsSkeleton count={3} />
      </div>
    );
  }
  return <PlatformPolicies settings={master.data.settings} canEdit={canEdit} />;
}

function OpsPanel({ id, canEdit, canOps }: { id: SectionId; canEdit: boolean; canOps: boolean }) {
  const settings = useOpsSettingsQuery(canOps);
  if (!canOps) return <ErrorBox text="Your role can't view this section." />;
  if (settings.isError) return <ErrorBox text={settings.error.message} />;
  if (!settings.data) return <Skeleton className="h-80 w-full rounded-2xl" />;
  const s = settings.data;
  switch (id) {
    case 'products':
      return <ProductsSection lines={s.productLines} canEdit={canEdit} />;
    case 'tiers':
      return <TiersSection tiers={s.tiers} ranges={s.serviceRanges} canEdit={canEdit} />;
    case 'sla':
      return <SlaSection s={s} canEdit={canEdit} />;
    case 'rules':
      return <RulesSection s={s} canEdit={canEdit} />;
    case 'holidays':
      return <HolidaySection s={s} canEdit={canEdit} />;
    case 'templates':
      return <TemplateSection s={s} canEdit={canEdit} />;
    default:
      return null;
  }
}

function ErrorBox({ text }: { text: string }) {
  return <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-semibold text-signalRed-700">{text}</div>;
}
