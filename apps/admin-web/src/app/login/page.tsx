'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import QRCode from 'qrcode';
import { ArrowRight, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { LoginResponseData, totpCodeSchema } from '@anexticket/shared';
import { ApiClientError, apiRequest } from '@anexticket/api-client';
import { useAuth } from '@/lib/auth-context';

const adminLoginFormSchema = z.object({
  identifier: z.string().trim().email('Enter a valid work email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const mfaFormSchema = z.object({
  code: totpCodeSchema,
});

type LoginFormValues = z.infer<typeof adminLoginFormSchema>;
type MfaFormValues = z.infer<typeof mfaFormSchema>;

export default function AdminLoginPage() {
  const router = useRouter();
  const { setSession } = useAuth();

  const [step, setStep] = useState<'CREDENTIALS' | 'MFA'>('CREDENTIALS');
  const [challengeToken, setChallengeToken] = useState('');
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupQrDataUrl, setSetupQrDataUrl] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(adminLoginFormSchema),
    defaultValues: { identifier: 'admin@anexticket.local', password: '' },
  });

  const mfaForm = useForm<MfaFormValues>({
    resolver: zodResolver(mfaFormSchema),
    defaultValues: { code: '' },
  });

  async function onSubmitCredentials(values: LoginFormValues) {
    setServerError(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ ...values, portal: 'ADMIN' }),
        },
        false,
      );

      if (res.data.requiresMfa && res.data.challengeToken) {
        setChallengeToken(res.data.challengeToken);
        if (res.data.mfaSetupRequired) {
          const setupRes = await apiRequest<{ secret: string; otpauthUri: string }>(
            '/auth/2fa/setup',
            {
              method: 'POST',
              body: JSON.stringify({ challengeToken: res.data.challengeToken }),
            },
            false,
          );
          setSetupSecret(setupRes.data.secret);
          const qrUrl = await QRCode.toDataURL(setupRes.data.otpauthUri, {
            width: 220,
            margin: 2,
            color: { dark: '#0A0A6C', light: '#FFFFFF' },
          });
          setSetupQrDataUrl(qrUrl);
        }
        setStep('MFA');
      } else if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace('/');
      }
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to reach authentication server',
      );
    }
  }

  async function onSubmitMfa(values: MfaFormValues) {
    setServerError(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/2fa/verify',
        {
          method: 'POST',
          body: JSON.stringify({ challengeToken, code: values.code }),
        },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace('/');
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Invalid verification code');
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-12">
      {/* Left Brand Panel — Crisp Light with #0A0A6C, #439495, #E96B56 accents */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-200 bg-gradient-to-br from-white via-navy-50/70 to-tealBrand-50/70 p-12 lg:col-span-6 lg:flex">
        <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-navy-900/10 blur-3xl" />
        <div className="pointer-events-none absolute bottom-10 right-0 h-72 w-72 rounded-full bg-coral-500/15 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-ink-950">AnexTicket</div>
            <div className="text-xs font-semibold uppercase tracking-widest text-navy-900">
              Operations Control Plane
            </div>
          </div>
        </div>

        <div className="relative max-w-md space-y-6">
          <h1 className="text-4xl font-bold leading-tight tracking-tight text-ink-950">
            Central Triage for{' '}
            <span className="bg-gradient-to-r from-navy-900 via-royal-700 to-tealBrand-500 bg-clip-text text-transparent">
              AnexGATE &amp; AnexSECURE
            </span>
          </h1>
          <p className="text-sm leading-relaxed text-ink-700">
            Receive all CCTV, Router, Firewall, and OT Shield customer tickets first, locate nearby
            verified Indian partners, allocate jobs, and govern field resolution — keeping customers
            100% white-labeled under AnexSECURE.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              { label: 'Token Signing', val: 'ES256 (10 min)', color: 'text-navy-900', bar: 'bg-navy-900' },
              { label: 'MFA Policy', val: 'Mandatory TOTP', color: 'text-tealBrand-700', bar: 'bg-tealBrand-500' },
              { label: 'Audit Chain', val: 'Append-Only SHA', color: 'text-signalGreen-700', bar: 'bg-signalGreen-600' },
              { label: 'Brute Force', val: '5-Try Lockout', color: 'text-coral-600', bar: 'bg-coral-500' },
            ].map((stat) => (
              <div key={stat.label} className="glass-card relative overflow-hidden p-3.5">
                <span className={`absolute left-0 top-0 h-full w-1 ${stat.bar}`} />
                <div className="pl-2 text-[11px] font-medium uppercase tracking-wider text-ink-500">
                  {stat.label}
                </div>
                <div className={`mt-1 pl-2 font-mono text-xs font-bold ${stat.color}`}>
                  {stat.val}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-xs font-medium text-ink-500">
          Aligned with OWASP ASVS 5.0 L2 · DPDP Act 2023 · CERT-In Directions 2022
        </div>
      </div>

      {/* Right Login Card */}
      <div className="flex items-center justify-center p-6 lg:col-span-6">
        <div className="glass-panel w-full max-w-md p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
              {step === 'CREDENTIALS' ? <Lock className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-xl font-bold text-ink-950">
                {step === 'CREDENTIALS' ? 'Admin Sign In' : 'Two-Step Verification'}
              </h2>
              <p className="text-xs text-ink-500">
                {step === 'CREDENTIALS'
                  ? 'Authorized AnexSECURE personnel only'
                  : 'Scan QR or enter the 6-digit code from your authenticator app'}
              </p>
            </div>
          </div>

          {serverError && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          {step === 'CREDENTIALS' ? (
            <form onSubmit={loginForm.handleSubmit(onSubmitCredentials)} className="space-y-4">
              <div>
                <label htmlFor="admin-email" className="mb-1.5 block text-xs font-semibold text-ink-900">
                  Work Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  className="input-light"
                  placeholder="admin@anexticket.local"
                  autoComplete="username"
                  {...loginForm.register('identifier')}
                />
                {loginForm.formState.errors.identifier && (
                  <p className="mt-1 text-[11px] font-medium text-signalRed-600">
                    {loginForm.formState.errors.identifier.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="admin-password" className="mb-1.5 block text-xs font-semibold text-ink-900">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  className="input-light"
                  placeholder="••••••••••••"
                  autoComplete="current-password"
                  {...loginForm.register('password')}
                />
                {loginForm.formState.errors.password && (
                  <p className="mt-1 text-[11px] font-medium text-signalRed-600">
                    {loginForm.formState.errors.password.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={loginForm.formState.isSubmitting}
                className="btn-royal w-full"
              >
                {loginForm.formState.isSubmitting ? 'Verifying…' : 'Continue to 2FA'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={mfaForm.handleSubmit(onSubmitMfa)} className="space-y-4">
              {setupSecret && (
                <div className="space-y-3 rounded-xl border border-navy-900/15 bg-navy-50/70 p-4 text-center text-xs text-ink-700">
                  <div className="font-bold text-navy-900">
                    Scan with Google / Microsoft Authenticator
                  </div>
                  {setupQrDataUrl && (
                    <div className="mx-auto inline-block rounded-xl border border-slate-200 bg-white p-2 shadow-soft">
                      {/* Generated 100% locally in-memory — secret never leaves the browser */}
                      <img
                        src={setupQrDataUrl}
                        alt="Authenticator 2FA setup QR code"
                        width={200}
                        height={200}
                        className="rounded-lg"
                      />
                    </div>
                  )}
                  <details className="text-left text-[11px] text-ink-500">
                    <summary className="cursor-pointer font-semibold text-navy-900 hover:underline">
                      Can&apos;t scan? View manual setup key
                    </summary>
                    <div className="mt-1.5 select-all break-all rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-ink-900">
                      {setupSecret}
                    </div>
                  </details>
                </div>
              )}
              <div>
                <label htmlFor="totp-code" className="mb-1.5 block text-xs font-semibold text-ink-900">
                  6-Digit TOTP Code
                </label>
                <input
                  id="totp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  className="input-light text-center font-mono text-lg tracking-[0.4em]"
                  placeholder="000000"
                  {...mfaForm.register('code', {
                    onChange: (e) => {
                      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                    },
                  })}
                />
                {mfaForm.formState.errors.code && (
                  <p className="mt-1 text-[11px] font-medium text-signalRed-600">
                    {mfaForm.formState.errors.code.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={mfaForm.formState.isSubmitting}
                className="btn-royal w-full"
              >
                {mfaForm.formState.isSubmitting ? 'Validating…' : 'Verify & Open Console'}
                <ShieldCheck className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('CREDENTIALS');
                  setSetupSecret(null);
                  setSetupQrDataUrl(null);
                  mfaForm.reset();
                  setServerError(null);
                }}
                className="btn-ghost w-full"
              >
                Back to sign in
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-[11px] text-ink-500">
            All login attempts, privilege checks, and setting edits are cryptographically logged.
          </p>
        </div>
      </div>
    </div>
  );
}
