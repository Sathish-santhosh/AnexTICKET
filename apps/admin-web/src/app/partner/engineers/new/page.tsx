'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  FileUp,
  Landmark,
  Loader2,
  Mail,
  MailWarning,
  MapPin,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  UserRound,
  Wrench,
  XCircle,
} from 'lucide-react';
import { ApiClientError } from '@anexticket/api-client';
import {
  createEngineerProfileSchema,
  ENGINEER_CONFLICT_FIELDS,
  ENGINEER_GENDER_LABELS,
  ENGINEER_GENDERS,
  engineerProfileCrossChecks,
  INDIAN_STATES_AND_UTS,
  onlyDigits,
  type CreateEngineerProfileField,
} from '@anexticket/shared';
import { useQueryClient } from '@tanstack/react-query';
import { AdminShell } from '@/components/admin-shell';
import { Notice, PartnerPageHeader } from '@/components/partner-desk-ui';
import { PhoneInput } from '@/components/phone-input';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import {
  partnerUploadEngineerDocument,
  usePartnerCreateEngineerMutation,
  usePublicPincodeLookupQuery,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useResendEngineerOnboarding, type EngineerOnboardingEmailResult } from '@/lib/partner-self-hooks';
import { useProductLines } from '@/lib/product-lines';

// ---------------------------------------------------------------------------
// Form model
// ---------------------------------------------------------------------------

type Field = CreateEngineerProfileField;

interface FormState {
  fullName: string;
  phone: string;
  email: string;
  dateOfBirth: string;
  gender: string;
  qualification: string;
  experienceYears: string;
  employeeCode: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  aadhaarNumber: string;
  aadhaarConsent: boolean;
  drivingLicenceNo: string;
  drivingLicenceExpiry: string;
  bankAccountHolder: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountNumberConfirm: string;
  bankIfsc: string;
  skills: string[];
}

type TextField = Exclude<keyof FormState, 'aadhaarConsent' | 'skills'>;
type Errors = Partial<Record<Field, string>>;

const EMPTY: FormState = {
  fullName: '',
  phone: '',
  email: '',
  dateOfBirth: '',
  gender: '',
  qualification: '',
  experienceYears: '',
  employeeCode: '',
  addressLine: '',
  city: '',
  state: '',
  pincode: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  aadhaarNumber: '',
  aadhaarConsent: false,
  drivingLicenceNo: '',
  drivingLicenceExpiry: '',
  bankAccountHolder: '',
  bankName: '',
  bankAccountNumber: '',
  bankAccountNumberConfirm: '',
  bankIfsc: '',
  skills: ['CCTV'],
};

/** Display order: the first field with an error gets focus. */
const FIELD_ORDER: Field[] = [
  'fullName', 'phone', 'email', 'dateOfBirth', 'gender', 'qualification', 'experienceYears', 'employeeCode',
  'addressLine', 'pincode', 'city', 'state', 'emergencyContactName', 'emergencyContactPhone',
  'aadhaarNumber', 'aadhaarConsent', 'drivingLicenceNo', 'drivingLicenceExpiry',
  'bankAccountHolder', 'bankName', 'bankAccountNumber', 'bankAccountNumberConfirm', 'bankIfsc',
  'skills',
];
const FIELD_SET = new Set<string>(FIELD_ORDER);
const fid = (k: Field) => `eng-${k}`;

function toPayload(f: FormState) {
  return { ...f, gender: f.gender || undefined };
}

/** Same schema as the API, plus the cross-field checks Zod skips while a field has a type error. */
function validate(f: FormState): Errors {
  const payload = toPayload(f);
  const errs: Errors = {};
  const res = createEngineerProfileSchema.safeParse(payload);
  if (!res.success) {
    for (const issue of res.error.issues) {
      const k = String(issue.path[0] ?? '') as Field;
      if (FIELD_SET.has(k) && !errs[k]) errs[k] = issue.message;
    }
  }
  for (const issue of engineerProfileCrossChecks(payload)) {
    const k = issue.path[0];
    if (!errs[k]) errs[k] = issue.message;
  }
  return errs;
}

function isoToday(offsetYears = 0): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + offsetYears);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

const DOC_SLOTS = [
  { type: 'PROFILE_PHOTO', label: 'Photo', hint: 'Clear face photo, JPG or PNG', imageOnly: true },
  { type: 'AADHAAR_MASKED', label: 'Aadhaar card', hint: 'Masked copy preferred (first 8 digits hidden)', imageOnly: false },
  { type: 'DRIVING_LICENCE', label: 'Driving licence', hint: 'Front side', imageOnly: false },
  { type: 'POLICE_VERIFICATION', label: 'Police verification', hint: 'Certificate or acknowledgement', imageOnly: false },
  { type: 'BANK_PROOF', label: 'Bank proof', hint: 'Cancelled cheque or passbook first page', imageOnly: false },
  { type: 'CERTIFICATE', label: 'Training certificate', hint: 'Any CCTV / alarm / access control / fire safety course', imageOnly: false },
] as const;
type DocType = (typeof DOC_SLOTS)[number]['type'];
const MAX_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function checkFile(file: File, imageOnly: boolean): string | null {
  const allowed = imageOnly ? IMAGE_TYPES : ['application/pdf', ...IMAGE_TYPES];
  if (!allowed.includes(file.type)) return imageOnly ? 'Use a JPG, PNG or WebP image' : 'Use a PDF, JPG, PNG or WebP file';
  if (file.size > MAX_BYTES) return 'File must be under 10 MB';
  if (file.size === 0) return 'This file is empty';
  return null;
}

type UploadState = { status: 'pending' | 'uploading' | 'done' | 'failed'; message?: string };

// ---------------------------------------------------------------------------
// Small UI pieces
// ---------------------------------------------------------------------------

const ERR_RING = 'border-signalRed-500 focus:border-signalRed-500 focus:ring-signalRed-500/25';

function FieldBox({
  id,
  label,
  required,
  hint,
  error,
  className = '',
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-ink-900">
        {label}
        {required && <span className="text-signalRed-600"> *</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1 text-[11px] font-medium text-signalRed-600">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass-panel p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <Icon className="h-4 w-4 text-navy-900" /> {title}
      </h2>
      {subtitle && <p className="mt-0.5 text-[11px] text-ink-500">{subtitle}</p>}
      <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

/** Tells the partner whether the onboarding email went out, with a resend button. */
function OnboardingEmailStatus({
  result,
  note,
  busy,
  onResend,
}: {
  result: EngineerOnboardingEmailResult | null;
  note: { ok: boolean; text: string } | null;
  busy: boolean;
  onResend: () => void;
}) {
  const sent = Boolean(result?.sent);
  const expires = result ? new Date(result.expiresAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  return (
    <div
      className={`mt-4 rounded-xl border px-4 py-3 text-xs ${sent ? 'border-tealBrand-500/30 bg-tealBrand-50' : 'border-signalRed-500/30 bg-signalRed-50'}`}
      role="status"
    >
      <div className="flex items-start gap-2.5">
        {sent ? (
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-tealBrand-700" aria-hidden="true" />
        ) : (
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-signalRed-600" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-bold text-ink-950">
            {sent ? `Onboarding email sent to ${result?.email}` : `The onboarding email could not be sent${result ? ` to ${result.email}` : ''}`}
          </p>
          <p className="mt-0.5 text-ink-700">
            {sent
              ? `It has the login ID, a temporary password (valid until ${expires}) and the Start onboarding button.`
              : 'The engineer is saved. Send the email again so they can sign in.'}
          </p>
          {note && (
            <p className={`mt-1.5 font-semibold ${note.ok ? 'text-tealBrand-700' : 'text-signalRed-600'}`} role="alert">
              {note.text}
            </p>
          )}
        </div>
        <button type="button" onClick={onResend} disabled={busy} className="btn-ghost shrink-0 px-2.5 py-1 text-[11px] disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Resend email
        </button>
      </div>
    </div>
  );
}

export default function AddEngineerPage() {
  const productLines = useProductLines();
  const { user, hasPermission } = useAuth();
  const canManage = Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('engineer:manage_own_partner'));
  const qc = useQueryClient();
  const createEngineer = usePartnerCreateEngineerMutation();

  const [form, setForm] = useState<FormState>(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Set<Field>>(new Set());
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [files, setFiles] = useState<Partial<Record<DocType, File>>>({});
  const [fileErrors, setFileErrors] = useState<Partial<Record<DocType, string>>>({});
  const [uploads, setUploads] = useState<Partial<Record<DocType, UploadState>>>({});
  const [created, setCreated] = useState<{
    id: string;
    fullName: string;
    anexEngineerId: string;
    onboardingEmail: EngineerOnboardingEmailResult | null;
  } | null>(null);
  const resendInvite = useResendEngineerOnboarding();
  const [resendNote, setResendNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Client errors appear once a field is left or the form is submitted, and clear as the user fixes them
  const clientErrors = useMemo(() => validate(form), [form]);
  const err = (k: Field): string | undefined =>
    serverErrors[k] ?? (submitted || touched.has(k) ? clientErrors[k] : undefined);
  const visibleErrorCount = FIELD_ORDER.filter((k) => err(k)).length + Object.keys(fileErrors).length;

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    if (serverErrors[k as Field]) {
      setServerErrors((s) => {
        const next = { ...s };
        delete next[k as Field];
        return next;
      });
    }
  }
  const touch = (k: Field) => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));

  const bind = (k: TextField) => ({
    id: fid(k),
    name: `engineer-${k}`,
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set(k, e.target.value),
    onBlur: () => touch(k),
    'aria-invalid': err(k) ? true : undefined,
    'aria-describedby': err(k) ? `${fid(k)}-err` : undefined,
    className: `input-light text-xs ${err(k) ? ERR_RING : ''}`,
  });

  // Pincode -> city / state, unless the user typed their own
  const pin = usePublicPincodeLookupQuery(form.pincode, /^\d{6}$/.test(form.pincode));
  const autoFilled = useRef({ city: '', state: '' });
  const pinRow = pin.data?.[0];
  useEffect(() => {
    if (!pinRow) return;
    const state =
      INDIAN_STATES_AND_UTS.find((s) => s.toLowerCase() === pinRow.state.trim().toLowerCase()) ?? pinRow.state.trim();
    const city = pinRow.district.trim();
    setForm((f) => ({
      ...f,
      city: !f.city || f.city === autoFilled.current.city ? city : f.city,
      state: !f.state || f.state === autoFilled.current.state ? state : f.state,
    }));
    autoFilled.current = { city, state };
  }, [pinRow]);

  const stateOptions = useMemo(() => {
    const list: string[] = [...INDIAN_STATES_AND_UTS];
    if (form.state && !list.includes(form.state)) list.unshift(form.state);
    return list;
  }, [form.state]);

  function focusFirst(errs: Errors) {
    const k = FIELD_ORDER.find((f) => errs[f]);
    if (!k) return;
    const el = document.getElementById(fid(k));
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  }

  function pickFile(type: DocType, imageOnly: boolean, file: File | null) {
    setFiles((f) => {
      const next = { ...f };
      if (file) next[type] = file;
      else delete next[type];
      return next;
    });
    setFileErrors((fe) => {
      const next = { ...fe };
      const problem = file ? checkFile(file, imageOnly) : null;
      if (problem) next[type] = problem;
      else delete next[type];
      return next;
    });
  }

  async function uploadOne(engineerId: string, type: DocType) {
    const file = files[type];
    if (!file) return;
    setUploads((u) => ({ ...u, [type]: { status: 'uploading' } }));
    try {
      await partnerUploadEngineerDocument(engineerId, file, {
        docType: type,
        numberLast4: type === 'AADHAAR_MASKED' ? onlyDigits(form.aadhaarNumber).slice(-4) || undefined : undefined,
        expiresAt: type === 'DRIVING_LICENCE' && form.drivingLicenceExpiry ? form.drivingLicenceExpiry : undefined,
      });
      setUploads((u) => ({ ...u, [type]: { status: 'done' } }));
    } catch (e) {
      setUploads((u) => ({ ...u, [type]: { status: 'failed', message: e instanceof Error ? e.message : 'Upload failed' } }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setFormError(null);
    const errs = validate(form);
    if (Object.keys(errs).length > 0 || Object.keys(fileErrors).length > 0) {
      focusFirst(errs);
      if (Object.keys(errs).length === 0) document.getElementById('eng-documents')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    try {
      const eng = (await createEngineer.mutateAsync(toPayload(form))) as Awaited<ReturnType<typeof createEngineer.mutateAsync>> & {
        onboardingEmail?: EngineerOnboardingEmailResult;
      };
      setCreated({ id: eng.id, fullName: eng.fullName, anexEngineerId: eng.anexEngineerId, onboardingEmail: eng.onboardingEmail ?? null });
      setResendNote(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      const queued = DOC_SLOTS.map((s) => s.type).filter((t) => files[t]);
      setUploads(Object.fromEntries(queued.map((t) => [t, { status: 'pending' }])));
      for (const t of queued) await uploadOne(eng.id, t);
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dashboard'] });
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dossier'] });
    } catch (e2) {
      if (e2 instanceof ApiClientError) {
        const mapped: Errors = {};
        for (const d of e2.details ?? []) {
          const k = String(d.field ?? '').split('.')[0] as Field;
          if (FIELD_SET.has(k) && !mapped[k]) mapped[k] = d.message;
        }
        const conflict = ENGINEER_CONFLICT_FIELDS[e2.code];
        if (conflict && !mapped[conflict]) mapped[conflict] = e2.message;
        if (Object.keys(mapped).length > 0) {
          setServerErrors(mapped);
          focusFirst(mapped);
          return;
        }
      }
      setFormError(e2 instanceof Error ? e2.message : 'Could not add the engineer. Please try again.');
    }
  }

  function resetForAnother() {
    setForm(EMPTY);
    setSubmitted(false);
    setTouched(new Set());
    setServerErrors({});
    setFormError(null);
    setFiles({});
    setFileErrors({});
    setUploads({});
    setCreated(null);
    setResendNote(null);
    autoFilled.current = { city: '', state: '' };
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const header = (
    <PartnerPageHeader
      icon={UserPlus}
      title="Add engineer"
      subtitle="Full profile, identity and bank details. You verify the engineer on the Engineers page before they get jobs."
      actions={
        <Link href="/partner/engineers" className="btn-ghost inline-flex items-center gap-1.5 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to engineers
        </Link>
      }
    />
  );

  if (!canManage) {
    return (
      <AdminShell scope="PARTNER">
        <div className="space-y-5">
          {header}
          <Notice kind="warn" text="Only the partner owner can add engineers. Ask your owner account to do this." />
        </div>
      </AdminShell>
    );
  }

  // ---------------- Success view ----------------
  if (created) {
    const queued = DOC_SLOTS.filter((s) => uploads[s.type]);
    const busy = queued.some((s) => ['pending', 'uploading'].includes(uploads[s.type]?.status ?? ''));
    return (
      <AdminShell scope="PARTNER">
        <div className="mx-auto max-w-3xl space-y-5">
          {header}
          <section className="glass-panel p-6">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-signalGreen-600" />
              <div>
                <h2 className="text-base font-bold text-ink-950">{created.fullName} is added</h2>
                <p className="mt-0.5 text-xs text-ink-700">
                  Engineer ID <span className="font-mono font-bold">{created.anexEngineerId}</span> · Status: pending verification.
                  AnexSECURE checks the documents and then the engineer can take jobs.
                </p>
              </div>
            </div>
            <OnboardingEmailStatus
              result={created.onboardingEmail}
              note={resendNote}
              busy={resendInvite.isPending}
              onResend={async () => {
                setResendNote(null);
                try {
                  const r = await resendInvite.mutateAsync(created.id);
                  setCreated((c) => (c ? { ...c, onboardingEmail: r } : c));
                  setResendNote(
                    r.sent
                      ? { ok: true, text: `Sent again to ${r.email}. The earlier temporary password no longer works.` }
                      : { ok: false, text: 'The email could not be sent. Check the address and try again in a minute.' },
                  );
                } catch (e3) {
                  setResendNote({ ok: false, text: e3 instanceof ApiClientError ? e3.message : 'Could not resend. Try again.' });
                }
              }}
            />
            {queued.length > 0 && (
              <ul className="mt-5 divide-y divide-line rounded-xl border border-line text-xs">
                {queued.map((s) => {
                  const u = uploads[s.type];
                  return (
                    <li key={s.type} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <span className="font-semibold text-ink-900">{s.label}</span>
                      {u?.status === 'done' && (
                        <span className="inline-flex items-center gap-1 font-bold text-signalGreen-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Uploaded
                        </span>
                      )}
                      {(u?.status === 'pending' || u?.status === 'uploading') && (
                        <span className="inline-flex items-center gap-1 text-ink-500">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {u.status === 'pending' ? 'Waiting' : 'Uploading'}
                        </span>
                      )}
                      {u?.status === 'failed' && (
                        <span className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-signalRed-600">
                            <XCircle className="h-3.5 w-3.5" /> {u.message}
                          </span>
                          <button type="button" onClick={() => void uploadOne(created.id, s.type)} className="btn-ghost px-2 py-1 text-[11px]">
                            Retry
                          </button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/partner/engineers" className={`btn-royal text-xs ${busy ? 'pointer-events-none opacity-50' : ''}`}>
                Go to engineers
              </Link>
              <button type="button" onClick={resetForAnother} disabled={busy} className="btn-ghost text-xs disabled:opacity-50">
                <UserPlus className="h-3.5 w-3.5" /> Add another engineer
              </button>
            </div>
          </section>
        </div>
      </AdminShell>
    );
  }

  // ---------------- Form ----------------
  return (
    <AdminShell scope="PARTNER">
      <form onSubmit={handleSubmit} noValidate autoComplete="off" className="mx-auto max-w-5xl space-y-5 pb-4">
        {header}

        <Section icon={UserRound} title="Personal details">
          <FieldBox id={fid('fullName')} label="Full name" required error={err('fullName')} hint="As on Aadhaar">
            <input {...bind('fullName')} placeholder="Rohan Kulkarni" />
          </FieldBox>
          <div>
            <PhoneInput
              id={fid('phone')}
              label="Mobile number *"
              value={form.phone}
              onChange={(v) => set('phone', v)}
              onBlur={() => touch('phone')}
              error={err('phone')}
            />
          </div>
          <FieldBox id={fid('email')} label="Email" required error={err('email')} hint="Login details and the onboarding link are sent here.">
            <input {...bind('email')} type="email" inputMode="email" autoComplete="off" placeholder="rohan@example.com" />
          </FieldBox>
          <FieldBox id={fid('dateOfBirth')} label="Date of birth" required error={err('dateOfBirth')}>
            <input {...bind('dateOfBirth')} type="date" min={isoToday(-70)} max={isoToday(-18)} />
          </FieldBox>
          <FieldBox id={fid('gender')} label="Gender" required error={err('gender')}>
            <select {...bind('gender')}>
              <option value="">Select…</option>
              {ENGINEER_GENDERS.map((g) => (
                <option key={g} value={g}>
                  {ENGINEER_GENDER_LABELS[g]}
                </option>
              ))}
            </select>
          </FieldBox>
          <FieldBox id={fid('qualification')} label="Qualification" error={err('qualification')}>
            <input {...bind('qualification')} placeholder="ITI Electrician / Diploma ECE" />
          </FieldBox>
          <FieldBox id={fid('experienceYears')} label="Experience (years)" error={err('experienceYears')}>
            <input {...bind('experienceYears')} type="number" inputMode="numeric" min={0} max={50} placeholder="3" />
          </FieldBox>
          <FieldBox id={fid('employeeCode')} label="Employee code" error={err('employeeCode')} hint="Your own staff ID, if any">
            <input {...bind('employeeCode')} className={`${bind('employeeCode').className} font-mono`} placeholder="ENG-104" />
          </FieldBox>
        </Section>

        <Section icon={MapPin} title="Current address">
          <FieldBox id={fid('addressLine')} label="House / street / area" required error={err('addressLine')} className="sm:col-span-2 lg:col-span-3">
            <input {...bind('addressLine')} placeholder="No. 18, 2nd Cross, Hoodi Main Road" />
          </FieldBox>
          <FieldBox
            id={fid('pincode')}
            label="Pincode"
            required
            error={err('pincode')}
            hint={pin.isFetching ? 'Looking up…' : pinRow ? `${pinRow.district}, ${pinRow.state}` : undefined}
          >
            <input
              {...bind('pincode')}
              onChange={(e) => set('pincode', onlyDigits(e.target.value).slice(0, 6))}
              inputMode="numeric"
              maxLength={6}
              className={`${bind('pincode').className} font-mono`}
              placeholder="560048"
            />
          </FieldBox>
          <FieldBox id={fid('city')} label="City / district" required error={err('city')}>
            <input {...bind('city')} placeholder="Bengaluru" />
          </FieldBox>
          <FieldBox id={fid('state')} label="State" required error={err('state')}>
            <select {...bind('state')}>
              <option value="">Select…</option>
              {stateOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </FieldBox>
        </Section>

        <Section icon={PhoneCall} title="Emergency contact" subtitle="Someone we can call if there is an accident on site.">
          <FieldBox id={fid('emergencyContactName')} label="Contact name" required error={err('emergencyContactName')}>
            <input {...bind('emergencyContactName')} placeholder="Father / spouse name" />
          </FieldBox>
          <div>
            <PhoneInput
              id={fid('emergencyContactPhone')}
              label="Contact mobile *"
              value={form.emergencyContactPhone}
              onChange={(v) => set('emergencyContactPhone', v)}
              onBlur={() => touch('emergencyContactPhone')}
              error={err('emergencyContactPhone')}
            />
          </div>
        </Section>

        <Section
          icon={ShieldCheck}
          title="Identity"
          subtitle="Aadhaar is stored encrypted. After saving, only the last 4 digits are ever shown."
        >
          <FieldBox id={fid('aadhaarNumber')} label="Aadhaar number" required error={err('aadhaarNumber')}>
            <input
              {...bind('aadhaarNumber')}
              onChange={(e) => {
                const digits = onlyDigits(e.target.value).slice(0, 12);
                set('aadhaarNumber', digits.replace(/(\d{4})(?=\d)/g, '$1 '));
              }}
              inputMode="numeric"
              maxLength={14}
              autoComplete="off"
              className={`${bind('aadhaarNumber').className} font-mono tracking-wider`}
              placeholder="1234 5678 9012"
            />
          </FieldBox>
          <FieldBox id={fid('drivingLicenceNo')} label="Driving licence number" error={err('drivingLicenceNo')} hint="Needed if the engineer rides to sites">
            <input
              {...bind('drivingLicenceNo')}
              onChange={(e) => set('drivingLicenceNo', e.target.value.toUpperCase().slice(0, 20))}
              className={`${bind('drivingLicenceNo').className} font-mono uppercase`}
              placeholder="KA0120190001234"
            />
          </FieldBox>
          <FieldBox id={fid('drivingLicenceExpiry')} label="Licence valid till" error={err('drivingLicenceExpiry')}>
            <input {...bind('drivingLicenceExpiry')} type="date" min={isoToday()} />
          </FieldBox>
          <div className="sm:col-span-2 lg:col-span-3">
            <label
              htmlFor={fid('aadhaarConsent')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs text-ink-800 ${
                err('aadhaarConsent') ? 'border-signalRed-500 bg-signalRed-50' : 'border-line bg-canvas-well'
              }`}
            >
              <input
                id={fid('aadhaarConsent')}
                type="checkbox"
                checked={form.aadhaarConsent}
                onChange={(e) => set('aadhaarConsent', e.target.checked)}
                onBlur={() => touch('aadhaarConsent')}
                aria-invalid={err('aadhaarConsent') ? true : undefined}
                aria-describedby={err('aadhaarConsent') ? `${fid('aadhaarConsent')}-err` : undefined}
                className="mt-0.5 h-4 w-4 shrink-0 accent-navy-700"
              />
              <span>
                The engineer has agreed to share their Aadhaar with AnexSECURE for identity verification. <span className="text-signalRed-600">*</span>
              </span>
            </label>
            {err('aadhaarConsent') && (
              <p id={`${fid('aadhaarConsent')}-err`} role="alert" className="mt-1 text-[11px] font-medium text-signalRed-600">
                {err('aadhaarConsent')}
              </p>
            )}
          </div>
        </Section>

        <Section icon={Landmark} title="Bank details" subtitle="For payouts. The account number is stored encrypted; only the last 4 digits are shown.">
          <FieldBox id={fid('bankAccountHolder')} label="Account holder name" required error={err('bankAccountHolder')}>
            <input {...bind('bankAccountHolder')} placeholder={form.fullName || 'As on the passbook'} />
          </FieldBox>
          <FieldBox id={fid('bankName')} label="Bank name" required error={err('bankName')}>
            <input {...bind('bankName')} placeholder="State Bank of India" />
          </FieldBox>
          <FieldBox id={fid('bankIfsc')} label="IFSC code" required error={err('bankIfsc')}>
            <input
              {...bind('bankIfsc')}
              onChange={(e) => set('bankIfsc', e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 11))}
              maxLength={11}
              className={`${bind('bankIfsc').className} font-mono uppercase`}
              placeholder="SBIN0001234"
            />
          </FieldBox>
          <FieldBox id={fid('bankAccountNumber')} label="Account number" required error={err('bankAccountNumber')}>
            <input
              {...bind('bankAccountNumber')}
              onChange={(e) => set('bankAccountNumber', onlyDigits(e.target.value).slice(0, 18))}
              inputMode="numeric"
              autoComplete="off"
              className={`${bind('bankAccountNumber').className} font-mono`}
              placeholder="9 to 18 digits"
            />
          </FieldBox>
          <FieldBox id={fid('bankAccountNumberConfirm')} label="Confirm account number" required error={err('bankAccountNumberConfirm')}>
            <input
              {...bind('bankAccountNumberConfirm')}
              onChange={(e) => set('bankAccountNumberConfirm', onlyDigits(e.target.value).slice(0, 18))}
              inputMode="numeric"
              autoComplete="off"
              className={`${bind('bankAccountNumberConfirm').className} font-mono`}
              placeholder="Type it again"
            />
          </FieldBox>
        </Section>

        <section className="glass-panel p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <Wrench className="h-4 w-4 text-navy-900" /> Work &amp; login
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 lg:grid-cols-2">
            <div>
              <span className="mb-1 block text-xs font-semibold text-ink-900">
                Product skills <span className="text-signalRed-600">*</span>
              </span>
              <div
                id={fid('skills')}
                tabIndex={-1}
                role="group"
                aria-label="Product skills"
                aria-describedby={err('skills') ? `${fid('skills')}-err` : undefined}
                className="flex flex-wrap gap-1.5 outline-none"
              >
                {productLines.codes.map((cat) => {
                  const active = form.skills.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        set('skills', active ? form.skills.filter((x) => x !== cat) : [...form.skills, cat]);
                        touch('skills');
                      }}
                      className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold transition ${
                        active ? 'border-navy-700 bg-navy-700 text-white' : 'border-line bg-canvas-well text-ink-700 hover:bg-canvas-muted'
                      }`}
                    >
                      {(PRODUCT_LABEL as Record<string, string>)[cat] ?? cat.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
              {err('skills') && (
                <p id={`${fid('skills')}-err`} role="alert" className="mt-1 text-[11px] font-medium text-signalRed-600">
                  {err('skills')}
                </p>
              )}
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-line bg-canvas-well px-3 py-2.5 text-[11px] leading-relaxed text-ink-700">
              <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-900" aria-hidden="true" />
              <span>
                After you save, the engineer gets an email with their login ID, a temporary password (valid 7 days) and a
                <b> Start onboarding</b> button. They set their own password at first sign-in.
              </span>
            </div>
          </div>
        </section>

        <section id="eng-documents" className="glass-panel p-5">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
            <FileUp className="h-4 w-4 text-navy-900" /> Documents
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            PDF or image, up to 10 MB each. They upload right after the engineer is saved; you can add more later from the engineers list.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {DOC_SLOTS.map((slot) => {
              const file = files[slot.type];
              const problem = fileErrors[slot.type];
              const inputId = `eng-doc-${slot.type}`;
              return (
                <div
                  key={slot.type}
                  className={`rounded-xl border p-3 ${problem ? 'border-signalRed-500' : file ? 'border-tealBrand-600/50 bg-tealBrand-50/40' : 'border-dashed border-line'}`}
                >
                  <label htmlFor={inputId} className="flex items-center justify-between gap-2 text-xs font-semibold text-ink-900">
                    <span className="inline-flex items-center gap-1.5">
                      {file && !problem ? <BadgeCheck className="h-3.5 w-3.5 text-tealBrand-700" /> : <FileUp className="h-3.5 w-3.5 text-ink-500" />}
                      {slot.label}
                    </span>
                    {file && (
                      <button type="button" onClick={() => pickFile(slot.type, slot.imageOnly, null)} className="text-[11px] font-semibold text-ink-500 hover:text-ink-900">
                        Remove
                      </button>
                    )}
                  </label>
                  <input
                    id={inputId}
                    type="file"
                    accept={slot.imageOnly ? IMAGE_TYPES.join(',') : ['application/pdf', ...IMAGE_TYPES].join(',')}
                    onChange={(e) => pickFile(slot.type, slot.imageOnly, e.target.files?.[0] ?? null)}
                    aria-describedby={problem ? `${inputId}-err` : undefined}
                    className="mt-2 block w-full text-[11px] text-ink-700 file:mr-2 file:rounded-lg file:border-0 file:bg-canvas-muted file:px-2.5 file:py-1.5 file:text-[11px] file:font-semibold"
                  />
                  {problem ? (
                    <p id={`${inputId}-err`} role="alert" className="mt-1 text-[11px] font-medium text-signalRed-600">
                      {problem}
                    </p>
                  ) : (
                    <p className="mt-1 truncate text-[11px] text-ink-500">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : slot.hint}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-2 rounded-2xl border border-line bg-canvas-card/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs" aria-live="polite">
            {formError ? (
              <span className="font-medium text-signalRed-600">{formError}</span>
            ) : submitted && visibleErrorCount > 0 ? (
              <span className="font-medium text-signalRed-600">
                {visibleErrorCount === 1 ? '1 field needs attention' : `${visibleErrorCount} fields need attention`}. Check the messages under them.
              </span>
            ) : (
              <span className="text-ink-500">
                Fields marked <span className="text-signalRed-600">*</span> are required.
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Link href="/partner/engineers" className="btn-ghost text-xs">
              Cancel
            </Link>
            <button type="submit" disabled={createEngineer.isPending} className="btn-royal text-xs disabled:opacity-60">
              {createEngineer.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <UserPlus className="h-3.5 w-3.5" /> Add engineer
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </AdminShell>
  );
}
