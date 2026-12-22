/**
 * Phase 4c: engineer field flow (v4.0 spec §2.3 / §3).
 * ENGINEER_ASSIGNED -> ON_THE_WAY -> REACHED (GPS) -> IN_PROGRESS (before photo)
 * -> PENDING_CONFIRMATION (after photo + notes, OTP to customer) -> COMPLETED.
 * ON_HOLD pauses the visit; resuming sends the engineer back ON_THE_WAY, so every
 * (re)visit is checked in by GPS.
 */
import { z } from 'zod';
import type {
  CustomerDeviceDto,
  PreferredSlot,
  PriorityAnswers,
  SiteContactDto,
  TicketPhotoDto,
} from './customer-requests';
import type { RateCardSnapshotLine } from './customer-requests';
import { TICKET_PHOTO_MAX_BYTES, TICKET_PHOTO_MIME_TYPES } from './customer-requests';
import type { TicketQuoteDto, TicketRatingDto, TicketSlaDto } from './service-close';
import { Priority, ProductLine, TicketStatus } from './enums';

// -----------------------------------------------------------------------------
// Rules
// -----------------------------------------------------------------------------

/** The engineer must be within this distance of the site pin to mark "reached". */
export const REACH_MAX_DISTANCE_M = 300;
/** GPS fixes worse than this are refused (indoor / network-only fixes). */
export const REACH_MAX_ACCURACY_M = 200;
export const WORK_PHOTO_MAX_PER_STAGE = 10;
export const COMPLETION_OTP_DIGITS = 6;
export const COMPLETION_OTP_MAX_ATTEMPTS = 5;
export const COMPLETION_OTP_TTL_HOURS = 24;
/** Minimum gap between two completion OTP sends. */
export const COMPLETION_OTP_RESEND_SECONDS = 60;

export const WORK_PHOTO_STAGES = ['BEFORE', 'AFTER'] as const;
export type WorkPhotoStage = (typeof WORK_PHOTO_STAGES)[number];

/** Statuses an engineer works in (the "Active" tab of the job list). */
export const ENGINEER_ACTIVE_STATUSES: readonly TicketStatus[] = [
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
];
export const ENGINEER_DONE_STATUSES: readonly TicketStatus[] = ['COMPLETED', 'CLOSED', 'CANCELLED'];

/** Where BEFORE photos may be added (on site, before or during the work). */
export const BEFORE_PHOTO_STATUSES: readonly TicketStatus[] = ['REACHED', 'IN_PROGRESS'];
/** Where AFTER photos may be added. */
export const AFTER_PHOTO_STATUSES: readonly TicketStatus[] = ['IN_PROGRESS'];

export const HOLD_REASONS = [
  'PARTS_REQUIRED',
  'REVISIT_REQUIRED',
  'CUSTOMER_ABSENT',
  'SITE_NOT_ACCESSIBLE',
  'OTHER',
] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

export const HOLD_REASON_LABELS: Record<HoldReason, string> = {
  PARTS_REQUIRED: 'Parts required',
  REVISIT_REQUIRED: 'Revisit required',
  CUSTOMER_ABSENT: 'Customer not available',
  SITE_NOT_ACCESSIBLE: 'Site not accessible',
  OTHER: 'Other',
};

/** Engineer app wording for each status. */
export const ENGINEER_STATUS_LABELS: Record<TicketStatus, string> = {
  CREATED: 'Created',
  ADMIN_TRIAGE: 'With AnexSECURE',
  ALLOCATED: 'Allocated',
  ENGINEER_ASSIGNED: 'New job',
  ON_THE_WAY: 'On the way',
  REACHED: 'At site',
  IN_PROGRESS: 'Working',
  ON_HOLD: 'On hold',
  PENDING_CONFIRMATION: 'Waiting for customer OTP',
  COMPLETED: 'Completed',
  CLOSED: 'Closed',
  REOPENED: 'Reopened',
  CANCELLED: 'Cancelled',
};

export const ENGINEER_JOB_ACTIONS = [
  'START_TRAVEL',
  'MARK_REACHED',
  'START_WORK',
  'HOLD',
  'RESUME',
  'SUBMIT_COMPLETION',
  'RESEND_OTP',
  'CONFIRM_OTP',
  'CREATE_QUOTE',
  'WITHDRAW_QUOTE',
  'ADD_BEFORE_PHOTO',
  'ADD_AFTER_PHOTO',
] as const;
export type EngineerJobAction = (typeof ENGINEER_JOB_ACTIONS)[number];

/** Great-circle distance in metres (haversine). */
export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const R = 6371008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// -----------------------------------------------------------------------------
// Requests
// -----------------------------------------------------------------------------

const expectedVersion = z.number().int().min(1).optional();

export const engineerJobListQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'DONE', 'ALL']).default('ACTIVE'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type EngineerJobListQuery = z.infer<typeof engineerJobListQuerySchema>;

export const engineerStepSchema = z.object({ expectedVersion });
export type EngineerStepInput = z.infer<typeof engineerStepSchema>;

export const markReachedSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** Browser-reported accuracy radius in metres. */
  accuracyM: z.number().min(0).max(100000).optional(),
  expectedVersion,
});
export type MarkReachedInput = z.infer<typeof markReachedSchema>;

export const holdJobSchema = z.object({
  reason: z.enum(HOLD_REASONS),
  note: z.string().trim().min(5, 'Add a short note for the customer and desk').max(500),
  expectedVersion,
});
export type HoldJobInput = z.infer<typeof holdJobSchema>;

export const submitCompletionSchema = z.object({
  workNotes: z.string().trim().min(10, 'Describe the work done (at least 10 characters)').max(2000),
  expectedVersion,
});
export type SubmitCompletionInput = z.infer<typeof submitCompletionSchema>;

export const presignWorkPhotoSchema = z.object({
  stage: z.enum(WORK_PHOTO_STAGES),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(TICKET_PHOTO_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(TICKET_PHOTO_MAX_BYTES, 'Photos must be 10 MB or smaller'),
});
export type PresignWorkPhotoInput = z.infer<typeof presignWorkPhotoSchema>;

export const completionOtpSchema = z.object({
  otp: z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{${COMPLETION_OTP_DIGITS}}$`), `Enter the ${COMPLETION_OTP_DIGITS}-digit code`),
});
export type CompletionOtpInput = z.infer<typeof completionOtpSchema>;

export const adminCompletionOverrideSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why the customer OTP is being overridden').max(500),
});
export type AdminCompletionOverrideInput = z.infer<typeof adminCompletionOverrideSchema>;

// -----------------------------------------------------------------------------
// Responses
// -----------------------------------------------------------------------------

export interface WorkPhotoDto extends TicketPhotoDto {
  stage: WorkPhotoStage;
}

export interface EngineerJobSummary {
  id: string;
  ticketNo: string;
  productLine: ProductLine;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  statusLabel: string;
  siteLabel: string;
  city: string;
  pincode: string;
  preferredDate: string;
  preferredSlot: PreferredSlot;
  lastActionAt: string;
  sla: TicketSlaDto;
}

export interface EngineerJobTimelineEntry {
  id: string;
  status: TicketStatus | null;
  label: string;
  note: string | null;
  at: string;
}

export interface EngineerJobDetail extends EngineerJobSummary {
  description: string;
  priorityAnswers: PriorityAnswers;
  customer: { fullName: string; phone: string | null; companyName: string | null };
  site: {
    label: string;
    addressLine: string;
    landmark: string | null;
    city: string;
    state: string;
    pincode: string;
    latitude: number;
    longitude: number;
    contacts: SiteContactDto[];
  };
  device: CustomerDeviceDto | null;
  issuePhotos: TicketPhotoDto[];
  workPhotos: WorkPhotoDto[];
  timeline: EngineerJobTimelineEntry[];
  hold: { reason: HoldReason; reasonLabel: string; note: string | null } | null;
  workNotes: string | null;
  reachedDistanceM: number | null;
  completionOtp: {
    sentAt: string;
    expiresAt: string;
    attemptsLeft: number;
    /** Seconds until "Resend OTP" is allowed again. */
    resendInSeconds: number;
  } | null;
  version: number;
  actions: EngineerJobAction[];
  /** Rate card the customer accepted: the only prices a RATE_CARD quote line may use. */
  rateCard: RateCardSnapshotLine[];
  quotes: TicketQuoteDto[];
  rating: TicketRatingDto | null;
}

/** Returned by submit-completion / resend-otp. devPreviewOtp only outside production. */
export interface CompletionOtpSentResponse {
  job: EngineerJobDetail;
  maskedPhone: string | null;
  devPreviewOtp?: string;
}

/** Customer-facing completion state (white-label: no partner fields). */
export interface CustomerCompletionDto {
  /** True while the request waits for the customer's OTP. */
  awaitingOtp: boolean;
  attemptsLeft: number;
  expiresAt: string | null;
  workNotes: string | null;
  completedAt: string | null;
  /** How it was confirmed: by the customer's OTP or by AnexSECURE support. */
  confirmedBy: 'CUSTOMER_OTP' | 'ADMIN_OVERRIDE' | null;
}
