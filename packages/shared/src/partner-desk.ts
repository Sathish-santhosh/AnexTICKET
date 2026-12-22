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

export const partnerTicketListQuerySchema = z.object({
  status: z.enum(PARTNER_TICKET_FILTERS).default('ACTIVE'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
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
  /** Filled while the engineer can be (re)picked. */
  assignableEngineers: AssignableEngineer[];
}
