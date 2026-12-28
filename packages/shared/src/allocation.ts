/**
 * Phase 4a: admin-first partner allocation (v4.0 spec §2.2).
 * AnexSECURE Operations searches verified partners near a request and
 * explicitly allocates it (ADMIN_TRIAGE -> ALLOCATED). Admin-only contracts:
 * nothing here may ever be sent to a customer (white-label rule).
 */
import { z } from 'zod';
import { PartnerTier, Priority, ProductLine, TicketStatus } from './enums';

/**
 * Default search rings around the customer's site, in km. The live list is the admin's
 * service range options (Settings → Partner tiers & range), passed in where known.
 */
export const ALLOCATION_RINGS_KM = [10, 25, 50] as const;
export type AllocationRingKm = number;
export const ALLOCATION_MAX_RING_KM: AllocationRingKm = 50;

/** Smallest ring that contains the distance, or null when beyond the outer ring. */
export function ringForDistanceKm(distanceKm: number, rings: readonly number[] = ALLOCATION_RINGS_KM): AllocationRingKm | null {
  return [...rings].sort((a, b) => a - b).find((r) => distanceKm <= r) ?? null;
}

/** Statuses an admin may allocate from (REOPENED re-allocation comes with reopen, Phase 5). */
export const ALLOCATABLE_STATUSES: readonly TicketStatus[] = ['ADMIN_TRIAGE'];

/** Statuses in which a ticket holds one unit of its partner's capacity. */
export const PARTNER_CAPACITY_STATUSES: readonly TicketStatus[] = [
  'ALLOCATED',
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
];

/** Why a nearby partner cannot take this request. Several may apply at once. */
export const INELIGIBLE_REASONS = [
  'NOT_APPROVED',
  'NOT_ACTIVE',
  'DOCUMENTS_INVALID',
  'NO_SERVICE_FOR_PRODUCT',
  'OUTSIDE_SERVICE_RADIUS',
  'AT_CAPACITY',
  'NO_VERIFIED_ENGINEER',
  'BLOCKED_FOR_CUSTOMER',
] as const;
export type IneligibleReason = (typeof INELIGIBLE_REASONS)[number];

export const INELIGIBLE_REASON_LABELS: Record<IneligibleReason, string> = {
  NOT_APPROVED: 'Not approved',
  NOT_ACTIVE: 'Suspended / inactive',
  DOCUMENTS_INVALID: 'Documents expired or not verified',
  NO_SERVICE_FOR_PRODUCT: 'Does not service this product line',
  OUTSIDE_SERVICE_RADIUS: 'Site is outside their coverage',
  AT_CAPACITY: 'At open-ticket capacity',
  NO_VERIFIED_ENGINEER: 'No verified engineer with this skill',
  BLOCKED_FOR_CUSTOMER: 'Blocked for this customer',
};

// -----------------------------------------------------------------------------
// Requests
// -----------------------------------------------------------------------------

const booleanQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

export const partnerCandidatesQuerySchema = z.object({
  /** Also list nearby partners that fail a rule, with the reasons (greyed out in the UI). */
  includeIneligible: booleanQuery,
});
export type PartnerCandidatesQuery = z.infer<typeof partnerCandidatesQuerySchema>;

export const allocateTicketSchema = z.object({
  partnerId: z.string().uuid('Choose a partner'),
  /** Internal note for the partner and the audit trail (never shown to the customer). */
  note: z.string().trim().max(500).optional(),
  /** Ticket version the admin was looking at; a newer version means someone else acted. */
  expectedVersion: z.number().int().min(1).optional(),
});
export type AllocateTicketInput = z.infer<typeof allocateTicketSchema>;

// -----------------------------------------------------------------------------
// Responses (admin only)
// -----------------------------------------------------------------------------

export interface PartnerCandidate {
  partnerId: string;
  displayName: string;
  legalName: string;
  tier: PartnerTier;
  city: string | null;
  pincode: string | null;
  /** Distance from the site to the partner's nearest coverage centre. */
  distanceKm: number;
  ringKm: AllocationRingKm;
  /** Site pincode is one of the partner's coverage pincodes. */
  pincodeMatch: boolean;
  /** Site lies inside one of the partner's coverage circles. */
  coversSite: boolean;
  openTicketCount: number;
  maxOpenTickets: number;
  verifiedSkilledEngineers: number;
  ratingAvg: number;
  eligible: boolean;
  reasons: IneligibleReason[];
}

export interface PartnerCandidatesResponse {
  ticketId: string;
  ticketNo: string;
  status: TicketStatus;
  productLine: ProductLine;
  priority: Priority;
  pincode: string;
  rings: readonly AllocationRingKm[];
  candidates: PartnerCandidate[];
  searchedAt: string;
}

export interface TicketAllocationDto {
  partnerId: string;
  partnerName: string;
  legalName: string;
  tier: PartnerTier;
  allocatedAt: string;
  allocatedByName: string | null;
  note: string | null;
}

/**
 * Rough drive time for the allocation screen: straight-line km × 1.35 road factor at
 * 25 km/h city speed, plus 10 minutes to get going. An estimate, never a promise.
 */
export function estimateTravelMinutes(distanceKm: number): number {
  return Math.round(10 + ((Math.max(0, distanceKm) * 1.35) / 25) * 60);
}

export function formatTravelMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
