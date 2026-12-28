'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BellRing,
  Check,
  Dock,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserRound,
} from 'lucide-react';
import { LANGUAGE_OPTIONS, changePasswordSchema, type Language } from '@anexticket/shared';
import { Notice } from '@/components/partner-desk-ui';
import { PasswordField } from '@/components/password-field';
import { Skeleton } from '@/components/skeleton';
import { ThemePreference, useTheme } from '@/components/theme-provider';
import { useAuth } from '@/lib/auth-context';
import { NOTIFICATION_GROUP_LABELS, type NotificationGroup } from '@/lib/notifications';
import { useAccountSettingsQuery, useChangePassword, useUpdateAccount } from '@/lib/partner-self-hooks';
import { useAdminUiStore } from '@/lib/ui-store';
import { useUiPrefs } from '@/lib/ui-prefs';

export interface SettingsSection {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const THEMES: Array<{ id: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }>; bg: string; card: string }> = [
  { id: 'system', label: 'Auto', icon: Monitor, bg: 'linear-gradient(135deg,#F4F5FA 50%,#1A2035 50%)', card: 'linear-gradient(135deg,#FFFFFF 50%,#232A42 50%)' },
  { id: 'light', label: 'Light', icon: Sun, bg: '#F4F5FA', card: '#FFFFFF' },
  { id: 'dark', label: 'Dark', icon: Moon, bg: '#1A2035', card: '#232A42' },
];

const ADMIN_GROUPS: NotificationGroup[] = ['PARTNERS', 'REQUESTS', 'COMPLAINTS', 'ENGINEERS', 'SYSTEM'];
const PARTNER_GROUPS: NotificationGroup[] = ['REQUESTS', 'COMPLAINTS', 'ENGINEERS', 'COMPANY', 'SYSTEM'];

export const ACCOUNT_SECTIONS: SettingsSection[] = [
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'security', label: 'Password & security', icon: KeyRound },
  { id: 'alerts', label: 'Notifications', icon: BellRing },
  { id: 'appearance', label: 'Appearance', icon: Palette },
];

function SectionCard({ id, icon: Icon, title, subtitle, children }: { id: string; icon: SettingsSection['icon']; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="at-card scroll-mt-24 p-5 sm:p-6">
      <div className="mb-4 flex items-start gap-3 border-b border-line-soft pb-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-base font-bold text-ink-950">
            {title}
          </h2>
          <p className="text-xs text-ink-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center justify-between gap-4 py-2.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink-950">{label}</span>
        {hint && <span className="block text-xs text-ink-500">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-navy-900' : 'bg-line'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

/** Left rail on desktop, sideways chips on phones; scrolls to the section. */
export function SettingsNav({ sections }: { sections: SettingsSection[] }) {
  const [active, setActive] = useState(sections[0]?.id);
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-20% 0px -70% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);
  const go = (id: string) => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <nav aria-label="Settings sections" className="lg:sticky lg:top-4">
      <ul className="chrome-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-1 lg:overflow-visible lg:p-0">
        {sections.map((s) => {
          const Icon = s.icon;
          const on = active === s.id;
          return (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(s.id)}
                aria-current={on ? 'true' : undefined}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold transition lg:text-[13px] ${
                  on ? 'bg-navy-900 text-white' : 'border border-line bg-canvas-card text-ink-700 hover:bg-navy-50 lg:border-0 lg:bg-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Profile, password, notification and appearance sections shared by Admin and Partner settings. */
export function AccountSettingsSections({ scope, only }: { scope: 'ADMIN' | 'PARTNER'; /** Render just this section (profile, security, alerts, appearance). */ only?: string }) {
  const show = (id: string) => !only || only === id;
  const router = useRouter();
  const { user, logout } = useAuth();
  const { preference, resolved, setPreference } = useTheme();
  const { navLayout, setNavLayout } = useAdminUiStore();
  const { prefs, update: updatePrefs } = useUiPrefs();
  const settings = useAccountSettingsQuery(Boolean(user));
  const updateAccount = useUpdateAccount();
  const changePassword = useChangePassword();
  const s = settings.data;

  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [fullName, setFullName] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    if (s) {
      setFullName(s.fullName);
      setLanguage(s.preferredLanguage);
    }
  }, [s]);
  useEffect(() => {
    setBrowserPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }, []);

  const dirty = Boolean(s && (fullName.trim() !== s.fullName || language !== s.preferredLanguage));
  const groups = scope === 'ADMIN' ? ADMIN_GROUPS : PARTNER_GROUPS;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await updateAccount.mutateAsync({
        ...(fullName.trim() !== s?.fullName ? { fullName: fullName.trim() } : {}),
        ...(language !== s?.preferredLanguage ? { preferredLanguage: language } : {}),
      });
      setBanner({ kind: 'ok', text: 'Profile saved.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not save' });
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (newPassword !== confirmPassword) return setBanner({ kind: 'err', text: 'The new passwords do not match.' });
    const parsed = changePasswordSchema.safeParse({ currentPassword: currentPassword || undefined, newPassword });
    if (!parsed.success) return setBanner({ kind: 'err', text: parsed.error.issues[0]?.message ?? 'Check the password' });
    try {
      await changePassword.mutateAsync(parsed.data);
      await logout();
      router.replace('/');
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not change the password' });
    }
  }

  async function toggleBrowserAlerts(on: boolean) {
    if (!on) return updatePrefs({ browserAlerts: false });
    if (typeof Notification === 'undefined') return;
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    setBrowserPerm(perm);
    updatePrefs({ browserAlerts: perm === 'granted' });
  }

  const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="space-y-5">
      {banner && <Notice kind={banner.kind} text={banner.text} />}
      {settings.isError && <Notice kind="err" text={settings.error.message} />}

      {show('profile') && (
      <SectionCard id="profile" icon={UserRound} title="Profile" subtitle="Your name and the language used for SMS and email.">
        {!s ? (
          <Skeleton className="h-40 rounded-xl" />
        ) : (
          <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="st-name" className="mb-1 block text-xs font-semibold text-ink-900">Full name</label>
              <input placeholder="Your full name" id="st-name" className="input-light" value={fullName} disabled={!s.canEditName} maxLength={150} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="st-lang" className="mb-1 block text-xs font-semibold text-ink-900">Language</label>
              <select id="st-lang" className="input-light" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className="mb-1 block text-xs font-semibold text-ink-900">Email</span>
              <div className="input-light flex items-center bg-canvas-well text-ink-500">{s.email ?? '—'}</div>
            </div>
            <div>
              <span className="mb-1 block text-xs font-semibold text-ink-900">Mobile</span>
              <div className="input-light flex items-center bg-canvas-well text-ink-500">{s.phone ?? '—'}</div>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11.5px] text-ink-500">
                Member since {new Date(s.memberSince).toLocaleDateString('en-IN')}
                {s.lastLoginAt ? ` · last sign-in ${fmt(s.lastLoginAt)}` : ''}. Email and mobile are changed by
                {scope === 'ADMIN' ? ' a Super Admin (Users & Access).' : ' AnexSECURE support.'}
              </p>
              <button type="submit" disabled={!dirty || updateAccount.isPending} className="btn-royal shrink-0 text-xs disabled:opacity-50">
                {updateAccount.isPending ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </form>
        )}
      </SectionCard>
      )}

      {show('security') && (
      <SectionCard id="security" icon={ShieldCheck} title="Password & security" subtitle="Changing the password signs you out on every device.">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
          <form onSubmit={savePassword} className="space-y-3">
            {s?.hasPassword !== false && (
              <PasswordField id="st-pw-current" label="Current password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            )}
            <PasswordField id="st-pw-new" label="New password" autoComplete="new-password" showStrength strengthValue={newPassword} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <PasswordField id="st-pw-confirm" label="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            <button type="submit" disabled={changePassword.isPending || !newPassword} className="btn-royal text-xs disabled:opacity-50">
              {changePassword.isPending ? 'Updating…' : 'Update password & sign out everywhere'}
            </button>
          </form>
          <div className="flex flex-col gap-3 rounded-xl bg-canvas-well p-4 text-xs">
          <dl className="space-y-2.5">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-500">Two-factor (authenticator app)</dt>
              <dd className={`font-bold ${s?.mfaEnabled ? 'text-signalGreen-700' : 'text-ink-700'}`}>{s ? (s.mfaEnabled ? 'On' : 'Off') : '—'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-500">Last sign-in</dt>
              <dd className="font-bold text-ink-950">{s?.lastLoginAt ? fmt(s.lastLoginAt) : '—'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-500">Account type</dt>
              <dd className="font-bold text-ink-950">{scope === 'ADMIN' ? 'AnexSECURE admin' : 'Partner owner'}</dd>
            </div>
          </dl>
          <div className="border-t border-line pt-3">
            <div className="font-bold text-ink-950">A strong password</div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-500">
              <li>12+ characters, mixing letters, numbers and a symbol</li>
              <li>Not reused from email, banking or another site</li>
              <li>Never shared: AnexSECURE staff will never ask for it</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              window.location.replace('/');
            }}
            className="btn-ghost mt-auto w-full text-xs text-signalRed-700"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out on this device
          </button>
          </div>
        </div>
      </SectionCard>
      )}

      {show('alerts') && (
      <SectionCard id="alerts" icon={BellRing} title="Notifications" subtitle="What shows in the bell. Saved on this browser.">
        <div className="divide-y divide-line-soft">
          {groups.map((g) => (
            <Toggle
              key={g}
              label={NOTIFICATION_GROUP_LABELS[g]}
              hint={g === 'SYSTEM' ? 'Backend health warnings' : `Alerts about ${NOTIFICATION_GROUP_LABELS[g].toLowerCase()}`}
              checked={!prefs.mutedGroups.includes(g)}
              onChange={(on) => updatePrefs({ mutedGroups: on ? prefs.mutedGroups.filter((x) => x !== g) : [...prefs.mutedGroups, g] })}
            />
          ))}
          <Toggle
            label="Browser pop-up for new alerts"
            hint={
              browserPerm === 'unsupported'
                ? 'This browser does not support notifications'
                : browserPerm === 'denied'
                  ? 'Blocked in browser site settings — allow notifications for this site first'
                  : 'Shows a desktop notification while this tab is open in the background'
            }
            checked={prefs.browserAlerts && browserPerm === 'granted'}
            disabled={browserPerm === 'unsupported' || browserPerm === 'denied'}
            onChange={(on) => void toggleBrowserAlerts(on)}
          />
        </div>
      </SectionCard>
      )}

      {show('appearance') && (
      <SectionCard id="appearance" icon={Palette} title="Appearance" subtitle={`Theme and layout for this device · now ${resolved}${preference === 'system' ? ' (browser)' : ''}.`}>
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map((t) => {
            const on = preference === t.id;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreference(t.id)}
                aria-pressed={on}
                className={`rounded-2xl border p-2.5 text-left transition ${on ? 'border-royal-700 bg-navy-50 ring-2 ring-royal-700/25' : 'border-line bg-canvas-well hover:border-navy-100'}`}
              >
                <span className="relative block h-14 overflow-hidden rounded-lg border border-line sm:h-20" style={{ background: t.bg }}>
                  <span className="absolute inset-x-2 bottom-0 top-2 rounded-t-md border border-b-0 border-black/10" style={{ background: t.card }} />
                  {on && (
                    <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-brandRed text-white">
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  )}
                </span>
                <span className="mt-2 flex items-center gap-1.5 text-xs font-bold text-ink-950">
                  <Icon className="h-3.5 w-3.5 text-royal-700" /> {t.label}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 divide-y divide-line-soft border-t border-line-soft">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="block text-sm font-semibold text-ink-950">Navigation layout</span>
              <span className="block text-xs text-ink-500">Left sidebar rail or floating bottom dock</span>
            </span>
            <div className="inline-flex rounded-xl border border-line bg-canvas-well p-1 text-xs font-bold">
              {(
                [
                  ['sidebar', 'Sidebar', PanelLeft],
                  ['dock', 'Dock', Dock],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setNavLayout(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${navLayout === id ? 'bg-navy-900 text-white' : 'text-ink-500 hover:text-ink-950'}`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
          </div>
          <Toggle
            label="Reduce motion"
            hint="Turns off map pulses, chart and page animations (your OS setting is always respected)"
            checked={prefs.reduceMotion}
            onChange={(on) => updatePrefs({ reduceMotion: on })}
          />
        </div>
      </SectionCard>
      )}
    </div>
  );
}

export const PLATFORM_SECTION: SettingsSection = { id: 'platform', label: 'Platform policies', icon: SlidersHorizontal };
