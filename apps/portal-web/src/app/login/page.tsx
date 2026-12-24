'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { safeAppPath } from '@/lib/safe-path';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  emailSchema,
  LANGUAGE_OPTIONS,
  LoginResponseData,
  otpCodeSchema,
  phoneSchema,
  registerCustomerSchema,
  strongPasswordSchema,
} from '@anexticket/shared';
import { ApiClientError, apiRequest } from '@anexticket/api-client';
import { OtpToast, OtpToastPayload } from '@/components/otp-toast';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import { SupportNetworkScene } from '@/components/support-network-scene';
import { useAuth } from '@/lib/auth-context';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

type AuthMethod = 'OTP' | 'EMAIL';
type ForgotChannel = 'EMAIL' | 'MOBILE';
type AuthMode = 'LOGIN' | 'REGISTER_CUSTOMER' | 'FORGOT' | 'RESET';

const otpPhoneFormSchema = z.object({ phone: phoneSchema });
const otpCodeFormSchema = z.object({ code: otpCodeSchema });

const emailLoginFormSchema = z.object({
  identifier: emailSchema,
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const forgotEmailSchema = z.object({ email: emailSchema });
const forgotPhoneSchema = z.object({ phone: phoneSchema });
const resetSchema = z.object({
  code: otpCodeSchema,
  newPassword: strongPasswordSchema,
});

function SupportLoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading, roleHint, sessionOffline, setSession } = useAuth();
  // Return to the page that sent the visitor here (validated same-origin path), else the dashboard
  const afterLoginPath = safeAppPath(params.get('next')) ?? '/dashboard';
  useRootBackGuard(!loading && !user && !sessionOffline);

  const initialMode: AuthMode = params.get('mode') === 'register' ? 'REGISTER_CUSTOMER' : 'LOGIN';
  // Engineer onboarding link (/engineer/welcome?login=...) lands here with the login email filled in
  const prefillEmail = emailSchema.safeParse(params.get('login') ?? '').success ? (params.get('login') ?? '').trim().toLowerCase() : '';

  const [method, setMethod] = useState<AuthMethod>(prefillEmail ? 'EMAIL' : 'OTP');
  const [forgotChannel, setForgotChannel] = useState<ForgotChannel>('EMAIL');
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [otpSent, setOtpSent] = useState(false);
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [sentPhone, setSentPhone] = useState('');
  const [otpToast, setOtpToast] = useState<OtpToastPayload | null>(null);
  const dismissOtpToast = useCallback(() => setOtpToast(null), []);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    params.get('passwordSet') === '1' ? 'Your password is set. Sign in with your new password.' : null,
  );
  const [sendingRegOtp, setSendingRegOtp] = useState(false);
  const [resendingLoginOtp, setResendingLoginOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [otpCooldown]);

  const phoneForm = useForm<z.infer<typeof otpPhoneFormSchema>>({
    resolver: zodResolver(otpPhoneFormSchema),
    // Demo customer number is prefilled only in local dev, never in a production build.
    defaultValues: { phone: process.env.NODE_ENV === 'production' ? '' : '+919000000030' },
  });

  const codeForm = useForm<z.infer<typeof otpCodeFormSchema>>({
    resolver: zodResolver(otpCodeFormSchema),
    defaultValues: { code: '' },
  });

  const passwordForm = useForm<z.infer<typeof emailLoginFormSchema>>({
    resolver: zodResolver(emailLoginFormSchema),
    defaultValues: { identifier: prefillEmail, password: '' },
  });

  const registerForm = useForm<
    z.input<typeof registerCustomerSchema>,
    unknown,
    z.output<typeof registerCustomerSchema>
  >({
    resolver: zodResolver(registerCustomerSchema),
    defaultValues: {
      accountType: 'INDIVIDUAL',
      fullName: '',
      companyName: '',
      gstin: '',
      phone: '',
      otpCode: '',
      email: '',
      password: '',
      addressLine: '',
      city: '',
      state: '',
      pincode: '',
      preferredLanguage: 'en',
      acceptTerms: undefined as unknown as true,
    },
  });

  const forgotEmailForm = useForm<z.infer<typeof forgotEmailSchema>>({
    resolver: zodResolver(forgotEmailSchema),
    defaultValues: { email: '' },
  });

  const forgotPhoneForm = useForm<z.infer<typeof forgotPhoneSchema>>({
    resolver: zodResolver(forgotPhoneSchema),
    defaultValues: { phone: '' },
  });

  const resetForm = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { code: '', newPassword: '' },
  });

  const regAccountType = registerForm.watch('accountType');
  const regPassword = registerForm.watch('password') ?? '';
  const regPincode = registerForm.watch('pincode') ?? '';
  const resetPasswordValue = resetForm.watch('newPassword');

  async function onSendOtp(values: z.infer<typeof otpPhoneFormSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        maskedPhone: string;
        expiresInSeconds: number;
        devPreviewOtp?: string;
      }>(
        '/auth/otp/send',
        { method: 'POST', body: JSON.stringify({ phone: values.phone, audience: 'PORTAL' }) },
        false,
      );
      setSentPhone(values.phone);
      setOtpSent(true);
      setOtpCooldown(30);
      if (res.data.devPreviewOtp) {
        setOtpToast({
          id: Date.now(),
          otp: res.data.devPreviewOtp,
          maskedPhone: res.data.maskedPhone,
        });
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to send OTP');
    }
  }

  async function onResendLoginOtp() {
    if (!sentPhone || otpCooldown > 0) return;
    setServerError(null);
    setNotice(null);
    setResendingLoginOtp(true);
    try {
      const res = await apiRequest<{
        maskedPhone: string;
        expiresInSeconds: number;
        devPreviewOtp?: string;
      }>(
        '/auth/otp/send',
        { method: 'POST', body: JSON.stringify({ phone: sentPhone, audience: 'PORTAL' }) },
        false,
      );
      setOtpCooldown(30);
      if (res.data.devPreviewOtp) {
        setOtpToast({
          id: Date.now(),
          otp: res.data.devPreviewOtp,
          maskedPhone: res.data.maskedPhone,
        });
      }
      setNotice(`A new OTP has been sent to ${res.data.maskedPhone}.`);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to resend OTP');
    } finally {
      setResendingLoginOtp(false);
    }
  }

  async function onVerifyOtp(values: z.infer<typeof otpCodeFormSchema>) {
    setServerError(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/otp/verify',
        {
          method: 'POST',
          body: JSON.stringify({ phone: sentPhone, code: values.code, audience: 'PORTAL' }),
        },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setOtpToast(null);
        setSession(res.data.accessToken, res.data.user);
        router.replace(afterLoginPath);
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'OTP verification failed');
    }
  }

  async function onEmailLogin(values: z.infer<typeof emailLoginFormSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/login',
        { method: 'POST', body: JSON.stringify({ ...values, portal: 'PORTAL' }) },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace(afterLoginPath);
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Sign-in failed');
    }
  }

  async function onSendRegisterOtp() {
    if (otpCooldown > 0) return;
    setServerError(null);
    setNotice(null);
    const validPhone = await registerForm.trigger('phone');
    if (!validPhone) return;
    setSendingRegOtp(true);
    try {
      const phone = registerForm.getValues('phone');
      const res = await apiRequest<{
        maskedPhone: string;
        expiresInSeconds: number;
        devPreviewOtp?: string;
      }>(
        '/auth/otp/send',
        { method: 'POST', body: JSON.stringify({ phone, audience: 'PORTAL' }) },
        false,
      );
      setRegOtpSent(true);
      setOtpCooldown(30);
      if (res.data.devPreviewOtp) {
        setOtpToast({
          id: Date.now(),
          otp: res.data.devPreviewOtp,
          maskedPhone: res.data.maskedPhone,
        });
      }
      setNotice(`Verification OTP sent to ${res.data.maskedPhone}.`);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to send OTP');
    } finally {
      setSendingRegOtp(false);
    }
  }

  async function onCustomerRegister(values: z.output<typeof registerCustomerSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/register/customer',
        { method: 'POST', body: JSON.stringify(values) },
        false,
      );
      if (res.data.accessToken && res.data.user) {
        setOtpToast(null);
        setSession(res.data.accessToken, res.data.user);
        router.replace(afterLoginPath);
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Registration failed');
    }
  }

  async function submitForgotIdentifier(identifier: string) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string; expiresInSeconds: number }>(
        '/auth/password/forgot',
        { method: 'POST', body: JSON.stringify({ identifier, portal: 'PORTAL' }) },
        false,
      );
      setResetIdentifier(identifier);
      setNotice(
        `${res.data.message}${process.env.NODE_ENV !== 'production' ? ' (Local Dev: check Mailpit at http://localhost:8025 or API console log.)' : ''}`,
      );
      setMode('RESET');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to request reset code');
    }
  }

  async function onSubmitReset(values: z.infer<typeof resetSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      await apiRequest(
        '/auth/password/reset',
        {
          method: 'POST',
          body: JSON.stringify({
            identifier: resetIdentifier,
            portal: 'PORTAL',
            code: values.code,
            newPassword: values.newPassword,
          }),
        },
        false,
      );
      setNotice('Password updated. Please sign in with your new password.');
      resetForm.reset();
      if (resetIdentifier.includes('@')) {
        passwordForm.setValue('identifier', resetIdentifier);
        passwordForm.setValue('password', '');
        setMethod('EMAIL');
      } else {
        phoneForm.setValue('phone', resetIdentifier);
        setOtpSent(false);
        setMethod('OTP');
      }
      setMode('LOGIN');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to reset password');
    }
  }

  const showDevHints = process.env.NODE_ENV !== 'production';

  useEffect(() => {
    if (!loading && user) {
      // Signed in with an emailed temporary password: set your own before anything else
      router.replace(user.mustChangePassword ? '/set-password' : afterLoginPath);
    }
  }, [loading, user, afterLoginPath, router]);

  if (user || ((loading || sessionOffline) && roleHint !== null)) {
    return null;
  }

  const cardWidth = mode === 'REGISTER_CUSTOMER' ? 'max-w-[650px]' : 'max-w-[460px]';

  return (
    <div className="grid grid-cols-1 min-h-screen w-full overflow-x-clip lg:grid-cols-12">
      <OtpToast toast={otpToast} onDismiss={dismissOtpToast} />
      <SupportNetworkScene />

      <div className="relative flex flex-col items-center justify-center p-4 sm:p-5 lg:col-span-6">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-tealBrand-500/10 blur-3xl" />
          <div className="absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-coral-500/8 blur-3xl" />
        </div>

        <div className={`relative mb-3 flex w-full ${cardWidth} items-center justify-between`}>
          <Link
            href="/welcome"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700 transition hover:text-navy-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> AnexTicket Overview
          </Link>
          <span className="text-[11px] font-semibold text-ink-500 lg:hidden">by AnexGATE</span>
        </div>

        <div
          className={`relative w-full ${cardWidth} animate-fade-up rounded-3xl border border-line bg-canvas-card shadow-panel transition-all duration-300`}
        >
          <div
            className={`rounded-t-3xl border-b border-line-soft bg-gradient-to-br from-canvas-muted via-canvas-card to-tealBrand-50/70 ${
              mode === 'REGISTER_CUSTOMER' ? 'px-5 py-4 sm:px-6' : 'px-6 pb-5 pt-6 sm:px-8'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-royal transition-colors duration-300 ${
                  mode === 'REGISTER_CUSTOMER'
                    ? 'bg-gradient-to-br from-tealBrand-700 to-tealBrand-500'
                    : 'bg-gradient-to-br from-navy-900 to-royal-600'
                }`}
              >
                {mode === 'REGISTER_CUSTOMER' ? (
                  <UserPlus className="h-5 w-5" />
                ) : mode === 'FORGOT' || mode === 'RESET' ? (
                  <Mail className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight text-ink-950">
                  {mode === 'REGISTER_CUSTOMER'
                    ? 'Create Customer Account'
                    : mode === 'FORGOT'
                      ? 'Forgot Password'
                      : mode === 'RESET'
                        ? 'Reset Password'
                        : 'AnexSECURE Sign In'}
                </h2>
                <p className="text-xs text-ink-500">
                  {mode === 'REGISTER_CUSTOMER'
                    ? 'Register once for CCTV, Alarm, Access Control & Fire Alarm care'
                    : mode === 'FORGOT'
                      ? 'Receive a 6-digit password reset code'
                      : mode === 'RESET'
                        ? `Code requested for ${resetIdentifier}`
                        : 'Unified AnexGATE support access portal'}
                </p>
              </div>
            </div>
          </div>

          <div className={mode === 'REGISTER_CUSTOMER' ? 'p-5 sm:p-6' : 'p-6 sm:p-8'}>
            {serverError && (
              <div
                role="alert"
                className="mb-4 flex animate-fade-up items-start gap-2.5 rounded-xl border border-signalRed-500/25 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            {notice && (
              <div className="mb-4 flex animate-fade-up items-start gap-2.5 rounded-xl border border-tealBrand-500/30 bg-tealBrand-50 p-3 text-xs font-medium text-tealBrand-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {/* SIGN IN */}
            {mode === 'LOGIN' && (
              <div className="animate-fade-up space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-line-soft bg-canvas-well p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('OTP');
                      setServerError(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                      method === 'OTP'
                        ? 'bg-white text-navy-900 shadow-sm'
                        : 'text-ink-500 hover:text-ink-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5" /> Mobile OTP
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('EMAIL');
                      setOtpSent(false);
                      setServerError(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                      method === 'EMAIL'
                        ? 'bg-white text-navy-900 shadow-sm'
                        : 'text-ink-500 hover:text-ink-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5" /> Email
                    </span>
                  </button>
                </div>

                {method === 'OTP' ? (
                  !otpSent ? (
                    <form onSubmit={phoneForm.handleSubmit(onSendOtp)} className="space-y-4">
                      <div>
                        <Controller
                          control={phoneForm.control}
                          name="phone"
                          render={({ field }) => (
                            <PhoneInput
                              id="otp-phone"
                              label="Mobile Number"
                              value={field.value}
                              onChange={field.onChange}
                              onBlur={field.onBlur}
                              error={phoneForm.formState.errors.phone?.message}
                            />
                          )}
                        />
                        <p className="mt-1.5 text-[11px] text-ink-500">
                          Sign in securely with a 6-digit one-time passcode. No password needed.
                        </p>
                      </div>
                      <button
                        type="submit"
                        disabled={phoneForm.formState.isSubmitting}
                        className="btn-royal w-full"
                      >
                        {phoneForm.formState.isSubmitting ? 'Sending OTP…' : 'Send 6-Digit OTP'}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={codeForm.handleSubmit(onVerifyOtp)} className="space-y-4">
                      <div>
                        <label htmlFor="otp-code" className="mb-1.5 block text-xs font-semibold text-ink-900">
                          Enter OTP sent to {sentPhone}
                        </label>
                        <input
                          id="otp-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          autoFocus
                          className="input-light text-center font-mono text-lg tracking-[0.42em]"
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
                        {codeForm.formState.isSubmitting ? 'Verifying…' : 'Verify & Sign In'}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void onResendLoginOtp()}
                          disabled={resendingLoginOtp || otpCooldown > 0}
                          className="btn-outline flex-1 py-2 text-xs disabled:opacity-60"
                        >
                          {resendingLoginOtp
                            ? 'Resending…'
                            : otpCooldown > 0
                              ? `Resend in ${otpCooldown}s`
                              : 'Resend OTP'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCooldown(0);
                            setOtpToast(null);
                            codeForm.reset();
                          }}
                          className="btn-outline flex-1 py-2 text-xs"
                        >
                          Change number
                        </button>
                      </div>
                    </form>
                  )
                ) : (
                  <form onSubmit={passwordForm.handleSubmit(onEmailLogin)} className="space-y-4">
                    <div>
                      <label htmlFor="pw-id" className="mb-1.5 block text-xs font-semibold text-ink-900">
                        Email Address
                      </label>
                      <input
                        id="pw-id"
                        type="email"
                        className="input-light"
                        placeholder="you@company.com"
                        autoComplete="email"
                        {...passwordForm.register('identifier')}
                      />
                      {passwordForm.formState.errors.identifier && (
                        <p className="mt-1 text-[11px] text-signalRed-600">
                          {passwordForm.formState.errors.identifier.message}
                        </p>
                      )}
                    </div>

                    <PasswordField
                      id="pw-secret"
                      label="Password"
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      error={passwordForm.formState.errors.password?.message}
                      rightSlot={
                        <button
                          type="button"
                          onClick={() => {
                            setServerError(null);
                            setNotice(null);
                            setForgotChannel('EMAIL');
                            forgotEmailForm.setValue('email', passwordForm.getValues('identifier'));
                            setMode('FORGOT');
                          }}
                          className="text-[11px] font-semibold text-royal-700 hover:underline"
                        >
                          Forgot password?
                        </button>
                      }
                      {...passwordForm.register('password')}
                    />

                    <button
                      type="submit"
                      disabled={passwordForm.formState.isSubmitting}
                      className="btn-royal w-full"
                    >
                      {passwordForm.formState.isSubmitting ? 'Signing in…' : 'Sign In'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                )}

                <div className="border-t border-line-soft pt-3.5 text-center text-xs text-ink-500">
                  New customer?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setServerError(null);
                      setNotice(null);
                      setOtpToast(null);
                      setRegOtpSent(false);
                      setOtpCooldown(0);
                      setMode('REGISTER_CUSTOMER');
                    }}
                    className="font-bold text-navy-900 hover:underline"
                  >
                    Create account
                  </button>
                </div>
              </div>
            )}

            {/* FULL CUSTOMER REGISTRATION — compact 2-column single-scroll layout */}
            {mode === 'REGISTER_CUSTOMER' && (
              <form
                onSubmit={registerForm.handleSubmit(onCustomerRegister)}
                className="animate-fade-up space-y-2.5 text-xs"
              >
                {/* Row 1: Account Type */}
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line-soft bg-canvas-well p-1">
                  {(
                    [
                      { id: 'INDIVIDUAL', label: 'Individual / Home', icon: UserCheck },
                      { id: 'BUSINESS', label: 'Business / Enterprise', icon: Building2 },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = regAccountType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => registerForm.setValue('accountType', opt.id)}
                        className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                          active ? 'bg-white text-navy-900 shadow-sm' : 'text-ink-500 hover:text-ink-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Row 2: Name + Language (or Name + Company when BUSINESS) */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="c-name" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Full Name *
                    </label>
                    <input
                      id="c-name"
                      className="input-light py-2 text-xs"
                      placeholder="Ananya Rao"
                      {...registerForm.register('fullName')}
                    />
                    {registerForm.formState.errors.fullName && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.fullName.message}
                      </p>
                    )}
                  </div>

                  {regAccountType === 'BUSINESS' ? (
                    <div>
                      <label htmlFor="c-company" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Company / Org Name *
                      </label>
                      <input
                        id="c-company"
                        className="input-light py-2 text-xs"
                        placeholder="Deccan Tech Systems Pvt Ltd"
                        {...registerForm.register('companyName')}
                      />
                      {registerForm.formState.errors.companyName && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.companyName.message}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="c-lang" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Preferred Language
                      </label>
                      <select
                        id="c-lang"
                        className="input-light py-2 text-xs"
                        {...registerForm.register('preferredLanguage')}
                      >
                        {LANGUAGE_OPTIONS.map((lang) => (
                          <option key={lang.code} value={lang.code}>
                            {lang.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {regAccountType === 'BUSINESS' && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="c-gstin" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        GSTIN <span className="font-normal text-ink-500">(optional)</span>
                      </label>
                      <input
                        id="c-gstin"
                        maxLength={15}
                        className="input-light py-2 font-mono text-xs uppercase"
                        placeholder="29AAACA1234A1Z5"
                        {...registerForm.register('gstin')}
                      />
                      {registerForm.formState.errors.gstin && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.gstin.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="c-lang" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Preferred Language
                      </label>
                      <select
                        id="c-lang"
                        className="input-light py-2 text-xs"
                        {...registerForm.register('preferredLanguage')}
                      >
                        {LANGUAGE_OPTIONS.map((lang) => (
                          <option key={lang.code} value={lang.code}>
                            {lang.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* Row 3: Mobile + Send OTP | 6-Digit OTP */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Controller
                    control={registerForm.control}
                    name="phone"
                    render={({ field }) => (
                      <PhoneInput
                        id="c-phone"
                        label="Mobile Number *"
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        error={registerForm.formState.errors.phone?.message}
                        rightSlot={
                          <button
                            type="button"
                            onClick={() => void onSendRegisterOtp()}
                            disabled={sendingRegOtp || otpCooldown > 0}
                            className="btn-outline shrink-0 px-2.5 py-2 text-[11px] disabled:opacity-60"
                          >
                            {sendingRegOtp
                              ? '…'
                              : otpCooldown > 0
                                ? `${otpCooldown}s`
                                : regOtpSent
                                  ? 'Resend'
                                  : 'OTP'}
                          </button>
                        }
                      />
                    )}
                  />
                  <div>
                    <label htmlFor="c-otp" className="mb-1.5 block text-xs font-semibold text-ink-900">
                      6-Digit OTP Code *
                    </label>
                    <input
                      id="c-otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      className="input-light py-2 text-center font-mono text-sm tracking-[0.3em]"
                      placeholder="000000"
                      {...registerForm.register('otpCode', {
                        onChange: (e) => {
                          e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                        },
                      })}
                    />
                    {registerForm.formState.errors.otpCode && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.otpCode.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 4: Email | Optional Password */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="c-email" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Email <span className="font-normal text-ink-500">(optional)</span>
                    </label>
                    <input
                      id="c-email"
                      type="email"
                      className="input-light py-2 text-xs"
                      placeholder="you@company.com"
                      {...registerForm.register('email')}
                    />
                    {registerForm.formState.errors.email && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>
                  <PasswordField
                    id="c-password"
                    label="Password (optional)"
                    placeholder="For email sign-in"
                    autoComplete="new-password"
                    showStrength
                    strengthValue={regPassword}
                    error={registerForm.formState.errors.password?.message}
                    {...registerForm.register('password')}
                  />
                </div>

                {/* Row 5-6: Compact Service Address (2 fields per row) */}
                <div className="space-y-2 rounded-2xl border border-line-soft bg-canvas-well/60 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-navy-900">
                    Primary Service Address
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="c-addr" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Pincode * (auto-fills location)
                      </label>
                      <input
                        id="c-pin"
                        inputMode="numeric"
                        maxLength={6}
                        className="input-light bg-canvas-card py-2 font-mono text-xs"
                        placeholder="560001"
                        {...registerForm.register('pincode', {
                          onChange: (e) => {
                            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                          },
                        })}
                      />
                      {registerForm.formState.errors.pincode && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.pincode.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="c-addr" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Address Line *
                      </label>
                      <input
                        id="c-addr"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="Building / Street / Landmark"
                        {...registerForm.register('addressLine')}
                      />
                      {registerForm.formState.errors.addressLine && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.addressLine.message}
                        </p>
                      )}
                    </div>
                  </div>
                  <PincodeLookupFeedback
                    pincode={regPincode}
                    compact
                    onResolved={(rec) => {
                      registerForm.setValue('city', rec.district, { shouldValidate: true });
                      registerForm.setValue('state', rec.state, { shouldValidate: true });
                    }}
                    onOfficeSelected={(rec) => {
                      if (!registerForm.getValues('addressLine')?.trim()) {
                        registerForm.setValue('addressLine', rec.officeName, {
                          shouldValidate: true,
                        });
                      }
                    }}
                  />
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="c-city" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        City *
                      </label>
                      <input
                        id="c-city"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="Bengaluru"
                        {...registerForm.register('city')}
                      />
                      {registerForm.formState.errors.city && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.city.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="c-state" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        State *
                      </label>
                      <input
                        id="c-state"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="Karnataka"
                        {...registerForm.register('state')}
                      />
                      {registerForm.formState.errors.state && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.state.message}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Consent */}
                <label className="flex items-start gap-2 text-[11px] text-ink-700">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-line accent-navy-900"
                    {...registerForm.register('acceptTerms')}
                  />
                  <span>
                    I agree to AnexGATE Terms &amp; consent to data processing under India DPDP Act 2023.
                  </span>
                </label>
                {registerForm.formState.errors.acceptTerms && (
                  <p className="text-[10px] text-signalRed-600">
                    {registerForm.formState.errors.acceptTerms.message}
                  </p>
                )}

                {/* Action buttons side-by-side */}
                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('LOGIN');
                      setServerError(null);
                      setNotice(null);
                    }}
                    className="btn-outline py-2 text-xs sm:w-44"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                  </button>
                  <button
                    type="submit"
                    disabled={registerForm.formState.isSubmitting}
                    className="btn-teal flex-1 py-2 text-xs"
                  >
                    {registerForm.formState.isSubmitting
                      ? 'Creating Account…'
                      : 'Verify & Create Account'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* FORGOT PASSWORD (reached strictly from Email tab) */}
            {mode === 'FORGOT' && (
              <div className="animate-fade-up space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-line-soft bg-canvas-well p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotChannel('EMAIL');
                      setServerError(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                      forgotChannel === 'EMAIL'
                        ? 'bg-white text-navy-900 shadow-sm'
                        : 'text-ink-500 hover:text-ink-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5" /> Email
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotChannel('MOBILE');
                      setServerError(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                      forgotChannel === 'MOBILE'
                        ? 'bg-white text-navy-900 shadow-sm'
                        : 'text-ink-500 hover:text-ink-900'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5" /> Mobile
                    </span>
                  </button>
                </div>

                {forgotChannel === 'EMAIL' ? (
                  <form
                    onSubmit={forgotEmailForm.handleSubmit((v) => submitForgotIdentifier(v.email))}
                    className="space-y-4"
                  >
                    <div>
                      <label htmlFor="fp-email" className="mb-1.5 block text-xs font-semibold text-ink-900">
                        Registered Email Address
                      </label>
                      <input
                        id="fp-email"
                        type="email"
                        className="input-light"
                        placeholder="you@company.com"
                        {...forgotEmailForm.register('email')}
                      />
                      {forgotEmailForm.formState.errors.email && (
                        <p className="mt-1 text-[11px] text-signalRed-600">
                          {forgotEmailForm.formState.errors.email.message}
                        </p>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={forgotEmailForm.formState.isSubmitting}
                      className="btn-royal w-full"
                    >
                      {forgotEmailForm.formState.isSubmitting
                        ? 'Sending Code…'
                        : 'Send 6-Digit Reset Code'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={forgotPhoneForm.handleSubmit((v) => submitForgotIdentifier(v.phone))}
                    className="space-y-4"
                  >
                    <Controller
                      control={forgotPhoneForm.control}
                      name="phone"
                      render={({ field }) => (
                        <PhoneInput
                          id="fp-phone"
                          label="Registered Mobile Number"
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          error={forgotPhoneForm.formState.errors.phone?.message}
                        />
                      )}
                    />
                    <button
                      type="submit"
                      disabled={forgotPhoneForm.formState.isSubmitting}
                      className="btn-royal w-full"
                    >
                      {forgotPhoneForm.formState.isSubmitting
                        ? 'Sending Code…'
                        : 'Send 6-Digit Reset Code'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMode('LOGIN');
                    setServerError(null);
                    setNotice(null);
                  }}
                  className="btn-outline w-full py-2 text-xs"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to sign in
                </button>
              </div>
            )}

            {/* RESET PASSWORD */}
            {mode === 'RESET' && (
              <form onSubmit={resetForm.handleSubmit(onSubmitReset)} className="animate-fade-up space-y-4">
                <div>
                  <label htmlFor="rp-code" className="mb-1.5 block text-xs font-semibold text-ink-900">
                    6-Digit Reset Code
                  </label>
                  <input
                    id="rp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    className="input-light text-center font-mono text-lg tracking-[0.42em]"
                    placeholder="000000"
                    {...resetForm.register('code', {
                      onChange: (e) => {
                        e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                      },
                    })}
                  />
                  {resetForm.formState.errors.code && (
                    <p className="mt-1 text-[11px] text-signalRed-600">
                      {resetForm.formState.errors.code.message}
                    </p>
                  )}
                </div>

                <PasswordField
                  id="rp-password"
                  label="New Password"
                  placeholder="Create a strong password"
                  autoComplete="new-password"
                  showStrength
                  strengthValue={resetPasswordValue}
                  error={resetForm.formState.errors.newPassword?.message}
                  {...resetForm.register('newPassword')}
                />

                <button
                  type="submit"
                  disabled={resetForm.formState.isSubmitting}
                  className="btn-royal w-full"
                >
                  {resetForm.formState.isSubmitting ? 'Updating…' : 'Update Password'}
                  <CheckCircle2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('FORGOT');
                    setServerError(null);
                  }}
                  className="btn-outline w-full py-2 text-xs"
                >
                  <ArrowLeft className="h-4 w-4" /> Request new code
                </button>
              </form>
            )}

            {showDevHints && mode === 'LOGIN' && (
              <details className="mt-5 rounded-xl border border-line-soft bg-canvas-well px-3.5 py-2.5 text-[11px] text-ink-500">
                <summary className="cursor-pointer font-semibold text-ink-700">
                  Local Dev Demo Login
                </summary>
                <div className="mt-2 space-y-1 font-mono text-[11px] text-ink-700">
                  <div>
                    <span className="font-bold text-navy-900">Mobile:</span> +919000000030
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PortalLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-ink-700">
          Loading…
        </div>
      }
    >
      <SupportLoginContent />
    </Suspense>
  );
}
