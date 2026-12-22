/**
 * Phase 4d: quotes for extra work, customer rating, 72 h auto-close and SLA clocks.
 * - Quote: optional. Work covered by the accepted rate card needs none; extra parts
 *   or labour need a quote the customer approves. Amounts are paise, GST included.
 * - Rating: 1–5 stars after COMPLETED closes the request (COMPLETED -> CLOSED);
 *   without a rating the system closes it 72 h after completion.
 * - SLA: due times per priority from `sla_policies`, measured from creation;
 *   CRITICAL/HIGH run 24x7, NORMAL/LOW on business hours (IST) minus national holidays.
 */
import { z } from 'zod';
import type { RateCardUnit } from './customer-requests';
import { TicketStatus } from './enums';

// -----------------------------------------------------------------------------
// SLA
// -----------------------------------------------------------------------------

export const SLA_STAGES = ['ASSIGN', 'REACH', 'COMPLETE'] as const;
export type SlaStage = (typeof SLA_STAGES)[number];

export const SLA_STAGE_LABELS: Record<SlaStage, string> = {
  ASSIGN: 'Engineer assigned',
  REACH: 'Engineer on site',
  COMPLETE: 'Work done',
};

/**
 * The SLA milestone a request is currently racing, or null when none is running.
 * `reached`: the engineer already checked in once, so a follow-up visit after
 * ON_HOLD (back to ON_THE_WAY) races the completion clock, not the reach clock.
 */
export function slaStageForStatus(status: TicketStatus, reached = false): SlaStage | null {
  switch (status) {
    case 'CREATED':
    case 'ADMIN_TRIAGE':
    case 'ALLOCATED':
    case 'REOPENED':
      return 'ASSIGN';
    case 'ENGINEER_ASSIGNED':
    case 'ON_THE_WAY':
      return reached ? 'COMPLETE' : 'REACH';
    case 'REACHED':
    case 'IN_PROGRESS':
    case 'ON_HOLD':
      return 'COMPLETE';
    default:
      return null;
  }
}

/** Internal SLA view (admin, partner desk, engineer). Never sent to customers. */
export interface TicketSlaDto {
  stage: SlaStage | null;
  stageLabel: string | null;
  dueAt: string | null;
  /** Minutes to the due time; negative once late. Null when no clock runs. */
  minutesLeft: number | null;
  /** The running clock is past due. */
  breached: boolean;
  /** Every milestone that was (or is) late. */
  breachedStages: SlaStage[];
  /** ON_HOLD stops the completion clock; it resumes with the remaining time. */
  paused: boolean;
}

// -----------------------------------------------------------------------------
// Quote
// -----------------------------------------------------------------------------

export const QUOTE_LINE_KINDS = ['RATE_CARD', 'PART', 'LABOUR'] as const;
export type QuoteLineKind = (typeof QUOTE_LINE_KINDS)[number];

export const QUOTE_LINE_KIND_LABELS: Record<QuoteLineKind, string> = {
  RATE_CARD: 'Rate card',
  PART: 'Part',
  LABOUR: 'Labour',
};

export const QUOTE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  PENDING: 'Waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
  WITHDRAWN: 'Withdrawn',
};

/** A quote is raised while the work is in progress. */
export const QUOTABLE_STATUSES: readonly TicketStatus[] = ['IN_PROGRESS'];
export const QUOTE_MAX_LINES = 20;
export const QUOTE_LINE_MAX_QTY = 100;
/** ₹5,00,000 per unit. */
export const QUOTE_LINE_MAX_UNIT_PAISE = 50_000_000;

const quantity = z.number().int().min(1).max(QUOTE_LINE_MAX_QTY);

export const quoteLineInputSchema = z.discriminatedUnion('kind', [
  /** Price comes from the rate card the customer accepted; the engineer cannot change it. */
  z.object({ kind: z.literal('RATE_CARD'), code: z.string().trim().min(1).max(80), quantity }),
  z.object({
    kind: z.literal('PART'),
    name: z.string().trim().min(2, 'Name the part').max(150),
    quantity,
    unitPricePaise: z.number().int().min(100, 'At least ₹1').max(QUOTE_LINE_MAX_UNIT_PAISE),
  }),
  z.object({
    kind: z.literal('LABOUR'),
    name: z.string().trim().min(2, 'Describe the labour').max(150),
    quantity,
    unitPricePaise: z.number().int().min(100, 'At least ₹1').max(QUOTE_LINE_MAX_UNIT_PAISE),
  }),
]);
export type QuoteLineInput = z.infer<typeof quoteLineInputSchema>;

export const createQuoteSchema = z.object({
  lines: z.array(quoteLineInputSchema).min(1, 'Add at least one line').max(QUOTE_MAX_LINES),
  note: z.string().trim().max(500).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;

export const rejectQuoteSchema = z.object({
  reason: z.string().trim().min(5, 'Tell us why in a few words').max(500),
});
export type RejectQuoteInput = z.infer<typeof rejectQuoteSchema>;

export interface QuoteLineDto {
  kind: QuoteLineKind;
  code: string | null;
  name: string;
  unit: RateCardUnit | null;
  quantity: number;
  unitPricePaise: number;
  amountPaise: number;
}

/** Same shape for customer, engineer, partner and admin (no partner fields). */
export interface TicketQuoteDto {
  id: string;
  quoteNo: number;
  status: QuoteStatus;
  statusLabel: string;
  lines: QuoteLineDto[];
  totalPaise: number;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
}

// -----------------------------------------------------------------------------
// Rating and close
// -----------------------------------------------------------------------------

export const AUTO_CLOSE_HOURS = 72;
/** Ratings at or below this are flagged to AnexSECURE operations. */
export const LOW_RATING_MAX_STARS = 2;

export const rateTicketSchema = z.object({
  stars: z.number().int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  comment: z.string().trim().max(1000).optional(),
});
export type RateTicketInput = z.infer<typeof rateTicketSchema>;

export const CLOSE_REASONS = ['RATED', 'AUTO_72H'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export interface TicketRatingDto {
  stars: number;
  comment: string | null;
  ratedAt: string;
}
