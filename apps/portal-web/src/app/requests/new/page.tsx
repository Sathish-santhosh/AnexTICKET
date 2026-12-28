'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Building2, Check, Info, MapPin, Plus, ShieldAlert, Zap } from 'lucide-react';
import {
  computeTicketPriority,
  createTicketSchema,
  formatRupees,
  PREFERRED_DATE_MAX_DAYS_AHEAD,
  PREFERRED_SLOT_LABELS,
  PREFERRED_SLOTS,
  RATE_CARD_UNIT_LABELS,
  type CatalogProductLine,
  type PreferredSlot,
  type ProductLine,
} from '@anexticket/shared';
import { PhotoPicker } from '@/components/photo-picker';
import { PortalShell } from '@/components/portal-shell';
import { EmptyState, ErrorNote, Field, PriorityChip, ProductIcon, productLineMeta, Spinner } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import {
  newIdempotencyKey,
  uploadTicketPhoto,
  useCreateTicket,
  useCustomerCatalog,
  useCustomerDevices,
  useCustomerSites,
} from '@/lib/customer-api';

const STEPS = ['Site', 'Problem', 'Urgency', 'Visit time', 'Review'] as const;

function isoDay(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString('en-CA'); // YYYY-MM-DD in the browser's time zone
}

interface Draft {
  siteId: string;
  deviceId: string;
  productLine: ProductLine | '';
  issueTypeCode: string;
  description: string;
  systemDown: boolean | null;
  securityRisk: boolean | null;
  affectedDevices: string;
  preferredDate: string;
  preferredSlot: PreferredSlot;
  acceptRateCard: boolean;
}

export default function NewRequestPage() {
  return (
    <PortalShell>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-3xl" />}>
        <NewRequestWizard />
      </Suspense>
    </PortalShell>
  );
}

function NewRequestWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const sites = useCustomerSites();
  const catalog = useCustomerCatalog();
  const createTicket = useCreateTicket();
  const idempotencyKey = useRef(newIdempotencyKey());
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    siteId: params.get('siteId') ?? '',
    deviceId: '',
    productLine: '',
    issueTypeCode: '',
    description: '',
    systemDown: null,
    securityRisk: null,
    affectedDevices: '1',
    preferredDate: isoDay(1),
    preferredSlot: 'ANYTIME',
    acceptRateCard: false,
  });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const devices = useCustomerDevices(draft.siteId || undefined, Boolean(draft.siteId));

  // Pre-select the default (or only) site
  useEffect(() => {
    if (draft.siteId || !sites.data?.length) return;
    const pick = sites.data.find((s) => s.isDefault) ?? sites.data[0];
    set('siteId', pick.id);
  }, [sites.data, draft.siteId]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const line: CatalogProductLine | undefined = catalog.data?.productLines.find((p) => p.code === draft.productLine);
  const issue = line?.issueTypes.find((i) => i.code === draft.issueTypeCode);
  const site = sites.data?.find((s) => s.id === draft.siteId);
  const device = devices.data?.find((d) => d.id === draft.deviceId);
  const affected = Math.max(1, Math.min(500, Number(draft.affectedDevices) || 1));
  const priority = issue
    ? computeTicketPriority(issue.defaultPriority, {
        systemDown: draft.systemDown === true,
        securityRisk: draft.securityRisk === true,
        affectedDevices: affected,
      })
    : null;
  const rateCard = useMemo(() => (line?.rateCard ?? []).filter((r) => r.isActive), [line]);

  const validateStep = (s: number): Record<string, string> => {
    const e: Record<string, string> = {};
    if (s === 0 && !draft.siteId) e.siteId = 'Choose the site that needs service';
    if (s === 1) {
      if (!draft.productLine) e.productLine = 'Choose what needs service';
      if (!draft.issueTypeCode) e.issueTypeCode = 'Choose the closest problem';
      if (draft.description.trim().length < 10) e.description = 'Describe the problem in at least 10 characters';
    }
    if (s === 2) {
      if (draft.systemDown === null) e.systemDown = 'Please answer';
      if (draft.securityRisk === null) e.securityRisk = 'Please answer';
      const n = Number(draft.affectedDevices);
      if (!Number.isInteger(n) || n < 1 || n > 500) e.affectedDevices = 'Enter a number from 1 to 500';
    }
    if (s === 3) {
      if (!draft.preferredDate || draft.preferredDate < isoDay(0) || draft.preferredDate > isoDay(PREFERRED_DATE_MAX_DAYS_AHEAD)) {
        e.preferredDate = `Pick a date within the next ${PREFERRED_DATE_MAX_DAYS_AHEAD} days`;
      }
    }
    if (s === 4 && !draft.acceptRateCard) e.acceptRateCard = 'Please accept the rate card to continue';
    return e;
  };

  const goNext = () => {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length === 0) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submit = async () => {
    const e = validateStep(4);
    setErrors(e);
    if (Object.keys(e).length) return;
    const parsed = createTicketSchema.safeParse({
      siteId: draft.siteId,
      deviceId: draft.deviceId || undefined,
      productLine: draft.productLine,
      issueTypeCode: draft.issueTypeCode,
      description: draft.description,
      priorityAnswers: { systemDown: draft.systemDown === true, securityRisk: draft.securityRisk === true, affectedDevices: affected },
      preferredDate: draft.preferredDate,
      preferredSlot: draft.preferredSlot,
      acceptRateCard: draft.acceptRateCard,
    });
    if (!parsed.success) {
      setErrors({ form: parsed.error.issues[0]?.message ?? 'Please check the form' });
      return;
    }
    setSubmitting(true);
    const ticket = await createTicket.mutateAsync({ input: parsed.data, idempotencyKey: idempotencyKey.current }).catch(() => null);
    if (!ticket) {
      setSubmitting(false);
      return;
    }
    let failedPhotos = 0;
    for (const file of photos) {
      try {
        await uploadTicketPhoto(ticket.id, file);
      } catch {
        failedPhotos += 1;
      }
    }
    router.replace(`/requests/${ticket.id}?created=1${failedPhotos ? `&photoErrors=${failedPhotos}` : ''}`);
  };

  if (sites.isPending || catalog.isPending) {
    return <Skeleton className="h-96 w-full rounded-3xl" />;
  }
  if (sites.isError || catalog.isError) {
    return <ErrorNote message={(sites.error ?? catalog.error)?.message ?? 'Could not load the form'} />;
  }
  if (sites.data.length === 0) {
    return (
      <div className="glass-panel">
        <EmptyState
          icon={MapPin}
          title="Add a site first"
          body="Tell us where the equipment is installed, then raise your request."
          action={
            <Link href="/sites?new=1&next=/requests/new" className="btn-royal">
              <Plus className="h-4 w-4" /> Add a site
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link href="/requests" className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> My requests
        </Link>
        <h1 ref={headingRef} tabIndex={-1} className="mt-2 text-2xl font-bold tracking-tight text-ink-950 outline-none">
          Raise a service request
        </h1>
      </div>

      {/* Stepper */}
      <ol className="grid grid-cols-5 gap-1.5" aria-label="Progress">
        {STEPS.map((label, i) => {
          const done = i < step;
          const current = i === step;
          return (
            <li key={label}>
              <button
                type="button"
                disabled={i > step}
                onClick={() => setStep(i)}
                aria-current={current ? 'step' : undefined}
                className="group w-full text-left disabled:cursor-default"
              >
                <span
                  className={`block h-1.5 rounded-full ${done ? 'bg-tealBrand' : current ? 'bg-navy-900' : 'bg-line'}`}
                  aria-hidden="true"
                />
                <span
                  className={`mt-1.5 hidden text-[11px] font-semibold sm:block ${
                    current ? 'text-ink-950' : done ? 'text-tealBrand-700' : 'text-ink-400'
                  }`}
                >
                  {done && <Check className="mr-0.5 inline h-3 w-3" aria-hidden="true" />}
                  {label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs font-semibold text-ink-500 sm:hidden">
        Step {step + 1} of {STEPS.length}: <span className="text-ink-950">{STEPS[step]}</span>
      </p>

      <section className="glass-panel p-5 sm:p-6">
        {step === 0 && (
          <div className="space-y-5">
            <StepTitle title="Which site needs service?" />
            <fieldset>
              <legend className="sr-only">Site</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {sites.data.map((s) => (
                  <ChoiceCard
                    key={s.id}
                    name="site"
                    checked={draft.siteId === s.id}
                    onSelect={() => setDraft((d) => ({ ...d, siteId: s.id, deviceId: '' }))}
                  >
                    <Building2 className="h-5 w-5 shrink-0 text-navy-700" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-ink-950">{s.label}</span>
                      <span className="block truncate text-[11px] text-ink-500">
                        {s.addressLine}, {s.city} {s.pincode}
                      </span>
                    </span>
                  </ChoiceCard>
                ))}
              </div>
              {errors.siteId && <p className="mt-2 text-[11px] font-semibold text-signalRed-700">{errors.siteId}</p>}
            </fieldset>
            <Link href="/sites?new=1&next=/requests/new" className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
              <Plus className="h-3.5 w-3.5" /> Add another site
            </Link>

            <Field label="Which device? (optional)" hint="Pick it if you have added it to the site">
              {(p) => (
                <select {...p} className="input-light" value={draft.deviceId} onChange={(e) => set('deviceId', e.target.value)}>
                  <option value="">Not sure / not listed</option>
                  {devices.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {[d.deviceType.name, d.brand?.name, d.model].filter(Boolean).join(' · ')}
                      {d.quantity > 1 ? ` (×${d.quantity})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <StepTitle title="What needs attention?" />
            <fieldset>
              <legend className="mb-2 text-xs font-bold text-ink-900">Service</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {catalog.data.productLines.map((p) => (
                  <ChoiceCard
                    key={p.code}
                    name="productLine"
                    checked={draft.productLine === p.code}
                    onSelect={() => setDraft((d) => ({ ...d, productLine: p.code, issueTypeCode: '', acceptRateCard: false }))}
                  >
                    <ProductIcon line={p.code} size="sm" />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink-950">{p.name || productLineMeta(p.code).label}</span>
                      {p.description && <span className="block truncate text-[11px] text-ink-500">{p.description}</span>}
                    </span>
                  </ChoiceCard>
                ))}
              </div>
              {errors.productLine && <p className="mt-2 text-[11px] font-semibold text-signalRed-700">{errors.productLine}</p>}
            </fieldset>

            {line && (
              <fieldset>
                <legend className="mb-2 text-xs font-bold text-ink-900">Closest problem</legend>
                <div className="flex flex-wrap gap-2">
                  {line.issueTypes.map((i) => {
                    const checked = draft.issueTypeCode === i.code;
                    return (
                      <label
                        key={i.code}
                        className={`cursor-pointer rounded-full px-3.5 py-2 text-xs font-semibold ring-1 transition focus-within:ring-2 focus-within:ring-navy-500 ${
                          checked ? 'bg-navy-900 text-white ring-navy-900' : 'bg-canvas-card text-ink-700 ring-line hover:ring-navy-100'
                        }`}
                      >
                        <input
                          type="radio"
                          name="issueType"
                          className="sr-only"
                          checked={checked}
                          onChange={() => set('issueTypeCode', i.code)}
                        />
                        {i.name}
                      </label>
                    );
                  })}
                </div>
                {errors.issueTypeCode && <p className="mt-2 text-[11px] font-semibold text-signalRed-700">{errors.issueTypeCode}</p>}
              </fieldset>
            )}

            <Field
              label="Describe the problem"
              required
              error={errors.description}
              hint={`${draft.description.trim().length}/2000 · what happened, since when, any error shown`}
            >
              {(p) => (
                <textarea
                  {...p}
                  rows={4}
                  maxLength={2000}
                  className="input-light resize-y"
                  placeholder="e.g. Camera 3 at the main gate shows no video since last night; NVR shows 'No signal'."
                  value={draft.description}
                  onChange={(e) => set('description', e.target.value)}
                />
              )}
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <StepTitle title="How urgent is it?" subtitle="Your answers set the priority, so the most critical sites are attended first." />
            <YesNo
              icon={Zap}
              question="Is the whole system down?"
              help="No recording, no internet, or the plant/line is offline."
              value={draft.systemDown}
              onChange={(v) => set('systemDown', v)}
              error={errors.systemDown}
            />
            <YesNo
              icon={ShieldAlert}
              question="Is there a safety or security risk right now?"
              help="e.g. a blind spot at an entrance, a door that will not lock, or a fire panel showing a fault."
              value={draft.securityRisk}
              onChange={(v) => set('securityRisk', v)}
              error={errors.securityRisk}
            />
            <Field label="How many devices are affected?" error={errors.affectedDevices}>
              {(p) => (
                <input placeholder="e.g. 4"
                  {...p}
                  type="number"
                  min={1}
                  max={500}
                  inputMode="numeric"
                  className="input-light max-w-[160px]"
                  value={draft.affectedDevices}
                  onChange={(e) => set('affectedDevices', e.target.value)}
                />
              )}
            </Field>
            {priority && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-canvas-muted p-3.5 text-xs text-ink-700">
                <Info className="h-4 w-4 text-navy-700" aria-hidden="true" />
                This request will be raised as <PriorityChip priority={priority} />
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <StepTitle title="When should the engineer visit?" subtitle="We confirm the exact time with you after review." />
            <Field label="Preferred date" required error={errors.preferredDate}>
              {(p) => (
                <input
                  {...p}
                  type="date"
                  className="input-light max-w-[220px]"
                  min={isoDay(0)}
                  max={isoDay(PREFERRED_DATE_MAX_DAYS_AHEAD)}
                  value={draft.preferredDate}
                  onChange={(e) => set('preferredDate', e.target.value)}
                />
              )}
            </Field>
            <fieldset>
              <legend className="mb-2 text-xs font-bold text-ink-900">Preferred time</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {PREFERRED_SLOTS.map((slot) => (
                  <ChoiceCard key={slot} name="slot" checked={draft.preferredSlot === slot} onSelect={() => set('preferredSlot', slot)}>
                    <span className="text-sm font-semibold text-ink-950">{PREFERRED_SLOT_LABELS[slot]}</span>
                  </ChoiceCard>
                ))}
              </div>
            </fieldset>
          </div>
        )}

        {step === 4 && line && issue && site && priority && (
          <div className="space-y-5">
            <StepTitle title="Review and confirm" />
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <Summary label="Site" value={`${site.label} · ${site.city} ${site.pincode}`} onEdit={() => setStep(0)} />
              <Summary label="Device" value={device ? [device.deviceType.name, device.brand?.name, device.model].filter(Boolean).join(' · ') : 'Not specified'} onEdit={() => setStep(0)} />
              <Summary label="Service" value={`${line.name} — ${issue.name}`} onEdit={() => setStep(1)} />
              <Summary
                label="Preferred visit"
                value={`${new Date(`${draft.preferredDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · ${PREFERRED_SLOT_LABELS[draft.preferredSlot]}`}
                onEdit={() => setStep(3)}
              />
              <div className="sm:col-span-2">
                <Summary label="Problem" value={draft.description.trim()} onEdit={() => setStep(1)} />
              </div>
            </dl>
            <div className="flex items-center gap-2 text-xs text-ink-700">
              Priority: <PriorityChip priority={priority} />
            </div>

            <div>
              <h3 className="text-sm font-bold text-ink-950">Rate card · {line.name}</h3>
              {rateCard.length === 0 ? (
                <p className="mt-1 text-xs text-ink-500">Charges for this service are confirmed by the AnexSECURE team after review.</p>
              ) : (
                <div className="mt-2 overflow-hidden rounded-2xl border border-line">
                  <table className="w-full text-left text-xs">
                    <caption className="sr-only">Published AnexSECURE rates</caption>
                    <thead className="bg-canvas-muted text-[11px] uppercase tracking-wide text-ink-500">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-semibold">Service</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {rateCard.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-ink-950">{r.name}</div>
                            {r.description && <div className="text-[11px] text-ink-500">{r.description}</div>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            <span className="font-bold tabular-nums text-ink-950">{formatRupees(r.pricePaise)}</span>{' '}
                            <span className="text-ink-500">{RATE_CARD_UNIT_LABELS[r.unit]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <label className="mt-3 flex items-start gap-2.5 text-sm text-ink-900">
                <input
                  type="checkbox"
                  checked={draft.acceptRateCard}
                  onChange={(e) => set('acceptRateCard', e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-line accent-[var(--navy)]"
                  aria-invalid={Boolean(errors.acceptRateCard)}
                />
                <span>I have read and accept the rate card for this service.</span>
              </label>
              {errors.acceptRateCard && <p className="mt-1 text-[11px] font-semibold text-signalRed-700">{errors.acceptRateCard}</p>}
            </div>

            <div>
              <h3 className="text-sm font-bold text-ink-950">Photos (optional)</h3>
              <p className="mb-2 text-[11px] text-ink-500">A photo of the screen, error or damaged cable helps the engineer come prepared.</p>
              <PhotoPicker files={photos} onChange={setPhotos} disabled={submitting} />
            </div>

            {errors.form && <ErrorNote message={errors.form} />}
            {createTicket.isError && <ErrorNote message={createTicket.error.message} />}
          </div>
        )}

        {/* Navigation */}
        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-between">
          {step > 0 ? (
            <button type="button" onClick={() => setStep((s) => s - 1)} disabled={submitting} className="btn-outline">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
          ) : (
            <Link href="/requests" className="btn-outline">
              Cancel
            </Link>
          )}
          {step < STEPS.length - 1 ? (
            <button type="button" onClick={goNext} className="btn-royal">
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={submit} disabled={submitting} className="btn-royal">
              {submitting ? <Spinner /> : <Check className="h-4 w-4" />}
              {submitting ? (photos.length ? 'Raising & uploading photos…' : 'Raising request…') : 'Raise request'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Small pieces
   --------------------------------------------------------------------------- */

function StepTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h2 className="text-lg font-bold text-ink-950">{title}</h2>
      {subtitle && <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>}
    </div>
  );
}

function ChoiceCard({
  name,
  checked,
  onSelect,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`relative flex min-h-[60px] cursor-pointer items-center gap-3 rounded-2xl p-3.5 ring-1 transition focus-within:ring-2 focus-within:ring-navy-500 ${
        checked ? 'bg-navy-50 ring-2 ring-navy-700' : 'bg-canvas-card ring-line hover:ring-navy-100'
      }`}
    >
      <input type="radio" name={name} className="sr-only" checked={checked} onChange={onSelect} />
      {children}
      {checked && (
        <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900 text-white">
          <Check className="h-3 w-3" aria-hidden="true" />
        </span>
      )}
    </label>
  );
}

function YesNo({
  icon: Icon,
  question,
  help,
  value,
  onChange,
  error,
}: {
  icon: React.ComponentType<{ className?: string }>;
  question: string;
  help: string;
  value: boolean | null;
  onChange: (v: boolean) => void;
  error?: string;
}) {
  return (
    <fieldset className="rounded-2xl bg-canvas-muted p-4">
      <legend className="sr-only">{question}</legend>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-navy-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-ink-950" aria-hidden="true">
            {question}
          </p>
          <p className="text-[11px] text-ink-500">{help}</p>
          <div className="mt-3 flex gap-2">
            {[
              { v: true, label: 'Yes' },
              { v: false, label: 'No' },
            ].map((o) => (
              <label
                key={o.label}
                className={`flex min-h-[40px] min-w-[84px] cursor-pointer items-center justify-center rounded-xl px-4 text-sm font-semibold ring-1 transition focus-within:ring-2 focus-within:ring-navy-500 ${
                  value === o.v ? 'bg-navy-900 text-white ring-navy-900' : 'bg-canvas-card text-ink-700 ring-line hover:ring-navy-100'
                }`}
              >
                <input type="radio" className="sr-only" name={question} checked={value === o.v} onChange={() => onChange(o.v)} />
                {o.label}
              </label>
            ))}
          </div>
          {error && <p className="mt-1.5 text-[11px] font-semibold text-signalRed-700">{error}</p>}
        </div>
      </div>
    </fieldset>
  );
}

function Summary({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  return (
    <div className="surface-well p-3">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-500">{label}</dt>
        <button type="button" onClick={onEdit} className="text-[11px] font-bold text-navy-700 hover:underline">
          Edit
        </button>
      </div>
      <dd className="mt-1 whitespace-pre-line break-words text-sm font-semibold text-ink-950">{value}</dd>
    </div>
  );
}
