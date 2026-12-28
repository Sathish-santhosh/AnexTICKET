'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, KeyRound, Languages, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { LANGUAGE_OPTIONS, changePasswordSchema, type Language } from '@anexticket/shared';
import { PasswordField } from '@/components/password-field';
import { PortalShell } from '@/components/portal-shell';
import { ErrorNote, formatDate, Spinner } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useAccountSettings, useChangePassword, useUpdateAccount } from '@/lib/account-api';
import { useAuth } from '@/lib/auth-context';

export default function SettingsPage() {
  return (
    <PortalShell customerOnly={false}>
      <SettingsBody />
    </PortalShell>
  );
}

function SettingsBody() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const settings = useAccountSettings(Boolean(user));
  const update = useUpdateAccount();
  const changePassword = useChangePassword();
  const s = settings.data;
  const isEngineer = user?.userType === 'ENGINEER';

  const [fullName, setFullName] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [saved, setSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  useEffect(() => {
    if (s) {
      setFullName(s.fullName);
      setLanguage(s.preferredLanguage);
    }
  }, [s]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);

  const dirty = Boolean(s && ((s.canEditName && fullName.trim() !== s.fullName) || language !== s.preferredLanguage));

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    setSaved(false);
    setProfileError(null);
    try {
      await update.mutateAsync({
        ...(s.canEditName && fullName.trim() !== s.fullName ? { fullName: fullName.trim() } : {}),
        ...(language !== s.preferredLanguage ? { preferredLanguage: language } : {}),
      });
      setSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not save');
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    if (newPassword !== confirmPassword) {
      setPwError('The new passwords do not match.');
      return;
    }
    const parsed = changePasswordSchema.safeParse({ currentPassword: currentPassword || undefined, newPassword });
    if (!parsed.success) {
      setPwError(parsed.error.issues[0]?.message ?? 'Check the password');
      return;
    }
    try {
      await changePassword.mutateAsync(parsed.data);
      await logout();
      router.replace('/login');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not change the password');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">Settings</h1>
        <p className="mt-0.5 text-sm text-ink-500">Your name, language for messages, password and sign-in.</p>
      </div>
      {settings.isError && <ErrorNote message={settings.error.message} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="glass-panel p-5 sm:p-6" aria-labelledby="acc-title">
          <h2 id="acc-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <UserRound className="h-4 w-4 text-navy-900" /> Account
          </h2>
          {!s ? (
            <Skeleton className="mt-4 h-40 rounded-2xl" />
          ) : (
            <form onSubmit={saveProfile} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="set-name" className="mb-1 block text-sm font-semibold text-ink-900">
                  Full name
                </label>
                <input placeholder="Your full name"
                  id="set-name"
                  className="input-light min-h-[44px] text-sm disabled:opacity-70"
                  value={fullName}
                  maxLength={150}
                  disabled={!s.canEditName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setSaved(false);
                  }}
                />
                {!s.canEditName && <p className="mt-1 text-xs text-ink-500">Your name is part of your verified ID. Ask your service desk to change it.</p>}
              </div>
              <div>
                <label htmlFor="set-lang" className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-ink-900">
                  <Languages className="h-4 w-4" /> Language for SMS and email
                </label>
                <select
                  id="set-lang"
                  className="input-light min-h-[44px] text-sm"
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value as Language);
                    setSaved(false);
                  }}
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold text-ink-500">Mobile</dt>
                  <dd className="font-mono font-semibold text-ink-950">{s.phone ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-ink-500">Email</dt>
                  <dd className="break-words font-semibold text-ink-950">{s.email ?? '—'}</dd>
                </div>
              </dl>
              {profileError && <ErrorNote message={profileError} />}
              <div className="flex items-center gap-3">
                <button type="submit" disabled={!dirty || update.isPending} className="btn-royal disabled:opacity-50">
                  {update.isPending ? <Spinner /> : null} Save
                </button>
                {saved && (
                  <span role="status" className="inline-flex items-center gap-1 text-sm font-semibold text-tealBrand-700">
                    <CheckCircle2 className="h-4 w-4" /> Saved
                  </span>
                )}
              </div>
              {!isEngineer && (
                <p className="text-xs text-ink-500">
                  Company, GST and billing address are on your{' '}
                  <Link href="/profile" className="font-semibold text-navy-700 underline">
                    Profile
                  </Link>
                  .
                </p>
              )}
            </form>
          )}
        </section>

        <section className="glass-panel p-5 sm:p-6" aria-labelledby="pw-title">
          <h2 id="pw-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <KeyRound className="h-4 w-4 text-navy-900" /> {s && !s.hasPassword ? 'Set a password' : 'Change password'}
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {s && !s.hasPassword
              ? 'You sign in with a mobile OTP today. A password lets you sign in without waiting for an SMS.'
              : 'You will be signed out on every device and asked to sign in again.'}
          </p>
          <form onSubmit={savePassword} className="mt-4 space-y-3">
            {(!s || s.hasPassword) && (
              <PasswordField id="pw-current" label="Current password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            )}
            <PasswordField id="pw-new" label="New password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <PasswordField id="pw-confirm" label="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            <p className="text-xs text-ink-500">At least 8 characters with upper and lower case letters, a number and a symbol.</p>
            {pwError && <ErrorNote message={pwError} />}
            <button type="submit" disabled={changePassword.isPending || !newPassword} className="btn-royal w-full disabled:opacity-50">
              {changePassword.isPending ? <Spinner /> : null} {s && !s.hasPassword ? 'Set password' : 'Update password'}
            </button>
          </form>
        </section>

        <section className="glass-panel p-5 sm:p-6 lg:col-span-2" aria-labelledby="sec-title">
          <h2 id="sec-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <ShieldCheck className="h-4 w-4 text-navy-900" /> Sign-in
          </h2>
          <div className="mt-3 flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="text-ink-700">
              {s ? (
                <>
                  Member since <b className="text-ink-950">{formatDate(s.memberSince)}</b>
                  {s.lastLoginAt ? (
                    <>
                      {' '}
                      · last sign-in <b className="text-ink-950">{formatDate(s.lastLoginAt, true)}</b>
                    </>
                  ) : null}
                </>
              ) : (
                <Skeleton className="h-5 w-64 rounded-md" />
              )}
            </div>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.replace('/login');
              }}
              className="chrome-btn self-start text-signalRed-700"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
