/**
 * Phase 4f: customer complaints / disputes (design pack 02 §693, §777).
 * A complaint is a row in `complaints` owned by AnexSECURE support:
 * acknowledge within 48 h, resolve within 7 days. While one is open the ticket
 * is flagged `is_disputed`, which blocks the 72 h auto-close.
 */
import { z } from 'zod';
import type { TicketStatus } from './enums';

export const COMPLAINT_CATEGORIES = ['QUALITY', 'BEHAVIOUR', 'BILLING', 'DAMAGE', 'PRIVACY', 'OTHER'] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  QUALITY: 'Work quality',
  BEHAVIOUR: 'Engineer behaviour',
  BILLING: 'Billing or charges',
  DAMAGE: 'Damage to property',
  PRIVACY: 'Privacy concern',
  OTHER: 'Something else',
};

export const COMPLAINT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

/** Customer wording. */
export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  OPEN: 'Received',
  ACKNOWLEDGED: 'Being looked into',
  RESOLVED: 'Resolved',
};

/** AnexSECURE support must acknowledge a complaint within this many hours. */
export const COMPLAINT_ACK_HOURS = 48;
/** …and resolve it within this many days of it being raised. */
export const COMPLAINT_RESOLVE_DAYS = 7;
/** A closed request can still get a complaint for this many days. */
export const COMPLAINT_AFTER_CLOSE_DAYS = 7;

/** From engineer assignment on (a visit is planned or done). CLOSED only within the window above. */
export const COMPLAINT_TICKET_STATUSES: readonly TicketStatus[] = [
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
  'COMPLETED',
  'CLOSED',
  'REOPENED',
];

/** True when the customer may raise a complaint on a request in this state. */
export function canRaiseComplaint(
  status: TicketStatus,
  closedAt: Date | string | null,
  hasOpenComplaint: boolean,
  now: Date = new Date(),
  afterCloseDays: number = COMPLAINT_AFTER_CLOSE_DAYS,
): boolean {
  if (hasOpenComplaint || !COMPLAINT_TICKET_STATUSES.includes(status)) return false;
  if (status !== 'CLOSED') return true;
  if (!closedAt) return false;
  const closed = typeof closedAt === 'string' ? new Date(closedAt) : closedAt;
  return now.getTime() - closed.getTime() <= afterCloseDays * 24 * 3600 * 1000;
}

// -----------------------------------------------------------------------------
// Requests
// -----------------------------------------------------------------------------

export const raiseComplaintSchema = z.object({
  category: z.enum(COMPLAINT_CATEGORIES, { errorMap: () => ({ message: 'Choose what the complaint is about' }) }),
  description: z
    .string()
    .trim()
    .min(20, 'Tell us what happened (at least 20 characters)')
    .max(2000),
});
export type RaiseComplaintInput = z.infer<typeof raiseComplaintSchema>;

export const acknowledgeComplaintSchema = z.object({
  /** Optional message to the customer (shown on their request). */
  note: z.string().trim().max(1000).optional(),
});
export type AcknowledgeComplaintInput = z.infer<typeof acknowledgeComplaintSchema>;

export const resolveComplaintSchema = z.object({
  resolution: z
    .string()
    .trim()
    .min(10, 'Explain how the complaint was resolved (at least 10 characters)')
    .max(2000),
});
export type ResolveComplaintInput = z.infer<typeof resolveComplaintSchema>;

export const adminComplaintListQuerySchema = z.object({
  /** UNRESOLVED = OPEN + ACKNOWLEDGED. */
  status: z.enum(['UNRESOLVED', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'ALL']).default('UNRESOLVED'),
  /** Only complaints past their acknowledge or resolve due time. */
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  /** Request no., customer, partner or words in the complaint */
  q: z.string().trim().max(100).optional(),
  category: z.enum(COMPLAINT_CATEGORIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminComplaintListQuery = z.output<typeof adminComplaintListQuerySchema>;

/** Optional dashboard window for the complaint summary (same 7 / 30 / 90 picker as the ops dashboard). */
export const complaintSummaryQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => [7, 30, 90].includes(d), 'Pick 7, 30 or 90 days')
    .optional(),
});
export type ComplaintSummaryQuery = z.output<typeof complaintSummaryQuerySchema>;

// -----------------------------------------------------------------------------
// Responses
// -----------------------------------------------------------------------------

/** What the customer sees (white-label: no partner or AnexSECURE staff names). */
export interface CustomerComplaintDto {
  id: string;
  category: ComplaintCategory;
  categoryLabel: string;
  description: string;
  status: ComplaintStatus;
  statusLabel: string;
  createdAt: string;
  acknowledgedAt: string | null;
  /** Message AnexSECURE support sent when acknowledging, if any. */
  ackNote: string | null;
  resolvedAt: string | null;
  resolution: string | null;
  /** When AnexSECURE commits to resolve it by. */
  resolveDueAt: string;
}

export interface AdminComplaintSummary {
  open: number;
  acknowledged: number;
  resolved: number;
  overdue: number;
  last30d: number;
  /** Average hours from raised to resolved, last 90 days */
  avgResolveHours: number | null;
  byCategory: Array<{ category: ComplaintCategory; label: string; count: number; unresolved: number }>;
  /** Only when the request passed ?days: complaints raised / resolved in that window (IST days). */
  period?: {
    days: number;
    raised: number;
    resolved: number;
    /** Average hours from raised to resolved, for complaints resolved in the window */
    avgResolveHours: number | null;
    /** Raised in the window, by category */
    byCategory: Array<{ category: ComplaintCategory; label: string; count: number }>;
  };
}

export interface AdminComplaintDto extends CustomerComplaintDto {
  ticketId: string;
  ticketNo: string;
  ticketStatus: TicketStatus;
  customerName: string;
  partnerName: string | null;
  engineerName: string | null;
  raisedByName: string | null;
  ownerName: string | null;
  ackDueAt: string;
  ackBreachedAt: string | null;
  resolveBreachedAt: string | null;
  /** Past the acknowledge (while OPEN) or resolve (while unresolved) due time right now. */
  overdue: boolean;
  canAcknowledge: boolean;
  canResolve: boolean;
}
