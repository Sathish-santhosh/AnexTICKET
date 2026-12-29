'use client';

import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Camera, Clock3, Fingerprint, Flame, Loader2, Package, Siren, X } from 'lucide-react';
import {
  isProductLine,
  PRODUCT_LINE_LABELS,
  productLineLabel,
  type Priority,
  type ProductLine,
  type TicketSlaDto,
  type TicketStatus,
} from '@anexticket/shared';
import { liveProductName } from '@/lib/product-lines';

/* ---------------------------------------------------------------------------
   Status, priority and product-line presentation (customer wording only)
   --------------------------------------------------------------------------- */

type Tone = 'navy' | 'teal' | 'orange' | 'red' | 'grey';

const TONE_CLASS: Record<Tone, string> = {
  navy: 'bg-navy-50 text-navy-900 ring-navy-100',
  teal: 'bg-tealBrand-50 text-tealBrand-700 ring-tealBrand-100',
  orange: 'bg-brandOrange-50 text-brandOrange ring-brandOrange/20',
  red: 'bg-signalRed-50 text-signalRed-700 ring-signalRed-100',
  grey: 'bg-canvas-muted text-ink-500 ring-line',
};

const STATUS_TONE: Record<TicketStatus, Tone> = {
  CREATED: 'navy',
  ADMIN_TRIAGE: 'navy',
  ALLOCATED: 'teal',
  ENGINEER_ASSIGNED: 'teal',
  ON_THE_WAY: 'teal',
  REACHED: 'teal',
  IN_PROGRESS: 'teal',
  ON_HOLD: 'orange',
  PENDING_CONFIRMATION: 'orange',
  COMPLETED: 'teal',
  CLOSED: 'grey',
  CANCELLED: 'grey',
  REOPENED: 'red',
};

/** Short chip text; the full customer sentence is shown on the detail page. */
const STATUS_SHORT: Record<TicketStatus, string> = {
  CREATED: 'Received',
  ADMIN_TRIAGE: 'Under review',
  ALLOCATED: 'Team assigned',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  ON_THE_WAY: 'On the way',
  REACHED: 'Engineer on site',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'Follow-up planned',
  PENDING_CONFIRMATION: 'Confirm completion',
  COMPLETED: 'Completed',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  REOPENED: 'Reopened',
};

export function statusShortLabel(status: TicketStatus): string {
  return STATUS_SHORT[status];
}

export function StatusChip({
  status,
  className = '',
  label,
}: {
  status: TicketStatus;
  className?: string;
  /** Overrides the customer wording (e.g. the engineer app's labels). */
  label?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${TONE_CLASS[STATUS_TONE[status]]} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label ?? STATUS_SHORT[status]}
    </span>
  );
}

const PRIORITY_TONE: Record<Priority, Tone> = { CRITICAL: 'red', HIGH: 'orange', NORMAL: 'navy', LOW: 'grey' };
const PRIORITY_LABEL: Record<Priority, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  NORMAL: 'Normal',
  LOW: 'Low',
};

export function PriorityChip({ priority }: { priority: Priority }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${TONE_CLASS[PRIORITY_TONE[priority]]}`}
    >
      {priority === 'CRITICAL' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
      {PRIORITY_LABEL[priority]} priority
    </span>
  );
}

export const PRODUCT_LINE_META: Record<
  ProductLine,
  { label: string; icon: React.ComponentType<{ className?: string }>; tile: string }
> = {
  CCTV: { label: PRODUCT_LINE_LABELS.CCTV, icon: Camera, tile: 'bg-navy-50 text-navy-900' },
  IAS: { label: PRODUCT_LINE_LABELS.IAS, icon: Siren, tile: 'bg-tealBrand-50 text-tealBrand-700' },
  ACS: { label: PRODUCT_LINE_LABELS.ACS, icon: Fingerprint, tile: 'bg-signalGreen-50 text-signalGreen-700' },
  AFAS: { label: PRODUCT_LINE_LABELS.AFAS, icon: Flame, tile: 'bg-brandOrange-50 text-brandOrange' },
};

/** Meta for any product-line code; retired codes on old records get a neutral tile. */
export function productLineMeta(code: string): { label: string; icon: React.ComponentType<{ className?: string }>; tile: string } {
  const live = liveProductName(code);
  if (isProductLine(code)) return live ? { ...PRODUCT_LINE_META[code], label: live } : PRODUCT_LINE_META[code];
  return { label: live ?? productLineLabel(code), icon: Package, tile: 'bg-navy-50 text-ink-500' };
}

export function ProductIcon({ line, size = 'md' }: { line: ProductLine; size?: 'sm' | 'md' }) {
  const meta = productLineMeta(line);
  const Icon = meta.icon;
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-xl ${meta.tile} ${size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'}`}
      aria-hidden="true"
    >
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
    </span>
  );
}

/* ---------------------------------------------------------------------------
   Formatting
   --------------------------------------------------------------------------- */

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

export function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days} d ago` : formatDate(iso);
}

/* ---------------------------------------------------------------------------
   Form & layout primitives
   --------------------------------------------------------------------------- */

export function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => React.ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-bold text-ink-900">
        {label}
        {required && <span className="ml-0.5 text-signalRed-700">*</span>}
      </label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {error ? (
        <p id={`${id}-err`} className="text-[11px] font-semibold text-signalRed-700">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[11px] text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-50 text-navy-900">
        <Icon className="h-6 w-6" />
      </span>
      <h3 className="mt-4 text-base font-bold text-ink-950">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-ink-500">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl bg-signalRed-50 px-3.5 py-3 text-xs font-semibold text-signalRed-700">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden="true" />;
}

/** Accessible modal: focus moves in, Escape and the backdrop close it, body scroll is locked. */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Callers pass inline closures; keep the latest in a ref so parent re-renders
  // do not re-run the focus effect (which stole focus / closed the phone keyboard).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      const first = panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])');
      (first ?? panelRef.current)?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-scrim/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-lenis-prevent
        className={`relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-canvas-card shadow-panel sm:rounded-3xl ${
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-ink-950">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-xs text-ink-500">{description}</p>}
          </div>
          <button
            type="button"
            data-close
            onClick={onClose}
            className="chrome-btn h-9 w-9 shrink-0 px-0"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="custom-scrollbar overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

/** "2h 05m" / "45m" from minutes. */
export function formatMinutes(m: number): string {
  const abs = Math.abs(m);
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const min = abs % 60;
  if (d > 0) return `${d}d ${h}h`;
  return h > 0 ? `${h}h ${String(min).padStart(2, '0')}m` : `${min}m`;
}

/** Internal SLA clock (engineer app only; customers never see SLA). */
export function SlaChip({ sla }: { sla: TicketSlaDto }) {
  if (!sla.stage || sla.minutesLeft === null) {
    if (sla.breachedStages.length === 0) return null;
    return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${TONE_CLASS.grey}`}>Target missed</span>;
  }
  const tone: Tone = sla.paused ? 'grey' : sla.breached ? 'red' : sla.minutesLeft < 60 ? 'orange' : 'navy';
  const text = sla.paused
    ? `Target time paused · ${formatMinutes(sla.minutesLeft)} left`
    : sla.breached
      ? `${sla.stageLabel}: late ${formatMinutes(sla.minutesLeft)}`
      : `${sla.stageLabel} in ${formatMinutes(sla.minutesLeft)}`;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${TONE_CLASS[tone]}`}
      title={sla.dueAt ? `Due ${new Date(sla.dueAt).toLocaleString('en-IN')}` : undefined}
    >
      <Clock3 className="h-3 w-3" aria-hidden="true" />
      {text}
    </span>
  );
}
