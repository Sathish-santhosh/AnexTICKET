import { z } from 'zod';
import { LANGUAGES, type Language, type ProductLine, type TicketStatus } from './enums';
import { emailSchema, indianPhoneSchema, pincodeSchema, strongPasswordSchema } from './schemas';

/**
 * Self-service screens for partners, engineers and customers:
 * the partner dashboard, the engineer's own stats and profile,
 * and account settings (name, language, password) for every role.
 */

// -----------------------------------------------------------------------------
// Partner dashboard
// -----------------------------------------------------------------------------

export interface PartnerDashboardEngineerRow {
  id: string;
  fullName: string;
  anexEngineerId: string;
  phone: string;
  verificationStatus: string;
  isActive: boolean;
  skills: ProductLine[];
  /** Requests the engineer is working on now (assigned … waiting for the customer's OTP). */
  activeJobs: number;
  completedThisMonth: number;
  completedTotal: number;
  ratingAvg: number | null;
  ratingCount: number;
  lastCompletedAt: string | null;
  /** DOB, address, emergency contact, Aadhaar and bank details are all on file. */
  profileComplete: boolean;
  createdAt: string;
  /** True until the engineer signs in with the emailed temporary password and sets their own. */
  loginPending: boolean;
  onboardingEmailSentAt: string | null;
}

export interface PartnerDashboard {
  generatedAt: string;
  company: {
    legalName: string;
    tradeName: string | null;
    tier: string;
    status: string;
    documentsValid: boolean;
    maxOpenTickets: number;
    openTicketCount: number;
    coveragePincodes: number;
  };
  engineers: {
    total: number;
    verified: number;
    pending: number;
    inactive: number;
    /** Verified, active engineers with at least one job in hand. */
    busy: number;
    /** Verified, active engineers with no job in hand. */
    free: number;
  };
  tickets: {
    active: number;
    awaitingEngineer: number;
    inField: number;
    onHold: number;
    pendingConfirmation: number;
    receivedThisMonth: number;
    completedThisMonth: number;
    completedTotal: number;
    cancelledTotal: number;
    /** Open requests whose running SLA clock is past due right now. */
    slaBreachedNow: number;
    /** Requests allocated this month that missed any SLA step. */
    slaMissedThisMonth: number;
    disputed: number;
  };
  quality: {
    ratingAvg: number | null;
    ratingCount: number;
    /** Average minutes from allocation to completion, last 90 days. */
    avgCompletionMinutes: number | null;
    /** Share of completed requests (last 90 days) that met every SLA step, 0–100. */
    onTimeRate: number | null;
  };
  byStatus: Array<{ status: TicketStatus; count: number }>;
  byProduct: Array<{ productLine: ProductLine; count: number }>;
  /** Oldest month first; `month` is YYYY-MM in IST. */
  trend: Array<{ month: string; received: number; completed: number }>;
  engineerRows: PartnerDashboardEngineerRow[];
}

// -----------------------------------------------------------------------------
// Partner company profile
// -----------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal('').transform(() => undefined));

/** Contact details the partner may change; legal identity goes through a change request. */
export const partnerContactUpdateSchema = z
  .object({
    contactEmail: emailSchema.pipe(z.string().max(255)).optional(),
    contactPhone: indianPhoneSchema.optional(),
    addressLine: optionalText(300),
    city: optionalText(100),
    state: optionalText(100),
    pincode: pincodeSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type PartnerContactUpdateInput = z.infer<typeof partnerContactUpdateSchema>;

export const PARTNER_CHANGE_FIELDS = ['LEGAL_NAME', 'TRADE_NAME', 'GSTIN', 'PAN', 'ENTITY_TYPE', 'OTHER'] as const;
export type PartnerChangeField = (typeof PARTNER_CHANGE_FIELDS)[number];
export const PARTNER_CHANGE_FIELD_LABELS: Record<PartnerChangeField, string> = {
  LEGAL_NAME: 'Legal name',
  TRADE_NAME: 'Trade name',
  GSTIN: 'GSTIN',
  PAN: 'PAN',
  ENTITY_TYPE: 'Entity type',
  OTHER: 'Something else',
};

export const partnerChangeRequestSchema = z.object({
  field: z.enum(PARTNER_CHANGE_FIELDS),
  newValue: z.string().trim().min(1, 'Enter the new value').max(200),
  reason: z.string().trim().min(5, 'Tell us why in a few words').max(500),
});
export type PartnerChangeRequestInput = z.infer<typeof partnerChangeRequestSchema>;

// -----------------------------------------------------------------------------
// Engineer stats & profile
// -----------------------------------------------------------------------------

export interface EngineerStats {
  generatedAt: string;
  activeJobs: number;
  /** Open jobs whose preferred date is today (IST). */
  todayJobs: number;
  onHold: number;
  completedToday: number;
  completedThisMonth: number;
  completedTotal: number;
  ratingAvg: number | null;
  ratingCount: number;
  /** Share of jobs reached on site within the SLA, last 90 days, 0–100. */
  onTimeRate: number | null;
  /** Average minutes from start of work to completion, last 90 days. */
  avgWorkMinutes: number | null;
  /** Oldest month first; `month` is YYYY-MM in IST. */
  trend: Array<{ month: string; completed: number }>;
  recentRatings: Array<{ ticketNo: string; stars: number; comment: string | null; ratedAt: string }>;
}

export interface EngineerProfile {
  id: string;
  anexEngineerId: string;
  employeeCode: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  verificationStatus: string;
  isActive: boolean;
  joinedAt: string;
  verifiedAt: string | null;
  skills: Array<{ productLine: ProductLine; level: string }>;
  partner: {
    name: string;
    contactPhone: string | null;
    contactEmail: string | null;
    city: string | null;
  };
  documents: Array<{
    id: string;
    docType: string;
    reviewStatus: string;
    expiresAt: string | null;
    uploadedAt: string;
  }>;
}

// -----------------------------------------------------------------------------
// Account settings (every role)
// -----------------------------------------------------------------------------

export interface AccountSettings {
  userType: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  preferredLanguage: Language;
  hasPassword: boolean;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  memberSince: string;
  /** Engineers' names are part of their verified identity: only the partner desk changes them. */
  canEditName: boolean;
}

export const accountUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(150).optional(),
    preferredLanguage: z.enum(LANGUAGES).optional(),
  })
  .refine((v) => v.fullName !== undefined || v.preferredLanguage !== undefined, {
    message: 'Nothing to update',
  });
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;

export const changePasswordSchema = z
  .object({
    /** Required when the account already has a password. */
    currentPassword: z.string().max(128).optional(),
    newPassword: strongPasswordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Choose a password different from the current one',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// -----------------------------------------------------------------------------
// Partner performance insights (charts on the partner Performance page)
// -----------------------------------------------------------------------------

export const PARTNER_INSIGHT_DAYS = [7, 30, 90] as const;
export type PartnerInsightDays = (typeof PARTNER_INSIGHT_DAYS)[number];

export interface PartnerInsights {
  generatedAt: string;
  days: number;
  /** One row per IST day, oldest first; `date` is YYYY-MM-DD. */
  daily: Array<{ date: string; received: number; completed: number }>;
  /** Customer ratings in the period, 1–5 stars. */
  ratings: Array<{ stars: number; count: number }>;
  /** Requests allocated in the period, by priority: how many missed any SLA step. */
  slaByPriority: Array<{ priority: string; total: number; missed: number }>;
  /** Requests allocated in the period, by product line. */
  byProduct: Array<{ productLine: string; count: number }>;
  /** Average minutes from allocation to completion for requests completed in the period. */
  avgCompletionMinutes: number | null;
  received: number;
  completed: number;
  returned: number;
}
