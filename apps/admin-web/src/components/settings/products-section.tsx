'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChevronDown,
  Cpu,
  HardHat,
  Info,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  PRIORITIES,
  createIssueTypeSchema,
  createProductLineSchema,
  productLineUsageTotal,
  updateProductLineSchema,
  type Priority,
  type ProductLineAdminDto,
  type ProductLineIssueTypeDto,
} from '@anexticket/shared';
import { ModalPortal } from '@/components/modal-portal';
import {
  useAddIssueType,
  useAddProductLine,
  useRemoveIssueType,
  useRemoveProductLine,
  useUpdateIssueType,
  useUpdateProductLine,
} from '@/lib/ops-hooks';

const inputCls =
  'w-full rounded-lg border border-line bg-canvas-card px-3 py-2 text-sm text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500/15 disabled:bg-canvas-muted disabled:text-ink-500';

const PRIORITY_LABEL: Record<Priority, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  NORMAL: 'Normal',
  LOW: 'Low',
};

function errText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Try again.';
}

/** Plain-language usage list, e.g. "3 partners and 12 service requests". */
function usageSentence(p: ProductLineAdminDto): string {
  const u = p.usage;
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => n > 0 && parts.push(`${n} ${n === 1 ? one : many}`);
  add(u.partners, 'partner', 'partners');
  add(u.engineers, 'engineer', 'engineers');
  add(u.requests, 'service request', 'service requests');
  add(u.customerDevices, 'customer device', 'customer devices');
  add(u.deviceTypes, 'device type', 'device types');
  add(u.rateCardItems, 'rate card item', 'rate card items');
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function ProductsSection({ lines, canEdit }: { lines: ProductLineAdminDto[]; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'OFF'>('ALL');
  const [deleting, setDeleting] = useState<ProductLineAdminDto | null>(null);

  const activeCount = lines.filter((l) => l.isActive).length;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lines.filter(
      (l) =>
        (status === 'ALL' || (status === 'ACTIVE' ? l.isActive : !l.isActive)) &&
        (!q || l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q) || l.shortName.toLowerCase().includes(q)),
    );
  }, [lines, query, status]);

  return (
    <section className="space-y-4">
      <div className="at-card rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink-950">
              <Boxes className="h-5 w-5 text-navy-900" /> Products
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500">
              The product lines AnexSECURE services. Partners pick these when they sign up, engineers are skilled in them and customers
              raise requests against them. Changes show up everywhere straight away.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              {adding ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {adding ? 'Close' : 'Add product'}
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <MiniStat label="Active products" value={activeCount} tone="teal" />
          <MiniStat label="Switched off" value={lines.length - activeCount} tone="muted" />
          <MiniStat label="Partners covered" value={lines.reduce((n, l) => n + l.usage.partners, 0)} tone="navy" hint="Sum across products; a partner on two lines counts twice" />
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-navy-500/15 bg-navy-50 p-3 text-[11px] leading-relaxed text-ink-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-900" />
          <span>
            <strong className="text-ink-950">Delete vs switch off.</strong> A product nobody uses can be deleted. Once any partner, engineer, device or
            request uses it, it can only be <em>switched off</em>: existing records keep it, but nobody can pick it for anything new.
          </span>
        </div>
      </div>

      {adding && canEdit && <AddProductForm onDone={() => setAdding(false)} />}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by product name or code"
            aria-label="Search products"
            className={`${inputCls} !pl-9`}
          />
        </label>
        <div className="flex rounded-xl border border-line bg-canvas-card p-0.5" role="tablist" aria-label="Filter by status">
          {(['ALL', 'ACTIVE', 'OFF'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={status === s}
              onClick={() => setStatus(s)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${status === s ? 'bg-navy-900 text-white' : 'text-ink-500 hover:text-ink-950'}`}
            >
              {s === 'ALL' ? `All (${lines.length})` : s === 'ACTIVE' ? `Active (${activeCount})` : `Off (${lines.length - activeCount})`}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="at-card rounded-2xl p-8 text-center text-sm text-ink-500">No products match this search.</div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {filtered.map((p) => (
            <ProductCard key={p.code} p={p} canEdit={canEdit} lastActive={p.isActive && activeCount === 1} onDelete={() => setDeleting(p)} />
          ))}
        </div>
      )}

      {deleting && <DeleteProductDialog p={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}

function MiniStat({ label, value, tone, hint }: { label: string; value: number; tone: 'teal' | 'navy' | 'muted'; hint?: string }) {
  const toneCls = tone === 'teal' ? 'text-tealBrand-700' : tone === 'navy' ? 'text-navy-900' : 'text-ink-500';
  return (
    <div className="rounded-xl border border-line bg-canvas-muted px-3.5 py-2.5" title={hint}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">{label}</p>
      <p className={`mt-0.5 text-xl font-black tabular-nums ${toneCls}`}>{value}</p>
    </div>
  );
}

function AddProductForm({ onDone }: { onDone: () => void }) {
  const add = useAddProductLine();
  const [form, setForm] = useState({ code: '', name: '', shortName: '', description: '' });
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createProductLineSchema.safeParse({
      code: form.code,
      name: form.name,
      shortName: form.shortName || undefined,
      description: form.description || undefined,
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
        <h3 className="text-sm font-bold text-ink-950">Add a product line</h3>
        <p className="mt-0.5 text-[11px] text-ink-500">
          It starts with one issue, &ldquo;General service / fault&rdquo;, so customers can raise requests right away. Add more issues after saving.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code" hint="Short, permanent ID in capitals. Can't be changed later.">
          <input
            value={form.code}
            onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') }))}
            placeholder="e.g. PA_SYSTEM"
            maxLength={20}
            className={`${inputCls} font-mono uppercase`}
            required
          />
        </Field>
        <Field label="Full name" hint="Shown on sign-up forms, requests and certificates.">
          <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Public Address System" maxLength={120} className={inputCls} required />
        </Field>
        <Field label="Short label (optional)" hint="Used on chips and filters. Defaults to the full name.">
          <input value={form.shortName} onChange={(e) => setForm((f) => ({ ...f, shortName: e.target.value }))} placeholder="e.g. PA System" maxLength={40} className={inputCls} />
        </Field>
        <Field label="Description (optional)" hint="One line customers see when they pick a product.">
          <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="e.g. Speakers, amplifiers and paging consoles" maxLength={400} className={inputCls} />
        </Field>
      </div>
      {error && <ErrorNote text={error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost rounded-xl px-4 py-2 text-xs font-bold">
          Cancel
        </button>
        <button type="submit" disabled={add.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
          {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add product
        </button>
      </div>
    </form>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-[11px] font-bold text-ink-700">
      {label}
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-1 block text-[10.5px] font-medium text-ink-500">{hint}</span>}
    </label>
  );
}

function ErrorNote({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-1.5 rounded-lg bg-signalRed-50 px-3 py-2 text-[11px] font-semibold text-signalRed-700" role="alert">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> {text}
    </p>
  );
}

function ProductCard({
  p,
  canEdit,
  lastActive,
  onDelete,
}: {
  p: ProductLineAdminDto;
  canEdit: boolean;
  lastActive: boolean;
  onDelete: () => void;
}) {
  const update = useUpdateProductLine();
  const [editing, setEditing] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inUse = productLineUsageTotal(p.usage);

  const toggle = async () => {
    setError(null);
    try {
      await update.mutateAsync({
        code: p.code,
        input: { name: p.name, shortName: p.shortName, description: p.description, sortOrder: p.sortOrder, isActive: !p.isActive },
      });
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <article className={`at-card flex flex-col rounded-2xl p-5 transition-shadow hover:shadow-royal ${p.isActive ? '' : 'opacity-80'}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[11px] font-black ${p.isActive ? 'bg-navy-900 text-white' : 'bg-canvas-muted text-ink-500'}`}>
          {p.code.slice(0, 4)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-bold text-ink-950" title={p.name}>
              {p.name}
            </h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.isActive ? 'chip-teal' : 'bg-canvas-muted text-ink-500'}`}>
              {p.isActive ? 'Active' : 'Switched off'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-ink-500">
            <span className="font-mono font-semibold text-ink-700">{p.code}</span> · Chip label &ldquo;{p.shortName}&rdquo;
          </p>
          {p.description && <p className="mt-1 line-clamp-2 text-xs text-ink-700">{p.description}</p>}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <UsageTile icon={Users} label="Partners" value={p.usage.partners} />
        <UsageTile icon={HardHat} label="Engineers" value={p.usage.engineers} />
        <UsageTile icon={Wrench} label="Requests" value={p.usage.requests} />
        <UsageTile icon={Cpu} label="Devices" value={p.usage.customerDevices} />
      </dl>

      <p className="mt-3 text-[11px] text-ink-500">
        {inUse > 0 ? (
          <>In use by {usageSentence(p)}.</>
        ) : (
          <span className="inline-flex items-center gap-1 text-tealBrand-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Not used anywhere yet, so it can be deleted.
          </span>
        )}
      </p>

      {editing && canEdit && <EditProductForm p={p} onDone={() => setEditing(false)} />}
      {error && <div className="mt-3"><ErrorNote text={error} /></div>}

      <div className="mt-auto pt-4">
        <button
          type="button"
          onClick={() => setShowIssues((v) => !v)}
          aria-expanded={showIssues}
          className="flex w-full items-center justify-between rounded-xl border border-line bg-canvas-muted px-3 py-2 text-xs font-bold text-ink-700 hover:bg-navy-50"
        >
          <span className="inline-flex items-center gap-1.5">
            <ListChecks className="h-4 w-4 text-navy-900" /> Issues customers can pick ({p.issueTypes.filter((i) => i.isActive).length} active)
          </span>
          <ChevronDown className={`h-4 w-4 transition-transform ${showIssues ? 'rotate-180' : ''}`} />
        </button>
        {showIssues && <IssueTypesPanel p={p} canEdit={canEdit} />}

        {canEdit && (
          <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={() => setEditing((v) => !v)} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold">
              <Pencil className="h-3.5 w-3.5" /> {editing ? 'Close edit' : 'Edit'}
            </button>
            <button
              type="button"
              onClick={toggle}
              disabled={update.isPending || lastActive}
              title={lastActive ? 'At least one product must stay active' : undefined}
              className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-50"
            >
              {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />}
              {p.isActive ? 'Switch off' : 'Switch on'}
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
      </div>
    </article>
  );
}

function UsageTile({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line px-2.5 py-2">
      <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-ink-500">
        <Icon className="h-3 w-3" /> {label}
      </dt>
      <dd className={`mt-0.5 text-lg font-black tabular-nums ${value > 0 ? 'text-ink-950' : 'text-ink-400'}`}>{value}</dd>
    </div>
  );
}

function EditProductForm({ p, onDone }: { p: ProductLineAdminDto; onDone: () => void }) {
  const update = useUpdateProductLine();
  const [form, setForm] = useState({
    name: p.name,
    shortName: p.shortName,
    description: p.description ?? '',
    sortOrder: String(p.sortOrder),
  });
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = updateProductLineSchema.safeParse({
      name: form.name,
      shortName: form.shortName.trim() || null,
      description: form.description.trim() || null,
      sortOrder: Number(form.sortOrder),
      isActive: p.isActive,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the fields');
    setError(null);
    try {
      await update.mutateAsync({ code: p.code, input: parsed.data });
      onDone();
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-4 space-y-3 rounded-xl bg-canvas-muted p-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name">
          <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Full product name" maxLength={120} className={inputCls} />
        </Field>
        <Field label="Short label">
          <input value={form.shortName} onChange={(e) => setForm((f) => ({ ...f, shortName: e.target.value }))} placeholder="Chip label" maxLength={40} className={inputCls} />
        </Field>
        <Field label="Description">
          <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="One line for customers" maxLength={400} className={inputCls} />
        </Field>
        <Field label="Display order" hint="Lower numbers appear first in every list.">
          <input type="number" inputMode="numeric" min={0} max={999} value={form.sortOrder} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} placeholder="1" className={inputCls} />
        </Field>
      </div>
      {error && <ErrorNote text={error} />}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="btn-ghost rounded-xl px-3 py-1.5 text-xs font-bold">Cancel</button>
        <button type="submit" disabled={update.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold">
          {update.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save changes
        </button>
      </div>
    </form>
  );
}

function IssueTypesPanel({ p, canEdit }: { p: ProductLineAdminDto; canEdit: boolean }) {
  const add = useAddIssueType();
  const [name, setName] = useState('');
  const [priority, setPriority] = useState<Priority>('NORMAL');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createIssueTypeSchema.safeParse({ name, defaultPriority: priority });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the issue name');
    setError(null);
    try {
      await add.mutateAsync({ line: p.code, input: parsed.data });
      setName('');
      setPriority('NORMAL');
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-line p-3">
      {p.issueTypes.length === 0 && <p className="text-[11px] text-ink-500">No issues yet. Customers can&apos;t raise requests for this product until you add one.</p>}
      <ul className="divide-y divide-line">
        {p.issueTypes.map((i) => (
          <IssueRow key={i.code} issue={i} canEdit={canEdit} />
        ))}
      </ul>
      {canEdit && (
        <form onSubmit={submit} noValidate className="flex flex-wrap items-start gap-2 border-t border-line pt-2.5">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New issue, e.g. Speaker not working"
            aria-label="New issue name"
            maxLength={150}
            className={`${inputCls} min-w-[180px] flex-1 !py-1.5`}
          />
          <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="Default priority" className={`${inputCls} !w-auto !py-1.5`}>
            {PRIORITIES.map((pr) => (
              <option key={pr} value={pr}>
                {PRIORITY_LABEL[pr]} priority
              </option>
            ))}
          </select>
          <button type="submit" disabled={add.isPending} className="btn-royal inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold">
            {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add issue
          </button>
          {error && <div className="w-full"><ErrorNote text={error} /></div>}
        </form>
      )}
    </div>
  );
}

function IssueRow({ issue, canEdit }: { issue: ProductLineIssueTypeDto; canEdit: boolean }) {
  const update = useUpdateIssueType();
  const remove = useRemoveIssueType();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const save = async (patch: Partial<{ name: string; defaultPriority: Priority; isActive: boolean }>) => {
    setError(null);
    try {
      await update.mutateAsync({
        code: issue.code,
        input: { name: issue.name, defaultPriority: issue.defaultPriority, isActive: issue.isActive, ...patch },
      });
    } catch (err) {
      setError(errText(err));
    }
  };

  const del = async () => {
    setError(null);
    try {
      await remove.mutateAsync(issue.code);
    } catch (err) {
      setError(errText(err));
      setConfirm(false);
    }
  };

  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`min-w-0 flex-1 text-xs font-semibold ${issue.isActive ? 'text-ink-950' : 'text-ink-400 line-through'}`}>{issue.name}</span>
        <span className="text-[10px] font-medium text-ink-500">{issue.requests} request{issue.requests === 1 ? '' : 's'}</span>
        {canEdit ? (
          <>
            <select
              value={issue.defaultPriority}
              onChange={(e) => void save({ defaultPriority: e.target.value as Priority })}
              aria-label={`Default priority for ${issue.name}`}
              className="rounded-md border border-line bg-canvas-card px-1.5 py-0.5 text-[11px] font-semibold text-ink-700"
            >
              {PRIORITIES.map((pr) => (
                <option key={pr} value={pr}>
                  {PRIORITY_LABEL[pr]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void save({ isActive: !issue.isActive })}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-navy-900 hover:bg-navy-50"
            >
              {issue.isActive ? 'Switch off' : 'Switch on'}
            </button>
            {confirm ? (
              <span className="inline-flex items-center gap-1">
                <button type="button" onClick={() => void del()} className="rounded-md bg-signalRed-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {remove.isPending ? 'Deleting…' : 'Confirm'}
                </button>
                <button type="button" onClick={() => setConfirm(false)} className="rounded-md px-1.5 py-0.5 text-[11px] font-bold text-ink-500">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => (issue.requests > 0 ? setError(`${issue.requests} request${issue.requests === 1 ? ' uses' : 's use'} this issue, so it can't be deleted. Switch it off instead.`) : setConfirm(true))}
                aria-label={`Delete ${issue.name}`}
                className="rounded-md p-1 text-signalRed-700 hover:bg-signalRed-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </>
        ) : (
          <span className="text-[10px] font-semibold text-ink-500">{PRIORITY_LABEL[issue.defaultPriority]}</span>
        )}
      </div>
      {error && <div className="mt-1.5"><ErrorNote text={error} /></div>}
    </li>
  );
}

/** Delete confirmation. A product in use gets an explanation and a "switch off" option instead. */
function DeleteProductDialog({ p, onClose }: { p: ProductLineAdminDto; onClose: () => void }) {
  const remove = useRemoveProductLine();
  const update = useUpdateProductLine();
  const [error, setError] = useState<string | null>(null);
  const blocked = !p.deletable;

  const doDelete = async () => {
    setError(null);
    try {
      await remove.mutateAsync(p.code);
      onClose();
    } catch (err) {
      setError(errText(err));
    }
  };

  const switchOff = async () => {
    setError(null);
    try {
      await update.mutateAsync({
        code: p.code,
        input: { name: p.name, shortName: p.shortName, description: p.description, sortOrder: p.sortOrder, isActive: false },
      });
      onClose();
    } catch (err) {
      setError(errText(err));
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[95] grid place-items-center bg-navy-900/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="del-product-title" onClick={onClose}>
        <div className="at-card w-full max-w-md animate-fade-up rounded-2xl p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start gap-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${blocked ? 'chip-org' : 'chip-red'}`}>
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h3 id="del-product-title" className="text-base font-bold text-ink-950">
                {blocked ? `${p.name} is in use` : `Delete ${p.name}?`}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-700">
                {blocked ? (
                  <>
                    It can&apos;t be deleted because it is used by <strong>{usageSentence(p)}</strong>. Partners who offer it and records that mention it
                    would lose that information.
                  </>
                ) : (
                  <>Nothing uses this product, so it will be removed along with its {p.issueTypes.length} issue type{p.issueTypes.length === 1 ? '' : 's'}. This can&apos;t be undone.</>
                )}
              </p>
              {blocked && p.isActive && (
                <p className="mt-2 rounded-lg bg-canvas-muted p-2.5 text-[11px] text-ink-700">
                  <strong>Switch it off instead:</strong> existing partners, engineers and requests keep it, but nobody can pick it for anything new.
                </p>
              )}
              {blocked && !p.isActive && <p className="mt-2 text-[11px] text-ink-500">It is already switched off, so nobody can pick it for anything new.</p>}
            </div>
          </div>
          {error && <div className="mt-3"><ErrorNote text={error} /></div>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-ghost rounded-xl px-4 py-2 text-xs font-bold">
              {blocked ? 'Close' : 'Cancel'}
            </button>
            {blocked && p.isActive && (
              <button type="button" onClick={() => void switchOff()} disabled={update.isPending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
                {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />} Switch off instead
              </button>
            )}
            {!blocked && (
              <button
                type="button"
                onClick={() => void doDelete()}
                disabled={remove.isPending}
                className="inline-flex items-center gap-1.5 rounded-xl bg-signalRed-600 px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
              >
                {remove.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Delete product
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
