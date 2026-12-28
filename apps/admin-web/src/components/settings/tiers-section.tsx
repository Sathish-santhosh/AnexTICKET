'use client';

import React, { useState } from 'react';
import { AlertTriangle, Info, Layers, Loader2, Pencil, Plus, Power, Radar, Trash2, Users, X } from 'lucide-react';
import {
  addServiceRangeSchema,
  createTierSchema,
  updateTierSchema,
  type ServiceRangeDto,
  type TierDto,
} from '@anexticket/shared';
import { ModalPortal } from '@/components/modal-portal';
import { useAddServiceRange, useAddTier, useRemoveServiceRange, useRemoveTier, useUpdateTier } from '@/lib/ops-hooks';

const inputCls =
  'w-full rounded-lg border border-line bg-canvas-card px-3 py-2 text-sm text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500/15 disabled:bg-canvas-muted disabled:text-ink-500';

/** The four numbers every tier carries, in plain words. */
const TIER_FIELDS = [
  { key: 'defaultMaxOpenTickets', label: 'Max open requests', hint: 'How many unfinished requests a partner on this tier can hold at once.', unit: 'requests', placeholder: '15' },
  { key: 'defaultMaxRadiusKm', label: 'Default service range', hint: 'How far from their base a new partner on this tier travels.', unit: 'km', placeholder: '25' },
  { key: 'priorityWeight', label: 'Allocation priority', hint: '0–100. Higher means offered requests first when partners are equally close.', unit: '/ 100', placeholder: '50' },
  { key: 'minVerifiedEngineers', label: 'Verified engineers needed', hint: 'Minimum verified engineers before the partner gets requests.', unit: 'engineers', placeholder: '1' },
] as const;

type TierFieldKey = (typeof TIER_FIELDS)[number]['key'];

function errText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

function ErrorNote({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 rounded-lg bg-signalRed-50 px-3 py-2 text-[11px] font-semibold text-signalRed-700" role="alert">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> {text}
    </p>
  );
}

const TIER_TONES = ['bg-navy-900 text-white', 'bg-tealBrand-600 text-white', 'bg-brandRed text-white', 'bg-brandOrange text-white'];

export function TiersSection({ tiers, ranges, canEdit }: { tiers: TierDto[]; ranges: ServiceRangeDto[]; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<TierDto | null>(null);
  const activeCount = tiers.filter((t) => t.isActive).length;

  return (
    <section className="space-y-4">
      <div className="at-card rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink-950">
              <Layers className="h-5 w-5 text-navy-900" /> Partner tiers
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500">
              Tiers set the starting limits for a partner: how many open requests they can hold, how far they travel and how early they are
              offered work. A partner keeps their own limits after approval; changing a tier only affects partners approved or moved later.
            </p>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setAdding((v) => !v)} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
              {adding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {adding ? 'Close' : 'Add tier'}
            </button>
          )}
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-navy-500/15 bg-navy-50 p-3 text-[11px] leading-relaxed text-ink-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-900" />
          <span>
            New partners start on <strong>Tier C</strong>, so it always stays on. A tier any partner or issued certificate uses can&apos;t be deleted:
            move those partners first, or switch the tier off so nobody new is placed on it.
          </span>
        </div>
      </div>

      {adding && canEdit && <AddTierForm onDone={() => setAdding(false)} />}

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {tiers.map((t, i) => (
          <TierCard key={t.code} t={t} tone={TIER_TONES[i % TIER_TONES.length]} canEdit={canEdit} lastActive={t.isActive && activeCount === 1} onDelete={() => setDeleting(t)} />
        ))}
      </div>

      <RangesCard ranges={ranges} canEdit={canEdit} />

      {deleting && <DeleteTierDialog t={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}

function TierCard({ t, tone, canEdit, lastActive, onDelete }: { t: TierDto; tone: string; canEdit: boolean; lastActive: boolean; onDelete: () => void }) {
  const update = useUpdateTier();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setError(null);
    try {
      await update.mutateAsync({ code: t.code, input: { ...pickNumbers(t), description: t.description, isActive: !t.isActive } });
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <article className={`at-card flex flex-col rounded-2xl p-5 transition-shadow hover:shadow-royal ${t.isActive ? '' : 'opacity-80'}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-base font-black ${t.isActive ? tone : 'bg-canvas-muted text-ink-500'}`}>{t.code}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-bold text-ink-950">{t.name}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${t.isActive ? 'chip-teal' : 'bg-canvas-muted text-ink-500'}`}>{t.isActive ? 'Active' : 'Switched off'}</span>
            {t.code === 'C' && <span className="chip-navy rounded-full px-2 py-0.5 text-[10px] font-bold">Starting tier</span>}
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-500">
            <Users className="h-3 w-3" /> {t.usage.partners} partner{t.usage.partners === 1 ? '' : 's'}
            {t.usage.certificates > 0 && <> · {t.usage.certificates} certificate{t.usage.certificates === 1 ? '' : 's'}</>}
          </p>
        </div>
      </div>
      {t.description && <p className="mt-2 line-clamp-2 text-xs text-ink-700">{t.description}</p>}

      {editing && canEdit ? (
        <EditTierForm t={t} onDone={() => setEditing(false)} />
      ) : (
        <dl className="mt-4 grid grid-cols-2 gap-2">
          {TIER_FIELDS.map((f) => (
            <div key={f.key} className="rounded-xl border border-line px-3 py-2" title={f.hint}>
              <dt className="text-[10px] font-bold uppercase tracking-wide text-ink-500">{f.label}</dt>
              <dd className="mt-0.5 text-base font-black tabular-nums text-ink-950">
                {t[f.key]} <span className="text-[10px] font-semibold text-ink-500">{f.unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {error && <div className="mt-3"><ErrorNote text={error} /></div>}

      <div className="min-h-4 flex-1" />
      {canEdit && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={() => setEditing((v) => !v)} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold">
            <Pencil className="h-3.5 w-3.5" /> {editing ? 'Close edit' : 'Edit'}
          </button>
          <button
            type="button"
            onClick={() => void toggle()}
            disabled={update.isPending || lastActive || t.code === 'C'}
            title={t.code === 'C' ? 'New partners start on Tier C, so it stays on' : lastActive ? 'At least one tier must stay active' : undefined}
            className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-50"
          >
            {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />} {t.isActive ? 'Switch off' : 'Switch on'}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 rounded-xl border border-signalRed-500/30 px-3 py-1.5 text-xs font-bold text-signalRed-700 hover:bg-signalRed-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}
    </article>
  );
}

function pickNumbers(t: TierDto) {
  return {
    name: t.name,
    defaultMaxOpenTickets: t.defaultMaxOpenTickets,
    defaultMaxRadiusKm: t.defaultMaxRadiusKm,
    priorityWeight: t.priorityWeight,
    minVerifiedEngineers: t.minVerifiedEngineers,
  };
}

function TierFields({
  values,
  onChange,
}: {
  values: Record<TierFieldKey, string>;
  onChange: (key: TierFieldKey, v: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {TIER_FIELDS.map((f) => (
        <label key={f.key} className="block text-[11px] font-bold text-ink-700">
          {f.label}
          <span className="relative mt-1 block">
            <input
              type="number"
              inputMode="numeric"
              value={values[f.key]}
              onChange={(e) => onChange(f.key, e.target.value)}
              placeholder={f.placeholder}
              className={`${inputCls} pr-20`}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-ink-500">{f.unit}</span>
          </span>
          <span className="mt-1 block text-[10.5px] font-medium text-ink-500">{f.hint}</span>
        </label>
      ))}
    </div>
  );
}

function EditTierForm({ t, onDone }: { t: TierDto; onDone: () => void }) {
  const update = useUpdateTier();
  const [name, setName] = useState(t.name);
  const [description, setDescription] = useState(t.description ?? '');
  const [values, setValues] = useState<Record<TierFieldKey, string>>(
    () => Object.fromEntries(TIER_FIELDS.map((f) => [f.key, String(t[f.key])])) as Record<TierFieldKey, string>,
  );
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = updateTierSchema.safeParse({
      name,
      description: description.trim() || null,
      ...Object.fromEntries(TIER_FIELDS.map((f) => [f.key, values[f.key] === '' ? NaN : Number(values[f.key])])),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the fields');
    setError(null);
    try {
      await update.mutateAsync({ code: t.code, input: parsed.data });
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-4 space-y-3 rounded-xl bg-canvas-muted p-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[11px] font-bold text-ink-700">
          Tier name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Standard" maxLength={80} className={`mt-1 ${inputCls}`} />
        </label>
        <label className="block text-[11px] font-bold text-ink-700">
          Description
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who belongs on this tier" maxLength={300} className={`mt-1 ${inputCls}`} />
        </label>
      </div>
      <TierFields values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
      {error && <ErrorNote text={error} />}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost rounded-xl px-3 py-1.5 text-xs font-bold">Cancel</button>
        <button type="submit" disabled={update.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold">
          {update.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save tier
        </button>
      </div>
    </form>
  );
}

function AddTierForm({ onDone }: { onDone: () => void }) {
  const add = useAddTier();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [values, setValues] = useState<Record<TierFieldKey, string>>({
    defaultMaxOpenTickets: '10',
    defaultMaxRadiusKm: '25',
    priorityWeight: '40',
    minVerifiedEngineers: '1',
  });
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createTierSchema.safeParse({
      code,
      name,
      description: description.trim() || null,
      ...Object.fromEntries(TIER_FIELDS.map((f) => [f.key, values[f.key] === '' ? NaN : Number(values[f.key])])),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the fields');
    setError(null);
    try {
      await add.mutateAsync(parsed.data);
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <form onSubmit={submit} noValidate className="at-card animate-fade-up space-y-4 rounded-2xl border-2 border-dashed border-navy-500/25 p-5">
      <div>
        <h3 className="text-sm font-bold text-ink-950">Add a partner tier</h3>
        <p className="mt-0.5 text-[11px] text-ink-500">Set the starting limits for partners you place on this tier. You can change them later.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-[11px] font-bold text-ink-700">
          Code
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
            placeholder="e.g. D or PLATINUM"
            maxLength={20}
            className={`mt-1 font-mono uppercase ${inputCls}`}
          />
          <span className="mt-1 block text-[10.5px] font-medium text-ink-500">Permanent; can&apos;t be changed later.</span>
        </label>
        <label className="block text-[11px] font-bold text-ink-700">
          Tier name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Platinum" maxLength={80} className={`mt-1 ${inputCls}`} />
        </label>
        <label className="block text-[11px] font-bold text-ink-700">
          Description (optional)
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who belongs on this tier" maxLength={300} className={`mt-1 ${inputCls}`} />
        </label>
      </div>
      <TierFields values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
      {error && <ErrorNote text={error} />}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost rounded-xl px-4 py-2 text-xs font-bold">Cancel</button>
        <button type="submit" disabled={add.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
          {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add tier
        </button>
      </div>
    </form>
  );
}

function RangesCard({ ranges, canEdit }: { ranges: ServiceRangeDto[]; canEdit: boolean }) {
  const add = useAddServiceRange();
  const remove = useRemoveServiceRange();
  const [km, setKm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingKm, setPendingKm] = useState<number | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = addServiceRangeSchema.safeParse({ km: km === '' ? NaN : Number(km) });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Enter a range in km');
    setError(null);
    try {
      await add.mutateAsync(parsed.data);
      setKm('');
    } catch (err) {
      setError(errText(err));
    }
  };

  const drop = async (r: ServiceRangeDto) => {
    setError(null);
    if (r.partners > 0) {
      setError(`${r.km} km can't be removed: ${r.partners} partner${r.partners === 1 ? ' covers' : 's cover'} that range. Change their range first.`);
      return;
    }
    setPendingKm(r.km);
    try {
      await remove.mutateAsync(r.km);
    } catch (err) {
      setError(errText(err));
    } finally {
      setPendingKm(null);
    }
  };

  return (
    <div className="at-card rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-ink-950">
        <Radar className="h-5 w-5 text-navy-900" /> Service range options
      </h2>
      <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500">
        The distances (km) a partner can choose to cover from their base, on sign-up and in their profile. They also set the distance rings
        admins see when assigning a request.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {ranges.map((r) => (
          <span key={r.km} className="inline-flex items-center gap-2 rounded-xl border border-line bg-canvas-muted py-1.5 pl-3 pr-1.5">
            <span className="text-sm font-black tabular-nums text-ink-950">{r.km} km</span>
            <span className="text-[10px] font-semibold text-ink-500">
              {r.partners} partner{r.partners === 1 ? '' : 's'}
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => void drop(r)}
                disabled={pendingKm === r.km}
                aria-label={`Remove ${r.km} km`}
                className="grid h-6 w-6 place-items-center rounded-lg text-ink-500 hover:bg-signalRed-50 hover:text-signalRed-700"
              >
                {pendingKm === r.km ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
              </button>
            )}
          </span>
        ))}
      </div>
      {canEdit && (
        <form onSubmit={submit} noValidate className="mt-3 flex flex-wrap items-start gap-2">
          <span className="relative w-40">
            <input
              type="number"
              inputMode="numeric"
              value={km}
              onChange={(e) => setKm(e.target.value)}
              placeholder="e.g. 75"
              aria-label="New range in km"
              className={`${inputCls} pr-10`}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-ink-500">km</span>
          </span>
          <button type="submit" disabled={add.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
            {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add range
          </button>
        </form>
      )}
      {error && <div className="mt-3"><ErrorNote text={error} /></div>}
    </div>
  );
}

function DeleteTierDialog({ t, onClose }: { t: TierDto; onClose: () => void }) {
  const remove = useRemoveTier();
  const update = useUpdateTier();
  const [error, setError] = useState<string | null>(null);
  const isStart = t.code === 'C';
  const blocked = !t.deletable;

  const doDelete = async () => {
    setError(null);
    try {
      await remove.mutateAsync(t.code);
      onClose();
    } catch (err) {
      setError(errText(err));
    }
  };

  const switchOff = async () => {
    setError(null);
    try {
      await update.mutateAsync({ code: t.code, input: { ...pickNumbers(t), description: t.description, isActive: false } });
      onClose();
    } catch (err) {
      setError(errText(err));
    }
  };

  const usage = [
    t.usage.partners > 0 ? `${t.usage.partners} partner${t.usage.partners === 1 ? '' : 's'}` : null,
    t.usage.certificates > 0 ? `${t.usage.certificates} issued certificate${t.usage.certificates === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' and ');

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[95] grid place-items-center bg-navy-900/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="del-tier-title" onClick={onClose}>
        <div className="at-card w-full max-w-md animate-fade-up rounded-2xl p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start gap-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${blocked ? 'chip-org' : 'chip-red'}`}>
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h3 id="del-tier-title" className="text-base font-bold text-ink-950">
                {isStart ? 'Tier C stays' : blocked ? `Tier ${t.code} is in use` : `Delete Tier ${t.code}?`}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-700">
                {isStart ? (
                  <>New partners start on Tier C, so it can&apos;t be deleted or switched off.</>
                ) : blocked ? (
                  <>
                    It can&apos;t be deleted because <strong>{usage}</strong> use it. Move those partners to another tier first
                    {t.isActive ? ', or switch this tier off so nobody new is placed on it.' : '.'}
                  </>
                ) : (
                  <>No partner uses this tier. It will be removed for good.</>
                )}
              </p>
            </div>
          </div>
          {error && <div className="mt-3"><ErrorNote text={error} /></div>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-ghost rounded-xl px-4 py-2 text-xs font-bold">{blocked ? 'Close' : 'Cancel'}</button>
            {blocked && !isStart && t.isActive && (
              <button type="button" onClick={() => void switchOff()} disabled={update.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
                {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />} Switch off instead
              </button>
            )}
            {!blocked && (
              <button type="button" onClick={() => void doDelete()} disabled={remove.isPending} className="inline-flex items-center gap-1.5 rounded-xl bg-signalRed-600 px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60">
                {remove.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Delete tier
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
