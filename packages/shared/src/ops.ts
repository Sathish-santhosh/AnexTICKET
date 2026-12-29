import { z } from 'zod';
import { COMPLAINT_ACK_HOURS, COMPLAINT_AFTER_CLOSE_DAYS, COMPLAINT_RESOLVE_DAYS } from './complaints';
import { PARTNER_TIERS, PRIORITIES, type PartnerTier, type Priority, type ProductLineOption, type TicketStatus } from './enums';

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

/** IST business calendar used by Normal / Low priority SLA clocks. Days: 0 = Sunday … 6 = Saturday. */
export const businessHoursSchema = z
  .object({
    timezone: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
    startHour: z.number().int().min(0, 'Opening hour is 0–23').max(23, 'Opening hour is 0–23'),
    endHour: z.number().int().min(1, 'Closing hour is 1–24').max(24, 'Closing hour is 1–24'),
    workingDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one working day'),
  })
  .refine((v) => v.startHour < v.endHour, { message: 'Closing time must be after opening time', path: ['endHour'] });
export type BusinessHoursSetting = z.infer<typeof businessHoursSchema>;

/** Partner ranking weights (each 0–1, together 1). */
export const dispatchWeightsSchema = z
  .object({
    distance: z.number().min(0).max(1),
    rating: z.number().min(0).max(1),
    acceptance: z.number().min(0).max(1),
    capacity: z.number().min(0).max(1),
    tier: z.number().min(0).max(1),
  })
  .refine((v) => Math.abs(v.distance + v.rating + v.acceptance + v.capacity + v.tier - 1) < 0.011, {
    message: 'The five weights must add up to 100%',
  });
export type DispatchWeightsSetting = z.infer<typeof dispatchWeightsSchema>;

/** Request lifecycle knobs. closureWindowHours drives auto-close; other keys are kept as-is. */
export const ticketRulesSchema = z
  .object({
    closureWindowHours: z.number().int().min(12, 'At least 12 hours').max(720, 'At most 720 hours (30 days)'),
    reachedRadiusMeters: z.number().int().min(50).max(2000).optional(),
    completionOtpExpiryMinutes: z.number().int().min(5).max(240).optional(),
    completionOtpMaxAttempts: z.number().int().min(1).max(10).optional(),
    autoCompleteAfterHours: z.number().int().min(12).max(720).optional(),
    reopenWindowDays: z.number().int().min(1).max(60).optional(),
    reopenPartnerResponseHours: z.number().int().min(1).max(72).optional(),
    hidePartnerIdentityFromCustomer: z.boolean().optional(),
    customerWhiteLabelBrand: z.string().trim().min(2).max(60).optional(),
  })
  .passthrough();

/** app_settings keys whose value is validated before save. */
export const SETTING_VALUE_SCHEMAS: Record<string, z.ZodTypeAny> = {
  ops_rules: opsRulesSchema,
  complaint_rules: complaintRulesSchema,
  scorecard_rules: scorecardRulesSchema,
  ticket_rules: ticketRulesSchema,
  business_hours: businessHoursSchema,
  dispatch_weights: dispatchWeightsSchema,
};

/**
 * Keys with their own screen and safety checks (e.g. a range in use can't be removed).
 * The generic "update setting" route refuses them.
 */
export const MANAGED_SETTING_KEYS: Readonly<Record<string, string>> = {
  service_ranges: 'Settings → Partner tiers & range',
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
  SLA_BREACHED: 'Target missed',
  SLA_DUE_SOON: 'Near target',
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
  /** Due time of the running target-time clock (null when no clock runs or it is paused). */
  dueAt?: string | null;
  /** Which milestone that clock is for, e.g. "Reach site". */
  stageLabel?: string | null;
}

/** An open request whose running target-time clock ends soonest (not late yet). */
export interface UpcomingDeadlineItem {
  ticketId: string;
  ticketNo: string;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  city: string;
  pincode: string;
  partnerName: string | null;
  stageLabel: string | null;
  dueAt: string;
  minutesLeft: number;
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
  /** Split of inField: partner has it, no engineer yet (ALLOCATED) */
  withPartner?: number;
  /** Split of inField: engineer assigned or travelling */
  onTheWay?: number;
  /** Split of inField: engineer reached or working */
  onSite?: number;
}

export interface ControlCentreDto {
  counters: ControlCentreCounters;
  needsAction: NeedsActionItem[];
  /** Up to 6 open requests whose target time ends within the next 24 h, soonest first. */
  upcoming?: UpcomingDeadlineItem[];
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

/** New vs completed trend grouping: how many buckets each one shows is fixed (see TREND_BUCKET_SPAN). */
export const TREND_BUCKETS = ['day', 'week', 'month', 'year'] as const;
export type TrendBucket = (typeof TREND_BUCKETS)[number];
export const TREND_BUCKET_SPAN: Record<TrendBucket, number> = { day: 30, week: 12, month: 12, year: 5 };
export const dashboardTrendQuerySchema = z.object({
  bucket: z.enum(TREND_BUCKETS).default('day'),
});
export type DashboardTrendQuery = z.infer<typeof dashboardTrendQuerySchema>;

export interface OpsTrendDto {
  bucket: TrendBucket;
  /** Buckets oldest first; `start` is the bucket's first IST day (YYYY-MM-DD; weeks start Monday). */
  points: Array<{ start: string; created: number; completed: number }>;
  totals: { created: number; completed: number };
}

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
  /** Where the period's requests stand now */
  byStatus: Array<{ status: string; count: number }>;
  /** Requests per product line in the period */
  byProduct: Array<{ code: string; created: number; completed: number }>;
  /** Requests per tier of the partner they went to (UNASSIGNED when none yet) */
  byTier: Array<{ tier: string; count: number }>;
  /** Star ratings given in the period, 1 to 5 */
  ratings: Array<{ stars: number; count: number }>;
  /** Busiest partners in the period */
  topPartners: Array<{ partnerId: string; name: string; tier: string; assigned: number; completed: number; breached: number; avgRating: number | null }>;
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
  /** Partner's contact line for a quick call / email from the map (admin only). */
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  /** Open requests the partner holds right now (load at a glance). */
  openJobs?: number;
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
  name: z.string().trim().min(2, 'Tier name is required').max(80).optional(),
  defaultMaxOpenTickets: z.number({ invalid_type_error: 'Enter a number' }).int().min(1, 'At least 1 open request').max(500),
  defaultMaxRadiusKm: z.number({ invalid_type_error: 'Enter a number' }).int().min(1, 'At least 1 km').max(500),
  priorityWeight: z.number({ invalid_type_error: 'Enter a number' }).int().min(0).max(100, 'Weight is 0–100'),
  minVerifiedEngineers: z.number({ invalid_type_error: 'Enter a number' }).int().min(0).max(100),
  description: z.string().trim().max(300).nullable().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTierInput = z.infer<typeof updateTierSchema>;

export const createTierSchema = updateTierSchema.extend({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{0,19}$/, 'Code: 1–20 capital letters, digits or _ (starts with a letter), e.g. D or PLATINUM'),
  name: z.string().trim().min(2, 'Tier name is required').max(80),
});
export type CreateTierInput = z.infer<typeof createTierSchema>;

/** One service range option (km) and how many partners use it. */
export interface ServiceRangeDto {
  km: number;
  partners: number;
}

export const addServiceRangeSchema = z.object({
  km: z.number({ invalid_type_error: 'Enter the range in km' }).int('Whole kilometres only').min(1, 'At least 1 km').max(500, 'At most 500 km'),
});
export type AddServiceRangeInput = z.infer<typeof addServiceRangeSchema>;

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
  sortOrder: number;
  isActive: boolean;
  /** Partners on this tier and certificates issued with it; either above zero blocks deleting. */
  usage: { partners: number; certificates: number };
  deletable: boolean;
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

// ---------------------------------------------------------------------------
// Admin-managed product lines (Settings → Products)
// ---------------------------------------------------------------------------

/** Where a product line is in use. Any count above zero blocks deleting the line. */
export interface ProductLineUsage {
  partners: number;
  engineers: number;
  requests: number;
  customerDevices: number;
  deviceTypes: number;
  rateCardItems: number;
}

export interface ProductLineIssueTypeDto {
  code: string;
  name: string;
  defaultPriority: Priority;
  isActive: boolean;
  /** Requests raised with this issue; above zero blocks deleting the issue. */
  requests: number;
}

export interface ProductLineAdminDto extends ProductLineOption {
  id: string;
  usage: ProductLineUsage;
  /** True when every usage count is zero, so the line can be deleted outright. */
  deletable: boolean;
  issueTypes: ProductLineIssueTypeDto[];
}

/** Sum of every usage count, for "in use by N records" messages. */
export function productLineUsageTotal(u: ProductLineUsage): number {
  return u.partners + u.engineers + u.requests + u.customerDevices + u.deviceTypes + u.rateCardItems;
}

export const createProductLineSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{1,19}$/, 'Code: 2–20 capital letters, digits or _ (starts with a letter), e.g. PA_SYSTEM'),
  name: z.string().trim().min(2, 'Name is required').max(120),
  shortName: z.string().trim().max(40).optional(),
  description: z.string().trim().max(400).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});
export type CreateProductLineInput = z.infer<typeof createProductLineSchema>;

export const updateProductLineSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(120),
  shortName: z.string().trim().max(40).nullable().optional(),
  description: z.string().trim().max(400).nullable().optional(),
  sortOrder: z.number().int().min(0).max(999),
  isActive: z.boolean(),
});
export type UpdateProductLineInput = z.infer<typeof updateProductLineSchema>;

export const createIssueTypeSchema = z.object({
  name: z.string().trim().min(3, 'Describe the issue in a few words').max(150),
  defaultPriority: z.enum(PRIORITIES).default('NORMAL'),
});
export type CreateIssueTypeInput = z.infer<typeof createIssueTypeSchema>;

export const updateIssueTypeSchema = z.object({
  name: z.string().trim().min(3).max(150),
  defaultPriority: z.enum(PRIORITIES),
  isActive: z.boolean(),
});
export type UpdateIssueTypeInput = z.infer<typeof updateIssueTypeSchema>;

export interface OpsSettingsDto {
  productLines: ProductLineAdminDto[];
  serviceRanges: ServiceRangeDto[];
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
