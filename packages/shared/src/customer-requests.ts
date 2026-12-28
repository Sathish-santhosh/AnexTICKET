/**
 * Phase 3: customer sites, devices, rate card and service requests (tickets).
 * Shared by the API (validation) and both web apps (forms and typed responses).
 */
import { z } from 'zod';
import { CUSTOMER_STATUS_LABELS, PRODUCT_LINES, Priority, ProductLine, TicketStatus } from './enums';
import { emailSchema, indianPhoneSchema, optionalGstinSchema, pincodeSchema, productLineCodeSchema } from './schemas';
import type { TicketAllocationDto } from './allocation';
import type { CustomerCompletionDto, HoldReason, WorkPhotoDto } from './field-flow';
import type { CloseReason, TicketQuoteDto, TicketRatingDto, TicketSlaDto } from './service-close';
import type { AdminComplaintDto, CustomerComplaintDto } from './complaints';

// -----------------------------------------------------------------------------
// Constants
// -----------------------------------------------------------------------------

/** India's bounding box: coordinates outside it are rejected. */
export const INDIA_BOUNDS = { minLat: 6, maxLat: 37.5, minLng: 68, maxLng: 97.5 } as const;

export const PREFERRED_SLOTS = ['MORNING', 'AFTERNOON', 'EVENING', 'ANYTIME'] as const;
export type PreferredSlot = (typeof PREFERRED_SLOTS)[number];

export const PREFERRED_SLOT_LABELS: Record<PreferredSlot, string> = {
  MORNING: 'Morning (9 AM – 12 PM)',
  AFTERNOON: 'Afternoon (12 PM – 4 PM)',
  EVENING: 'Evening (4 PM – 8 PM)',
  ANYTIME: 'Any time',
};

export const RATE_CARD_UNITS = ['VISIT', 'HOUR', 'ITEM'] as const;
export type RateCardUnit = (typeof RATE_CARD_UNITS)[number];

export const RATE_CARD_UNIT_LABELS: Record<RateCardUnit, string> = {
  VISIT: 'per visit',
  HOUR: 'per hour',
  ITEM: 'per item',
};

export const TICKET_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const TICKET_PHOTO_MAX_COUNT = 5;
export const TICKET_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
/** How many days ahead a customer may ask for a visit. */
export const PREFERRED_DATE_MAX_DAYS_AHEAD = 30;
/** Statuses in which the customer may still cancel without talking to support. */
export const CUSTOMER_CANCELLABLE_STATUSES: readonly TicketStatus[] = ['CREATED', 'ADMIN_TRIAGE'];
/** Statuses in which the customer may still add issue photos. */
export const PHOTO_UPLOAD_STATUSES: readonly TicketStatus[] = ['CREATED', 'ADMIN_TRIAGE'];
export const OPEN_TICKET_STATUSES: readonly TicketStatus[] = [
  'CREATED',
  'ADMIN_TRIAGE',
  'ALLOCATED',
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
  'REOPENED',
];

/**
 * Keys that must never appear anywhere in a customer-facing ticket response
 * (white-label rule, v4.0 spec §2.4). Checked by the contract test.
 */
export const CUSTOMER_FORBIDDEN_TICKET_KEYS = [
  'partnerId',
  'partnerName',
  'legalName',
  'gstin',
  'partnerPhone',
] as const;

// -----------------------------------------------------------------------------
// Priority questions
// -----------------------------------------------------------------------------

export const priorityAnswersSchema = z.object({
  /** Is the whole system down (no recording, no internet, plant offline)? */
  systemDown: z.boolean(),
  /** Is there a safety or security risk right now? */
  securityRisk: z.boolean(),
  /** How many devices are affected? */
  affectedDevices: z.number().int().min(1).max(500),
});
export type PriorityAnswers = z.infer<typeof priorityAnswersSchema>;

const PRIORITY_RANK: Record<Priority, number> = { LOW: 0, NORMAL: 1, HIGH: 2, CRITICAL: 3 };
const RANK_PRIORITY: Priority[] = ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'];

/**
 * Request priority = the issue type's default, raised by the customer's answers:
 * - system down AND security risk -> CRITICAL
 * - system down OR security risk  -> at least HIGH
 * - 10 or more devices affected   -> at least NORMAL
 * Answers never lower the default. Admins can still change it in triage.
 */
export function computeTicketPriority(defaultPriority: Priority, answers: PriorityAnswers): Priority {
  let rank = PRIORITY_RANK[defaultPriority];
  if (answers.systemDown && answers.securityRisk) rank = Math.max(rank, PRIORITY_RANK.CRITICAL);
  else if (answers.systemDown || answers.securityRisk) rank = Math.max(rank, PRIORITY_RANK.HIGH);
  if (answers.affectedDevices >= 10) rank = Math.max(rank, PRIORITY_RANK.NORMAL);
  return RANK_PRIORITY[rank];
}

export function customerStatusLabel(status: TicketStatus): string {
  return CUSTOMER_STATUS_LABELS[status];
}

/** Formats paise as Indian rupees, e.g. 49900 -> "₹499". */
export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

// -----------------------------------------------------------------------------
// Request schemas
// -----------------------------------------------------------------------------

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');
const latitudeSchema = z
  .number()
  .min(INDIA_BOUNDS.minLat, 'Location must be in India')
  .max(INDIA_BOUNDS.maxLat, 'Location must be in India');
const longitudeSchema = z
  .number()
  .min(INDIA_BOUNDS.minLng, 'Location must be in India')
  .max(INDIA_BOUNDS.maxLng, 'Location must be in India');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const siteContactSchema = z.object({
  name: z.string().trim().min(2, 'Enter the contact name').max(120),
  phone: indianPhoneSchema,
  designation: optionalText(80),
  isPrimary: z.boolean().optional(),
});
export type SiteContactInput = z.infer<typeof siteContactSchema>;

export const customerSiteSchema = z.object({
  label: z.string().trim().min(2, 'Give the site a name, e.g. Head office').max(80),
  addressLine: z.string().trim().min(5, 'Enter the full address').max(300),
  landmark: optionalText(150),
  city: z.string().trim().min(2).max(100),
  district: optionalText(100),
  state: z.string().trim().min(2).max(100),
  pincode: pincodeSchema,
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  isDefault: z.boolean().optional(),
  contacts: z.array(siteContactSchema).max(5, 'Up to 5 contacts per site').optional(),
});
export type CustomerSiteInput = z.infer<typeof customerSiteSchema>;

export const customerSiteUpdateSchema = customerSiteSchema.omit({ contacts: true }).partial();
export type CustomerSiteUpdateInput = z.infer<typeof customerSiteUpdateSchema>;

export const customerDeviceSchema = z.object({
  siteId: z.string().uuid(),
  deviceTypeId: z.string().uuid(),
  brandId: z.string().uuid().optional(),
  model: optionalText(120),
  serialNo: optionalText(120),
  quantity: z.number().int().min(1).max(500).default(1),
  installDate: isoDateSchema.optional(),
  warrantyTill: isoDateSchema.optional(),
  notes: optionalText(300),
});
export type CustomerDeviceInput = z.input<typeof customerDeviceSchema>;

export const customerDeviceUpdateSchema = customerDeviceSchema.partial();
export type CustomerDeviceUpdateInput = z.input<typeof customerDeviceUpdateSchema>;

export const customerProfileUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(150),
    email: emailSchema.optional(),
    preferredLanguage: z.string().min(2).max(5),
    companyName: z.string().trim().max(200),
    gstin: optionalGstinSchema,
    addressLine: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    pincode: pincodeSchema,
  })
  .partial();
export type CustomerProfileUpdateInput = z.infer<typeof customerProfileUpdateSchema>;

export const createTicketSchema = z.object({
  siteId: z.string().uuid('Choose a site'),
  deviceId: z.string().uuid().optional(),
  productLine: productLineCodeSchema,
  issueTypeCode: z.string().trim().min(2).max(80),
  description: z
    .string()
    .trim()
    .min(10, 'Describe the problem in at least 10 characters')
    .max(2000),
  priorityAnswers: priorityAnswersSchema,
  preferredDate: isoDateSchema,
  preferredSlot: z.enum(PREFERRED_SLOTS).default('ANYTIME'),
  acceptRateCard: z.literal(true, {
    errorMap: () => ({ message: 'Please accept the rate card to continue' }),
  }),
});
export type CreateTicketInput = z.input<typeof createTicketSchema>;

export const presignTicketPhotoSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(TICKET_PHOTO_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(TICKET_PHOTO_MAX_BYTES, 'Photos must be 10 MB or smaller'),
});
export type PresignTicketPhotoInput = z.infer<typeof presignTicketPhotoSchema>;

export const cancelTicketSchema = z.object({
  reason: z.string().trim().min(5, 'Tell us why in a few words').max(500),
});
export type CancelTicketInput = z.infer<typeof cancelTicketSchema>;

export const ticketListQuerySchema = z.object({
  status: z.enum(['OPEN', 'CLOSED', 'ALL']).default('ALL'),
  /** Ticket no, issue name or words from the description. */
  q: z.string().trim().max(100).optional(),
  productLine: productLineCodeSchema.optional(),
  siteId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

export const adminTicketListQuerySchema = z.object({
  status: z.string().max(40).optional(),
  priority: z.enum(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']).optional(),
  productLine: productLineCodeSchema.optional(),
  q: z.string().trim().max(100).optional(),
  /** BREACHED: the running SLA clock is past due. */
  sla: z.enum(['BREACHED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminTicketListQuery = z.infer<typeof adminTicketListQuerySchema>;

export const rateCardItemSchema = z.object({
  id: z.string().uuid().optional(),
  productLine: productLineCodeSchema,
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{3,80}$/, 'Use capital letters, digits and underscores'),
  name: z.string().trim().min(2).max(150),
  description: optionalText(400),
  unit: z.enum(RATE_CARD_UNITS),
  /** Price in paise; ₹1,00,000 maximum per line. */
  pricePaise: z.number().int().min(0).max(10_000_000),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
export type RateCardItemInput = z.input<typeof rateCardItemSchema>;

export const rateCardUpdateSchema = z.object({
  items: z.array(rateCardItemSchema).min(1).max(200),
});
export type RateCardUpdateInput = z.input<typeof rateCardUpdateSchema>;

// -----------------------------------------------------------------------------
// Response types
// -----------------------------------------------------------------------------

export interface SiteContactDto {
  id: string;
  name: string;
  phone: string;
  designation: string | null;
  isPrimary: boolean;
}

export interface CustomerSiteDto {
  id: string;
  label: string;
  addressLine: string;
  landmark: string | null;
  city: string;
  district: string | null;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  isDefault: boolean;
  contacts: SiteContactDto[];
  deviceCount: number;
  openTicketCount: number;
}

export interface CustomerDeviceDto {
  id: string;
  siteId: string;
  siteLabel: string;
  /** productLine: the device type's product line code (null = shared gear such as power or cabling). */
  deviceType: { id: string; code: string; name: string; productLine: string | null };
  brand: { id: string; code: string; name: string } | null;
  model: string | null;
  serialNo: string | null;
  quantity: number;
  installDate: string | null;
  warrantyTill: string | null;
  notes: string | null;
}

export interface CustomerProfileDto {
  userId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  preferredLanguage: string;
  accountType: 'INDIVIDUAL' | 'BUSINESS';
  companyName: string | null;
  gstin: string | null;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
}

export interface RateCardItemDto {
  id: string;
  productLine: ProductLine;
  code: string;
  name: string;
  description: string | null;
  unit: RateCardUnit;
  pricePaise: number;
  sortOrder: number;
  isActive: boolean;
}

export interface CatalogIssueType {
  code: string;
  name: string;
  defaultPriority: Priority;
}

export interface CatalogProductLine {
  code: ProductLine;
  name: string;
  description: string | null;
  issueTypes: CatalogIssueType[];
  rateCard: RateCardItemDto[];
}

export interface CustomerCatalog {
  productLines: CatalogProductLine[];
  /** productLine null = shared gear (power supply, cabling) usable with every product line. */
  deviceTypes: Array<{ id: string; code: string; name: string; productLine: ProductLine | null }>;
  brands: Array<{ id: string; code: string; name: string }>;
}

export interface TicketTimelineEntry {
  id: string;
  status: TicketStatus | null;
  label: string;
  note: string | null;
  at: string;
}

export interface TicketPhotoDto {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  uploadedAt: string;
}

export interface RateCardSnapshotLine {
  code: string;
  name: string;
  unit: RateCardUnit;
  pricePaise: number;
}

/** Customer-facing request (white-label: no partner fields, ever). */
export interface CustomerTicketSummary {
  id: string;
  ticketNo: string;
  productLine: ProductLine;
  productName: string;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  statusLabel: string;
  siteLabel: string;
  preferredDate: string;
  preferredSlot: PreferredSlot;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerTicketDetail extends CustomerTicketSummary {
  description: string;
  priorityAnswers: PriorityAnswers;
  site: { id: string; label: string; addressLine: string; city: string; pincode: string };
  device: { id: string; name: string } | null;
  rateCard: RateCardSnapshotLine[];
  photos: TicketPhotoDto[];
  timeline: TicketTimelineEntry[];
  /** Filled in Phase 4: first name and AnexSECURE engineer ID only. */
  engineer: { firstName: string; anexEngineerId: string } | null;
  canCancel: boolean;
  canAddPhotos: boolean;
  /** Before/after photos the engineer took on site (Phase 4c). */
  workPhotos: WorkPhotoDto[];
  /** Filled from PENDING_CONFIRMATION on. */
  completion: CustomerCompletionDto | null;
  /** Quotes for extra work (Phase 4d), newest first; withdrawn ones are left out. */
  quotes: TicketQuoteDto[];
  /** COMPLETED and not yet rated. */
  canRate: boolean;
  rating: TicketRatingDto | null;
  /** When the system closes the request if it is not rated (null while a complaint is open). */
  autoCloseAt: string | null;
  /** Phase 4f: complaints on this request, newest first. */
  complaints: CustomerComplaintDto[];
  canComplain: boolean;
}

export interface AdminTicketSummary {
  id: string;
  ticketNo: string;
  productLine: ProductLine;
  issueName: string;
  priority: Priority;
  status: TicketStatus;
  customerName: string;
  customerType: 'INDIVIDUAL' | 'BUSINESS';
  companyName: string | null;
  city: string;
  pincode: string;
  photoCount: number;
  preferredDate: string;
  preferredSlot: PreferredSlot;
  createdAt: string;
  ageMinutes: number;
  /** Allocated partner's display name (admin only), null while in triage. */
  partnerName: string | null;
  sla: TicketSlaDto;
  /** Phase 4f: an unresolved customer complaint is open. */
  disputed: boolean;
}

export interface AdminTicketTimelineEntry {
  id: string;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus | null;
  eventType: string;
  actorType: string;
  actorName: string | null;
  note: string | null;
  visibleToCustomer: boolean;
  at: string;
}

export interface AdminTicketDetail extends AdminTicketSummary {
  description: string;
  priorityAnswers: PriorityAnswers;
  customer: {
    userId: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    accountType: 'INDIVIDUAL' | 'BUSINESS';
    companyName: string | null;
  };
  site: {
    id: string;
    label: string;
    addressLine: string;
    landmark: string | null;
    city: string;
    district: string | null;
    state: string;
    pincode: string;
    latitude: number;
    longitude: number;
    contacts: SiteContactDto[];
  };
  device: CustomerDeviceDto | null;
  rateCard: RateCardSnapshotLine[];
  rateCardAcceptedAt: string;
  photos: TicketPhotoDto[];
  timeline: AdminTicketTimelineEntry[];
  cancelReason: string | null;
  canCancel: boolean;
  /** Optimistic-lock version; send back as expectedVersion when allocating. */
  version: number;
  allocation: TicketAllocationDto | null;
  canAllocate: boolean;
  /** Phase 4e: move to another partner (ALLOCATED … ON_HOLD, not on site). */
  canReallocate: boolean;
  /** Engineer the partner assigned (admin sees full name and phone). */
  engineer: { id: string; fullName: string; anexEngineerId: string; phone: string } | null;
  /** Field visit (Phase 4c). */
  field: AdminFieldVisitDto;
  quotes: TicketQuoteDto[];
  rating: TicketRatingDto | null;
  closeReason: CloseReason | null;
  /** Phase 4f: complaints, newest first. */
  complaints: AdminComplaintDto[];
}

export interface AdminFieldVisitDto {
  workPhotos: WorkPhotoDto[];
  hold: { reason: HoldReason; note: string | null } | null;
  workNotes: string | null;
  reachedAt: string | null;
  reachedDistanceM: number | null;
  completionOtpSentAt: string | null;
  completionOtpAttempts: number;
  completedAt: string | null;
  completionOverrideReason: string | null;
  /** PENDING_CONFIRMATION only; needs ticket:complete_override. */
  canOverrideCompletion: boolean;
}

export interface TicketPhotoUploadTicket {
  photoId: string;
  uploadUrl: string;
  fields: Record<string, string>;
  expiresInSeconds: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// -----------------------------------------------------------------------------
// Realtime (socket.io) contract
// -----------------------------------------------------------------------------

export const REALTIME_NAMESPACE = '/realtime';
export const REALTIME_EVENTS = {
  /** Server -> client: handshake accepted and rooms joined; safe to rely on live updates. */
  ready: 'realtime.ready',
  /** Server -> customer: one of your requests changed. Refetch the detail. */
  customerTicketUpdated: 'customer.ticket.updated',
  /** Server -> admin: a request entered or changed in the triage queue. */
  adminTicketUpdated: 'admin.ticket.updated',
  /** Server -> partner desk: a request was allocated to (or taken from) your company. */
  partnerTicketUpdated: 'partner.ticket.updated',
  /** Server -> field engineer: one of your jobs changed (assigned, cancelled, confirmed). */
  engineerJobUpdated: 'engineer.job.updated',
} as const;

export interface CustomerTicketRealtimeEvent {
  ticketId: string;
  ticketNo: string;
  status: TicketStatus;
  statusLabel: string;
  at: string;
}

export interface AdminTicketRealtimeEvent {
  ticketId: string;
  ticketNo: string;
  status: TicketStatus;
  priority: Priority;
  productLine: ProductLine;
  eventType: string;
  at: string;
}

/** Same shape as the admin event; only sent to the allocated partner's room. */
export type PartnerTicketRealtimeEvent = AdminTicketRealtimeEvent;

/** Same shape as the admin event; only sent to the assigned engineer's room. */
export type EngineerJobRealtimeEvent = AdminTicketRealtimeEvent;
