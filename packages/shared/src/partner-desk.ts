/**
 * Phase 4b: partner desk (Authorized Service Desk) requests and engineer assignment.
 * A partner sees only requests AnexSECURE allocated to it; after allocation it
 * gets the customer contact and site needed for the visit (v4.0 spec §2.3).
 */
import { z } from 'zod';
import type {
  CustomerDeviceDto,
  PreferredSlot,
  PriorityAnswers,
  SiteContactDto,
  TicketPhotoDto,
} from './customer-requests';
import { Priority, ProductLine, TicketStatus } from './enums';
import { productLineCodeSchema } from './schemas';
import type { HoldReason, WorkPhotoDto } from './field-flow';
import type { TicketQuoteDto, TicketRatingDto, TicketSlaDto } from './service-close';

/** Statuses in which the partner may (re)pick the engineer. Change after assignment comes in Phase 4e. */
export const ENGINEER_ASSIGNABLE_STATUSES: readonly TicketStatus[] = ['ALLOCATED'];

export const PARTNER_TICKET_FILTERS = [
  'ACTIVE',
  'ALLOCATED',
  'ENGINEER_ASSIGNED',
  'DONE',
  'ALL',
] as const;
export type PartnerTicketFilter = (typeof PARTNER_TICKET_FILTERS)[number];

/** What each filter means on the desk. */
export const PARTNER_TICKET_FILTER_STATUSES: Record<
  Exclude<PartnerTicketFilter, 'ALL'>,
  readonly TicketStatus[]
> = {
  ACTIVE: [
    'ALLOCATED',
    'ENGINEER_ASSIGNED',
    'ON_THE_WAY',
    'REACHED',
    'IN_PROGRESS',
    'ON_HOLD',
    'PENDING_CONFIRMATION',
  ],
  ALLOCATED: ['ALLOCATED'],
  ENGINEER_ASSIGNED: ['ENGINEER_ASSIGNED'],
  DONE: ['COMPLETED', 'CLOSED', 'CANCELLED'],
};

/** Partner desk wording for each status (internal; customers see CUSTOMER_STATUS_LABELS). */
export const PARTNER_STATUS_LABELS: Record<TicketStatus, string> = {
  CREATED: 'Created',
  ADMIN_TRIAGE: 'With AnexSECURE',
  ALLOCATED: 'Assign an engineer',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  ON_THE_WAY: 'Engineer on the way',
  REACHED: 'Engineer on site',
  IN_PROGRESS: 'Work in progress',
  ON_HOLD: 'On hold',
  PENDING_CONFIRMATION: 'Awaiting customer OTP',
  COMPLETED: 'Completed',
  CLOSED: 'Closed',
  REOPENED: 'Reopened',
  CANCELLED: 'Cancelled',
};

// -----------------------------------------------------------------------------
// Requests
// -----------------------------------------------------------------------------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const partnerTicketListQuerySchema = z
  .object({
    status: z.enum(PARTNER_TICKET_FILTERS).default('ACTIVE'),
    /** Ticket no, city, pincode or customer name. */
    q: z.string().trim().max(100).optional(),
    priority: z.enum(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']).optional(),
    productLine: productLineCodeSchema.optional(),
    /** An engineer id, or UNASSIGNED for requests with no engineer yet. */
    engineerId: z.union([z.string().uuid(), z.literal('UNASSIGNED')]).optional(),
    /** BREACHED: the running SLA clock is past due. MISSED: any SLA step was missed. */
    sla: z.enum(['BREACHED', 'MISSED']).optional(),
    /** Allocation date range (IST), inclusive. */
    from: isoDate.optional(),
    to: isoDate.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: '"From" must be on or before "To"', path: ['to'] });
export type PartnerTicketListQuery = z.infer<typeof partnerTicketListQuerySchema>;

export const assignEngineerSchema = z.object({
  engineerId: z.string().uuid('Choose an engineer'),
  /** Ticket version the desk was looking at; a newer one means someone else acted. */
  expectedVersion: z.number().int().min(1).optional(),
});
export type AssignEngineerInput = z.infer<typeof assignEngineerSchema>;

// -----------------------------------------------------------------------------
// Responses (partner desk only)
// -----------------------------------------------------------------------------

export interface PartnerTicketEngineer {
  id: string;
  fullName: string;
  anexEngineerId: string;
  phone: string;
}

export interface PartnerTicketSummary {
  id: string;
  ticketNo: string;
  productLine: ProductLine;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  statusLabel: string;
  city: string;
  pincode: string;
  preferredDate: string;
  preferredSlot: PreferredSlot;
  allocatedAt: string | null;
  /** Minutes since AnexSECURE allocated it to you. */
  minutesSinceAllocation: number | null;
  engineer: PartnerTicketEngineer | null;
  sla: TicketSlaDto;
  /** Phase 4f: the customer has an open complaint (flag only; the text stays with AnexSECURE). */
  disputed: boolean;
}

export interface PartnerTicketTimelineEntry {
  id: string;
  status: TicketStatus | null;
  label: string;
  note: string | null;
  at: string;
}

/** A verified, active engineer of the company, flagged with the skill this request needs. */
export interface AssignableEngineer {
  id: string;
  fullName: string;
  anexEngineerId: string;
  hasSkill: boolean;
  /** Requests this engineer is already working on (ENGINEER_ASSIGNED … PENDING_CONFIRMATION). */
  activeJobs: number;
  city: string | null;
  pincode: string | null;
  experienceYears: number | null;
  /** Completed or closed requests, all time. */
  completedTotal: number;
  /** Average customer rating (1–5) on rated jobs, or null when none yet. */
  ratingAvg: number | null;
  /**
   * Straight-line km to this site, from the best position we know: the site of the job the
   * engineer is on now, else their home pincode when it is one of your coverage areas,
   * else your nearest coverage centre. Null when none of those is known.
   */
  distanceKm: number | null;
  distanceFrom: 'CURRENT_JOB' | 'HOME_AREA' | 'BASE' | null;
}

export interface PartnerTicketDetail extends PartnerTicketSummary {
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
  photos: TicketPhotoDto[];
  timeline: PartnerTicketTimelineEntry[];
  /** AnexSECURE's note when allocating. */
  allocationNote: string | null;
  version: number;
  canAssignEngineer: boolean;
  /** Phase 4e: swap the engineer (before on-site work, or while on hold). */
  canChangeEngineer: boolean;
  /** Phase 4e: hand the request back to AnexSECURE (before the visit begins). */
  canReturnToAdmin: boolean;
  /** Filled while the engineer can be (re)picked; the current engineer is left out. */
  assignableEngineers: AssignableEngineer[];
  /** What the engineer did on site (Phase 4c). */
  field: PartnerFieldVisitDto;
  quotes: TicketQuoteDto[];
  rating: TicketRatingDto | null;
}

export interface PartnerFieldVisitDto {
  workPhotos: WorkPhotoDto[];
  hold: { reason: HoldReason; reasonLabel: string; note: string | null } | null;
  workNotes: string | null;
  reachedAt: string | null;
  reachedDistanceM: number | null;
  completionOtpSentAt: string | null;
  completedAt: string | null;
  /** CUSTOMER_OTP, or ADMIN_OVERRIDE when AnexSECURE support confirmed it. */
  confirmedBy: 'CUSTOMER_OTP' | 'ADMIN_OVERRIDE' | null;
}
