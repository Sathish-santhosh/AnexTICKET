'use client';

import React, { useState } from 'react';
import { FileText, Plus, Trash2, Undo2 } from 'lucide-react';
import {
  QUOTE_LINE_KIND_LABELS,
  QUOTE_MAX_LINES,
  createQuoteSchema,
  formatRupees,
  type EngineerJobDetail,
  type QuoteLineInput,
  type TicketQuoteDto,
} from '@anexticket/shared';
import { ErrorNote, Field, formatDate, Modal, Spinner } from '@/components/portal-ui';
import { useCreateQuote, useWithdrawQuote } from '@/lib/engineer-api';

const QUOTE_TONE: Record<TicketQuoteDto['status'], string> = {
  PENDING: 'bg-brandOrange-50 text-brandOrange ring-brandOrange/20',
  APPROVED: 'bg-tealBrand-50 text-tealBrand-700 ring-tealBrand-100',
  REJECTED: 'bg-signalRed-50 text-signalRed-700 ring-signalRed-500/20',
  WITHDRAWN: 'bg-canvas-muted text-ink-500 ring-line',
};

export function QuoteStatusChip({ quote }: { quote: TicketQuoteDto }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${QUOTE_TONE[quote.status]}`}>
      {quote.statusLabel}
    </span>
  );
}

/** Lines + total of one quote (shared by the engineer and the customer view). */
export function QuoteLines({ quote }: { quote: TicketQuoteDto }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-ink-500">
          <tr>
            <th className="py-1.5 pr-2 font-bold">Item</th>
            <th className="py-1.5 pr-2 text-right font-bold">Qty</th>
            <th className="py-1.5 pr-2 text-right font-bold">Rate</th>
            <th className="py-1.5 text-right font-bold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line text-ink-900">
          {quote.lines.map((l, i) => (
            <tr key={i}>
              <td className="py-1.5 pr-2">
                {l.name}
                <span className="ml-1 text-[10px] font-semibold text-ink-500">{QUOTE_LINE_KIND_LABELS[l.kind]}</span>
              </td>
              <td className="py-1.5 pr-2 text-right font-mono">{l.quantity}</td>
              <td className="py-1.5 pr-2 text-right font-mono">{formatRupees(l.unitPricePaise)}</td>
              <td className="py-1.5 text-right font-mono">{formatRupees(l.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line text-sm">
            <td colSpan={3} className="pt-2 font-bold text-ink-950">
              Total <span className="text-[11px] font-semibold text-ink-500">(incl. GST)</span>
            </td>
            <td className="pt-2 text-right font-mono font-bold text-ink-950">{formatRupees(quote.totalPaise)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Engineer: quotes for extra work on this job (Phase 4d). */
export function EngineerQuotes({ job }: { job: EngineerJobDetail }) {
  const [open, setOpen] = useState(false);
  const withdraw = useWithdrawQuote(job.id);
  const canCreate = job.actions.includes('CREATE_QUOTE');
  const pending = job.quotes.find((q) => q.status === 'PENDING');
  if (job.quotes.length === 0 && !canCreate) return null;

  return (
    <section className="glass-panel p-5" aria-labelledby="quotes-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="quotes-title" className="flex items-center gap-2 text-base font-bold text-ink-950">
          <FileText className="h-4 w-4 text-navy-700" aria-hidden="true" /> Extra work quote
        </h2>
        {canCreate && (
          <button type="button" onClick={() => setOpen(true)} className="btn-outline min-h-[44px]">
            <Plus className="h-4 w-4" /> New quote
          </button>
        )}
      </div>
      {job.quotes.length === 0 ? (
        <p className="mt-2 text-xs text-ink-600">
          Work on the accepted rate card needs no quote. Need parts or extra labour? Send the customer a quote; you can finish only after they answer it.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {job.quotes.map((q) => (
            <li key={q.id} className="rounded-2xl bg-canvas-muted/60 p-3.5 ring-1 ring-line">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <b className="text-ink-950">Quote #{q.quoteNo}</b>
                <QuoteStatusChip quote={q} />
                <span className="text-ink-500">{formatDate(q.createdAt, true)}</span>
              </div>
              <QuoteLines quote={q} />
              {q.note && <p className="mt-2 text-xs text-ink-700">Note: {q.note}</p>}
              {q.rejectReason && <p className="mt-2 text-xs font-semibold text-signalRed-700">Customer: {q.rejectReason}</p>}
            </li>
          ))}
        </ul>
      )}
      {pending && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-ink-600">Waiting for the customer to approve or decline quote #{pending.quoteNo} in their app.</p>
          <button
            type="button"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate(pending.id)}
            className="btn-outline min-h-[44px]"
          >
            {withdraw.isPending ? <Spinner /> : <Undo2 className="h-4 w-4" />} Withdraw quote
          </button>
          {withdraw.isError && <ErrorNote message={withdraw.error.message} />}
        </div>
      )}
      {open && <QuoteBuilder job={job} onClose={() => setOpen(false)} />}
    </section>
  );
}

type DraftLine =
  | { key: number; kind: 'RATE_CARD'; code: string; quantity: string }
  | { key: number; kind: 'PART' | 'LABOUR'; name: string; quantity: string; rupees: string };

let lineSeq = 0;

function QuoteBuilder({ job, onClose }: { job: EngineerJobDetail; onClose: () => void }) {
  const create = useCreateQuote(job.id);
  const [lines, setLines] = useState<DraftLine[]>([{ key: lineSeq++, kind: 'PART', name: '', quantity: '1', rupees: '' }]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const update = (key: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as DraftLine) : l)));
  const add = (kind: DraftLine['kind']) =>
    setLines((ls) => [
      ...ls,
      kind === 'RATE_CARD'
        ? { key: lineSeq++, kind, code: job.rateCard[0]?.code ?? '', quantity: '1' }
        : { key: lineSeq++, kind, name: '', quantity: '1', rupees: '' },
    ]);

  const toInput = (l: DraftLine): QuoteLineInput =>
    l.kind === 'RATE_CARD'
      ? { kind: 'RATE_CARD', code: l.code, quantity: Number(l.quantity) }
      : { kind: l.kind, name: l.name, quantity: Number(l.quantity), unitPricePaise: Math.round(Number(l.rupees) * 100) };

  const amount = (l: DraftLine): number => {
    const qty = Number(l.quantity) || 0;
    if (l.kind === 'RATE_CARD') return (job.rateCard.find((r) => r.code === l.code)?.pricePaise ?? 0) * qty;
    return Math.round((Number(l.rupees) || 0) * 100) * qty;
  };
  const total = lines.reduce((s, l) => s + amount(l), 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createQuoteSchema.safeParse({ lines: lines.map(toInput), note: note || undefined, expectedVersion: job.version });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const row = typeof issue?.path[1] === 'number' ? ` (line ${issue.path[1] + 1})` : '';
      setError(`${issue?.message ?? 'Check the quote'}${row}`);
      return;
    }
    setError(null);
    const done = await create.mutateAsync(parsed.data).catch(() => null);
    if (done) onClose();
  };

  return (
    <Modal open wide onClose={onClose} title="Quote for extra work" description="Prices include GST. The customer approves or declines it in their app.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ul className="space-y-3">
          {lines.map((l, i) => (
            <li key={l.key} className="rounded-2xl p-3 ring-1 ring-line">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-ink-700">
                <span>
                  {i + 1}. {QUOTE_LINE_KIND_LABELS[l.kind]}
                </span>
                {lines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-signalRed-700 hover:bg-signalRed-50"
                    aria-label={`Remove line ${i + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-2">
                {l.kind === 'RATE_CARD' ? (
                  <select
                    aria-label="Rate card item"
                    value={l.code}
                    onChange={(e) => update(l.key, { code: e.target.value })}
                    className="input-light col-span-6 sm:col-span-4"
                  >
                    {job.rateCard.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name} — {formatRupees(r.pricePaise)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <input
                      aria-label="Description"
                      placeholder={l.kind === 'PART' ? 'e.g. 8-port PoE switch' : 'e.g. Re-cabling, 2 hours'}
                      value={l.name}
                      maxLength={150}
                      onChange={(e) => update(l.key, { name: e.target.value })}
                      className="input-light col-span-6 sm:col-span-3"
                    />
                    <input
                      aria-label="Price per unit in rupees"
                      inputMode="decimal"
                      placeholder="₹ per unit"
                      value={l.rupees}
                      onChange={(e) => update(l.key, { rupees: e.target.value.replace(/[^\d.]/g, '') })}
                      className="input-light col-span-3 sm:col-span-1"
                    />
                  </>
                )}
                <input placeholder="Qty"
                  aria-label="Quantity"
                  inputMode="numeric"
                  value={l.quantity}
                  onChange={(e) => update(l.key, { quantity: e.target.value.replace(/\D/g, '') })}
                  className="input-light col-span-3 sm:col-span-1"
                />
                <div className="col-span-6 self-center text-right font-mono text-xs text-ink-700 sm:col-span-1">{formatRupees(amount(l))}</div>
              </div>
            </li>
          ))}
        </ul>
        {lines.length < QUOTE_MAX_LINES && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => add('PART')} className="btn-outline min-h-[40px] text-xs">
              <Plus className="h-3.5 w-3.5" /> Part
            </button>
            <button type="button" onClick={() => add('LABOUR')} className="btn-outline min-h-[40px] text-xs">
              <Plus className="h-3.5 w-3.5" /> Labour
            </button>
            {job.rateCard.length > 0 && (
              <button type="button" onClick={() => add('RATE_CARD')} className="btn-outline min-h-[40px] text-xs">
                <Plus className="h-3.5 w-3.5" /> Rate card item
              </button>
            )}
          </div>
        )}
        <Field label="Note for the customer" hint="Why the extra work is needed (optional)">
          {(p) => <textarea placeholder="Why the extra work is needed (optional)" {...p} rows={2} maxLength={500} className="input-light resize-none" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="flex items-center justify-between rounded-2xl bg-navy-50 px-4 py-3 text-sm">
          <b className="text-ink-950">Total (incl. GST)</b>
          <b className="font-mono text-ink-950">{formatRupees(total)}</b>
        </div>
        {error && <ErrorNote message={error} />}
        {create.isError && <ErrorNote message={create.error.message} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Back
          </button>
          <button type="submit" disabled={create.isPending} className="btn-royal justify-center">
            {create.isPending && <Spinner />} Send to customer
          </button>
        </div>
      </form>
    </Modal>
  );
}
