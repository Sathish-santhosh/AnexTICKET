'use client';

import React from 'react';
import { AlertTriangle, Clock3, FileText, Star } from 'lucide-react';
import {
  PRODUCT_LINE_LABELS,
  QUOTE_LINE_KIND_LABELS,
  RETIRED_PRODUCT_LINE_LABELS,
  formatRupees,
  type Priority,
  type ProductLine,
  type TicketQuoteDto,
  type TicketRatingDto,
  type TicketSlaDto,
  type TicketStatus,
} from '@anexticket/shared';
import { liveProductName } from '@/lib/product-lines';

/** Admin wording for service-request status / priority (internal view; customers see softer labels). */

/** Product-line names. Retired codes (old tickets and skills) still resolve to a "(retired)" name. */
const STATIC_PRODUCT_LABELS: Record<string, string> = {
  ...RETIRED_PRODUCT_LINE_LABELS,
  ...PRODUCT_LINE_LABELS,
};

/**
 * Display name for any product-line code: admin-added lines (from the live catalogue),
 * built-ins, then retired codes. Unknown codes read as their code with spaces.
 */
export const PRODUCT_LABEL: Record<ProductLine, string> = new Proxy({} as Record<string, string>, {
  get: (_target, code) =>
    typeof code === 'string' ? (liveProductName(code) ?? STATIC_PRODUCT_LABELS[code] ?? code.replace(/_/g, ' ')) : undefined,
});

const STATUS_CHIP: Record<TicketStatus, string> = {
  CREATED: 'chip-red',
  ADMIN_TRIAGE: 'chip-navy',
  ALLOCATED: 'chip-navy',
  ENGINEER_ASSIGNED: 'chip-teal',
  ON_THE_WAY: 'chip-teal',
  REACHED: 'chip-teal',
  IN_PROGRESS: 'chip-teal',
  ON_HOLD: 'chip-org',
  PENDING_CONFIRMATION: 'chip-org',
  COMPLETED: 'chip-teal',
  CLOSED: 'bg-canvas-muted text-ink-500',
  CANCELLED: 'bg-canvas-muted text-ink-500',
  REOPENED: 'chip-red',
};

const STATUS_LABEL: Record<TicketStatus, string> = {
  CREATED: 'New',
  ADMIN_TRIAGE: 'In triage',
  ALLOCATED: 'Allocated',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  ON_THE_WAY: 'On the way',
  REACHED: 'On site',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  PENDING_CONFIRMATION: 'Awaiting confirmation',
  COMPLETED: 'Completed',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  REOPENED: 'Reopened',
};

export function statusLabel(status: TicketStatus): string {
  return STATUS_LABEL[status];
}

/** label overrides the admin wording (e.g. partner desk labels). */
export function StatusBadge({ status, label }: { status: TicketStatus; label?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CHIP[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

const PRIORITY_CHIP: Record<Priority, string> = {
  CRITICAL: 'bg-brandRed text-white',
  HIGH: 'chip-org',
  NORMAL: 'chip-navy',
  LOW: 'bg-canvas-muted text-ink-500',
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${PRIORITY_CHIP[priority]}`}
    >
      {priority === 'CRITICAL' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
      {priority.charAt(0) + priority.slice(1).toLowerCase()}
    </span>
  );
}

export function formatAge(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  if (h < 48) return `${h}h ${minutes % 60}m`;
  return `${Math.floor(h / 24)}d`;
}

/** Admin wording for non-status timeline events. */
const EVENT_LABEL: Record<string, string> = {
  QUOTE_SENT: 'Quote sent to the customer',
  QUOTE_APPROVED: 'Customer approved the quote',
  QUOTE_REJECTED: 'Customer declined the quote',
  QUOTE_WITHDRAWN: 'Quote withdrawn by the engineer',
  SLA_BREACHED: 'Target time missed',
  SLA_REMINDER: 'Target time reminder',
  SLA_ESCALATED: 'Target time escalated to operations',
  LOW_RATING: 'Low rating: follow up',
  ENGINEER_CHANGED: 'Engineer changed by the partner',
  PARTNER_RETURNED: 'Returned by the partner',
  PARTNER_REALLOCATED: 'Moved to another partner',
  WORK_NOTE_ADDED: 'Engineer note',
  COMPLAINT_RAISED: 'Customer raised a complaint',
  COMPLAINT_ACKNOWLEDGED: 'Complaint acknowledged',
  COMPLAINT_RESOLVED: 'Complaint resolved',
  COMPLAINT_ACK_OVERDUE: 'Complaint not acknowledged in 48 h',
  COMPLAINT_RESOLVE_OVERDUE: 'Complaint not resolved in 7 days',
};

export function eventLabel(eventType: string): string {
  return EVENT_LABEL[eventType] ?? eventType.replace(/_/g, ' ').toLowerCase();
}

function formatMinutes(m: number): string {
  const abs = Math.abs(m);
  if (abs >= 1440) return `${Math.floor(abs / 1440)}d ${Math.floor((abs % 1440) / 60)}h`;
  return abs >= 60 ? `${Math.floor(abs / 60)}h ${String(abs % 60).padStart(2, '0')}m` : `${abs}m`;
}

/** Running SLA clock: late (red), under 1 h (orange), paused on hold (grey). */
export function SlaBadge({ sla, compact = false }: { sla: TicketSlaDto; compact?: boolean }) {
  if (!sla.stage || sla.minutesLeft === null) {
    return sla.breachedStages.length > 0 ? (
      <span className="inline-flex whitespace-nowrap rounded-full bg-canvas-muted px-2.5 py-1 text-[11px] font-bold text-signalRed-700">Target missed</span>
    ) : null;
  }
  const cls = sla.paused
    ? 'bg-canvas-muted text-ink-500'
    : sla.breached
      ? 'bg-signalRed-50 text-signalRed-700'
      : sla.minutesLeft < 60
        ? 'chip-org'
        : 'chip-navy';
  const time = formatMinutes(sla.minutesLeft);
  const text = sla.paused
    ? `Paused · ${time} left`
    : sla.breached
      ? `Late ${time}`
      : `${time} left`;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${cls}`}
      title={`${sla.stageLabel ?? ''}${sla.dueAt ? ` due ${new Date(sla.dueAt).toLocaleString('en-IN')}` : ''}`}
    >
      <Clock3 className="h-3 w-3" aria-hidden="true" />
      {compact ? text : `${sla.stageLabel}: ${text}`}
    </span>
  );
}

const QUOTE_CHIP: Record<TicketQuoteDto['status'], string> = {
  PENDING: 'chip-org',
  APPROVED: 'chip-teal',
  REJECTED: 'bg-signalRed-50 text-signalRed-700',
  WITHDRAWN: 'bg-canvas-muted text-ink-500',
};

/** Read-only quote history (admin and partner desk). */
export function QuotesSection({ quotes }: { quotes: TicketQuoteDto[] }) {
  if (quotes.length === 0) return null;
  return (
    <section className="at-card rounded-2xl p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <FileText className="h-4 w-4 text-navy-700" aria-hidden="true" /> Extra work quotes
      </h2>
      <ul className="mt-3 space-y-3">
        {quotes.map((q) => (
          <li key={q.id} className="rounded-xl bg-canvas-muted p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <b className="text-ink-950">Quote #{q.quoteNo}</b>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${QUOTE_CHIP[q.status]}`}>{q.statusLabel}</span>
              <span className="text-ink-500">{new Date(q.createdAt).toLocaleString('en-IN')}</span>
              <b className="ml-auto font-mono text-ink-950">{formatRupees(q.totalPaise)}</b>
            </div>
            <ul className="mt-2 space-y-0.5 text-[11px] text-ink-700">
              {q.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span>
                    {l.name} × {l.quantity} <span className="text-ink-500">({QUOTE_LINE_KIND_LABELS[l.kind]})</span>
                  </span>
                  <span className="font-mono">{formatRupees(l.amountPaise)}</span>
                </li>
              ))}
            </ul>
            {q.note && <p className="mt-1.5 text-[11px] text-ink-700">Engineer: {q.note}</p>}
            {q.rejectReason && <p className="mt-1 text-[11px] font-semibold text-signalRed-700">Customer: {q.rejectReason}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-ink-500">Amounts include GST.</p>
    </section>
  );
}

export function RatingSection({ rating, closeReason }: { rating: TicketRatingDto | null; closeReason?: 'RATED' | 'AUTO_72H' | null }) {
  if (!rating && closeReason !== 'AUTO_72H') return null;
  return (
    <section className="at-card rounded-2xl p-5">
      <h2 className="text-sm font-bold text-ink-950">Customer rating</h2>
      {rating ? (
        <>
          <div className="mt-2 flex items-center gap-0.5" aria-label={`${rating.stars} of 5 stars`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} className={`h-4 w-4 ${n <= rating.stars ? 'fill-brandOrange text-brandOrange' : 'text-ink-300'}`} aria-hidden="true" />
            ))}
            <span className="ml-2 text-xs text-ink-500">{new Date(rating.ratedAt).toLocaleString('en-IN')}</span>
          </div>
          {rating.comment && <p className="mt-2 whitespace-pre-line text-xs text-ink-700">“{rating.comment}”</p>}
        </>
      ) : (
        <p className="mt-2 text-xs text-ink-500">Not rated: closed automatically 72 hours after completion.</p>
      )}
    </section>
  );
}
