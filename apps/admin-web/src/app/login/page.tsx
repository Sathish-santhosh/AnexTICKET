'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import {
  emailSchema,
  LoginResponseData,
  otpCodeSchema,
  PARTNER_ENTITY_TYPES,
  PartnerRegistrationResponseData,
  phoneSchema,
  registerPartnerSchema,
  strongPasswordSchema,
  SUPPORT_SERVICE_CATEGORIES,
  totpCodeSchema,
} from '@anexticket/shared';
import { ApiClientError, apiRequest } from '@anexticket/api-client';
import { AuthNetworkScene } from '@/components/auth-network-scene';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import { useAuth } from '@/lib/auth-context';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

type RoleTab = 'ADMIN' | 'PARTNER';
type ForgotChannel = 'EMAIL' | 'MOBILE';
type AuthMode = 'LOGIN' | 'MFA' | 'REGISTER_PARTNER' | 'PARTNER_SUBMITTED' | 'FORGOT' | 'RESET';

const loginFormSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or mobile number'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const mfaFormSchema = z.object({
  code: totpCodeSchema,
});

const forgotEmailSchema = z.object({
  email: emailSchema,
});

const forgotPhoneSchema = z.object({
  phone: phoneSchema,
});

const resetSchema = z.object({
  code: otpCodeSchema,
  newPassword: strongPasswordSchema,
});

function OpsLoginContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading, setSession } = useAuth();
  useRootBackGuard(!loading && !user);

  const initialTab: RoleTab = params.get('tab') === 'PARTNER' ? 'PARTNER' : 'ADMIN';
  const initialMode: AuthMode =
    initialTab === 'PARTNER' && params.get('mode') === 'register'
      ? 'REGISTER_PARTNER'
      : 'LOGIN';

  const [tab, setTab] = useState<RoleTab>(initialTab);
  const [forgotChannel, setForgotChannel] = useState<ForgotChannel>('EMAIL');
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [challengeToken, setChallengeToken] = useState('');
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupQrDataUrl, setSetupQrDataUrl] = useState<string | null>(null);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [submittedPartner, setSubmittedPartner] = useState<PartnerRegistrationResponseData | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverErrorCode, setServerErrorCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loginForm = useForm<z.infer<typeof loginFormSchema>>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      identifier: initialTab === 'PARTNER' ? 'partner@anexticket.local' : 'admin@anexticket.local',
      password: '',
    },
  });

  const mfaForm = useForm<z.infer<typeof mfaFormSchema>>({
    resolver: zodResolver(mfaFormSchema),
    defaultValues: { code: '' },
  });

  const registerForm = useForm<
    z.input<typeof registerPartnerSchema>,
    unknown,
    z.output<typeof registerPartnerSchema>
  >({
    resolver: zodResolver(registerPartnerSchema),
    defaultValues: {
      companyName: '',
      tradeName: '',
      entityType: 'PVT_LTD',
      contactName: '',
      email: '',
      phone: '',
      password: '',
      gstin: '',
      pan: '',
      addressLine: '',
      city: '',
      state: '',
      pincode: '',
      serviceCategories: ['CCTV'],
      maxRadiusKm: 25,
      teamSize: 1,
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

  const registerPassword = registerForm.watch('password');
  const registerPincode = registerForm.watch('pincode') ?? '';
  const selectedPartnerCategories = registerForm.watch('serviceCategories') ?? [];
  const resetPasswordValue = resetForm.watch('newPassword');

  function togglePartnerCategory(cat: (typeof SUPPORT_SERVICE_CATEGORIES)[number]) {
    const next = selectedPartnerCategories.includes(cat)
      ? selectedPartnerCategories.filter((c) => c !== cat)
      : [...selectedPartnerCategories, cat];
    registerForm.setValue('serviceCategories', next, { shouldValidate: true });
  }

  function switchTab(next: RoleTab) {
    setTab(next);
    setForgotChannel('EMAIL');
    setMode('LOGIN');
    setServerError(null);
    setNotice(null);
    setSetupSecret(null);
    setSetupQrDataUrl(null);
    loginForm.reset({
      identifier: next === 'PARTNER' ? 'partner@anexticket.local' : 'admin@anexticket.local',
      password: '',
    });
    mfaForm.reset();
    forgotEmailForm.reset();
    forgotPhoneForm.reset();
    resetForm.reset();
  }

  async function onSubmitLogin(values: z.infer<typeof loginFormSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<LoginResponseData>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ ...values, portal: tab }),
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
          // qrcode is only needed for first-time MFA setup, so load it on demand
          const QRCode = (await import('qrcode')).default;
          const qrUrl = await QRCode.toDataURL(setupRes.data.otpauthUri, {
            width: 210,
            margin: 2,
            color: { dark: '#000066', light: '#FFFFFF' },
          });
          setSetupQrDataUrl(qrUrl);
        }
        setMode('MFA');
      } else if (res.data.accessToken && res.data.user) {
        setSession(res.data.accessToken, res.data.user);
        router.replace(res.data.user.userType === 'PARTNER_USER' ? '/partner' : '/');
      }
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to reach authentication server',
      );
      setServerErrorCode(err instanceof ApiClientError ? err.code : null);
    }
  }

  async function onSubmitMfa(values: z.infer<typeof mfaFormSchema>) {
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
        router.replace(res.data.user.userType === 'PARTNER_USER' ? '/partner' : '/');
      }
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Invalid verification code');
    }
  }

  async function onSubmitPartnerRegister(values: z.output<typeof registerPartnerSchema>) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<PartnerRegistrationResponseData>(
        '/auth/register/partner',
        {
          method: 'POST',
          body: JSON.stringify(values),
        },
        false,
      );
      // Do NOT log in yet: self-registered partners must wait for Admin approval
      setSubmittedPartner(res.data);
      registerForm.reset();
      setMode('PARTNER_SUBMITTED');
    } catch (err) {
      setServerError(
        err instanceof ApiClientError ? err.message : 'Unable to submit partner registration',
      );
    }
  }

  async function submitForgotIdentifier(identifier: string) {
    setServerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ message: string; expiresInSeconds: number }>(
        '/auth/password/forgot',
        {
          method: 'POST',
          body: JSON.stringify({ identifier, portal: tab }),
        },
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
            portal: tab,
            code: values.code,
            newPassword: values.newPassword,
          }),
        },
        false,
      );
      setNotice('Password updated successfully. All older sessions were revoked — please sign in.');
      resetForm.reset();
      loginForm.setValue('identifier', resetIdentifier);
      loginForm.setValue('password', '');
      setMode('LOGIN');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to reset password');
    }
  }

  const showDevHints = process.env.NODE_ENV !== 'production';

  useEffect(() => {
    if (!loading && user) {
      router.replace(user.userType === 'PARTNER_USER' ? '/partner' : '/');
    }
  }, [loading, user, router]);

  // Never render the login screen for an already-authenticated session
  if (!loading && user) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 min-h-screen w-full overflow-x-clip lg:grid-cols-12">
      <AuthNetworkScene activeRole={tab} />

      <div className="relative flex flex-col items-center justify-center p-4 sm:p-5 lg:col-span-6">
        {/* Soft background tint circles */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -right-24 -top-20 h-72 w-72 rounded-full bg-tealBrand-500/10 blur-3xl" />
          <div className="absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-navy-900/[0.06] blur-3xl" />
        </div>

        {/* Mobile brand bar */}
        <div
          className={`relative mb-3 flex w-full ${
            mode === 'REGISTER_PARTNER' ? 'max-w-[660px]' : 'max-w-[460px]'
          } items-center justify-between lg:hidden`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-royal-600 shadow-royal">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold text-ink-950">AnexTicket</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-navy-900">
                Operations Portal
              </div>
            </div>
          </div>
        </div>

        <div
          className={`relative w-full ${
            mode === 'REGISTER_PARTNER' ? 'max-w-[660px]' : 'max-w-[460px]'
          } animate-fade-up rounded-3xl border border-line bg-canvas-card shadow-panel transition-all duration-300`}
        >
          {/* Header + sliding role tabs */}
          <div
            className={`rounded-t-3xl border-b border-line-soft bg-gradient-to-br from-canvas-muted via-canvas-card to-tealBrand-50/70 ${
              mode === 'REGISTER_PARTNER' ? 'px-5 py-4 sm:px-6' : 'px-6 pb-5 pt-6 sm:px-8'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-royal transition-colors duration-300 ${
                  mode === 'MFA'
                    ? 'bg-gradient-to-br from-tealBrand-700 to-tealBrand-500'
                    : tab === 'PARTNER'
                      ? 'bg-gradient-to-br from-tealBrand-700 to-navy-900'
                      : 'bg-gradient-to-br from-navy-900 to-royal-600'
                }`}
              >
                {mode === 'MFA' ? (
                  <KeyRound className="h-5 w-5" />
                ) : mode === 'PARTNER_SUBMITTED' ? (
                  <Clock className="h-5 w-5" />
                ) : mode === 'REGISTER_PARTNER' ? (
                  <UserPlus className="h-5 w-5" />
                ) : mode === 'FORGOT' || mode === 'RESET' ? (
                  <Mail className="h-5 w-5" />
                ) : tab === 'PARTNER' ? (
                  <Building2 className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold tracking-tight text-ink-950">
                  {mode === 'MFA'
                    ? 'Two-Step Verification'
                    : mode === 'PARTNER_SUBMITTED'
                      ? 'Pending Admin Approval'
                      : mode === 'REGISTER_PARTNER'
                        ? 'Partner Onboarding'
                        : mode === 'FORGOT'
                          ? 'Forgot Password'
                          : mode === 'RESET'
                            ? 'Set New Password'
                            : tab === 'PARTNER'
                              ? 'Partner Desk Sign In'
                              : 'Admin Console Sign In'}
                </h2>
                <p className="text-xs text-ink-500">
                  {mode === 'MFA'
                    ? 'Scan QR or enter the 6-digit code from Authenticator'
                    : mode === 'PARTNER_SUBMITTED'
                      ? 'Application received by AnexSECURE Operations'
                      : mode === 'REGISTER_PARTNER'
                        ? 'Submit your organization details for Admin approval'
                        : mode === 'FORGOT'
                          ? 'We will send a 6-digit verification code'
                          : mode === 'RESET'
                            ? `Code requested for ${resetIdentifier}`
                            : tab === 'PARTNER'
                              ? 'Access assigned jobs, engineers & coverage'
                              : 'Authorized AnexSECURE operations team'}
                </p>
              </div>
            </div>

            {mode !== 'MFA' && mode !== 'PARTNER_SUBMITTED' && mode !== 'REGISTER_PARTNER' && (
              <div className="relative mt-5 grid grid-cols-2 rounded-xl border border-line bg-canvas-well p-1">
                <div
                  className={`pointer-events-none absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-lg bg-gradient-to-r from-navy-900 to-royal-700 shadow-royal transition-transform duration-300 ease-out ${
                    tab === 'PARTNER' ? 'translate-x-[calc(100%+4px)]' : 'translate-x-1'
                  }`}
                />
                {(
                  [
                    { id: 'ADMIN', label: 'AnexSECURE Admin', icon: ShieldCheck },
                    { id: 'PARTNER', label: 'Service Partner', icon: Building2 },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => switchTab(item.id)}
                      className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                        active ? 'text-white' : 'text-ink-700 hover:text-navy-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className={mode === 'REGISTER_PARTNER' ? 'p-4 sm:p-6' : 'p-6 sm:p-8'}>
            {serverError && (
              <div
                role="alert"
                className="mb-5 flex animate-fade-up flex-col gap-2 rounded-xl border border-signalRed-500/25 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{serverError}</span>
                </div>
                {serverErrorCode === 'PARTNER_PENDING_APPROVAL' && (
                  <Link
                    href="/apply"
                    className="ml-6 inline-flex w-fit items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800"
                  >
                    Continue KYB Onboarding &amp; Reply to Admin <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            )}

            {notice && (
              <div className="mb-5 flex animate-fade-up items-start gap-2.5 rounded-xl border border-tealBrand-500/30 bg-tealBrand-50 p-3 text-xs font-medium text-tealBrand-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {/* LOGIN */}
            {mode === 'LOGIN' && (
              <form
                key={`login-${tab}`}
                onSubmit={loginForm.handleSubmit(onSubmitLogin)}
                className="animate-fade-up space-y-4"
              >
                <div>
                  <label htmlFor="ops-id" className="mb-1.5 block text-xs font-semibold text-ink-900">
                    {tab === 'ADMIN' ? 'Work Email' : 'Work Email or Mobile'}
                  </label>
                  <input
                    id="ops-id"
                    type={tab === 'ADMIN' ? 'email' : 'text'}
                    className="input-light"
                    placeholder={tab === 'ADMIN' ? 'admin@anexticket.local' : 'partner@anexticket.local'}
                    autoComplete="username"
                    {...loginForm.register('identifier')}
                  />
                  {loginForm.formState.errors.identifier && (
                    <p className="mt-1 text-[11px] font-medium text-signalRed-600">
                      {loginForm.formState.errors.identifier.message}
                    </p>
                  )}
                </div>

                <PasswordField
                  id="ops-password"
                  label="Password"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  error={loginForm.formState.errors.password?.message}
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => {
                        setServerError(null);
                        setNotice(null);
                        const current = loginForm.getValues('identifier');
                        if (current.includes('@')) {
                          setForgotChannel('EMAIL');
                          forgotEmailForm.setValue('email', current);
                        } else if (tab === 'PARTNER' && current.trim()) {
                          setForgotChannel('MOBILE');
                          forgotPhoneForm.setValue('phone', current);
                        } else {
                          setForgotChannel('EMAIL');
                        }
                        setMode('FORGOT');
                      }}
                      className="text-[11px] font-semibold text-royal-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  }
                  {...loginForm.register('password')}
                />

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="btn-royal w-full"
                >
                  {loginForm.formState.isSubmitting
                    ? 'Verifying…'
                    : tab === 'ADMIN'
                      ? 'Continue to 2FA'
                      : 'Sign In to Partner Desk'}
                  <ArrowRight className="h-4 w-4" />
                </button>

                {tab === 'PARTNER' ? (
                  <div className="space-y-1.5 pt-2 text-center text-xs text-ink-500">
                    <div>
                      New service partner?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setServerError(null);
                          setServerErrorCode(null);
                          setNotice(null);
                          setMode('REGISTER_PARTNER');
                        }}
                        className="font-bold text-navy-900 hover:underline"
                      >
                        Register your company
                      </button>
                    </div>
                    <div>
                      Already registered &amp; awaiting review?{' '}
                      <Link href="/apply" className="font-semibold text-tealBrand-700 hover:underline">
                        Complete KYB Onboarding
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="surface-well px-3 py-2.5 text-center text-[11px] text-ink-500">
                    Admin accounts are provisioned internally with mandatory TOTP 2FA.
                  </div>
                )}
              </form>
            )}

            {/* ADMIN TOTP 2FA */}
            {mode === 'MFA' && (
              <form onSubmit={mfaForm.handleSubmit(onSubmitMfa)} className="animate-fade-up space-y-4">
                {setupSecret && (
                  <div className="space-y-3 rounded-xl border border-navy-900/15 bg-navy-50/70 p-4 text-center text-xs text-ink-700">
                    <div className="font-bold text-navy-900">
                      Scan with Google / Microsoft Authenticator
                    </div>
                    {setupQrDataUrl && (
                      <div className="mx-auto inline-block rounded-xl border border-line bg-canvas-card p-2 shadow-soft">
                        {/* Generated 100% locally in-memory — secret never leaves the browser */}
                        <img
                          src={setupQrDataUrl}
                          alt="Authenticator 2FA setup QR code"
                          width={196}
                          height={196}
                          className="rounded-lg"
                        />
                      </div>
                    )}
                    <details className="text-left text-[11px] text-ink-500">
                      <summary className="cursor-pointer font-semibold text-navy-900 hover:underline">
                        Can&apos;t scan? View manual setup key
                      </summary>
                      <div className="mt-1.5 select-all break-all rounded-lg border border-line bg-canvas-card p-2 font-mono text-[11px] text-ink-900">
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
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    className="input-light text-center font-mono text-lg tracking-[0.42em]"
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
                    setMode('LOGIN');
                    setSetupSecret(null);
                    setSetupQrDataUrl(null);
                    mfaForm.reset();
                    setServerError(null);
                  }}
                  className="btn-ghost w-full"
                >
                  <ArrowLeft className="h-4 w-4" /> Back to sign in
                </button>
              </form>
            )}

            {/* PARTNER REGISTRATION — compact 2-column single-scroll layout */}
            {mode === 'REGISTER_PARTNER' && (
              <form
                onSubmit={registerForm.handleSubmit(onSubmitPartnerRegister)}
                className="animate-fade-up space-y-2.5 text-xs"
              >
                <div className="rounded-xl border border-coral-500/25 bg-coral-50 px-3 py-1.5 text-[11px] font-medium text-coral-600">
                  Self-registered partners stay <strong>PENDING REVIEW</strong> until approved by
                  AnexSECURE Admin.
                </div>

                {/* Row 1: Legal Name | Trade Name */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="p-company" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Company Legal Name *
                    </label>
                    <input
                      id="p-company"
                      className="input-light py-2 text-xs"
                      placeholder="Apex Security Systems Pvt Ltd"
                      {...registerForm.register('companyName')}
                    />
                    {registerForm.formState.errors.companyName && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.companyName.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-trade" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Trade / Brand Name
                    </label>
                    <input
                      id="p-trade"
                      className="input-light py-2 text-xs"
                      placeholder="ApexSec (optional)"
                      {...registerForm.register('tradeName')}
                    />
                  </div>
                </div>

                {/* Row 2: Entity Type | Primary Contact */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="p-entity" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Entity Type *
                    </label>
                    <select
                      id="p-entity"
                      className="input-light py-2 text-xs"
                      {...registerForm.register('entityType')}
                    >
                      {PARTNER_ENTITY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="p-contact" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Primary Contact Name *
                    </label>
                    <input
                      id="p-contact"
                      className="input-light py-2 text-xs"
                      placeholder="Rohan Kulkarni"
                      {...registerForm.register('contactName')}
                    />
                    {registerForm.formState.errors.contactName && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.contactName.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 3: Mobile | Business Email */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Controller
                    control={registerForm.control}
                    name="phone"
                    render={({ field }) => (
                      <PhoneInput
                        id="p-phone"
                        label="Mobile Number *"
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        error={registerForm.formState.errors.phone?.message}
                      />
                    )}
                  />
                  <div>
                    <label htmlFor="p-email" className="mb-1.5 block text-xs font-semibold text-ink-900">
                      Business Email *
                    </label>
                    <input
                      id="p-email"
                      type="email"
                      className="input-light py-2.5 text-xs"
                      placeholder="ops@company.in"
                      {...registerForm.register('email')}
                    />
                    {registerForm.formState.errors.email && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 4: Password | GSTIN */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <PasswordField
                    id="p-password"
                    label="Create Password *"
                    placeholder="Strong password (8+ chars)"
                    autoComplete="new-password"
                    showStrength
                    strengthValue={registerPassword}
                    error={registerForm.formState.errors.password?.message}
                    {...registerForm.register('password')}
                  />
                  <div className="space-y-2.5">
                    <div>
                      <label htmlFor="p-gstin" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        GSTIN <span className="font-normal text-ink-500">(optional)</span>
                      </label>
                      <input
                        id="p-gstin"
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
                  </div>
                </div>

                {/* Row 5-6: Compact Registered Office (2 fields per row) */}
                <div className="space-y-2 rounded-2xl border border-line-soft bg-canvas-well/60 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-navy-900">
                    Registered Office &amp; Tax Info
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="p-pan" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        PAN <span className="font-normal text-ink-500">(optional)</span>
                      </label>
                      <input
                        id="p-pan"
                        maxLength={10}
                        className="input-light bg-canvas-card py-2 font-mono text-xs uppercase"
                        placeholder="AAACA1234A"
                        {...registerForm.register('pan')}
                      />
                      {registerForm.formState.errors.pan && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.pan.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="p-addr" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Address Line *
                      </label>
                      <input
                        id="p-addr"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="42 MG Road, Indiranagar"
                        {...registerForm.register('addressLine')}
                      />
                      {registerForm.formState.errors.addressLine && (
                        <p className="mt-0.5 text-[10px] text-signalRed-600">
                          {registerForm.formState.errors.addressLine.message}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="p-pin" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Pincode * (auto-fills location)
                      </label>
                      <input
                        id="p-pin"
                        maxLength={6}
                        inputMode="numeric"
                        className="input-light bg-canvas-card py-2 font-mono text-xs"
                        placeholder="560038"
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
                      <label htmlFor="p-team" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        Field Technician Count *
                      </label>
                      <input
                        id="p-team"
                        type="number"
                        min={1}
                        max={5000}
                        className="input-light bg-canvas-card py-2 font-mono text-xs"
                        {...registerForm.register('teamSize', { valueAsNumber: true })}
                      />
                    </div>
                  </div>
                  <PincodeLookupFeedback
                    pincode={registerPincode}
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
                      <label htmlFor="p-city" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        City *
                      </label>
                      <input
                        id="p-city"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="Bengaluru"
                        {...registerForm.register('city')}
                      />
                    </div>
                    <div>
                      <label htmlFor="p-state" className="mb-1 block text-[11px] font-semibold text-ink-900">
                        State *
                      </label>
                      <input
                        id="p-state"
                        className="input-light bg-canvas-card py-2 text-xs"
                        placeholder="Karnataka"
                        {...registerForm.register('state')}
                      />
                    </div>
                  </div>
                </div>

                {/* Row 7: Categories | Service Radius */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <span className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Product Categories *
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {SUPPORT_SERVICE_CATEGORIES.map((cat) => {
                        const active = selectedPartnerCategories.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => togglePartnerCategory(cat)}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                              active
                                ? 'border-navy-900 bg-navy-900 text-white'
                                : 'border-line bg-canvas-well text-ink-700 hover:border-navy-900/40'
                            }`}
                          >
                            {cat.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                    {registerForm.formState.errors.serviceCategories && (
                      <p className="mt-0.5 text-[10px] text-signalRed-600">
                        {registerForm.formState.errors.serviceCategories.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-radius" className="mb-1 block text-[11px] font-semibold text-ink-900">
                      Service Coverage Radius
                    </label>
                    <select
                      id="p-radius"
                      className="input-light py-2 text-xs"
                      {...registerForm.register('maxRadiusKm', { valueAsNumber: true })}
                    >
                      <option value={10}>10 km radius</option>
                      <option value={25}>25 km radius</option>
                      <option value={50}>50 km radius</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-start gap-2 text-[11px] text-ink-700">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-line accent-navy-900"
                    {...registerForm.register('acceptTerms')}
                  />
                  <span>
                    I confirm these details are accurate and agree to AnexSECURE verification &amp; SLA terms.
                  </span>
                </label>
                {registerForm.formState.errors.acceptTerms && (
                  <p className="text-[10px] text-signalRed-600">
                    {registerForm.formState.errors.acceptTerms.message}
                  </p>
                )}

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('LOGIN');
                      setServerError(null);
                    }}
                    className="btn-ghost py-2 text-xs sm:w-44"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                  </button>
                  <button
                    type="submit"
                    disabled={registerForm.formState.isSubmitting}
                    className="btn-teal flex-1 py-2 text-xs"
                  >
                    {registerForm.formState.isSubmitting
                      ? 'Submitting…'
                      : 'Submit Partner Application'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* PARTNER APPLICATION SUBMITTED — WAITING FOR ADMIN APPROVAL */}
            {mode === 'PARTNER_SUBMITTED' && (
              <div className="animate-fade-up space-y-5 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-50 text-coral-600">
                  <Clock className="h-7 w-7" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-ink-950">Application Submitted!</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-600">
                    {submittedPartner?.message ??
                      'Your partner account will be activated once AnexSECURE Admin reviews and approves your application.'}
                  </p>
                </div>
                {submittedPartner?.partnerId && (
                  <div className="surface-well px-4 py-3 text-[11px] text-ink-600">
                    Reference ID:{' '}
                    <span className="font-mono font-bold text-navy-900">
                      {submittedPartner.partnerId.slice(0, 12).toUpperCase()}
                    </span>
                    <div className="mt-1 font-semibold text-coral-600">
                      Status: {submittedPartner.status.replace(/_/g, ' ')}
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <Link href="/apply" className="btn-teal w-full">
                    Complete KYB Documents &amp; Coverage <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('PARTNER');
                      setMode('LOGIN');
                      setNotice(null);
                    }}
                    className="btn-ghost w-full"
                  >
                    <ArrowLeft className="h-4 w-4" /> Back to Partner Sign In
                  </button>
                </div>
              </div>
            )}

            {/* FORGOT PASSWORD */}
            {mode === 'FORGOT' && (
              <div className="animate-fade-up space-y-4">
                {tab === 'PARTNER' && (
                  <div className="flex items-center justify-between rounded-xl border border-line-soft bg-canvas-well p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotChannel('EMAIL');
                        setServerError(null);
                      }}
                      className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                        forgotChannel === 'EMAIL'
                          ? 'bg-canvas-card text-ink-950 shadow-sm'
                          : 'text-ink-500 hover:text-ink-950'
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
                          ? 'bg-canvas-card text-ink-950 shadow-sm'
                          : 'text-ink-500 hover:text-ink-950'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Smartphone className="h-3.5 w-3.5" /> Mobile
                      </span>
                    </button>
                  </div>
                )}

                {tab === 'ADMIN' || forgotChannel === 'EMAIL' ? (
                  <form
                    onSubmit={forgotEmailForm.handleSubmit((v) => submitForgotIdentifier(v.email))}
                    className="space-y-4"
                  >
                    <div>
                      <label htmlFor="fp-email" className="mb-1.5 block text-xs font-semibold text-ink-900">
                        {tab === 'ADMIN' ? 'Registered Work Email' : 'Registered Email Address'}
                      </label>
                      <input
                        id="fp-email"
                        type="email"
                        className="input-light"
                        placeholder={tab === 'ADMIN' ? 'admin@anexticket.local' : 'partner@anexticket.local'}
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
                      {forgotEmailForm.formState.isSubmitting ? 'Sending Code…' : 'Send 6-Digit Reset Code'}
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
                      {forgotPhoneForm.formState.isSubmitting ? 'Sending Code…' : 'Send 6-Digit Reset Code'}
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
                  className="btn-ghost w-full"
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
                  placeholder="Create a strong new password"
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
                  {resetForm.formState.isSubmitting ? 'Updating Password…' : 'Reset Password'}
                  <CheckCircle2 className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode('FORGOT');
                    setServerError(null);
                  }}
                  className="btn-ghost w-full"
                >
                  <ArrowLeft className="h-4 w-4" /> Request a new code
                </button>
              </form>
            )}

            {showDevHints && mode === 'LOGIN' && (
              <details className="mt-5 rounded-xl border border-line-soft bg-canvas-well px-3.5 py-2.5 text-[11px] text-ink-500">
                <summary className="cursor-pointer font-semibold text-ink-700">
                  Local Dev Demo Accounts
                </summary>
                <div className="mt-2 space-y-1 font-mono text-[11px] text-ink-700">
                  <div>
                    <span className="font-bold text-navy-900">Admin:</span> admin@anexticket.local
                  </div>
                  <div>
                    <span className="font-bold text-tealBrand-700">Partner:</span> partner@anexticket.local
                  </div>
                  <div>
                    <span className="font-bold text-ink-900">Password:</span> AnexTicket@2027!
                  </div>
                </div>
              </details>
            )}

            <p className="mt-5 text-center text-[11px] text-ink-500">
              Every sign-in, permission check, and reset event is recorded in the immutable audit log.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OpsLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-ink-700">
          Loading Operations Portal…
        </div>
      }
    >
      <OpsLoginContent />
    </Suspense>
  );
}
