import { z } from 'zod';
import { COMPLAINT_ACK_HOURS, COMPLAINT_AFTER_CLOSE_DAYS, COMPLAINT_RESOLVE_DAYS } from './complaints';
import { PARTNER_TIERS, PRIORITIES, type PartnerTier, type Priority, type TicketStatus } from './enums';

/**
 * Phase 5: Admin operations and reports (design pack 06 §10).
 * Control centre, ops dashboard, partner scorecards, async reports, settings screens.
 */

// -----------------------------------------------------------------------------
// Configurable rules (app_settings rows). Each has a default used when the row is missing.
// -----------------------------------------------------------------------------

export const opsRulesSchema = z.object({
  /** A new request waiting for allocation longer than this needs action. */
  newWaitingMinutes: z.number().int().min(15).max(1440),
  /** SLA due within this many minutes shows as "due soon". */
  dueSoonMinutes: z.number().int().min(10).max(480),
  holdLongHours: z.number().int().min(1).max(168),
  otpPendingHours: z.number().int().min(1).max(168),
});
export type OpsRules = z.infer<typeof opsRulesSchema>;
export const DEFAULT_OPS_RULES: OpsRules = {
  newWaitingMinutes: 240,
  dueSoonMinutes: 60,
  holdLongHours: 24,
  otpPendingHours: 24,
};

export const complaintRulesSchema = z.object({
  ackHours: z.number().int().min(1).max(168),
  resolveDays: z.number().int().min(1).max(60),
  afterCloseDays: z.number().int().min(0).max(60),
});
export type ComplaintRules = z.infer<typeof complaintRulesSchema>;
export const DEFAULT_COMPLAINT_RULES: ComplaintRules = {
  ackHours: COMPLAINT_ACK_HOURS,
  resolveDays: COMPLAINT_RESOLVE_DAYS,
  afterCloseDays: COMPLAINT_AFTER_CLOSE_DAYS,
};

const weight = z.number().int().min(0).max(100);
export const scorecardRulesSchema = z
  .object({
    periodDays: z.number().int().min(7).max(365),
    minCompleted: z.number().int().min(1).max(100),
    weights: z.object({
      onTime: weight,
      rating: weight,
      firstVisitFix: weight,
      complaints: weight,
      moves: weight,
    }),
    bands: z.object({ top: weight, good: weight, watch: weight }),
  })
  .refine((r) => Object.values(r.weights).reduce((a, b) => a + b, 0) === 100, {
    message: 'Weights must add up to 100',
    path: ['weights'],
  })
  .refine((r) => r.bands.top > r.bands.good && r.bands.good > r.bands.watch, {
    message: 'Bands must go top > good > watch',
    path: ['bands'],
  });
export type ScorecardRules = z.infer<typeof scorecardRulesSchema>;
/**
 * Adapted from HLD §8.3 for the admin-first flow: there are no partner offers
 * (acceptance/response time) and reopen arrives in Phase 6.
 */
export const DEFAULT_SCORECARD_RULES: ScorecardRules = {
  periodDays: 90,
  minCompleted: 10,
  weights: { onTime: 30, rating: 25, firstVisitFix: 15, complaints: 15, moves: 15 },
  bands: { top: 80, good: 60, watch: 40 },
};

export const autoCloseRulesSchema = z.object({ closureWindowHours: z.number().int().min(12).max(720) }).passthrough();

/** app_settings keys whose value is validated before save. */
export const SETTING_VALUE_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ops_rules: opsRulesSchema,
  complaint_rules: complaintRulesSchema,
  scorecard_rules: scorecardRulesSchema,
  ticket_rules: autoCloseRulesSchema,
};

// -----------------------------------------------------------------------------
// Control centre
// -----------------------------------------------------------------------------

export const NEEDS_ACTION_REASONS = [
  'SLA_BREACHED',
  'SLA_DUE_SOON',
  'WAITING_ALLOCATION',
  'COMPLAINT_OVERDUE',
  'COMPLAINT_OPEN',
  'ON_HOLD_LONG',
  'OTP_PENDING_LONG',
] as const;
export type NeedsActionReason = (typeof NEEDS_ACTION_REASONS)[number];

export const NEEDS_ACTION_LABELS: Record<NeedsActionReason, string> = {
  SLA_BREACHED: 'SLA missed',
  SLA_DUE_SOON: 'SLA due soon',
  WAITING_ALLOCATION: 'Waiting for a partner',
  COMPLAINT_OVERDUE: 'Complaint overdue',
  COMPLAINT_OPEN: 'Open complaint',
  ON_HOLD_LONG: 'On hold too long',
  OTP_PENDING_LONG: 'Customer OTP pending',
};

export interface NeedsActionItem {
  ticketId: string;
  ticketNo: string;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  city: string;
  pincode: string;
  partnerName: string | null;
  reasons: NeedsActionReason[];
  /** The most urgent reason (first in NEEDS_ACTION_REASONS order). */
  reason: NeedsActionReason;
  reasonLabel: string;
  /** When the item became (or becomes) urgent, for sorting and "late by". */
  since: string;
}

export interface ControlCentreCounters {
  open: number;
  waitingAllocation: number;
  inField: number;
  onHold: number;
  awaitingOtp: number;
  slaBreached: number;
  slaDueSoon: number;
  disputed: number;
  complaintsOverdue: number;
  createdToday: number;
  completedToday: number;
}

export interface ControlCentreDto {
  counters: ControlCentreCounters;
  needsAction: NeedsActionItem[];
  rules: OpsRules;
  generatedAt: string;
}

// -----------------------------------------------------------------------------
// Ops dashboard (summary, India map, coverage gaps)
// -----------------------------------------------------------------------------

export const DASHBOARD_RANGES = [7, 30, 90] as const;
export const dashboardQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d) => (DASHBOARD_RANGES as readonly number[]).includes(d), 'Pick 7, 30 or 90 days')
    .default(30),
});
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export interface OpsDashboardDto {
  days: number;
  from: string;
  to: string;
  totals: {
    created: number;
    completed: number;
    cancelled: number;
    /** Completed within the complete-SLA ÷ completed (null when nothing completed). */
    slaMetPct: number | null;
    avgCompleteMinutes: number | null;
    avgRating: number | null;
    ratedCount: number;
    complaints: number;
  };
  daily: Array<{ date: string; created: number; completed: number }>;
  byPriority: Array<{ priority: Priority; created: number; breached: number }>;
  byState: Array<{ state: string; open: number; created: number; breached: number }>;
}

export interface OpsMapPoint {
  pincode: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  open: number;
  breached: number;
}

export interface OpsMapDto {
  points: OpsMapPoint[];
  partners: Array<{ id: string; name: string; latitude: number; longitude: number; radiusKm: number; tier: PartnerTier }>;
}

/** Nearest approved + active partner coverage centre to an open ticket (dashboard hover). */
export interface TicketMapNearbyPartner {
  partnerId: string;
  name: string;
  tier: PartnerTier;
  /** Straight-line km from the ticket site to the partner's nearest coverage centre. */
  distanceKm: number;
  /** Ticket sits inside that coverage radius (same rule as allocation). */
  withinRadius: boolean;
  latitude: number;
  longitude: number;
}

/** One open ticket plotted at its site, with its 5 nearest partners. */
export interface TicketMapPin {
  id: string;
  ticketNo: string;
  status: TicketStatus;
  priority: Priority;
  categoryCode: string;
  categoryName: string;
  issueName: string;
  city: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  createdAt: string;
  /** Partner the ticket is allocated to, if any. */
  partnerId: string | null;
  slaBreached: boolean;
  nearbyPartners: TicketMapNearbyPartner[];
}

export interface TicketMapDto {
  tickets: TicketMapPin[];
  /** All open tickets; `tickets` is capped at TICKET_MAP_LIMIT, newest first. */
  totalOpen: number;
}

export const TICKET_MAP_LIMIT = 500;
export const TICKET_MAP_NEARBY = 5;

export interface CoverageGapDto {
  pincode: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  /** Requests raised here in the period. */
  requests: number;
  /** Of those, still waiting for a partner. */
  waiting: number;
  /** Nearest active partner coverage centre, km (null when none within 100 km). */
  nearestPartnerKm: number | null;
}

// -----------------------------------------------------------------------------
// Partner scorecards
// -----------------------------------------------------------------------------

export const SCORE_BANDS = ['TOP', 'GOOD', 'WATCH', 'ACTION', 'NEW'] as const;
export type ScoreBand = (typeof SCORE_BANDS)[number];
export const SCORE_BAND_LABELS: Record<ScoreBand, string> = {
  TOP: 'Top performer',
  GOOD: 'Good',
  WATCH: 'Watch',
  ACTION: 'Needs action',
  NEW: 'New',
};

export interface ScorecardMetrics {
  completed: number;
  /** Reached within the reach-SLA ÷ visits reached (percent). */
  onTimePct: number | null;
  ratingAvg: number | null;
  ratedCount: number;
  /** Completed without going on hold ÷ completed (percent). */
  firstVisitFixPct: number | null;
  /** Complaints ÷ completed (percent). */
  complaintRatePct: number | null;
  complaints: number;
  /** Returned to admin or moved to another partner. */
  moves: number;
  movesRatePct: number | null;
}

export interface PartnerScorecardDto extends ScorecardMetrics {
  partnerId: string;
  partnerName: string;
  tier: PartnerTier;
  city: string | null;
  score: number | null;
  band: ScoreBand;
  bandLabel: string;
  periodDays: number;
  asOf: string;
  computedAt: string;
}

export const scorecardListQuerySchema = z.object({
  band: z.enum([...SCORE_BANDS, 'ALL'] as const).default('ALL'),
  q: z.string().trim().max(100).optional(),
});
export type ScorecardListQuery = z.infer<typeof scorecardListQuerySchema>;

export interface ScorecardListDto {
  items: PartnerScorecardDto[];
  asOf: string | null;
  rules: ScorecardRules;
}

// -----------------------------------------------------------------------------
// Reports (async exports)
// -----------------------------------------------------------------------------

export const REPORT_TYPES = ['TICKETS', 'SLA', 'COMPLAINTS', 'PARTNER_SCORECARDS'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  TICKETS: 'Service requests',
  SLA: 'SLA performance',
  COMPLAINTS: 'Complaints',
  PARTNER_SCORECARDS: 'Partner scorecards',
};
export const REPORT_FORMATS = ['XLSX', 'CSV'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export const REPORT_STATUSES = ['QUEUED', 'RUNNING', 'DONE', 'FAILED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_MAX_DAYS = 366;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const createReportSchema = z
  .object({
    type: z.enum(REPORT_TYPES),
    format: z.enum(REPORT_FORMATS).default('XLSX'),
    from: isoDate,
    to: isoDate,
  })
  .refine((r) => r.from <= r.to, { message: '"From" must be on or before "To"', path: ['from'] })
  .refine(
    (r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 < REPORT_MAX_DAYS,
    { message: `Pick at most ${REPORT_MAX_DAYS} days`, path: ['to'] },
  );
export type CreateReportInput = z.infer<typeof createReportSchema>;

export interface ReportJobDto {
  id: string;
  type: ReportType;
  typeLabel: string;
  format: ReportFormat;
  status: ReportStatus;
  from: string;
  to: string;
  rowCount: number | null;
  error: string | null;
  requestedByName: string | null;
  createdAt: string;
  finishedAt: string | null;
  fileName: string | null;
}

// -----------------------------------------------------------------------------
// Settings screens
// -----------------------------------------------------------------------------

const minutes = z.number().int().min(5).max(60 * 24 * 14);
export const updateSlaPolicySchema = z
  .object({
    assignWithinMinutes: minutes,
    reachWithinMinutes: minutes,
    completeWithinMinutes: minutes,
    reminderAfterMinutes: minutes,
    escalateAfterMinutes: minutes,
    calendar: z.enum(['ALWAYS_24X7', 'BUSINESS_HOURS']),
    expectedVersion: z.number().int().positive(),
  })
  .refine((p) => p.assignWithinMinutes <= p.reachWithinMinutes && p.reachWithinMinutes <= p.completeWithinMinutes, {
    message: 'Assign ≤ reach ≤ complete',
    path: ['reachWithinMinutes'],
  })
  .refine((p) => p.reminderAfterMinutes < p.escalateAfterMinutes, {
    message: 'Reminder must come before escalation',
    path: ['escalateAfterMinutes'],
  });
export type UpdateSlaPolicyInput = z.infer<typeof updateSlaPolicySchema>;

export const createHolidaySchema = z.object({
  date: isoDate,
  name: z.string().trim().min(2).max(150),
  /** null = national holiday. */
  stateCode: z.string().trim().toUpperCase().min(2).max(10).nullable().default(null),
});
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;

export const updateTierSchema = z.object({
  defaultMaxOpenTickets: z.number().int().min(1).max(500),
  defaultMaxRadiusKm: z.number().int().min(1).max(200),
  priorityWeight: z.number().int().min(0).max(100),
  minVerifiedEngineers: z.number().int().min(0).max(100),
  description: z.string().trim().max(300).nullable().optional(),
});
export type UpdateTierInput = z.infer<typeof updateTierSchema>;

export const updateTemplateSchema = z.object({
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(5).max(4000),
  dltTemplateId: z.string().trim().max(100).nullable().optional(),
  isActive: z.boolean(),
});
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;

export interface SlaPolicyDto {
  id: string;
  priority: Priority;
  assignWithinMinutes: number;
  reachWithinMinutes: number;
  completeWithinMinutes: number;
  reminderAfterMinutes: number;
  escalateAfterMinutes: number;
  calendar: 'ALWAYS_24X7' | 'BUSINESS_HOURS';
  version: number;
  updatedAt: string;
}

export interface HolidayDto {
  id: string;
  date: string;
  name: string;
  stateCode: string | null;
}

export interface TierDto {
  code: PartnerTier;
  name: string;
  defaultMaxOpenTickets: number;
  defaultMaxRadiusKm: number;
  priorityWeight: number;
  minVerifiedEngineers: number;
  description: string | null;
}

export interface TemplateDto {
  id: string;
  code: string;
  channel: string;
  language: string;
  version: number;
  subject: string | null;
  body: string;
  dltTemplateId: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface OpsSettingsDto {
  slaPolicies: SlaPolicyDto[];
  holidays: HolidayDto[];
  tiers: TierDto[];
  templates: TemplateDto[];
  rules: {
    ops: OpsRules;
    complaints: ComplaintRules;
    scorecard: ScorecardRules;
    closureWindowHours: number;
  };
}

export const SLA_PRIORITY_ORDER: readonly Priority[] = PRIORITIES;
export const TIER_ORDER: readonly PartnerTier[] = PARTNER_TIERS;
