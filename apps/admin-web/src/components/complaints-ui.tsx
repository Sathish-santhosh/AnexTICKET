'use client';

import React, { useState } from 'react';
import { CheckCircle2, Loader2, MessageSquareWarning } from 'lucide-react';
import {
  acknowledgeComplaintSchema,
  resolveComplaintSchema,
  type AdminComplaintDto,
  type ComplaintStatus,
} from '@anexticket/shared';
import { useAcknowledgeComplaint, useResolveComplaint } from '@/lib/complaint-hooks';

/** Phase 4f: complaint UI for AnexSECURE support (queue + request detail). */

const STATUS_CHIP: Record<ComplaintStatus, string> = {
  OPEN: 'bg-signalRed-50 text-signalRed-700',
  ACKNOWLEDGED: 'chip-org',
  RESOLVED: 'chip-teal',
};

const STATUS_TEXT: Record<ComplaintStatus, string> = {
  OPEN: 'New',
  ACKNOWLEDGED: 'Acknowledged',
  RESOLVED: 'Resolved',
};

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CHIP[status]}`}>
      {STATUS_TEXT[status]}
    </span>
  );
}

/** "Disputed": an unresolved complaint holds the request (no auto-close). */
export function DisputedBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-signalRed-50 px-2.5 py-1 text-[11px] font-bold text-signalRed-700"
      title="Open customer complaint: auto-close is on hold until it is resolved"
    >
      <MessageSquareWarning className="h-3 w-3" aria-hidden="true" /> Disputed
    </span>
  );
}

/** Partner desk: a complaint exists; its text and handling stay with AnexSECURE. */
export function PartnerComplaintFlag() {
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-signalRed-50 px-2.5 py-1 text-[11px] font-bold text-signalRed-700"
      title="The customer raised a complaint. AnexSECURE support is handling it and may contact you."
    >
      <MessageSquareWarning className="h-3 w-3" aria-hidden="true" /> Complaint open
    </span>
  );
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString('en-IN');
}

/** Due line: what is due next and whether it is late. */
export function ComplaintDue({ c }: { c: AdminComplaintDto }) {
  if (c.status === 'RESOLVED') {
    return <span className="text-ink-500">Resolved {c.resolvedAt ? fmt(c.resolvedAt) : ''}</span>;
  }
  const ackLate = c.status === 'OPEN' && new Date(c.ackDueAt) <= new Date();
  const due = c.status === 'OPEN' ? c.ackDueAt : c.resolveDueAt;
  const late = c.status === 'OPEN' ? ackLate : new Date(c.resolveDueAt) <= new Date();
  return (
    <span className={late ? 'font-bold text-signalRed-700' : 'text-ink-500'}>
      {c.status === 'OPEN' ? 'Acknowledge' : 'Resolve'} by {fmt(due)}
      {late ? ' · overdue' : ''}
    </span>
  );
}

/** Complaints on one request, with acknowledge / resolve for support. */
export function ComplaintsSection({
  ticketId,
  complaints,
  canManage,
}: {
  ticketId: string;
  complaints: AdminComplaintDto[];
  canManage: boolean;
}) {
  if (complaints.length === 0) return null;
  return (
    <section className="at-card rounded-2xl border-l-4 border-signalRed-500 p-5" aria-labelledby="complaints-title">
      <h2 id="complaints-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <MessageSquareWarning className="h-4 w-4 text-signalRed-700" aria-hidden="true" /> Customer complaints
      </h2>
      <ul className="mt-3 space-y-3">
        {complaints.map((c) => (
          <ComplaintItem key={c.id} ticketId={ticketId} c={c} canManage={canManage} />
        ))}
      </ul>
    </section>
  );
}

export function ComplaintItem({ ticketId, c, canManage }: { ticketId: string; c: AdminComplaintDto; canManage: boolean }) {
  const ack = useAcknowledgeComplaint(ticketId);
  const resolve = useResolveComplaint(ticketId);
  const [mode, setMode] = useState<'ack' | 'resolve' | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pending = ack.isPending || resolve.isPending;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'ack') {
      const parsed = acknowledgeComplaintSchema.safeParse({ note: text || undefined });
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Check the note');
      const ok = await ack.mutateAsync({ id: c.id, input: parsed.data }).catch((err: Error) => setError(err.message));
      if (ok) setMode(null);
    } else if (mode === 'resolve') {
      const parsed = resolveComplaintSchema.safeParse({ resolution: text });
      if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Resolution required');
      const ok = await resolve.mutateAsync({ id: c.id, input: parsed.data }).catch((err: Error) => setError(err.message));
      if (ok) setMode(null);
    }
  };

  return (
    <li className="rounded-xl bg-canvas-muted p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <b className="text-ink-950">{c.categoryLabel}</b>
        <ComplaintStatusBadge status={c.status} />
        <span className="text-ink-500">raised {fmt(c.createdAt)}</span>
        {c.raisedByName && <span className="text-ink-500">by {c.raisedByName}</span>}
      </div>
      <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-950">{c.description}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        <ComplaintDue c={c} />
        {c.ownerName && <span className="text-ink-500">Owner: {c.ownerName}</span>}
        {c.ackBreachedAt && <span className="font-semibold text-signalRed-700">Acknowledge target missed</span>}
        {c.resolveBreachedAt && <span className="font-semibold text-signalRed-700">Resolve target missed</span>}
      </div>
      {c.ackNote && (
        <p className="mt-2 text-[11px] text-ink-700">
          <b className="text-ink-950">Note to customer:</b> {c.ackNote}
        </p>
      )}
      {c.resolution && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-ink-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tealBrand-700" aria-hidden="true" />
          <span>
            <b className="text-ink-950">Resolution (shown to the customer):</b> {c.resolution}
          </span>
        </p>
      )}

      {canManage && c.status !== 'RESOLVED' && mode === null && (
        <div className="mt-3 flex flex-wrap gap-2">
          {c.canAcknowledge && (
            <button
              type="button"
              onClick={() => {
                setMode('ack');
                setText('');
              }}
              className="rounded-xl border border-line bg-canvas-card px-3.5 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted"
            >
              Acknowledge
            </button>
          )}
          {c.canResolve && (
            <button
              type="button"
              onClick={() => {
                setMode('resolve');
                setText('');
              }}
              className="btn-royal rounded-xl px-3.5 py-2 text-xs font-bold"
            >
              Resolve
            </button>
          )}
        </div>
      )}

      {mode && (
        <form onSubmit={submit} className="mt-3 space-y-2" noValidate>
          <label className="block text-xs font-bold text-ink-900">
            {mode === 'ack' ? 'Message to the customer (optional)' : 'Resolution (shown to the customer)'}
            <textarea
              autoFocus
              rows={3}
              maxLength={mode === 'ack' ? 1000 : 2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={Boolean(error)}
              placeholder={
                mode === 'ack'
                  ? 'e.g. We are checking with the service team and will call you by tomorrow.'
                  : 'e.g. Revisit done on 24 Dec at no charge; camera 3 recording again.'
              }
              className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas-card px-3 py-2 text-sm font-normal text-ink-950 focus:border-navy-500 focus:outline-none"
            />
          </label>
          {error && <p className="text-[11px] font-semibold text-signalRed-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode(null)}
              className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted"
            >
              Back
            </button>
            <button type="submit" disabled={pending} className="btn-royal inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold">
              {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mode === 'ack' ? 'Acknowledge' : 'Mark resolved'}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
