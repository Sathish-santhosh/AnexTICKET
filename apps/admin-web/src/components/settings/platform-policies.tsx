'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Code2, Info, Loader2, RotateCcw, Save, Scale, Timer } from 'lucide-react';
import { businessHoursSchema, dispatchWeightsSchema, ticketRulesSchema } from '@anexticket/shared';
import type { SettingItem } from '@/lib/api-hooks';
import { useUpdateSettingMutation } from '@/lib/api-hooks';

/** Keys shown as their own friendly cards here. */
const FRIENDLY_KEYS = new Set(['business_hours', 'ticket_rules', 'dispatch_weights']);
/** Keys edited on another settings screen, or replaced by one, so they are not listed here. */
const HIDDEN_KEYS = new Set(['ops_rules', 'complaint_rules', 'scorecard_rules', 'service_ranges', 'tier_limits']);

const inputCls =
  'w-full rounded-lg border border-line bg-canvas-card px-3 py-2 text-sm text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500/15 disabled:bg-canvas-muted disabled:text-ink-500';

const DAYS = [
  { n: 1, short: 'Mon' },
  { n: 2, short: 'Tue' },
  { n: 3, short: 'Wed' },
  { n: 4, short: 'Thu' },
  { n: 5, short: 'Fri' },
  { n: 6, short: 'Sat' },
  { n: 0, short: 'Sun' },
];

function hourLabel(h: number): string {
  if (h === 0 || h === 24) return '12:00 AM';
  if (h === 12) return '12:00 PM';
  return h < 12 ? `${h}:00 AM` : `${h - 12}:00 PM`;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : 'Could not save. Try again.';
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function PlatformPolicies({ settings, canEdit }: { settings: SettingItem[]; canEdit: boolean }) {
  const byKey = useMemo(() => new Map(settings.map((s) => [s.key, s])), [settings]);
  const others = settings.filter((s) => !FRIENDLY_KEYS.has(s.key) && !HIDDEN_KEYS.has(s.key));

  return (
    <div className="space-y-4">
      {!canEdit && (
        <p className="rounded-xl border border-line bg-canvas-muted p-3 text-xs font-medium text-ink-700">
          You can view these policies. Only a Super Admin can change them.
        </p>
      )}
      {byKey.get('business_hours') && <BusinessHoursCard item={byKey.get('business_hours')!} canEdit={canEdit} />}
      {byKey.get('ticket_rules') && <RequestRulesCard item={byKey.get('ticket_rules')!} canEdit={canEdit} />}
      {byKey.get('dispatch_weights') && <DispatchWeightsCard item={byKey.get('dispatch_weights')!} canEdit={canEdit} />}
      {others.map((s) => (
        <AdvancedJsonCard key={s.key} item={s} canEdit={canEdit} />
      ))}
    </div>
  );
}

function PolicyCard({
  icon: Icon,
  title,
  summary,
  version,
  children,
  footer,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  summary: React.ReactNode;
  version: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <section className="at-card rounded-2xl p-5 sm:p-6">
      <div className="flex items-start gap-3 border-b border-line pb-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-navy-900">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-ink-950">{title}</h3>
            <span className="chip-navy rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold" title="Saved version; every save adds one and is written to the audit chain">
              v{version}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">{summary}</p>
        </div>
      </div>
      <div className="pt-4">{children}</div>
      {footer && <div className="mt-4 border-t border-line pt-3">{footer}</div>}
    </section>
  );
}

function SaveBar({
  dirty,
  pending,
  error,
  ok,
  onReset,
  canEdit,
}: {
  dirty: boolean;
  pending: boolean;
  error: string | null;
  ok: boolean;
  onReset: () => void;
  canEdit: boolean;
}) {
  if (!canEdit) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {error && <p className="mr-auto text-[11px] font-semibold text-signalRed-700" role="alert">{error}</p>}
      {!error && ok && !dirty && <p className="mr-auto text-[11px] font-semibold text-tealBrand-700">Saved and recorded in the audit chain.</p>}
      {!error && dirty && <p className="mr-auto text-[11px] font-semibold text-brandOrange">Unsaved changes</p>}
      <button type="button" onClick={onReset} disabled={!dirty || pending} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-50">
        <RotateCcw className="h-3.5 w-3.5" /> Undo
      </button>
      <button type="submit" disabled={!dirty || pending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-bold">
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save
      </button>
    </div>
  );
}

/** Saves one setting and tracks whether the form differs from what is stored. */
function usePolicyForm<T extends Record<string, unknown>>(item: SettingItem, toDraft: (v: Record<string, unknown>) => T) {
  const save = useUpdateSettingMutation();
  const initial = useMemo(() => toDraft(item.value), [item.value, toDraft]);
  const [draft, setDraft] = useState<T>(initial);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => setDraft(initial), [initial]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const submit = async (value: Record<string, unknown>) => {
    setError(null);
    setOk(false);
    try {
      await save.mutateAsync({ key: item.key, value });
      setOk(true);
    } catch (err) {
      setError(errText(err));
    }
  };
  return { draft, setDraft, dirty, error, setError, ok, pending: save.isPending, submit, reset: () => { setDraft(initial); setError(null); } };
}

// -----------------------------------------------------------------------------
// Business hours
// -----------------------------------------------------------------------------

const toHoursDraft = (v: Record<string, unknown>) => ({
  startHour: num(v.startHour, 8),
  endHour: num(v.endHour, 20),
  workingDays: Array.isArray(v.workingDays) ? (v.workingDays as number[]).filter((d) => Number.isInteger(d)) : [1, 2, 3, 4, 5, 6],
});

function BusinessHoursCard({ item, canEdit }: { item: SettingItem; canEdit: boolean }) {
  const f = usePolicyForm(item, toHoursDraft);
  const d = f.draft;
  const days = DAYS.filter((x) => d.workingDays.includes(x.n)).map((x) => x.short);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = businessHoursSchema.safeParse({ timezone: 'Asia/Kolkata', ...d });
    if (!parsed.success) return f.setError(parsed.error.issues[0]?.message ?? 'Check the hours');
    void f.submit({ ...item.value, ...parsed.data });
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <PolicyCard
        icon={CalendarClock}
        title="Business hours (IST)"
        version={item.version}
        summary={
          <>
            Target-time clocks set to <strong>Business hours</strong> only count time inside these hours, and pause on holidays. Timers set to
            24×7 ignore this. Choose which on the Target times screen.
          </>
        }
        footer={canEdit && <SaveBar canEdit={canEdit} dirty={f.dirty} pending={f.pending} error={f.error} ok={f.ok} onReset={f.reset} />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-[11px] font-bold text-ink-700">
            Opens at
            <select disabled={!canEdit} value={d.startHour} onChange={(e) => f.setDraft({ ...d, startHour: Number(e.target.value) })} className={`mt-1 ${inputCls}`}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{hourLabel(h)}</option>
              ))}
            </select>
          </label>
          <label className="block text-[11px] font-bold text-ink-700">
            Closes at
            <select disabled={!canEdit} value={d.endHour} onChange={(e) => f.setDraft({ ...d, endHour: Number(e.target.value) })} className={`mt-1 ${inputCls}`}>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>{h === 24 ? 'Midnight' : hourLabel(h)}</option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="mt-4">
          <legend className="text-[11px] font-bold text-ink-700">Working days</legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {DAYS.map((x) => {
              const on = d.workingDays.includes(x.n);
              return (
                <button
                  key={x.n}
                  type="button"
                  disabled={!canEdit}
                  aria-pressed={on}
                  onClick={() => f.setDraft({ ...d, workingDays: on ? d.workingDays.filter((n) => n !== x.n) : [...d.workingDays, x.n].sort() })}
                  className={`min-w-[52px] rounded-xl px-3 py-2 text-xs font-bold transition ${on ? 'bg-navy-900 text-white' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50'}`}
                >
                  {x.short}
                </button>
              );
            })}
          </div>
        </fieldset>
        <p className="mt-4 flex items-center gap-1.5 rounded-xl bg-canvas-muted px-3 py-2 text-xs text-ink-700">
          <Info className="h-3.5 w-3.5 shrink-0 text-navy-900" />
          {days.length ? `${days.join(', ')} · ${hourLabel(d.startHour)} – ${d.endHour === 24 ? 'midnight' : hourLabel(d.endHour)} IST` : 'No working days picked'}
        </p>
      </PolicyCard>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Request rules
// -----------------------------------------------------------------------------

type RuleField = {
  key: string;
  label: string;
  hint: string;
  unit: string;
  fallback: number;
  /** False when the platform stores the value but nothing acts on it yet. */
  enforced: boolean;
};

const REQUEST_RULES: RuleField[] = [
  { key: 'closureWindowHours', label: 'Auto-close after completion', hint: 'A completed request closes by itself after this long if the customer does nothing.', unit: 'hours', fallback: 72, enforced: true },
  { key: 'autoCompleteAfterHours', label: 'Auto-complete wait', hint: 'How long to wait for the completion OTP before marking work complete.', unit: 'hours', fallback: 72, enforced: false },
  { key: 'reachedRadiusMeters', label: 'Arrival check distance', hint: 'How close the engineer must be to the site to mark "reached".', unit: 'metres', fallback: 300, enforced: false },
  { key: 'completionOtpExpiryMinutes', label: 'Completion OTP valid for', hint: 'Minutes before the customer’s completion code expires.', unit: 'minutes', fallback: 30, enforced: false },
  { key: 'completionOtpMaxAttempts', label: 'Completion OTP attempts', hint: 'Wrong tries allowed before the code is locked.', unit: 'tries', fallback: 5, enforced: false },
  { key: 'reopenWindowDays', label: 'Reopen window', hint: 'Days after closing that a customer can reopen a request.', unit: 'days', fallback: 7, enforced: false },
  { key: 'reopenPartnerResponseHours', label: 'Partner response on reopen', hint: 'Hours a partner has to respond to a reopened request.', unit: 'hours', fallback: 4, enforced: false },
];

const toRulesDraft = (v: Record<string, unknown>) => ({
  ...Object.fromEntries(REQUEST_RULES.map((r) => [r.key, String(num(v[r.key], r.fallback))])),
  hidePartnerIdentityFromCustomer: v.hidePartnerIdentityFromCustomer !== false,
  customerWhiteLabelBrand: typeof v.customerWhiteLabelBrand === 'string' ? v.customerWhiteLabelBrand : 'AnexSECURE',
}) as Record<string, string | boolean>;

function RequestRulesCard({ item, canEdit }: { item: SettingItem; canEdit: boolean }) {
  const f = usePolicyForm(item, toRulesDraft);
  const d = f.draft;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value: Record<string, unknown> = {
      ...item.value,
      ...Object.fromEntries(REQUEST_RULES.map((r) => [r.key, d[r.key] === '' ? NaN : Number(d[r.key])])),
      hidePartnerIdentityFromCustomer: d.hidePartnerIdentityFromCustomer,
      customerWhiteLabelBrand: String(d.customerWhiteLabelBrand).trim(),
    };
    const parsed = ticketRulesSchema.safeParse(value);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = REQUEST_RULES.find((r) => r.key === issue?.path[0]);
      return f.setError(field ? `${field.label}: ${issue?.message}` : (issue?.message ?? 'Check the values'));
    }
    void f.submit(parsed.data as Record<string, unknown>);
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <PolicyCard
        icon={Timer}
        title="Request rules"
        version={item.version}
        summary="Timers and limits that apply to every service request. Changes apply to requests from now on."
        footer={canEdit && <SaveBar canEdit={canEdit} dirty={f.dirty} pending={f.pending} error={f.error} ok={f.ok} onReset={f.reset} />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {REQUEST_RULES.map((r) => (
            <label key={r.key} className="block text-[11px] font-bold text-ink-700">
              <span className="flex flex-wrap items-center gap-1.5">
                {r.label}
                {!r.enforced && (
                  <span className="rounded bg-canvas-muted px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide text-ink-500" title="Stored now; the platform does not act on it yet">
                    Not enforced yet
                  </span>
                )}
              </span>
              <span className="relative mt-1 block">
                <input
                  type="number"
                  inputMode="numeric"
                  disabled={!canEdit}
                  value={String(d[r.key])}
                  onChange={(e) => f.setDraft({ ...d, [r.key]: e.target.value })}
                  placeholder={String(r.fallback)}
                  className={`${inputCls} pr-20`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-ink-500">{r.unit}</span>
              </span>
              <span className="mt-1 block text-[10.5px] font-medium text-ink-500">{r.hint}</span>
            </label>
          ))}
          <label className="block text-[11px] font-bold text-ink-700">
            <span className="flex items-center gap-1.5">
              Brand name customers see
              <span className="rounded bg-canvas-muted px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide text-ink-500">Not enforced yet</span>
            </span>
            <input
              disabled={!canEdit}
              value={String(d.customerWhiteLabelBrand)}
              onChange={(e) => f.setDraft({ ...d, customerWhiteLabelBrand: e.target.value })}
              placeholder="AnexSECURE"
              maxLength={60}
              className={`mt-1 ${inputCls}`}
            />
            <span className="mt-1 block text-[10.5px] font-medium text-ink-500">Shown to customers instead of the partner&apos;s company name.</span>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-[11px] font-bold text-ink-700">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={Boolean(d.hidePartnerIdentityFromCustomer)}
              onChange={(e) => f.setDraft({ ...d, hidePartnerIdentityFromCustomer: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[var(--navy)]"
            />
            <span>
              Hide partner identity from customers
              <span className="mt-0.5 block text-[10.5px] font-medium text-ink-500">Customers deal with the brand above, not the partner company.</span>
            </span>
          </label>
        </div>
        {typeof item.value.allocationMode === 'string' && (
          <p className="mt-4 flex items-center gap-1.5 rounded-xl bg-canvas-muted px-3 py-2 text-xs text-ink-700">
            <Info className="h-3.5 w-3.5 shrink-0 text-navy-900" /> Allocation mode: <strong>{item.value.allocationMode === 'ADMIN_FIRST_ALLOCATION' ? 'Admin assigns every request' : String(item.value.allocationMode)}</strong>
          </p>
        )}
      </PolicyCard>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Ranking weights
// -----------------------------------------------------------------------------

const WEIGHTS = [
  { key: 'distance', label: 'Distance to site', hint: 'Closer partners rank higher.' },
  { key: 'rating', label: 'Customer rating', hint: 'Better-rated partners rank higher.' },
  { key: 'acceptance', label: 'Acceptance rate', hint: 'Partners who accept work quickly rank higher.' },
  { key: 'capacity', label: 'Free capacity', hint: 'Partners with fewer open requests rank higher.' },
  { key: 'tier', label: 'Tier', hint: 'Higher tiers rank higher.' },
] as const;

const toWeightsDraft = (v: Record<string, unknown>) =>
  Object.fromEntries(WEIGHTS.map((w) => [w.key, Math.round(num(v[w.key], 0.2) * 100)])) as Record<string, number>;

function DispatchWeightsCard({ item, canEdit }: { item: SettingItem; canEdit: boolean }) {
  const f = usePolicyForm(item, toWeightsDraft);
  const d = f.draft;
  const total = WEIGHTS.reduce((n, w) => n + (d[w.key] ?? 0), 0);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Object.fromEntries(WEIGHTS.map((w) => [w.key, (d[w.key] ?? 0) / 100]));
    const parsed = dispatchWeightsSchema.safeParse(value);
    if (!parsed.success) return f.setError(parsed.error.issues[0]?.message ?? 'Check the weights');
    void f.submit(parsed.data);
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <PolicyCard
        icon={Scale}
        title="Partner ranking weights"
        version={item.version}
        summary={
          <>
            How much each factor counts when partners are ranked for a request. Together they must make 100%.{' '}
            <span className="font-semibold text-ink-700">Stored for automatic ranking; today an admin picks the partner from the allocation list.</span>
          </>
        }
        footer={canEdit && <SaveBar canEdit={canEdit} dirty={f.dirty} pending={f.pending} error={f.error} ok={f.ok} onReset={f.reset} />}
      >
        <div className="space-y-3.5">
          {WEIGHTS.map((w) => (
            <label key={w.key} className="grid items-center gap-x-4 gap-y-1 text-[11px] font-bold text-ink-700 sm:grid-cols-[200px_minmax(0,1fr)_56px]">
              <span>
                {w.label}
                <span className="block text-[10.5px] font-medium text-ink-500">{w.hint}</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={!canEdit}
                value={d[w.key] ?? 0}
                onChange={(e) => f.setDraft({ ...d, [w.key]: Number(e.target.value) })}
                className="w-full accent-[var(--navy)]"
                aria-label={`${w.label} weight`}
              />
              <span className="text-right text-sm font-black tabular-nums text-ink-950">{d[w.key] ?? 0}%</span>
            </label>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas-muted">
            <div className={`h-full rounded-full transition-all ${total === 100 ? 'bg-tealBrand-600' : 'bg-brandOrange'}`} style={{ width: `${Math.min(total, 100)}%` }} />
          </div>
          <span className={`text-xs font-black tabular-nums ${total === 100 ? 'text-tealBrand-700' : 'text-brandOrange'}`}>Total {total}%</span>
        </div>
      </PolicyCard>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Anything else: raw JSON, tucked away
// -----------------------------------------------------------------------------

function AdvancedJsonCard({ item, canEdit }: { item: SettingItem; canEdit: boolean }) {
  const save = useUpdateSettingMutation();
  const initial = useMemo(() => JSON.stringify(item.value, null, 2), [item.value]);
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => setText(initial), [initial]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOk(false);
    let value: Record<string, unknown>;
    try {
      value = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return setError('That is not valid JSON. Check brackets, quotes and commas.');
    }
    try {
      await save.mutateAsync({ key: item.key, value });
      setOk(true);
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <details className="at-card group rounded-2xl p-5">
        <summary className="flex cursor-pointer list-none items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-canvas-muted text-ink-700">
            <Code2 className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-ink-950">{item.description || item.key}</span>
            <span className="block font-mono text-[11px] text-ink-500">{item.key} · v{item.version} · advanced</span>
          </span>
        </summary>
        <textarea placeholder='{ "key": "value" }'
          rows={8}
          data-lenis-prevent
          disabled={!canEdit}
          aria-label={`${item.key} value`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="input-light mt-4 w-full font-mono text-xs"
        />
        <div className="mt-3">
          <SaveBar canEdit={canEdit} dirty={text !== initial} pending={save.isPending} error={error} ok={ok} onReset={() => setText(initial)} />
        </div>
      </details>
    </form>
  );
}
