'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, Clock3, Layers, Loader2, MessageSquareText, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  autoCloseRulesSchema,
  complaintRulesSchema,
  createHolidaySchema,
  opsRulesSchema,
  scorecardRulesSchema,
  updateSlaPolicySchema,
  updateTemplateSchema,
  updateTierSchema,
  type OpsSettingsDto,
  type SlaPolicyDto,
  type TemplateDto,
  type TierDto,
} from '@anexticket/shared';
import type { ZodTypeAny } from 'zod';
import { AdminShell } from '@/components/admin-shell';
import { Skeleton } from '@/components/skeleton';
import { PriorityBadge } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import {
  useAddHoliday,
  useOpsSettingsQuery,
  useRemoveHoliday,
  useUpdateRules,
  useUpdateSlaPolicy,
  useUpdateTemplate,
  useUpdateTier,
} from '@/lib/ops-hooks';

type Section = 'SLA' | 'RULES' | 'HOLIDAYS' | 'TIERS' | 'TEMPLATES';
const SECTIONS: Array<{ value: Section; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'SLA', label: 'SLA', icon: Clock3 },
  { value: 'RULES', label: 'Rules', icon: SlidersHorizontal },
  { value: 'HOLIDAYS', label: 'Holidays', icon: CalendarDays },
  { value: 'TIERS', label: 'Tiers', icon: Layers },
  { value: 'TEMPLATES', label: 'Templates', icon: MessageSquareText },
];

const inputCls =
  'w-full rounded-lg border border-line bg-canvas-card px-2.5 py-1.5 text-sm text-ink-950 focus:border-navy-500 focus:outline-none disabled:bg-canvas-muted disabled:text-ink-500';

/** First zod issue as text, or null when valid. */
function check(schema: ZodTypeAny, value: unknown): string | null {
  const r = schema.safeParse(value);
  return r.success ? null : (r.error.issues[0]?.message ?? 'Invalid values');
}

export default function OperationsSettingsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('dashboard:admin_read'));
  const canEdit = canRead && hasPermission('settings:write');
  const settings = useOpsSettingsQuery(canRead);
  const [section, setSection] = useState<Section>('SLA');

  return (
    <AdminShell>
      <div className="space-y-5">
        <div>
          <Link href="/settings" className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-ink-950">
            <ArrowLeft className="h-3.5 w-3.5" /> Settings
          </Link>
          <h1 className="mt-1 flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
            <SlidersHorizontal className="h-6 w-6 text-navy-900" /> Operations settings
          </h1>
          <p className="mt-0.5 text-xs text-ink-500">
            SLA clocks, control-centre and complaint rules, scorecard weights, holidays, partner tiers and message templates.
            {canEdit ? ' Every change is written to the audit chain.' : ' Read only: only Super Admin can change these.'}
          </p>
        </div>

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view operations settings.
          </div>
        )}

        <div className="flex flex-wrap gap-2" role="tablist">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.value}
                type="button"
                role="tab"
                aria-selected={section === s.value}
                onClick={() => setSection(s.value)}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${
                  section === s.value ? 'bg-navy-900 text-white shadow-royal' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {s.label}
              </button>
            );
          })}
        </div>

        {settings.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">{settings.error.message}</div>
        )}
        {settings.isPending && canRead && <Skeleton className="h-72 w-full rounded-2xl" />}
        {settings.data && (
          <>
            {section === 'SLA' && <SlaSection s={settings.data} canEdit={canEdit} />}
            {section === 'RULES' && <RulesSection s={settings.data} canEdit={canEdit} />}
            {section === 'HOLIDAYS' && <HolidaySection s={settings.data} canEdit={canEdit} />}
            {section === 'TIERS' && <TierSection s={settings.data} canEdit={canEdit} />}
            {section === 'TEMPLATES' && <TemplateSection s={settings.data} canEdit={canEdit} />}
          </>
        )}
      </div>
    </AdminShell>
  );
}

function Feedback({ error, ok }: { error: string | null; ok: string | null }) {
  if (error) return <p className="text-[11px] font-semibold text-signalRed-700">{error}</p>;
  if (ok) return <p className="text-[11px] font-semibold text-tealBrand-700">{ok}</p>;
  return null;
}

function SaveButton({ pending, disabled, label = 'Save' }: { pending: boolean; disabled?: boolean; label?: string }) {
  return (
    <button type="submit" disabled={pending || disabled} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold">
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {label}
    </button>
  );
}

// -----------------------------------------------------------------------------
// SLA
// -----------------------------------------------------------------------------

const SLA_FIELDS: Array<{ key: keyof SlaPolicyDto & string; label: string }> = [
  { key: 'assignWithinMinutes', label: 'Assign' },
  { key: 'reachWithinMinutes', label: 'Reach' },
  { key: 'completeWithinMinutes', label: 'Complete' },
  { key: 'reminderAfterMinutes', label: 'Reminder' },
  { key: 'escalateAfterMinutes', label: 'Escalate' },
];

function SlaSection({ s, canEdit }: { s: OpsSettingsDto; canEdit: boolean }) {
  return (
    <section className="at-card rounded-2xl p-5">
      <h2 className="text-sm font-bold text-ink-950">SLA policy by priority (minutes)</h2>
      <p className="mt-0.5 text-[11px] text-ink-500">
        Times count from when the request is raised. New values apply to requests raised after saving; open requests keep their clocks.
      </p>
      <div className="mt-4 space-y-3">
        {s.slaPolicies.map((p) => (
          <SlaRow key={p.id} p={p} canEdit={canEdit} />
        ))}
      </div>
    </section>
  );
}

function SlaRow({ p, canEdit }: { p: SlaPolicyDto; canEdit: boolean }) {
  const update = useUpdateSlaPolicy();
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(SLA_FIELDS.map((f) => [f.key, String(p[f.key])])),
  );
  const [calendar, setCalendar] = useState(p.calendar);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Re-seed the form when a new version arrives. Keyed by id (not id+version) so the row
  // does not remount on save and the "Saved" message stays visible.
  useEffect(() => {
    setDraft(Object.fromEntries(SLA_FIELDS.map((f) => [f.key, String(p[f.key])])));
    setCalendar(p.calendar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.version]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOk(null);
    const input = {
      ...Object.fromEntries(SLA_FIELDS.map((f) => [f.key, Number(draft[f.key])])),
      calendar,
      expectedVersion: p.version,
    };
    const problem = check(updateSlaPolicySchema, input);
    if (problem) return setError(problem);
    setError(null);
    const done = await update
      .mutateAsync({ priority: p.priority, input: updateSlaPolicySchema.parse(input) })
      .catch((err: Error) => setError(err.message));
    if (done) setOk('Saved');
  };

  return (
    <form onSubmit={submit} className="rounded-xl bg-canvas-muted p-3" noValidate>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-24 pb-1.5"><PriorityBadge priority={p.priority} /></div>
        {SLA_FIELDS.map((f) => (
          <label key={f.key} className="w-24 text-[11px] font-bold text-ink-700">
            {f.label}
            <input
              type="number"
              min={5}
              inputMode="numeric"
              disabled={!canEdit}
              value={draft[f.key]}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              className={`mt-1 ${inputCls}`}
            />
          </label>
        ))}
        <label className="w-40 text-[11px] font-bold text-ink-700">
          Clock
          <select disabled={!canEdit} value={calendar} onChange={(e) => setCalendar(e.target.value as SlaPolicyDto['calendar'])} className={`mt-1 ${inputCls}`}>
            <option value="ALWAYS_24X7">24 × 7</option>
            <option value="BUSINESS_HOURS">Business hours</option>
          </select>
        </label>
        {canEdit && <SaveButton pending={update.isPending} />}
      </div>
      <div className="mt-1.5 flex items-center gap-3">
        <Feedback error={error} ok={ok} />
        <span className="ml-auto text-[10px] text-ink-400">v{p.version} · {new Date(p.updatedAt).toLocaleString('en-IN')}</span>
      </div>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Rules
// -----------------------------------------------------------------------------

interface RuleField {
  path: string[];
  label: string;
  hint?: string;
}

function RuleForm({
  title,
  settingKey,
  value,
  fields,
  schema,
  canEdit,
  note,
}: {
  title: string;
  settingKey: string;
  value: Record<string, unknown>;
  fields: RuleField[];
  schema: ZodTypeAny;
  canEdit: boolean;
  note?: string;
}) {
  const update = useUpdateRules();
  const read = (path: string[]) => path.reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], value);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  useEffect(() => {
    setDraft(Object.fromEntries(fields.map((f) => [f.path.join('.'), String(read(f.path) ?? '')])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOk(null);
    const next: Record<string, unknown> = structuredClone(value);
    for (const f of fields) {
      let o = next;
      for (const k of f.path.slice(0, -1)) o = (o[k] ??= {}) as Record<string, unknown>;
      o[f.path[f.path.length - 1]] = Number(draft[f.path.join('.')]);
    }
    const problem = check(schema, next);
    if (problem) return setError(problem);
    setError(null);
    const done = await update.mutateAsync({ key: settingKey, value: next }).catch((err: Error) => setError(err.message));
    if (done) setOk('Saved');
  };

  return (
    <form onSubmit={submit} className="at-card space-y-3 rounded-2xl p-5" noValidate>
      <h2 className="text-sm font-bold text-ink-950">{title}</h2>
      {note && <p className="text-[11px] text-ink-500">{note}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {fields.map((f) => (
          <label key={f.path.join('.')} className="text-[11px] font-bold text-ink-700">
            {f.label}
            <input
              type="number"
              inputMode="numeric"
              disabled={!canEdit}
              value={draft[f.path.join('.')] ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, [f.path.join('.')]: e.target.value }))}
              className={`mt-1 ${inputCls}`}
            />
            {f.hint && <span className="mt-0.5 block font-normal text-ink-400">{f.hint}</span>}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        {canEdit && <SaveButton pending={update.isPending} />}
        <Feedback error={error} ok={ok} />
      </div>
    </form>
  );
}

function RulesSection({ s, canEdit }: { s: OpsSettingsDto; canEdit: boolean }) {
  const sc = s.rules.scorecard;
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      <RuleForm
        title="Control centre"
        settingKey="ops_rules"
        value={s.rules.ops as unknown as Record<string, unknown>}
        schema={opsRulesSchema}
        canEdit={canEdit}
        fields={[
          { path: ['newWaitingMinutes'], label: 'New request waiting (min)' },
          { path: ['dueSoonMinutes'], label: 'SLA "due soon" (min)' },
          { path: ['holdLongHours'], label: 'Hold too long (h)' },
          { path: ['otpPendingHours'], label: 'OTP pending too long (h)' },
        ]}
      />
      <RuleForm
        title="Complaints"
        settingKey="complaint_rules"
        value={s.rules.complaints as unknown as Record<string, unknown>}
        schema={complaintRulesSchema}
        canEdit={canEdit}
        note="Applies to complaints raised after saving."
        fields={[
          { path: ['ackHours'], label: 'Acknowledge within (h)' },
          { path: ['resolveDays'], label: 'Resolve within (days)' },
          { path: ['afterCloseDays'], label: 'Allowed after close (days)' },
        ]}
      />
      <RuleForm
        title="Auto-close"
        settingKey="ticket_rules"
        value={{ closureWindowHours: s.rules.closureWindowHours }}
        schema={autoCloseRulesSchema}
        canEdit={canEdit}
        note="Completed requests nobody rated close themselves after this many hours (never while a complaint is open)."
        fields={[{ path: ['closureWindowHours'], label: 'Close after (h)', hint: '12 – 720' }]}
      />
      <RuleForm
        title="Partner scorecard"
        settingKey="scorecard_rules"
        value={sc as unknown as Record<string, unknown>}
        schema={scorecardRulesSchema}
        canEdit={canEdit}
        note="Weights must add up to 100. Applies from the next nightly run (or Recalculate now)."
        fields={[
          { path: ['weights', 'onTime'], label: 'On-time arrival %' },
          { path: ['weights', 'rating'], label: 'Customer rating %' },
          { path: ['weights', 'firstVisitFix'], label: 'First-visit fix %' },
          { path: ['weights', 'complaints'], label: 'Few complaints %' },
          { path: ['weights', 'moves'], label: 'Few returns / moves %' },
          { path: ['bands', 'top'], label: 'Top from' },
          { path: ['bands', 'good'], label: 'Good from' },
          { path: ['bands', 'watch'], label: 'Watch from' },
          { path: ['periodDays'], label: 'Period (days)' },
          { path: ['minCompleted'], label: 'Min completed to score' },
        ]}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Holidays
// -----------------------------------------------------------------------------

function HolidaySection({ s, canEdit }: { s: OpsSettingsDto; canEdit: boolean }) {
  const add = useAddHoliday();
  const remove = useRemoveHoliday();
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = { date, name, stateCode: stateCode.trim() ? stateCode : null };
    const problem = check(createHolidaySchema, input);
    if (problem) return setError(problem);
    setError(null);
    const done = await add.mutateAsync(createHolidaySchema.parse(input)).catch((err: Error) => setError(err.message));
    if (done) {
      setName('');
      setDate('');
      setStateCode('');
    }
  };

  return (
    <section className="at-card space-y-4 rounded-2xl p-5">
      <div>
        <h2 className="text-sm font-bold text-ink-950">Holidays</h2>
        <p className="mt-0.5 text-[11px] text-ink-500">Business-hours SLA clocks do not run on these days. Leave the state empty for a national holiday.</p>
      </div>
      {canEdit && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-xl bg-canvas-muted p-3" noValidate>
          <label className="text-[11px] font-bold text-ink-700">
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
          <label className="min-w-[200px] flex-1 text-[11px] font-bold text-ink-700">
            Name
            <input value={name} maxLength={150} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pongal" className={`mt-1 ${inputCls}`} />
          </label>
          <label className="w-28 text-[11px] font-bold text-ink-700">
            State code
            <input value={stateCode} maxLength={10} onChange={(e) => setStateCode(e.target.value)} placeholder="TN" className={`mt-1 ${inputCls}`} />
          </label>
          <SaveButton pending={add.isPending} label="Add holiday" />
          <div className="w-full"><Feedback error={error ?? (remove.isError ? remove.error.message : null)} ok={null} /></div>
        </form>
      )}
      {s.holidays.length === 0 ? (
        <p className="text-xs text-ink-500">No upcoming holidays.</p>
      ) : (
        <ul className="divide-y divide-line">
          {s.holidays.map((h) => (
            <li key={h.id} className="flex items-center gap-3 py-2 text-xs">
              <span className="w-24 font-mono text-ink-950">{h.date}</span>
              <span className="flex-1 font-semibold text-ink-950">{h.name}</span>
              <span className="text-ink-500">{h.stateCode ?? 'National'}</span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => remove.mutate(h.id)}
                  disabled={remove.isPending}
                  aria-label={`Remove ${h.name}`}
                  className="rounded-lg p-1.5 text-ink-500 hover:bg-signalRed-50 hover:text-signalRed-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// -----------------------------------------------------------------------------
// Tiers
// -----------------------------------------------------------------------------

const TIER_FIELDS: Array<{ key: 'defaultMaxOpenTickets' | 'defaultMaxRadiusKm' | 'priorityWeight' | 'minVerifiedEngineers'; label: string }> = [
  { key: 'defaultMaxOpenTickets', label: 'Max open requests' },
  { key: 'defaultMaxRadiusKm', label: 'Max radius (km)' },
  { key: 'priorityWeight', label: 'Allocation weight' },
  { key: 'minVerifiedEngineers', label: 'Min verified engineers' },
];

function TierSection({ s, canEdit }: { s: OpsSettingsDto; canEdit: boolean }) {
  return (
    <section className="at-card space-y-3 rounded-2xl p-5">
      <h2 className="text-sm font-bold text-ink-950">Partner tiers</h2>
      <p className="text-[11px] text-ink-500">Defaults used when a partner is approved or moved to a tier; existing partners keep their own limits.</p>
      {s.tiers.map((t) => (
        <TierRow key={t.code} t={t} canEdit={canEdit} />
      ))}
    </section>
  );
}

function TierRow({ t, canEdit }: { t: TierDto; canEdit: boolean }) {
  const update = useUpdateTier();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(TIER_FIELDS.map((f) => [f.key, String(t[f.key])])));
  const [description, setDescription] = useState(t.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOk(null);
    const input = { ...Object.fromEntries(TIER_FIELDS.map((f) => [f.key, Number(draft[f.key])])), description: description.trim() || null };
    const problem = check(updateTierSchema, input);
    if (problem) return setError(problem);
    setError(null);
    const done = await update.mutateAsync({ code: t.code, input: updateTierSchema.parse(input) }).catch((err: Error) => setError(err.message));
    if (done) setOk('Saved');
  };

  return (
    <form onSubmit={submit} className="rounded-xl bg-canvas-muted p-3" noValidate>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-28 pb-1.5 text-sm font-bold text-ink-950">Tier {t.code} <span className="block text-[11px] font-normal text-ink-500">{t.name}</span></div>
        {TIER_FIELDS.map((f) => (
          <label key={f.key} className="w-32 text-[11px] font-bold text-ink-700">
            {f.label}
            <input type="number" inputMode="numeric" disabled={!canEdit} value={draft[f.key]} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} className={`mt-1 ${inputCls}`} />
          </label>
        ))}
        <label className="min-w-[200px] flex-1 text-[11px] font-bold text-ink-700">
          Description
          <input disabled={!canEdit} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} className={`mt-1 ${inputCls}`} />
        </label>
        {canEdit && <SaveButton pending={update.isPending} />}
      </div>
      <div className="mt-1.5"><Feedback error={error} ok={ok} /></div>
    </form>
  );
}

// -----------------------------------------------------------------------------
// Templates
// -----------------------------------------------------------------------------

function TemplateSection({ s, canEdit }: { s: OpsSettingsDto; canEdit: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <section className="at-card rounded-2xl p-5">
      <h2 className="text-sm font-bold text-ink-950">Message templates</h2>
      <p className="mt-0.5 text-[11px] text-ink-500">
        Keep {'{{placeholders}}'} as they are. SMS text must match the DLT-registered template, or operators will block it.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {s.templates.map((t) => (
          <li key={t.id} className="py-2">
            <button type="button" onClick={() => setOpenId(openId === t.id ? null : t.id)} aria-expanded={openId === t.id} className="flex w-full flex-wrap items-center gap-2 text-left text-xs">
              <span className="font-mono font-bold text-ink-950">{t.code}</span>
              <span className="rounded-full bg-canvas-muted px-2 py-0.5 text-[10px] font-bold text-ink-700">{t.channel}</span>
              <span className="text-ink-500">{t.language} · v{t.version}</span>
              {!t.isActive && <span className="rounded-full bg-signalRed-50 px-2 py-0.5 text-[10px] font-bold text-signalRed-700">Off</span>}
            </button>
            {openId === t.id && <TemplateEditor t={t} canEdit={canEdit} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TemplateEditor({ t, canEdit }: { t: TemplateDto; canEdit: boolean }) {
  const update = useUpdateTemplate();
  const [subject, setSubject] = useState(t.subject ?? '');
  const [body, setBody] = useState(t.body);
  const [dlt, setDlt] = useState(t.dltTemplateId ?? '');
  const [isActive, setActive] = useState(t.isActive);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOk(null);
    const input = { subject: subject.trim() || null, body, dltTemplateId: dlt.trim() || null, isActive };
    const problem = check(updateTemplateSchema, input);
    if (problem) return setError(problem);
    setError(null);
    const done = await update.mutateAsync({ id: t.id, input: updateTemplateSchema.parse(input) }).catch((err: Error) => setError(err.message));
    if (done) setOk('Saved');
  };

  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded-xl bg-canvas-muted p-3" noValidate>
      {t.channel !== 'SMS' && (
        <label className="block text-[11px] font-bold text-ink-700">
          Subject
          <input disabled={!canEdit} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} className={`mt-1 ${inputCls}`} />
        </label>
      )}
      <label className="block text-[11px] font-bold text-ink-700">
        Text
        <textarea disabled={!canEdit} rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} className={`mt-1 resize-y font-mono ${inputCls}`} />
        <span className="mt-0.5 block font-normal text-ink-400">{body.length} characters</span>
      </label>
      <div className="flex flex-wrap items-end gap-3">
        {t.channel === 'SMS' && (
          <label className="w-56 text-[11px] font-bold text-ink-700">
            DLT template ID
            <input disabled={!canEdit} value={dlt} maxLength={100} onChange={(e) => setDlt(e.target.value)} className={`mt-1 ${inputCls}`} />
          </label>
        )}
        <label className="inline-flex items-center gap-2 pb-1.5 text-xs font-bold text-ink-700">
          <input type="checkbox" disabled={!canEdit} checked={isActive} onChange={(e) => setActive(e.target.checked)} /> Active
        </label>
        {canEdit && <SaveButton pending={update.isPending} />}
        <Feedback error={error} ok={ok} />
      </div>
    </form>
  );
}
