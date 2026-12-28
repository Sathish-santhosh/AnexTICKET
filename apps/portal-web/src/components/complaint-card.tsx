'use client';

import React, { useState } from 'react';
import { CheckCircle2, MessageSquareWarning } from 'lucide-react';
import {
  COMPLAINT_ACK_HOURS,
  COMPLAINT_CATEGORIES,
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_RESOLVE_DAYS,
  raiseComplaintSchema,
  type ComplaintCategory,
  type CustomerComplaintDto,
  type CustomerTicketDetail,
} from '@anexticket/shared';
import { ErrorNote, Field, formatDate, Modal, Spinner } from '@/components/portal-ui';
import { useRaiseComplaint } from '@/lib/customer-api';

/**
 * Phase 4f: customer complaints. White-label: AnexSECURE support owns the
 * complaint; no partner or staff names are shown.
 */
export function ComplaintCard({ ticket }: { ticket: CustomerTicketDetail }) {
  const [open, setOpen] = useState(false);
  if (ticket.complaints.length === 0 && !ticket.canComplain) return null;

  return (
    <section className="glass-panel p-5 sm:p-6" aria-labelledby="complaint-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="complaint-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
            <MessageSquareWarning className="h-4 w-4 text-brandRed" aria-hidden="true" />
            {ticket.complaints.length ? 'Your complaint' : 'Not happy with the service?'}
          </h2>
          {ticket.complaints.length === 0 && (
            <p className="mt-1 text-xs text-ink-600">
              Tell AnexSECURE support. We reply within {COMPLAINT_ACK_HOURS} hours and resolve within {COMPLAINT_RESOLVE_DAYS} days.
            </p>
          )}
        </div>
        {ticket.canComplain && (
          <button type="button" onClick={() => setOpen(true)} className="btn-outline min-h-[44px] shrink-0 justify-center">
            <MessageSquareWarning className="h-4 w-4" /> Raise a complaint
          </button>
        )}
      </div>

      {ticket.complaints.length > 0 && (
        <ul className="mt-3 space-y-3">
          {ticket.complaints.map((c) => (
            <ComplaintItem key={c.id} complaint={c} />
          ))}
        </ul>
      )}

      {open && <ComplaintModal ticketId={ticket.id} onClose={() => setOpen(false)} />}
    </section>
  );
}

function ComplaintItem({ complaint: c }: { complaint: CustomerComplaintDto }) {
  const resolved = c.status === 'RESOLVED';
  return (
    <li className="rounded-2xl bg-canvas-muted/60 p-3.5 ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <b className="text-ink-950">{c.categoryLabel}</b>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
            resolved ? 'bg-tealBrand-50 text-tealBrand-700' : 'bg-brandOrange-50 text-ink-950'
          }`}
        >
          {c.statusLabel}
        </span>
        <span className="text-ink-500">{formatDate(c.createdAt, true)}</span>
      </div>
      <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-700">{c.description}</p>
      {c.ackNote && (
        <p className="mt-2 text-xs text-ink-700">
          <b className="text-ink-950">AnexSECURE support:</b> {c.ackNote}
        </p>
      )}
      {resolved ? (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-tealBrand-50 p-3 text-xs text-ink-700 ring-1 ring-tealBrand-100">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-tealBrand-700" aria-hidden="true" />
          <span>
            <b className="text-ink-950">Resolved {c.resolvedAt ? formatDate(c.resolvedAt, true) : ''}.</b> {c.resolution}
          </span>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-ink-500">
          {c.acknowledgedAt ? 'Being looked into.' : `We reply within ${COMPLAINT_ACK_HOURS} hours.`} Resolution due by{' '}
          {formatDate(c.resolveDueAt, true)}. Your request stays open until then.
        </p>
      )}
    </li>
  );
}

function ComplaintModal({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const raise = useRaiseComplaint(ticketId);
  const [category, setCategory] = useState<ComplaintCategory | null>(null);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = raiseComplaintSchema.safeParse({ category, description });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await raise.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Raise a complaint"
      description={`AnexSECURE support replies within ${COMPLAINT_ACK_HOURS} hours and resolves it within ${COMPLAINT_RESOLVE_DAYS} days.`}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset>
          <legend className="text-xs font-bold text-ink-900">What is it about?</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {COMPLAINT_CATEGORIES.map((c) => (
              <label
                key={c}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl px-3 text-sm ring-1 ${
                  category === c ? 'bg-navy-50 font-semibold text-navy-900 ring-navy-500' : 'bg-canvas-card text-ink-700 ring-line'
                }`}
              >
                <input
                  type="radio"
                  name="complaint-category"
                  value={c}
                  checked={category === c}
                  onChange={() => setCategory(c)}
                  className="accent-navy-700"
                />
                {COMPLAINT_CATEGORY_LABELS[c]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="What happened?" required error={error} hint="Dates, what went wrong, and what you would like us to do">
          {(p) => (
            <textarea placeholder="Describe what went wrong, with dates if you can"
              {...p}
              rows={4}
              maxLength={2000}
              className="input-light resize-none"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        {raise.isError && <ErrorNote message={raise.error.message} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Back
          </button>
          <button type="submit" disabled={raise.isPending} className="btn-royal justify-center">
            {raise.isPending && <Spinner />} Send complaint
          </button>
        </div>
      </form>
    </Modal>
  );
}
