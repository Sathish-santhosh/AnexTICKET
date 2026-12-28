'use client';

/**
 * Shared building blocks for admin list pages: one header pattern (title left, primary
 * button + "Actions" menu right), KPI tiles that double as filters, segmented tabs,
 * compact filter selects, a right-side detail drawer and a label/value grid.
 * Keeps every list page looking and behaving the same.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Eye, MoreHorizontal, X, type LucideIcon } from 'lucide-react';
import { ActorGroup, USER_GROUP_LABELS } from '@anexticket/shared';
import { ModalPortal } from '@/components/modal-portal';

/* ───────────────────────── Actions menu ───────────────────────── */

export interface MenuAction {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  href?: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
}

export function ActionsMenu({
  items,
  label = 'Actions',
  compact = false,
  align = 'right',
}: {
  items: MenuAction[];
  label?: string;
  /** Icon-only trigger (for table rows) */
  compact?: boolean;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const visible = items.filter((i) => !i.hidden);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (visible.length === 0) return null;

  return (
    <div ref={ref} className="relative inline-block text-left">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={compact ? label : undefined}
        onClick={() => setOpen((v) => !v)}
        className={
          compact
            ? 'flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950'
            : 'btn-ghost rounded-full py-2 text-xs'
        }
      >
        {compact ? (
          <MoreHorizontal className="h-4 w-4" />
        ) : (
          <>
            {label}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          className={`absolute z-40 mt-2 w-64 origin-top animate-fade-up overflow-hidden rounded-xl border border-line bg-canvas-card p-1.5 shadow-panel ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {visible.map((item) => {
            const Icon = item.icon;
            const body = (
              <>
                {Icon && (
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      item.danger ? 'bg-signalRed-50 text-signalRed-700' : 'bg-navy-50 text-navy-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                )}
                <span className="min-w-0">
                  <span
                    className={`block text-xs font-bold ${item.danger ? 'text-signalRed-700' : 'text-ink-950'}`}
                  >
                    {item.label}
                  </span>
                  {item.hint && (
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-500">{item.hint}</span>
                  )}
                </span>
              </>
            );
            const cls = `flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-navy-50 disabled:pointer-events-none disabled:opacity-45`;
            return item.href ? (
              <Link
                key={item.label}
                href={item.href}
                role="menuitem"
                className={cls}
                onClick={() => setOpen(false)}
              >
                {body}
              </Link>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={cls}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {body}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Page header ───────────────────────── */

export function PageHeader({
  icon: Icon,
  title,
  subtitle,
  badge,
  primary,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  /** One main button shown next to the Actions menu */
  primary?: React.ReactNode;
  actions?: MenuAction[];
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-white shadow-royal">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold text-ink-950 sm:text-2xl">
            {title}
            {badge}
          </h1>
          {subtitle && <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-ink-500">{subtitle}</p>}
        </div>
      </div>
      {(primary || (actions && actions.some((a) => !a.hidden))) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {primary}
          {actions && <ActionsMenu items={actions} />}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── KPI tiles ───────────────────────── */

export type Tone = 'navy' | 'teal' | 'red' | 'orange' | 'green' | 'ink';

const TONE_TEXT: Record<Tone, string> = {
  navy: 'text-navy-900',
  teal: 'text-tealBrand-700',
  red: 'text-signalRed-700',
  orange: 'text-coral-600',
  green: 'text-signalGreen-700',
  ink: 'text-ink-950',
};
const TONE_BG: Record<Tone, string> = {
  navy: 'bg-navy-50 text-navy-900',
  teal: 'bg-tealBrand-50 text-tealBrand-700',
  red: 'bg-signalRed-50 text-signalRed-700',
  orange: 'bg-coral-50 text-coral-600',
  green: 'bg-signalGreen-50 text-signalGreen-700',
  ink: 'bg-canvas-well text-ink-700',
};
const TONE_BAR: Record<Tone, string> = {
  navy: 'bg-navy-900',
  teal: 'bg-tealBrand-600',
  red: 'bg-signalRed-600',
  orange: 'bg-coral-500',
  green: 'bg-signalGreen-600',
  ink: 'bg-ink-400',
};

export interface StatTile {
  key: string;
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: LucideIcon;
  tone?: Tone;
}

/** KPI row. When `onSelect` is given each tile acts as a filter (the active one is outlined). */
export function StatTiles({
  items,
  active,
  onSelect,
  loading = false,
}: {
  items: StatTile[];
  active?: string;
  onSelect?: (key: string) => void;
  loading?: boolean;
}) {
  const cols =
    items.length >= 6
      ? 'sm:grid-cols-3 xl:grid-cols-6'
      : items.length === 5
        ? 'sm:grid-cols-3 xl:grid-cols-5'
        : items.length === 4
          ? 'sm:grid-cols-4'
          : 'sm:grid-cols-3';
  return (
    <div className={`grid grid-cols-2 gap-3 ${cols}`}>
      {items.map((t, i) => {
        const tone = t.tone ?? 'navy';
        const Icon = t.icon;
        const isActive = active === t.key;
        const inner = (
          <>
            <span className={`absolute inset-x-0 top-0 h-0.5 ${TONE_BAR[tone]} ${isActive ? 'opacity-100' : 'opacity-0'} transition-opacity`} />
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{t.label}</span>
              {Icon && (
                <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${TONE_BG[tone]}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
            <div className={`mt-1.5 text-2xl font-bold tabular-nums ${TONE_TEXT[tone]}`}>
              {loading ? <span className="skeleton inline-block h-7 w-12 rounded-md" /> : t.value}
            </div>
            {t.hint && <div className="mt-0.5 truncate text-[11px] text-ink-500">{t.hint}</div>}
          </>
        );
        const base = `bento-enter stagger-${Math.min(6, i + 1)} relative overflow-hidden rounded-2xl border bg-canvas-card p-3.5 text-left shadow-soft transition`;
        return onSelect ? (
          <button
            key={t.key}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelect(t.key)}
            className={`${base} ${
              isActive ? 'border-navy-900/40 ring-2 ring-navy-900/15' : 'border-line hover:-translate-y-0.5 hover:border-navy-900/25'
            }`}
          >
            {inner}
          </button>
        ) : (
          <div key={t.key} className={`${base} border-line`}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

/* ───────────────────────── Tabs & filters ───────────────────────── */

export interface Option {
  value: string;
  label: string;
  count?: number;
}

export function TabPills({
  value,
  onChange,
  options,
  label = 'Filter',
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="custom-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-line bg-canvas-well p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              on ? 'bg-navy-900 text-white shadow-royal' : 'text-ink-500 hover:bg-canvas-card hover:text-ink-950'
            }`}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={`rounded-full px-1.5 text-[10px] tabular-nums ${on ? 'bg-white/20 text-white' : 'bg-canvas-card text-ink-500'}`}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel = 'All',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  allLabel?: string;
}) {
  const active = value !== '';
  return (
    <label
      className={`inline-flex h-8 items-center gap-1.5 rounded-full border pl-3 pr-1 text-[11px] font-semibold transition ${
        active ? 'border-navy-900/40 bg-navy-50 text-navy-900' : 'border-line bg-canvas-card text-ink-500'
      }`}
    >
      <span className="whitespace-nowrap">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="max-w-[10rem] cursor-pointer rounded-full bg-transparent py-1 pr-1 text-[11px] font-bold text-ink-950 focus:outline-none"
      >
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
            {o.count !== undefined ? ` (${o.count})` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Standard "View" button used in every list's action column. */
export function ViewButton({ onClick, href, label = 'View' }: { onClick?: () => void; href?: string; label?: string }) {
  const cls =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-canvas-card px-3 text-[11px] font-bold text-navy-900 transition hover:border-navy-900/30 hover:bg-navy-50';
  return href ? (
    <Link href={href} className={cls}>
      <Eye className="h-3.5 w-3.5" /> {label}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      <Eye className="h-3.5 w-3.5" /> {label}
    </button>
  );
}

/* ───────────────────────── Detail drawer ───────────────────────── */

export function DetailDrawer({
  open,
  onClose,
  title,
  subtitle,
  header,
  footer,
  children,
  width = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Extra content under the title (badges, avatar row…) */
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[95] flex justify-end">
        <button
          type="button"
          aria-label="Close panel"
          onClick={onClose}
          className="absolute inset-0 bg-scrim/50 backdrop-blur-[2px]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          className={`drawer-in relative flex h-full w-full ${width} flex-col border-l border-line bg-canvas shadow-panel`}
        >
          <div className="border-b border-line bg-canvas-card px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-ink-950">{title}</h2>
                {subtitle && <div className="mt-0.5 text-xs text-ink-500">{subtitle}</div>}
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {header && <div className="mt-3">{header}</div>}
          </div>
          <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="border-t border-line bg-canvas-card px-5 py-3">{footer}</div>}
        </aside>
      </div>
    </ModalPortal>
  );
}

/* ───────────────────────── Detail blocks ───────────────────────── */

export function DetailSection({
  title,
  icon: Icon,
  children,
  aside,
}: {
  title: string;
  icon?: LucideIcon;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-canvas-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-500">
          {Icon && <Icon className="h-3.5 w-3.5 text-navy-900" />}
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export interface InfoItem {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  wide?: boolean;
}

export function InfoGrid({ items, cols = 2 }: { items: InfoItem[]; cols?: 2 | 3 }) {
  return (
    <dl className={`grid grid-cols-1 gap-x-4 gap-y-3 ${cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
      {items.map((it) => (
        <div key={it.label} className={it.wide ? (cols === 3 ? 'sm:col-span-3' : 'sm:col-span-2') : ''}>
          <dt className="text-[11px] font-semibold text-ink-500">{it.label}</dt>
          <dd className={`mt-0.5 break-words text-[13px] font-semibold text-ink-950 ${it.mono ? 'font-mono text-xs' : ''}`}>
            {it.value === null || it.value === undefined || it.value === '' ? (
              <span className="font-normal text-ink-400">Not provided</span>
            ) : (
              it.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Banner({ kind, children, onClose }: { kind: 'ok' | 'err' | 'info'; children: React.ReactNode; onClose?: () => void }) {
  const cls =
    kind === 'ok'
      ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
      : kind === 'err'
        ? 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
        : 'border-tealBrand-500/30 bg-tealBrand-50 text-tealBrand-700';
  return (
    <div role={kind === 'err' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-xs font-medium ${cls}`}>
      <div>{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/* ───────────────────────── Role groups ───────────────────────── */

export const GROUP_TONE: Record<ActorGroup, Tone> = {
  ADMIN: 'navy',
  PARTNER: 'teal',
  ENGINEER: 'orange',
  CUSTOMER: 'green',
  SYSTEM: 'ink',
};

const GROUP_CHIP: Record<ActorGroup, string> = {
  ADMIN: 'chip-navy',
  PARTNER: 'chip-teal',
  ENGINEER: 'chip-org',
  CUSTOMER: 'bg-signalGreen-50 text-signalGreen-700',
  SYSTEM: 'bg-canvas-well text-ink-500',
};

/** One of the four people groups (Admin / Partner / Engineer / Customer) or System. */
export function GroupChip({ group }: { group: ActorGroup }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${GROUP_CHIP[group]}`}>
      {USER_GROUP_LABELS[group]}
    </span>
  );
}

/* ───────────────────────── Formatting helpers ───────────────────────── */

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return formatDate(iso);
}

/** Two-letter initials for avatars. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function Avatar({ name, tone = 'navy', size = 'md' }: { name: string; tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const sz = size === 'lg' ? 'h-14 w-14 text-lg' : size === 'sm' ? 'h-8 w-8 text-[11px]' : 'h-10 w-10 text-sm';
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-2xl font-bold ${sz} ${TONE_BG[tone]}`}>
      {initials(name) || '?'}
    </span>
  );
}
