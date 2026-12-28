'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  Landmark,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminCreatePartnerSchema,
  allowedUploadMimeTypes,
  getRequiredPartnerDocTypes,
  partnerFinancialsSchema,
  PARTNER_ENTITY_TYPES,
  PARTNER_TIER_DEFAULTS,
} from '@anexticket/shared';
import { ApiClientError } from '@anexticket/api-client';
import { ModalPortal } from '@/components/modal-portal';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import {
  adminAddPartnerCoverage,
  adminSavePartnerFinancials,
  adminUploadPartnerDocument,
  checkPartnerRegistration,
  useCreatePartnerMutation,
  usePartnerTiersQuery,
} from '@/lib/api-hooks';
import { useProductLines, useServiceRanges } from '@/lib/product-lines';

type FormIn = z.input<typeof adminCreatePartnerSchema>;
type FormOut = z.output<typeof adminCreatePartnerSchema>;
type Radius = 10 | 25 | 50;

const STEPS = [
  { id: 1, label: 'Company & account', short: 'Company', icon: Building2 },
  { id: 2, label: 'Office address', short: 'Address', icon: MapPin },
  { id: 3, label: 'Services & coverage', short: 'Coverage', icon: MapPin },
  { id: 4, label: 'Bank & financials', short: 'Bank', icon: Landmark, optional: true },
  { id: 5, label: 'KYB documents', short: 'Documents', icon: FileUp, optional: true },
  { id: 6, label: 'Tier & review', short: 'Review', icon: ClipboardCheck },
] as const;

const STEP_FIELDS: Record<number, Array<keyof FormIn>> = {
  1: ['companyName', 'tradeName', 'entityType', 'gstin', 'pan', 'contactName', 'email', 'phone', 'password'],
  2: ['pincode', 'city', 'state', 'addressLine'],
  3: ['serviceCategories', 'teamSize', 'maxRadiusKm'],
  6: ['tier', 'maxOpenTickets'],
};

const DOC_LABELS: Record<string, string> = {
  GST_CERTIFICATE: 'GST registration certificate',
  PAN_CARD: 'Company / proprietor PAN card',
  INCORPORATION_CERTIFICATE: 'Certificate of incorporation / LLP deed',
  BANK_PROOF: 'Bank proof (cancelled cheque / passbook)',
  ADDRESS_PROOF: 'Registered office address proof',
  INSURANCE_POLICY: 'Liability insurance policy',
};
const OPTIONAL_DOCS = ['BANK_PROOF', 'ADDRESS_PROOF', 'INSURANCE_POLICY'] as const;

const TURNOVER_BANDS = [
  { value: 'UNDER_50L', label: 'Under ₹50 lakh' },
  { value: '50L_TO_2CR', label: '₹50 lakh – ₹2 crore' },
  { value: '2CR_TO_10CR', label: '₹2 – 10 crore' },
  { value: '10CR_TO_50CR', label: '₹10 – 50 crore' },
  { value: 'ABOVE_50CR', label: 'Above ₹50 crore' },
] as const;

function currentFy(): string {
  const now = new Date();
  const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const EMPTY_FIN = {
  bankName: '',
  accountHolderName: '',
  bankAccountNumber: '',
  confirmAccountNumber: '',
  ifscCode: '',
  turnoverBand: '50L_TO_2CR',
  annualTurnoverRupees: '',
  netWorthRupees: '',
  financialYear: currentFy(),
  consentGiven: false,
};

type ResultRow = { label: string; ok: boolean; error?: string };

function FieldError({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1 text-[11px] font-medium text-signalRed-600">{msg}</p> : null;
}

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold text-ink-900">
      {children}
    </label>
  );
}

export function AddPartnerWizard({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const productLines = useProductLines();
  const serviceRanges = useServiceRanges();
  const [step, setStep] = useState(1);
  const [checking, setChecking] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [topError, setTopError] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<Array<{ pincode: string; radiusKm: Radius }>>([]);
  const [covPin, setCovPin] = useState('');
  const [covRadius, setCovRadius] = useState<Radius>(25);
  const [covError, setCovError] = useState<string | null>(null);
  const [finEnabled, setFinEnabled] = useState(false);
  const [fin, setFin] = useState(EMPTY_FIN);
  const [finErrors, setFinErrors] = useState<Record<string, string>>({});
  const [docs, setDocs] = useState<Record<string, { file: File; number: string }>>({});
  const [docError, setDocError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<{ partnerId: string; name: string; rows: ResultRow[] } | null>(null);
  const bodyRef = useRef<HTMLFormElement>(null);

  const tiersQuery = usePartnerTiersQuery(true);
  const createMutation = useCreatePartnerMutation();

  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(adminCreatePartnerSchema),
    mode: 'onTouched',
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
      teamSize: 2,
      tier: 'B',
      maxOpenTickets: PARTNER_TIER_DEFAULTS.B.maxOpenTickets,
    },
  });
  const errors = form.formState.errors;
  const v = form.watch();
  const selectedCategories = v.serviceCategories ?? [];
  const requiredDocs = useMemo(
    () => getRequiredPartnerDocTypes(String(v.entityType ?? 'PVT_LTD'), Boolean(v.gstin?.trim())),
    [v.entityType, v.gstin],
  );

  // Esc closes (not while saving); page behind does not scroll
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, submitting]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  function tierDefaults(tier: string) {
    const api = tiersQuery.data?.find((t) => t.code === tier);
    return api
      ? { maxOpenTickets: api.defaultMaxOpenTickets, maxRadiusKm: api.defaultMaxRadiusKm }
      : (PARTNER_TIER_DEFAULTS[tier] ?? PARTNER_TIER_DEFAULTS.C);
  }

  function toggleCategory(cat: string) {
    const next = selectedCategories.includes(cat)
      ? selectedCategories.filter((c) => c !== cat)
      : [...selectedCategories, cat];
    form.setValue('serviceCategories', next, { shouldValidate: true });
  }

  function addCoveragePin() {
    setCovError(null);
    if (!/^[1-9]\d{5}$/.test(covPin)) return setCovError('Enter a valid 6-digit PIN code');
    if (covPin === v.pincode) return setCovError('Head-office PIN is already covered');
    if (coverage.some((c) => c.pincode === covPin)) return setCovError('PIN already added');
    if (coverage.length >= 20) return setCovError('Up to 20 extra PIN codes');
    setCoverage((c) => [...c, { pincode: covPin, radiusKm: covRadius }]);
    setCovPin('');
  }

  function finPayload() {
    return {
      bankName: fin.bankName,
      accountHolderName: fin.accountHolderName,
      bankAccountNumber: fin.bankAccountNumber.replace(/\s/g, ''),
      ifscCode: fin.ifscCode,
      annualTurnoverPaise: Math.round(Number(fin.annualTurnoverRupees || 0) * 100),
      ...(fin.netWorthRupees ? { netWorthPaise: Math.round(Number(fin.netWorthRupees) * 100) } : {}),
      turnoverBand: fin.turnoverBand,
      financialYear: fin.financialYear,
      consentGiven: fin.consentGiven,
    };
  }

  function validateFinancials(): boolean {
    if (!finEnabled) return true;
    const errs: Record<string, string> = {};
    const parsed = partnerFinancialsSchema.safeParse(finPayload());
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        errs[key === 'annualTurnoverPaise' ? 'annualTurnoverRupees' : key] ??= issue.message;
      }
    }
    if (!fin.annualTurnoverRupees) errs.annualTurnoverRupees = 'Enter the annual turnover';
    if (fin.bankAccountNumber !== fin.confirmAccountNumber) errs.confirmAccountNumber = 'Account numbers do not match';
    setFinErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function onPickDoc(docType: string, file: File | undefined) {
    setDocError(null);
    if (!file) return;
    if (!(allowedUploadMimeTypes as readonly string[]).includes(file.type)) {
      return setDocError('Use PDF, JPG, PNG or WEBP');
    }
    if (file.size > 10 * 1024 * 1024) return setDocError('Each file must be under 10 MB');
    setDocs((d) => ({ ...d, [docType]: { file, number: d[docType]?.number ?? '' } }));
  }

  async function next() {
    setTopError(null);
    const fields = STEP_FIELDS[step];
    if (fields && !(await form.trigger(fields, { shouldFocus: true }))) return;

    if (step === 1) {
      // Same duplicate checks as public registration: email, mobile, GSTIN, PAN
      setChecking(true);
      try {
        const res = await checkPartnerRegistration({
          email: v.email,
          phone: v.phone,
          gstin: v.gstin || undefined,
          pan: v.pan || undefined,
          companyName: v.companyName,
        });
        setWarnings(res.warnings.map((w) => w.message));
        if (res.conflicts.length > 0) {
          for (const c of res.conflicts) {
            if (c.field) form.setError(c.field as keyof FormIn, { message: c.message });
          }
          setTopError(res.conflicts.map((c) => c.message).join(' · '));
          return;
        }
      } catch {
        // Pre-check is advisory; the create call validates again on the server
      } finally {
        setChecking(false);
      }
    }
    if (step === 4 && !validateFinancials()) return;
    setStep((s) => Math.min(6, s + 1));
  }

  async function submit(values: FormOut) {
    setTopError(null);
    setSubmitting(true);
    let created: { id: string; legalName: string };
    try {
      created = await createMutation.mutateAsync(values);
    } catch (err) {
      if (err instanceof ApiClientError && err.details.length > 0) {
        for (const d of err.details) if (d.field) form.setError(d.field as keyof FormIn, { message: d.message });
        const firstStep = Number(
          Object.entries(STEP_FIELDS).find(([, f]) => err.details.some((d) => f.includes(d.field as keyof FormIn)))?.[0] ?? 6,
        );
        setStep(firstStep);
      }
      setTopError(err instanceof Error ? err.message : 'Unable to create partner');
      setSubmitting(false);
      return;
    }

    const rows: ResultRow[] = [{ label: 'Partner created and auto-approved', ok: true }];
    for (const c of coverage) {
      try {
        await adminAddPartnerCoverage(created.id, c);
        rows.push({ label: `Coverage PIN ${c.pincode} (${c.radiusKm} km)`, ok: true });
      } catch (e) {
        rows.push({ label: `Coverage PIN ${c.pincode}`, ok: false, error: e instanceof Error ? e.message : 'Failed' });
      }
    }
    if (finEnabled) {
      try {
        await adminSavePartnerFinancials(created.id, finPayload());
        rows.push({ label: 'Bank & financials saved (account number encrypted)', ok: true });
      } catch (e) {
        rows.push({ label: 'Bank & financials', ok: false, error: e instanceof Error ? e.message : 'Failed' });
      }
    }
    for (const [docType, d] of Object.entries(docs)) {
      try {
        await adminUploadPartnerDocument(created.id, d.file, {
          docType,
          docNumberMasked: d.number.trim() || undefined,
        });
        rows.push({ label: `${DOC_LABELS[docType] ?? docType} uploaded & scanned`, ok: true });
      } catch (e) {
        rows.push({ label: DOC_LABELS[docType] ?? docType, ok: false, error: e instanceof Error ? e.message : 'Failed' });
      }
    }
    setSubmitting(false);

    if (rows.every((r) => r.ok)) {
      onCreated(`Partner "${created.legalName}" created & auto-approved — the owner can sign in now.`);
      onClose();
      return;
    }
    setResults({ partnerId: created.id, name: created.legalName, rows });
  }

  const inp = 'input-light';
  const current = STEPS[step - 1];

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-scrim/55 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-partner-title"
        className="flex h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-canvas-card shadow-panel sm:h-[min(90vh,780px)] sm:max-w-3xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line-soft px-5 pb-4 pt-5 sm:px-6">
          <div>
            <h2 id="add-partner-title" className="text-lg font-bold text-ink-950">
              Add service partner
            </h2>
            <p className="mt-0.5 text-xs text-ink-500">
              Same details as partner self-registration ·{' '}
              <span className="font-semibold text-signalGreen-700">auto-approved, can sign in immediately</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="rounded-lg p-1.5 text-ink-500 hover:bg-canvas-well hover:text-ink-950 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!results && (
          <>
            {/* Stepper: full labels on desktop, compact bar on phones */}
            <div className="border-b border-line-soft px-5 py-3 sm:px-6">
              <ol className="hidden items-center gap-1 md:flex">
                {STEPS.map((s) => {
                  const done = s.id < step;
                  const on = s.id === step;
                  return (
                    <li key={s.id} className="flex min-w-0 flex-1 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={s.id > step || submitting}
                        onClick={() => setStep(s.id)}
                        className={`flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-[11.5px] font-bold transition ${
                          on ? 'text-ink-950' : done ? 'text-signalGreen-700 hover:bg-canvas-well' : 'text-ink-400'
                        }`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] ${
                            on ? 'bg-navy-900 text-white' : done ? 'bg-signalGreen-50 text-signalGreen-700' : 'bg-canvas-well'
                          }`}
                        >
                          {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : s.id}
                        </span>
                        <span className="truncate">{s.short}</span>
                      </button>
                      {s.id < STEPS.length && <span className="h-px min-w-2 flex-1 bg-line" aria-hidden="true" />}
                    </li>
                  );
                })}
              </ol>
              <div className="md:hidden">
                <div className="flex items-center justify-between text-xs font-bold text-ink-950">
                  <span>
                    Step {step} of {STEPS.length} · {current.label}
                  </span>
                  {'optional' in current && <span className="text-ink-500">Optional</span>}
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas-well">
                  <div className="h-full rounded-full bg-navy-900 transition-all" style={{ width: `${(step / STEPS.length) * 100}%` }} />
                </div>
              </div>
            </div>

            {/* Body */}
            <form
              id="add-partner-form"
              onSubmit={form.handleSubmit(submit)}
              className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6"
              data-lenis-prevent
              ref={bodyRef}
              onKeyDown={(e) => {
                // Enter moves to the next step instead of submitting early
                if (e.key === 'Enter' && step < 6 && (e.target as HTMLElement).tagName === 'INPUT') {
                  e.preventDefault();
                  void next();
                }
              }}
            >
              {topError && (
                <div role="alert" className="mb-4 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
                  {topError}
                </div>
              )}

              {step === 1 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-ink-950">Company</h3>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="ap-company">Company legal name *</Label>
                      <input placeholder="e.g. Sri Murugan Security Systems Pvt Ltd" id="ap-company" className={inp} autoFocus {...form.register('companyName')} />
                      <FieldError msg={errors.companyName?.message} />
                    </div>
                    <div>
                      <Label htmlFor="ap-trade">Trade / brand name</Label>
                      <input placeholder="Brand or shop name (optional)" id="ap-trade" className={inp} {...form.register('tradeName')} />
                    </div>
                    <div>
                      <Label htmlFor="ap-entity">Entity type *</Label>
                      <select id="ap-entity" className={inp} {...form.register('entityType')}>
                        {PARTNER_ENTITY_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="ap-gstin">GSTIN</Label>
                        <input id="ap-gstin" maxLength={15} placeholder="29AAACA1234A1Z5" className={`${inp} font-mono uppercase`} {...form.register('gstin')} />
                        <FieldError msg={errors.gstin?.message} />
                      </div>
                      <div>
                        <Label htmlFor="ap-pan">PAN</Label>
                        <input id="ap-pan" maxLength={10} placeholder="AAACA1234A" className={`${inp} font-mono uppercase`} {...form.register('pan')} />
                        <FieldError msg={errors.pan?.message} />
                      </div>
                    </div>
                  </div>

                  <h3 className="pt-1 text-sm font-bold text-ink-950">Owner account (partner login)</h3>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="ap-contact">Primary contact name *</Label>
                      <input placeholder="Owner or manager's full name" id="ap-contact" className={inp} {...form.register('contactName')} />
                      <FieldError msg={errors.contactName?.message} />
                    </div>
                    <div>
                      <Label htmlFor="ap-email">Business email *</Label>
                      <input placeholder="e.g. owner@company.in" id="ap-email" type="email" autoComplete="off" className={inp} {...form.register('email')} />
                      <FieldError msg={errors.email?.message} />
                    </div>
                    <Controller
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <PhoneInput
                          id="ap-phone"
                          label="Mobile number *"
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          error={errors.phone?.message}
                        />
                      )}
                    />
                    <PasswordField
                      id="ap-password"
                      label="Initial owner password *"
                      placeholder="Strong password (8+ chars)"
                      autoComplete="new-password"
                      showStrength
                      strengthValue={v.password ?? ''}
                      error={errors.password?.message}
                      {...form.register('password')}
                    />
                  </div>
                  {warnings.length > 0 && (
                    <div className="rounded-xl border border-coral-500/30 bg-coral-50 p-3 text-[11.5px] text-coral-600">
                      {warnings.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-ink-950">Registered office</h3>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    <div>
                      <Label htmlFor="ap-pin">PIN code *</Label>
                      <input
                        id="ap-pin"
                        maxLength={6}
                        inputMode="numeric"
                        placeholder="560001"
                        className={`${inp} font-mono`}
                        autoFocus
                        {...form.register('pincode', {
                          onChange: (e) => {
                            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
                          },
                        })}
                      />
                      <FieldError msg={errors.pincode?.message} />
                    </div>
                    <div>
                      <Label htmlFor="ap-city">City / district *</Label>
                      <input placeholder="e.g. Coimbatore" id="ap-city" className={inp} {...form.register('city')} />
                      <FieldError msg={errors.city?.message} />
                    </div>
                    <div>
                      <Label htmlFor="ap-state">State *</Label>
                      <input placeholder="e.g. Tamil Nadu" id="ap-state" className={inp} {...form.register('state')} />
                      <FieldError msg={errors.state?.message} />
                    </div>
                  </div>
                  <PincodeLookupFeedback
                    pincode={v.pincode ?? ''}
                    compact
                    onResolved={(rec) => {
                      form.setValue('city', rec.district, { shouldValidate: true });
                      form.setValue('state', rec.state, { shouldValidate: true });
                    }}
                    onOfficeSelected={(rec) => {
                      if (!form.getValues('addressLine')?.trim()) {
                        form.setValue('addressLine', rec.officeName, { shouldValidate: true });
                      }
                    }}
                  />
                  <div>
                    <Label htmlFor="ap-address">Full office address *</Label>
                    <textarea id="ap-address" rows={3} placeholder="Door no, street, area, landmark" className={inp} {...form.register('addressLine')} />
                    <FieldError msg={errors.addressLine?.message} />
                  </div>
                  <p className="text-[11.5px] text-ink-500">The head-office PIN becomes the partner&apos;s first coverage zone on the map.</p>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-sm font-bold text-ink-950">Supported product lines *</h3>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {productLines.codes.map((cat) => {
                        const on = selectedCategories.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => toggleCategory(cat)}
                            aria-pressed={on}
                            className={`rounded-xl border px-3 py-2.5 text-left transition ${
                              on ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-canvas-well text-ink-700 hover:border-navy-900/40'
                            }`}
                          >
                            <span className="block text-xs font-extrabold">{productLines.shortLabel(cat)}</span>
                            <span className={`block truncate text-[10.5px] ${on ? 'text-white/75' : 'text-ink-500'}`}>{productLines.label(cat)}</span>
                          </button>
                        );
                      })}
                    </div>
                    <FieldError msg={errors.serviceCategories?.message} />
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="ap-team">Field technicians (team size) *</Label>
                      <input placeholder="e.g. 8" id="ap-team" type="number" min={1} max={5000} className={`${inp} font-mono`} {...form.register('teamSize', { valueAsNumber: true })} />
                      <FieldError msg={errors.teamSize?.message} />
                    </div>
                    <div>
                      <Label htmlFor="ap-radius">Head-office service radius *</Label>
                      <select id="ap-radius" className={inp} {...form.register('maxRadiusKm', { valueAsNumber: true })}>
                        {serviceRanges.map((km) => (
                          <option key={km} value={km}>
                            {km} km
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-ink-950">Extra coverage PIN codes</h3>
                    <p className="text-[11.5px] text-ink-500">Branches or areas served besides the head office (optional, up to 20).</p>
                    <div className="mt-2 flex flex-wrap items-start gap-2">
                      <input
                        aria-label="Coverage PIN code"
                        value={covPin}
                        onChange={(e) => setCovPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            addCoveragePin();
                          }
                        }}
                        inputMode="numeric"
                        placeholder="600017"
                        className={`${inp} w-32 font-mono`}
                      />
                      <select aria-label="Coverage radius" value={covRadius} onChange={(e) => setCovRadius(Number(e.target.value) as Radius)} className={`${inp} w-28`}>
                        {serviceRanges.map((km) => (
                          <option key={km} value={km}>
                            {km} km
                          </option>
                        ))}
                      </select>
                      <button type="button" onClick={addCoveragePin} className="btn-ghost h-10 px-3 text-xs">
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                    <FieldError msg={covError ?? undefined} />
                    {coverage.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-2">
                        {coverage.map((c) => (
                          <li key={c.pincode} className="chip-navy inline-flex items-center gap-1.5 rounded-full py-1 pl-3 pr-1 text-[11.5px] font-bold">
                            <span className="font-mono">{c.pincode}</span> · {c.radiusKm} km
                            <button
                              type="button"
                              aria-label={`Remove ${c.pincode}`}
                              onClick={() => setCoverage((list) => list.filter((x) => x.pincode !== c.pincode))}
                              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-navy-900/10"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas-well p-3.5">
                    <input type="checkbox" className="mt-0.5 h-4 w-4" checked={finEnabled} onChange={(e) => setFinEnabled(e.target.checked)} />
                    <span>
                      <span className="block text-sm font-bold text-ink-950">Add bank & financial details now</span>
                      <span className="block text-[11.5px] text-ink-500">
                        Optional — needed for payouts. The account number is stored encrypted and only the last 4 digits are shown.
                      </span>
                    </span>
                  </label>
                  {finEnabled && (
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      {(
                        [
                          ['bankName', 'Bank name *', 'State Bank of India'],
                          ['accountHolderName', 'Account holder name *', v.companyName || ''],
                          ['bankAccountNumber', 'Account number *', ''],
                          ['confirmAccountNumber', 'Confirm account number *', ''],
                          ['ifscCode', 'IFSC code *', 'SBIN0001234'],
                          ['financialYear', 'Financial year *', '2025-26'],
                        ] as const
                      ).map(([key, label, ph]) => (
                        <div key={key}>
                          <Label htmlFor={`fin-${key}`}>{label}</Label>
                          <input
                            id={`fin-${key}`}
                            value={fin[key]}
                            placeholder={ph}
                            inputMode={key.includes('Account') ? 'numeric' : undefined}
                            autoComplete="off"
                            className={`${inp} ${key === 'ifscCode' || key.includes('Account') ? 'font-mono uppercase' : ''}`}
                            onChange={(e) =>
                              setFin((f) => ({
                                ...f,
                                [key]: key.includes('Account') ? e.target.value.replace(/\D/g, '').slice(0, 20) : key === 'ifscCode' ? e.target.value.toUpperCase().slice(0, 11) : e.target.value,
                              }))
                            }
                          />
                          <FieldError msg={finErrors[key]} />
                        </div>
                      ))}
                      <div>
                        <Label htmlFor="fin-band">Turnover band *</Label>
                        <select id="fin-band" className={inp} value={fin.turnoverBand} onChange={(e) => setFin((f) => ({ ...f, turnoverBand: e.target.value }))}>
                          {TURNOVER_BANDS.map((b) => (
                            <option key={b.value} value={b.value}>
                              {b.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label htmlFor="fin-turnover">Annual turnover (₹) *</Label>
                        <input placeholder="e.g. 5000000" id="fin-turnover" inputMode="numeric" className={`${inp} font-mono`} value={fin.annualTurnoverRupees} onChange={(e) => setFin((f) => ({ ...f, annualTurnoverRupees: e.target.value.replace(/\D/g, '') }))} />
                        <FieldError msg={finErrors.annualTurnoverRupees} />
                      </div>
                      <div>
                        <Label htmlFor="fin-networth">Net worth (₹, optional)</Label>
                        <input placeholder="e.g. 2000000" id="fin-networth" inputMode="numeric" className={`${inp} font-mono`} value={fin.netWorthRupees} onChange={(e) => setFin((f) => ({ ...f, netWorthRupees: e.target.value.replace(/\D/g, '') }))} />
                      </div>
                      <label className="flex items-start gap-2 text-[11.5px] text-ink-700 sm:col-span-2">
                        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={fin.consentGiven} onChange={(e) => setFin((f) => ({ ...f, consentGiven: e.target.checked }))} />
                        The partner has consented (in writing) to AnexSECURE verifying these bank and financial details.
                      </label>
                      <FieldError msg={finErrors.consentGiven} />
                    </div>
                  )}
                </div>
              )}

              {step === 5 && (
                <div className="space-y-3">
                  <p className="text-[11.5px] text-ink-500">
                    Optional now — the partner can upload later from their Documents page. Files are scanned before they are accepted (PDF / JPG / PNG / WEBP, max 10 MB).
                  </p>
                  {docError && <FieldError msg={docError} />}
                  {[...requiredDocs, ...OPTIONAL_DOCS.filter((d) => !(requiredDocs as readonly string[]).includes(d))].map((docType) => {
                    const picked = docs[docType];
                    const required = (requiredDocs as readonly string[]).includes(docType);
                    return (
                      <div key={docType} className="flex flex-col gap-2 rounded-xl border border-line p-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-ink-950">
                            {DOC_LABELS[docType] ?? docType.replace(/_/g, ' ')}{' '}
                            <span className={`ml-1 rounded-full px-1.5 py-px text-[9.5px] font-extrabold ${required ? 'chip-red' : 'chip-navy'}`}>
                              {required ? 'KYB REQUIRED' : 'OPTIONAL'}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-ink-500">{picked ? `${picked.file.name} · ${(picked.file.size / 1024).toFixed(0)} KB` : 'No file chosen'}</div>
                        </div>
                        {picked && (
                          <input
                            aria-label="Document number (masked)"
                            placeholder="Doc no. (optional)"
                            value={picked.number}
                            maxLength={60}
                            onChange={(e) => setDocs((d) => ({ ...d, [docType]: { ...picked, number: e.target.value } }))}
                            className={`${inp} h-9 sm:w-40`}
                          />
                        )}
                        <div className="flex gap-2">
                          <label className="btn-ghost h-9 cursor-pointer px-3 text-xs">
                            <FileUp className="h-3.5 w-3.5" /> {picked ? 'Replace' : 'Choose file'}
                            <input type="file" accept={allowedUploadMimeTypes.join(',')} className="sr-only" onChange={(e) => onPickDoc(docType, e.target.files?.[0])} />
                          </label>
                          {picked && (
                            <button
                              type="button"
                              aria-label="Remove file"
                              onClick={() => setDocs((d) => {
                                const { [docType]: _drop, ...rest } = d;
                                return rest;
                              })}
                              className="btn-ghost h-9 px-2.5 text-signalRed-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {step === 6 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-sm font-bold text-ink-950">Tier & capacity</h3>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {(tiersQuery.data?.length ? tiersQuery.data.map((x) => x.code) : ['A', 'B', 'C']).map((t) => {
                        const on = v.tier === t;
                        const d = tierDefaults(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              form.setValue('tier', t, { shouldValidate: true });
                              form.setValue('maxOpenTickets', d.maxOpenTickets, { shouldValidate: true });
                              form.setValue('maxRadiusKm', d.maxRadiusKm, { shouldValidate: true });
                            }}
                            aria-pressed={on}
                            className={`rounded-xl border p-3 text-left transition ${on ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-canvas-well hover:border-navy-900/40'}`}
                          >
                            <span className="block text-sm font-extrabold">Tier {t}</span>
                            <span className={`block text-[10.5px] ${on ? 'text-white/75' : 'text-ink-500'}`}>
                              {d.maxOpenTickets} open tickets · {d.maxRadiusKm} km
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3 w-40">
                      <Label htmlFor="ap-max">Max open tickets</Label>
                      <input placeholder="e.g. 10" id="ap-max" type="number" min={1} max={500} className={`${inp} font-mono`} {...form.register('maxOpenTickets', { valueAsNumber: true })} />
                      <FieldError msg={errors.maxOpenTickets?.message} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-line">
                    {(
                      [
                        [1, 'Company', `${v.companyName || '—'}${v.tradeName ? ` (${v.tradeName})` : ''} · ${String(v.entityType).replace(/_/g, ' ')}${v.gstin ? ` · GSTIN ${v.gstin}` : ''}`],
                        [1, 'Owner login', `${v.contactName || '—'} · ${v.email || '—'} · ${v.phone || '—'}`],
                        [2, 'Office', `${v.addressLine || '—'}, ${v.city || ''}, ${v.state || ''} ${v.pincode || ''}`],
                        [3, 'Services', `${selectedCategories.map((c) => productLines.shortLabel(c)).join(', ') || '—'} · team ${v.teamSize} · HQ ${v.maxRadiusKm} km${coverage.length ? ` · +${coverage.length} PIN${coverage.length === 1 ? '' : 's'}` : ''}`],
                        [4, 'Bank', finEnabled ? `${fin.bankName} · ••••${fin.bankAccountNumber.slice(-4)} · ${fin.ifscCode}` : 'Skipped (partner can add later)'],
                        [5, 'Documents', Object.keys(docs).length ? Object.keys(docs).map((d) => DOC_LABELS[d] ?? d).join(', ') : 'None yet (partner can upload later)'],
                      ] as const
                    ).map(([s, k, val]) => (
                      <div key={k} className="flex items-start gap-3 border-b border-line-soft px-3.5 py-2.5 text-xs last:border-0">
                        <span className="w-24 shrink-0 font-bold text-ink-500">{k}</span>
                        <span className="min-w-0 flex-1 break-words text-ink-950">{val}</span>
                        <button type="button" onClick={() => setStep(s)} className="shrink-0 text-[11px] font-bold text-royal-700 hover:underline">
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                  {requiredDocs.some((d) => !docs[d]) && (
                    <p className="text-[11.5px] text-coral-600">
                      Missing KYB documents will show as pending on the partner&apos;s dossier until uploaded.
                    </p>
                  )}
                </div>
              )}
            </form>

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-line-soft px-5 py-3.5 sm:px-6">
              <button type="button" onClick={() => (step === 1 ? onClose() : setStep((s) => s - 1))} disabled={submitting} className="btn-ghost">
                {step === 1 ? 'Cancel' : (
                  <>
                    <ArrowLeft className="h-4 w-4" /> Back
                  </>
                )}
              </button>
              <div className="flex items-center gap-2">
                {'optional' in current && step < 6 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (step === 4) setFinEnabled(false);
                      if (step === 5) setDocs({});
                      setStep((s) => s + 1);
                    }}
                    className="btn-ghost hidden sm:inline-flex"
                  >
                    Skip
                  </button>
                )}
                {step < 6 ? (
                  <button type="button" onClick={() => void next()} disabled={checking} className="btn-royal">
                    {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Next <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button type="submit" form="add-partner-form" disabled={submitting} className="btn-teal">
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                      </>
                    ) : (
                      'Create & auto-approve'
                    )}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {/* Result screen: only shown when a follow-up step failed */}
        {results && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-5 sm:px-6">
            <h3 className="text-sm font-bold text-ink-950">&ldquo;{results.name}&rdquo; was created — some extra details need another try</h3>
            <ul className="mt-3 space-y-2">
              {results.rows.map((r) => (
                <li key={r.label} className="flex items-start gap-2 text-xs">
                  {r.ok ? <CheckCircle2 className="mt-px h-4 w-4 shrink-0 text-signalGreen-600" /> : <XCircle className="mt-px h-4 w-4 shrink-0 text-signalRed-600" />}
                  <span>
                    <span className="font-semibold text-ink-950">{r.label}</span>
                    {r.error && <span className="block text-signalRed-700">{r.error}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-auto flex justify-end gap-2 pt-5">
              <button type="button" onClick={onClose} className="btn-ghost">
                Close
              </button>
              <Link href={`/partners/${results.partnerId}`} className="btn-royal">
                Open partner dossier <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}
