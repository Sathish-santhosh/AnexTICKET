'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Settings, ShieldCheck, UserRound } from 'lucide-react';
import { LANGUAGE_OPTIONS, changePasswordSchema, type Language } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { Notice, PartnerPageHeader } from '@/components/partner-desk-ui';
import { PasswordField } from '@/components/password-field';
import { Skeleton } from '@/components/skeleton';
import { useTheme } from '@/components/theme-provider';
import { useAuth } from '@/lib/auth-context';
import { useAccountSettingsQuery, useChangePassword, useUpdateAccount } from '@/lib/partner-self-hooks';

export default function PartnerSettingsPage() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { preference: theme, setPreference: setTheme } = useTheme();
  const settings = useAccountSettingsQuery(Boolean(user && user.userType === 'PARTNER_USER'));
  const update = useUpdateAccount();
  const changePassword = useChangePassword();
  const s = settings.data;

  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [fullName, setFullName] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  useEffect(() => {
    if (s) {
      setFullName(s.fullName);
      setLanguage(s.preferredLanguage);
    }
  }, [s]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await update.mutateAsync({
        ...(fullName.trim() !== s?.fullName ? { fullName: fullName.trim() } : {}),
        ...(language !== s?.preferredLanguage ? { preferredLanguage: language } : {}),
      });
      setBanner({ kind: 'ok', text: 'Saved.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not save' });
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (newPassword !== confirmPassword) {
      setBanner({ kind: 'err', text: 'The new passwords do not match.' });
      return;
    }
    const parsed = changePasswordSchema.safeParse({ currentPassword: currentPassword || undefined, newPassword });
    if (!parsed.success) {
      setBanner({ kind: 'err', text: parsed.error.issues[0]?.message ?? 'Check the password' });
      return;
    }
    try {
      await changePassword.mutateAsync(parsed.data);
      await logout();
      router.replace('/login');
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not change the password' });
    }
  }

  const dirty = Boolean(s && (fullName.trim() !== s.fullName || language !== s.preferredLanguage));

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader icon={Settings} title="Settings" subtitle="Your own sign-in, name, language and display." />
        {banner && <Notice kind={banner.kind} text={banner.text} />}
        {settings.isError && <Notice kind="err" text={settings.error.message} />}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="at-card rounded-2xl p-5" aria-labelledby="me-title">
            <h2 id="me-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <UserRound className="h-4 w-4 text-navy-900" /> Your profile
            </h2>
            {!s ? (
              <Skeleton className="mt-4 h-40 rounded-xl" />
            ) : (
              <form onSubmit={saveProfile} className="mt-3 space-y-3 text-xs">
                <div>
                  <label htmlFor="s-name" className="mb-1 block font-semibold text-ink-900">Full name</label>
                  <input id="s-name" className="input-light text-xs" value={fullName} maxLength={150} onChange={(e) => setFullName(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="mb-1 font-semibold text-ink-500">Email (sign-in)</div>
                    <div className="font-semibold text-ink-950">{s.email ?? '—'}</div>
                  </div>
                  <div>
                    <div className="mb-1 font-semibold text-ink-500">Phone</div>
                    <div className="font-mono font-semibold text-ink-950">{s.phone ?? '—'}</div>
                  </div>
                </div>
                <div>
                  <label htmlFor="s-lang" className="mb-1 block font-semibold text-ink-900">Language for SMS and email</label>
                  <select id="s-lang" className="input-light text-xs" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
                    {LANGUAGE_OPTIONS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" disabled={!dirty || update.isPending} className="btn-royal w-full text-xs disabled:opacity-50">
                  {update.isPending ? 'Saving…' : 'Save changes'}
                </button>
                <p className="text-[11px] text-ink-500">
                  Member since {new Date(s.memberSince).toLocaleDateString('en-IN')}
                  {s.lastLoginAt ? ` · last sign-in ${new Date(s.lastLoginAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
                </p>
              </form>
            )}
          </section>

          <section className="at-card rounded-2xl p-5" aria-labelledby="pw-title">
            <h2 id="pw-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <KeyRound className="h-4 w-4 text-navy-900" /> {s && !s.hasPassword ? 'Set a password' : 'Change password'}
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-500">You will be signed out everywhere and asked to sign in again.</p>
            <form onSubmit={savePassword} className="mt-3 space-y-3 text-xs">
              {(!s || s.hasPassword) && (
                <PasswordField id="pw-current" label="Current password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
              )}
              <PasswordField
                id="pw-new"
                label="New password"
                autoComplete="new-password"
                showStrength
                strengthValue={newPassword}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <PasswordField id="pw-confirm" label="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
              <p className="text-[11px] text-ink-500">At least 8 characters with upper and lower case letters, a number and a symbol.</p>
              <button type="submit" disabled={changePassword.isPending || !newPassword} className="btn-royal w-full text-xs disabled:opacity-50">
                {changePassword.isPending ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </section>

          <section className="at-card rounded-2xl p-5" aria-labelledby="sec-title">
            <h2 id="sec-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <ShieldCheck className="h-4 w-4 text-navy-900" /> Security
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-500">Two-step sign-in (authenticator app)</dt>
                <dd className={`font-bold ${s?.mfaEnabled ? 'text-signalGreen-700' : 'text-ink-700'}`}>{s ? (s.mfaEnabled ? 'On' : 'Off') : '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-500">Password</dt>
                <dd className="font-bold text-ink-700">{s ? (s.hasPassword ? 'Set' : 'Not set') : '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="at-card rounded-2xl p-5" aria-labelledby="disp-title">
            <h2 id="disp-title" className="text-sm font-bold text-ink-950">Display</h2>
            <div className="mt-3 inline-flex rounded-xl border border-line bg-canvas-well p-1 text-xs font-bold" role="group" aria-label="Theme">
              {(['light', 'dark', 'system'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={theme === t}
                  onClick={() => setTheme(t)}
                  className={`rounded-lg px-3 py-1.5 capitalize ${theme === t ? 'bg-navy-700 text-white' : 'text-ink-700'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </AdminShell>
  );
}
