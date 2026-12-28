'use client';

import React, { useState } from 'react';
import { Check, FileText, Star, X } from 'lucide-react';
import {
  rateTicketSchema,
  rejectQuoteSchema,
  type CustomerTicketDetail,
  type TicketQuoteDto,
} from '@anexticket/shared';
import { QuoteLines, QuoteStatusChip } from '@/components/engineer-quote';
import { ErrorNote, Field, formatDate, Modal, Spinner } from '@/components/portal-ui';
import { useApproveQuote, useRateTicket, useRejectQuote } from '@/lib/customer-api';

/**
 * Customer quote cards (Phase 4d): approve or decline extra work the engineer
 * quoted. White-label: AnexSECURE wording only, no partner details.
 */
export function QuoteCards({ ticket }: { ticket: CustomerTicketDetail }) {
  const approve = useApproveQuote(ticket.id);
  const [rejecting, setRejecting] = useState<TicketQuoteDto | null>(null);
  if (ticket.quotes.length === 0) return null;
  const pending = ticket.quotes.find((q) => q.status === 'PENDING');

  return (
    <section
      className={`glass-panel p-5 sm:p-6 ${pending ? 'border-l-4 border-brandOrange' : ''}`}
      aria-labelledby="quote-title"
    >
      <h2 id="quote-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
        <FileText className="h-4 w-4 text-navy-700" aria-hidden="true" />
        {pending ? 'Your approval needed for extra work' : 'Extra work quotes'}
      </h2>
      {pending && (
        <p className="mt-1 text-xs text-ink-600">
          Your engineer found work outside the standard rate card. Nothing extra is done or charged unless you approve.
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {ticket.quotes.map((q) => (
          <li key={q.id} className="rounded-2xl bg-canvas-muted/60 p-3.5 ring-1 ring-line">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <b className="text-ink-950">Quote #{q.quoteNo}</b>
              <QuoteStatusChip quote={q} />
              <span className="text-ink-500">{formatDate(q.createdAt, true)}</span>
            </div>
            <QuoteLines quote={q} />
            {q.note && <p className="mt-2 text-xs text-ink-700">Engineer&apos;s note: {q.note}</p>}
            {q.rejectReason && <p className="mt-2 text-xs text-ink-700">You said: {q.rejectReason}</p>}
            {q.status === 'PENDING' && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={approve.isPending}
                  onClick={() => approve.mutate(q.id)}
                  className="btn-royal min-h-[48px] justify-center"
                >
                  {approve.isPending ? <Spinner /> : <Check className="h-4 w-4" />} Approve
                </button>
                <button type="button" onClick={() => setRejecting(q)} className="btn-outline min-h-[48px] justify-center">
                  <X className="h-4 w-4" /> Decline
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {approve.isError && (
        <div className="mt-3">
          <ErrorNote message={approve.error.message} />
        </div>
      )}
      {rejecting && <RejectModal ticketId={ticket.id} quote={rejecting} onClose={() => setRejecting(null)} />}
    </section>
  );
}

function RejectModal({ ticketId, quote, onClose }: { ticketId: string; quote: TicketQuoteDto; onClose: () => void }) {
  const reject = useRejectQuote(ticketId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = rejectQuoteSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the form');
      return;
    }
    setError(null);
    const done = await reject.mutateAsync({ quoteId: quote.id, reason: parsed.data.reason }).catch(() => null);
    if (done) onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Decline quote #${quote.quoteNo}`} description="Your engineer finishes the standard work and can send a new quote.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Reason" required error={error} hint="e.g. Please repair the old part instead">
          {(p) => <textarea placeholder="e.g. Please repair the old part instead" {...p} rows={3} maxLength={500} className="input-light resize-none" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {reject.isError && <ErrorNote message={reject.error.message} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Back
          </button>
          <button type="submit" disabled={reject.isPending} className="btn-royal justify-center">
            {reject.isPending && <Spinner />} Decline quote
          </button>
        </div>
      </form>
    </Modal>
  );
}

const STAR_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

/** Customer rating (Phase 4d): 1–5 stars closes the request. */
export function RatingCard({ ticket }: { ticket: CustomerTicketDetail }) {
  const rate = useRateTicket(ticket.id);
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (ticket.rating) {
    return (
      <section className="glass-panel p-5" aria-label="Your rating">
        <div className="flex items-center gap-1 text-brandOrange" aria-label={`${ticket.rating.stars} of 5 stars`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={`h-5 w-5 ${n <= ticket.rating!.stars ? 'fill-current' : 'text-ink-300'}`} aria-hidden="true" />
          ))}
          <span className="ml-2 text-sm font-bold text-ink-950">Thanks for rating our service</span>
        </div>
        {ticket.rating.comment && <p className="mt-2 text-xs text-ink-700">&ldquo;{ticket.rating.comment}&rdquo;</p>}
      </section>
    );
  }
  if (!ticket.canRate) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = rateTicketSchema.safeParse({ stars, comment: comment || undefined });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Choose 1 to 5 stars');
      return;
    }
    setError(null);
    await rate.mutateAsync(parsed.data).catch(() => null);
  };

  const shown = hover || stars;
  return (
    <section className="glass-panel border-l-4 border-tealBrand-600 p-5 sm:p-6" aria-labelledby="rate-title">
      <h2 id="rate-title" className="text-base font-bold text-ink-950">
        How was the service?
      </h2>
      <p className="mt-1 text-xs text-ink-600">
        Your rating closes this request.
        {ticket.autoCloseAt && ` If you don't rate it, it closes by itself on ${formatDate(ticket.autoCloseAt, true)}.`}
      </p>
      <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
        <fieldset>
          <legend className="sr-only">Stars</legend>
          <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="cursor-pointer p-1" onMouseEnter={() => setHover(n)}>
                <input
                  type="radio"
                  name="stars"
                  value={n}
                  checked={stars === n}
                  onChange={() => setStars(n)}
                  className="peer sr-only"
                />
                <Star
                  className={`h-9 w-9 rounded transition peer-focus-visible:ring-2 peer-focus-visible:ring-navy-500 ${
                    n <= shown ? 'fill-brandOrange text-brandOrange' : 'text-ink-300'
                  }`}
                  aria-hidden="true"
                />
                <span className="sr-only">
                  {n} star{n > 1 ? 's' : ''}: {STAR_WORDS[n]}
                </span>
              </label>
            ))}
            {shown > 0 && <span className="ml-2 text-sm font-semibold text-ink-700">{STAR_WORDS[shown]}</span>}
          </div>
        </fieldset>
        <Field label="Anything to add?" hint="Optional">
          {(p) => <textarea placeholder="Tell us how it went (optional)" {...p} rows={3} maxLength={1000} className="input-light resize-none" value={comment} onChange={(e) => setComment(e.target.value)} />}
        </Field>
        {error && <ErrorNote message={error} />}
        {rate.isError && <ErrorNote message={rate.error.message} />}
        <button type="submit" disabled={rate.isPending} className="btn-royal min-h-[48px] w-full justify-center sm:w-auto">
          {rate.isPending && <Spinner />} Submit rating
        </button>
      </form>
    </section>
  );
}
