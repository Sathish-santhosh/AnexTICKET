'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, LogOut, ShieldAlert } from 'lucide-react';
import { ApiClientError } from '@anexticket/api-client';
import { changePasswordSchema } from '@anexticket/shared';
import { PasswordField } from '@/components/password-field';
import { useChangePassword } from '@/lib/account-api';
import { useAuth } from '@/lib/auth-context';

type Errors = Partial<Record<'current' | 'next' | 'confirm' | 'form', string>>;

/**
 * First sign-in with the temporary password from the onboarding email. The API answers
 * 403 PASSWORD_CHANGE_REQUIRED to everything else until this succeeds.
 */
export default function SetPasswordPage() {
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const changePassword = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace('/login');
    else if (!user.mustChangePassword) router.replace('/dashboard');
  }, [loading, user, router]);

  function validate(): { errs: Errors; input?: { currentPassword?: string; newPassword: string } } {
    const errs: Errors = {};
    if (!current) errs.current = 'Enter the temporary password from the email';
    const parsed = changePasswordSchema.safeParse({ currentPassword: current || undefined, newPassword: next });
    if (!parsed.success) {
      const issue = parsed.error.issues.find((i) => i.path[0] === 'newPassword');
      if (issue) errs.next = issue.message;
    }
    if (!errs.next && confirm !== next) errs.confirm = 'The passwords do not match';
    return parsed.success ? { errs, input: parsed.data } : { errs };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { errs, input } = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0 || !input) return;
    const login = user?.email ?? user?.phone ?? '';
    try {
      await changePassword.mutateAsync(input);
      // Every session is signed out by the API; sign in again with the new password
      await logout();
      router.replace(`/login?passwordSet=1${login ? `&login=${encodeURIComponent(login)}` : ''}`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'INVALID_CURRENT_PASSWORD') {
        setErrors({ current: 'This is not the temporary password from the email' });
      } else if (err instanceof ApiClientError && err.details.length > 0) {
        setErrors({ next: err.details[0]?.message ?? err.message });
      } else {
        setErrors({ form: err instanceof Error ? err.message : 'Could not set the password. Try again.' });
      }
    }
  }

  if (loading || !user || !user.mustChangePassword) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <Loader2 className="h-5 w-5 animate-spin text-navy-900" aria-hidden="true" />
      </div>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-6">
      <form onSubmit={submit} noValidate className="glass-panel w-full max-w-md space-y-4 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-50 text-navy-900">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-ink-950">Set your own password</h1>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-500">
              Welcome, {user.fullName}. You signed in with a temporary password. Choose your own to continue; the
              temporary one stops working after this.
            </p>
          </div>
        </div>

        {errors.form && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-signalRed-500/25 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errors.form}</span>
          </div>
        )}

        <PasswordField
          id="sp-current"
          label="Temporary password (from the email)"
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            setErrors((x) => ({ ...x, current: undefined, form: undefined }));
          }}
          error={errors.current}
        />
        <PasswordField
          id="sp-new"
          label="New password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value);
            setErrors((x) => ({ ...x, next: undefined, form: undefined }));
          }}
          error={errors.next}
          showStrength={next.length > 0}
          strengthValue={next}
        />
        <PasswordField
          id="sp-confirm"
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            setErrors((x) => ({ ...x, confirm: undefined }));
          }}
          error={errors.confirm}
        />
        <p className="text-[11px] text-ink-500">At least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.</p>

        <button type="submit" disabled={changePassword.isPending} className="btn-royal w-full justify-center disabled:opacity-50">
          {changePassword.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Set password
        </button>
        <button
          type="button"
          onClick={async () => {
            await logout();
            router.replace('/login');
          }}
          className="btn-ghost w-full justify-center text-xs"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Sign out
        </button>
      </form>
    </main>
  );
}
