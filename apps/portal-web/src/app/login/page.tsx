'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Building2, ShieldAlert, ShieldCheck, Smartphone, UserCheck } from 'lucide-react';
import { indianPhoneSchema, LoginResponseData, otpCodeSchema } from '@anexticket/shared';
import { ApiClientError, apiRequest } from '@anexticket/api-client';
import { useAuth } from '@/lib/auth-context';

type PortalTab = 'CUSTOMER' | 'PARTNER' | 'ENGINEER';

const otpPhoneFormSchema = z.object({ phone: indianPhoneSchema });
const otpCodeFormSchema = z.object({ code: otpCodeSchema });
const partnerFormSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or mobile number is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

function LoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { setSession } = useAuth();

  const initialTab = (params.get('tab') as PortalTab) || 'CUSTOMER';
  const [tab, setTab] = useState<PortalTab>(
    ['CUSTOMER', 'PARTNER', 'ENGINEER'].includes(initialTab) ? initialTab : 'CUSTOMER',
  );
  const [otpSent, setOtpSent] = useState(false);
  const [sentPhone, setSentPhone] = useState('');
  const [devPreview, setDevPreview] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const phoneForm = useForm<z.infer<typeof otpPhoneFormSchema>>({
    resolver: zodResolver(otpPhoneFormSchema),
    defaultValues: { phone: tab === 'ENGINEER' ? '+919000000020' : '+919000000030' },
  });
  const codeForm = useForm<z.infer<typeof otpCodeFormSchema>>({
    resolver: zodResolver(otpCodeFormSchema),
    defaultValues: { code: '' },
  });
  const partnerForm = useForm<z.infer<typeof partnerFormSchema>>({
    resolver: zodResolver(partnerFormSchema),
    defaultValues: { identifier: 'partner@anexticket.local', password: '' },
  });

  function switchTab(next: PortalTab) {
    setTab(next);
    setServerError(null);
    setOtpSent(false);
    setDevPreview(null);
    codeForm.reset();
    if (next === 'CUSTOMER') phoneForm.setValue('phone', '+919000000030');
    if (next === 'ENGINEER') phoneForm.setValue('phone', '+919000000020');
  }

  async function onSendOtp(values: z.infer<typeof otpPhoneFormSchema>) {
    setServerError(null);
    try {
      const res = await apiRequest<{
        maskedPhone: string;
        expiresInSeconds: number;
        devPreviewOtp?: string;
      }>(
        '/auth/otp/send',
        { method: 'POST', body: JSON.stringify({ phone: values.phone, audience: tab }) },
        false,
      );
      setSentPhone(values.phone);
      setOtpSent(true);
      setDevPreview(res.data.devPreviewOtp ?? null);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to send OTP');
    }
  }

  async function onVerifyOtp(values: z.infer<typeof otpCodeFormSchema>) {
    setServerError(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/otp/verify',
        { method: 'POST', body: JSON.stringify({ phone: sentPhone, code: values.code, audience: tab }) },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace('/dashboard');
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'OTP verification failed');
    }
  }

  async function onPartnerLogin(values: z.infer<typeof partnerFormSchema>) {
    setServerError(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/login',
        { method: 'POST', body: JSON.stringify({ ...values, portal: 'PARTNER' }) },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace('/dashboard');
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Sign-in failed');
    }
  }

  const isAuthorizedDesk = tab === 'PARTNER';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
      <div className="mb-6 w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-royal-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to AnexTicket
        </Link>
      </div>

      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-navy-900/10 bg-white shadow-glass">
        <div className="border-b border-slate-200 bg-gradient-to-br from-navy-50 via-white to-tealBrand-50/70 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
              {isAuthorizedDesk ? (
                <Building2 className="h-5 w-5 text-white" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-white" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-bold text-ink-950">
                {isAuthorizedDesk ? 'Authorized Service Desk' : 'AnexSECURE Support Sign In'}
              </h1>
              <p className="text-xs text-ink-500">
                {isAuthorizedDesk
                  ? 'Sign in with your authorized partner account'
                  : 'AnexGATE product support & field access'}
              </p>
            </div>
          </div>

          {!isAuthorizedDesk && (
            <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
              {(
                [
                  { id: 'CUSTOMER', label: 'Customer Support', icon: UserCheck },
                  { id: 'ENGINEER', label: 'Field Engineer', icon: Smartphone },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => switchTab(t.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                      active
                        ? 'bg-gradient-to-r from-navy-900 to-royal-600 text-white shadow'
                        : 'text-ink-700 hover:bg-navy-50 hover:text-navy-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-6">
          {serverError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-signalRed-500/25 bg-signalRed-50 p-3 text-xs text-signalRed-600"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          {isAuthorizedDesk ? (
            <form onSubmit={partnerForm.handleSubmit(onPartnerLogin)} className="space-y-4">
              <div>
                <label htmlFor="partner-id" className="mb-1 block text-xs font-semibold text-ink-900">
                  Authorized Email or Mobile
                </label>
                <input
                  id="partner-id"
                  type="text"
                  className="input-light"
                  {...partnerForm.register('identifier')}
                />
                {partnerForm.formState.errors.identifier && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {partnerForm.formState.errors.identifier.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="partner-pw" className="mb-1 block text-xs font-semibold text-ink-900">
                  Password
                </label>
                <input
                  id="partner-pw"
                  type="password"
                  className="input-light"
                  placeholder="Enter password"
                  {...partnerForm.register('password')}
                />
                {partnerForm.formState.errors.password && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {partnerForm.formState.errors.password.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={partnerForm.formState.isSubmitting}
                className="btn-royal w-full"
              >
                {partnerForm.formState.isSubmitting ? 'Signing in…' : 'Sign In to Service Desk'}
              </button>
              <button
                type="button"
                onClick={() => switchTab('CUSTOMER')}
                className="w-full text-center text-xs font-semibold text-slate-500 hover:text-royal-700"
              >
                Back to Customer Sign In
              </button>
            </form>
          ) : !otpSent ? (
            <form onSubmit={phoneForm.handleSubmit(onSendOtp)} className="space-y-4">
              <div>
                <label htmlFor="otp-phone" className="mb-1 block text-xs font-semibold text-ink-900">
                  Registered Mobile Number
                </label>
                <input
                  id="otp-phone"
                  type="tel"
                  className="input-light font-mono"
                  placeholder="+919876543210"
                  {...phoneForm.register('phone')}
                />
                {phoneForm.formState.errors.phone && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {phoneForm.formState.errors.phone.message}
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {tab === 'CUSTOMER'
                    ? 'New AnexGATE customers are automatically registered after OTP verification.'
                    : 'Only verified AnexSECURE field engineers can sign in.'}
                </p>
              </div>
              <button
                type="submit"
                disabled={phoneForm.formState.isSubmitting}
                className="btn-royal w-full"
              >
                {phoneForm.formState.isSubmitting ? 'Sending OTP…' : 'Send 6-Digit OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={codeForm.handleSubmit(onVerifyOtp)} className="space-y-4">
              {devPreview && (
                <div className="rounded-xl border border-signalGreen-600/20 bg-signalGreen-50 p-3 text-xs text-signalGreen-600">
                  Dev preview OTP: <span className="font-mono font-bold">{devPreview}</span>
                </div>
              )}
              <div>
                <label htmlFor="otp-code" className="mb-1 block text-xs font-semibold text-ink-900">
                  Enter OTP sent to {sentPhone}
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="input-light text-center font-mono text-lg tracking-[0.4em]"
                  placeholder="000000"
                  {...codeForm.register('code', {
                    onChange: (e) => {
                      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                    },
                  })}
                />
                {codeForm.formState.errors.code && (
                  <p className="mt-1 text-[11px] text-signalRed-600">
                    {codeForm.formState.errors.code.message}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={codeForm.formState.isSubmitting}
                className="btn-royal w-full"
              >
                {codeForm.formState.isSubmitting ? 'Verifying…' : 'Verify & Enter Workspace'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  codeForm.reset();
                }}
                className="w-full text-center text-xs font-semibold text-slate-500 hover:text-royal-700"
              >
                Change mobile number
              </button>
            </form>
          )}
        </div>
      </div>

      {!isAuthorizedDesk && (
        <button
          type="button"
          onClick={() => switchTab('PARTNER')}
          className="mt-5 text-[11px] text-slate-400 underline-offset-4 transition hover:text-slate-600 hover:underline"
        >
          Authorized Service Desk login
        </button>
      )}
    </div>
  );
}

export default function PortalLoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm">Loading…</div>}>
      <LoginContent />
    </Suspense>
  );
}
