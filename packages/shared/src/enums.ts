export const USER_TYPES = ['ADMIN', 'PARTNER_USER', 'ENGINEER', 'CUSTOMER'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'PENDING'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LANGUAGES = ['en', 'ta', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

export const ADMIN_ROLES = [
  'SUPER_ADMIN',
  'OPERATIONS_MANAGER',
  'VERIFICATION_OFFICER',
  'SUPPORT_AGENT',
  'MANAGEMENT_VIEWER',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PARTNER_ROLES = ['PARTNER_OWNER', 'PARTNER_MANAGER'] as const;
export type PartnerRole = (typeof PARTNER_ROLES)[number];

export const ALL_ROLE_CODES = [
  ...ADMIN_ROLES,
  ...PARTNER_ROLES,
  'ENGINEER',
  'CUSTOMER',
] as const;
export type RoleCode = (typeof ALL_ROLE_CODES)[number];

export const TICKET_STATUSES = [
  'CREATED',
  'ADMIN_TRIAGE',
  'ALLOCATED',
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'REACHED',
  'IN_PROGRESS',
  'ON_HOLD',
  'PENDING_CONFIRMATION',
  'COMPLETED',
  'CLOSED',
  'CANCELLED',
  'REOPENED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/**
 * Customer-facing white-label timeline labels (AnexGATE / AnexSECURE v4.0).
 * Customers must NEVER see third-party partner/vendor terminology or allocation steps.
 */
export const CUSTOMER_STATUS_LABELS: Record<TicketStatus, string> = {
  CREATED: 'Request received by AnexSECURE',
  ADMIN_TRIAGE: 'AnexSECURE team reviewing your request',
  ALLOCATED: 'Service team assigned by AnexSECURE',
  ENGINEER_ASSIGNED: 'AnexSECURE certified engineer assigned',
  ON_THE_WAY: 'Engineer on the way',
  REACHED: 'Engineer arrived at site',
  IN_PROGRESS: 'Service work in progress',
  ON_HOLD: 'Scheduled follow-up visit planned',
  PENDING_CONFIRMATION: 'Please confirm service completion',
  COMPLETED: 'Completed — please rate your experience',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  REOPENED: 'Reopened with AnexSECURE support',
};

export const PRODUCT_LINES = ['CCTV', 'ROUTER', 'FIREWALL', 'OT_SHIELD'] as const;
export type ProductLine = (typeof PRODUCT_LINES)[number];

export const PRIORITIES = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PARTNER_APPROVAL_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'INFO_REQUESTED',
  'APPROVED',
  'REJECTED',
] as const;
export type PartnerApprovalStatus = (typeof PARTNER_APPROVAL_STATUSES)[number];

export const PARTNER_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const PARTNER_TIERS = ['A', 'B', 'C'] as const;
export type PartnerTier = (typeof PARTNER_TIERS)[number];

export const OTP_PURPOSES = ['LOGIN', 'ARRIVAL', 'COMPLETION'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
