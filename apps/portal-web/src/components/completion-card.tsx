'use client';

import React, { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { COMPLETION_OTP_DIGITS, type CustomerTicketDetail } from '@anexticket/shared';
import { ErrorNote, Field, formatDate, Spinner } from '@/components/portal-ui';
import { useConfirmCompletion } from '@/lib/customer-api';

const OTP_PATTERN = new RegExp(`^\\d{${COMPLETION_OTP_DIGITS}}$`);

/**
 * Customer completion step (Phase 4c): enter the SMS code to confirm the visit,
 * or see that it was completed. White-label: AnexSECURE wording only.
 */
export function CompletionCard({ ticket }: { ticket: CustomerTicketDetail }) {
  const confirm = useConfirmCompletion(ticket.id);
  const [otp, setOtp] = useState('');
  const c = ticket.completion;
  if (!c) return null;

  if (!c.awaitingOtp) {
    return (
      <section className="flex items-start gap-3 rounded-3xl bg-tealBrand-50 p-5 ring-1 ring-tealBrand-100" aria-live="polite">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-tealBrand-700" aria-hidden="true" />
        <div className="min-w-0 text-sm text-ink-700">
          <b className="text-ink-950">Service completed</b>
          {c.completedAt && <span> on {formatDate(c.completedAt, true)}</span>}
          {c.confirmedBy === 'ADMIN_OVERRIDE' && <span> · confirmed by AnexSECURE support</span>}
          {c.workNotes && <p className="mt-1 whitespace-pre-line text-xs">Work done: {c.workNotes}</p>}
        </div>
      </section>
    );
  }

  const locked = c.attemptsLeft === 0;
  const valid = OTP_PATTERN.test(otp);
  return (
    <section className="glass-panel border-l-4 border-brandOrange p-5 sm:p-6" aria-labelledby="confirm-title">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brandOrange-50 text-brandOrange">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id="confirm-title" className="text-base font-bold text-ink-950">
            Confirm the work is done
          </h2>
          <p className="mt-0.5 text-sm text-ink-700">
            We sent a {COMPLETION_OTP_DIGITS}-digit code by SMS. Check the work first, then enter the code here or share it with
            the engineer on site. <b className="text-ink-950">Do not share it if the work is not done.</b>
          </p>
        </div>
      </div>
      {c.workNotes && (
        <div className="mt-4 rounded-2xl bg-canvas-muted p-3.5 text-xs text-ink-700">
          <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">Work done</div>
          <p className="mt-1 whitespace-pre-line">{c.workNotes}</p>
        </div>
      )}
      {locked ? (
        <div className="mt-4">
          <ErrorNote message="Too many wrong codes. AnexSECURE support will call you to confirm this visit." />
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) confirm.mutate(otp, { onSettled: () => setOtp('') });
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
          noValidate
        >
          <div className="sm:w-64">
            <Field label="Completion code" hint={`${c.attemptsLeft} attempt${c.attemptsLeft === 1 ? '' : 's'} left`}>
              {(p) => (
                <input
                  {...p}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={COMPLETION_OTP_DIGITS}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  className="input-light min-h-[48px] font-mono text-lg tracking-[0.4em]"
                  placeholder={'•'.repeat(COMPLETION_OTP_DIGITS)}
                />
              )}
            </Field>
          </div>
          <button type="submit" disabled={!valid || confirm.isPending} className="btn-royal min-h-[48px] justify-center">
            {confirm.isPending ? <Spinner /> : <KeyRound className="h-4 w-4" />} Confirm completion
          </button>
        </form>
      )}
      {confirm.isError && (
        <div className="mt-2">
          <ErrorNote message={confirm.error.message} />
        </div>
      )}
      {c.expiresAt && !locked && (
        <p className="mt-2 text-[11px] text-ink-500">Code valid till {formatDate(c.expiresAt, true)}</p>
      )}
    </section>
  );
}
