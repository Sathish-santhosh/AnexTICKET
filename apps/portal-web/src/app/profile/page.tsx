'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Mail, Phone } from 'lucide-react';
import { customerProfileUpdateSchema, type CustomerProfileDto } from '@anexticket/shared';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import { PortalShell } from '@/components/portal-shell';
import { ErrorNote, Field, Spinner } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useCustomerProfile, useUpdateCustomerProfile } from '@/lib/customer-api';
import { EngineerProfileView } from '@/components/engineer-profile';
import { useAuth } from '@/lib/auth-context';

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'gu', label: 'ગુજરાતી (Gujarati)' },
];

type Form = {
  fullName: string;
  email: string;
  preferredLanguage: string;
  companyName: string;
  gstin: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
};

function toForm(p: CustomerProfileDto): Form {
  return {
    fullName: p.fullName,
    email: p.email ?? '',
    preferredLanguage: p.preferredLanguage,
    companyName: p.companyName ?? '',
    gstin: p.gstin ?? '',
    addressLine: p.addressLine,
    city: p.city,
    state: p.state,
    pincode: p.pincode,
  };
}

function CustomerProfilePage() {
  const profile = useCustomerProfile();
  const update = useUpdateCustomerProfile();
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile.data && !form) setForm(toForm(profile.data));
  }, [profile.data, form]);

  const set = (k: keyof Form, v: string) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, [k]: v } : f));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !profile.data) return;
    const isBusiness = profile.data.accountType === 'BUSINESS';
    const parsed = customerProfileUpdateSchema.safeParse({
      fullName: form.fullName,
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      preferredLanguage: form.preferredLanguage,
      ...(isBusiness ? { companyName: form.companyName, gstin: form.gstin.trim() || undefined } : {}),
      addressLine: form.addressLine,
      city: form.city,
      state: form.state,
      pincode: form.pincode,
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      return;
    }
    setErrors({});
    const next = await update.mutateAsync(parsed.data).catch(() => null);
    if (next) {
      setForm(toForm(next));
      setSaved(true);
    }
  };

  return (
    <PortalShell>
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-950">Profile</h1>
          <p className="mt-1 text-sm text-ink-500">Used on your requests and for SMS / email updates.</p>
        </div>

        {profile.isError && <ErrorNote message={profile.error.message} />}
        {(profile.isPending || (profile.data && !form)) && <Skeleton className="h-96 w-full rounded-3xl" />}

        {profile.data && form && (
          <form onSubmit={submit} noValidate className="glass-panel space-y-5 p-5 sm:p-6">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas-muted px-3 py-1.5 font-semibold text-ink-700">
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-mono">{profile.data.phone ?? '—'}</span>
                <span className="text-ink-500">(sign-in number)</span>
              </span>
              <span className="inline-flex items-center rounded-full bg-navy-50 px-3 py-1.5 font-bold text-navy-900">
                {profile.data.accountType === 'BUSINESS' ? 'Business account' : 'Individual account'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Full name" required error={errors.fullName}>
                {(p) => <input placeholder="Your full name" {...p} className="input-light" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} maxLength={150} />}
              </Field>
              <Field label="Email" error={errors.email} hint="Request updates are emailed here">
                {(p) => (
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-400" aria-hidden="true" />
                    <input placeholder="e.g. you@company.in"
                      {...p}
                      type="email"
                      autoComplete="email"
                      className="input-light pl-9"
                      value={form.email}
                      onChange={(e) => set('email', e.target.value)}
                    />
                  </div>
                )}
              </Field>
              <Field label="Preferred language" error={errors.preferredLanguage} hint="Messages use English until your language is available">
                {(p) => (
                  <select {...p} className="input-light" value={form.preferredLanguage} onChange={(e) => set('preferredLanguage', e.target.value)}>
                    {LANGUAGE_OPTIONS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>

            {profile.data.accountType === 'BUSINESS' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Company name" error={errors.companyName}>
                  {(p) => <input placeholder="Company name (optional)" {...p} className="input-light" value={form.companyName} onChange={(e) => set('companyName', e.target.value)} maxLength={200} />}
                </Field>
                <Field label="GSTIN" error={errors.gstin} hint="Optional · 15 characters">
                  {(p) => (
                    <input placeholder="e.g. 33ABCDE1234F1Z5"
                      {...p}
                      className="input-light font-mono uppercase"
                      value={form.gstin}
                      onChange={(e) => set('gstin', e.target.value.toUpperCase())}
                      maxLength={15}
                    />
                  )}
                </Field>
              </div>
            )}

            <div className="border-t border-line pt-5">
              <h2 className="text-sm font-bold text-ink-950">Billing address</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Address" required error={errors.addressLine}>
                    {(p) => (
                      <textarea placeholder="House / building, street, area" {...p} rows={2} className="input-light resize-none" value={form.addressLine} onChange={(e) => set('addressLine', e.target.value)} maxLength={300} />
                    )}
                  </Field>
                </div>
                <Field label="Pincode" required error={errors.pincode}>
                  {(p) => (
                    <div>
                      <input placeholder="6-digit PIN code"
                        {...p}
                        inputMode="numeric"
                        maxLength={6}
                        className="input-light font-mono"
                        value={form.pincode}
                        onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                      {form.pincode !== profile.data?.pincode && (
                        <PincodeLookupFeedback
                          pincode={form.pincode}
                          compact
                          onResolved={(row) =>
                            setForm((f) => (f ? { ...f, city: row.district || f.city, state: row.state || f.state } : f))
                          }
                        />
                      )}
                    </div>
                  )}
                </Field>
                <Field label="City" required error={errors.city}>
                  {(p) => <input placeholder="e.g. Chennai" {...p} className="input-light" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={100} />}
                </Field>
                <Field label="State" required error={errors.state}>
                  {(p) => <input placeholder="e.g. Tamil Nadu" {...p} className="input-light" value={form.state} onChange={(e) => set('state', e.target.value)} maxLength={100} />}
                </Field>
              </div>
            </div>

            {update.isError && <ErrorNote message={update.error.message} />}

            <div className="flex flex-col-reverse items-stretch gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-end">
              {saved && (
                <span role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-tealBrand-700">
                  <CheckCircle2 className="h-4 w-4" /> Saved
                </span>
              )}
              <button type="submit" disabled={update.isPending} className="btn-royal">
                {update.isPending && <Spinner />} Save profile
              </button>
            </div>
          </form>
        )}
      </div>
    </PortalShell>
  );
}

/** Customers edit their own profile; engineers see their read-only identity card. */
export default function ProfilePage() {
  const { user, roleHint } = useAuth();
  if ((user?.userType ?? roleHint) === 'ENGINEER') {
    return (
      <PortalShell customerOnly={false} engineerOnly>
        <EngineerProfileView enabled={Boolean(user && user.userType === 'ENGINEER')} />
      </PortalShell>
    );
  }
  return <CustomerProfilePage />;
}
