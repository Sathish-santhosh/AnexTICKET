export const USER_TYPES = ['ADMIN', 'PARTNER_USER', 'ENGINEER', 'CUSTOMER'] as const;
export type UserType = (typeof USER_TYPES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'PENDING'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LANGUAGES = [
  'en',
  'hi',
  'kn',
  'ta',
  'te',
  'ml',
  'mr',
  'bn',
  'gu',
  'pa',
  'or',
  'as',
  'ur',
  'kok',
  'mai',
  'ne',
  'sa',
  'sd',
  'doi',
  'ks',
  'mni',
  'brx',
  'sat',
] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_OPTIONS: ReadonlyArray<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'gu', label: 'ગુજરાતી (Gujarati)' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ (Punjabi)' },
  { code: 'or', label: 'ଓଡ଼ିଆ (Odia)' },
  { code: 'as', label: 'অসমীয়া (Assamese)' },
  { code: 'ur', label: 'اردو (Urdu)' },
  { code: 'kok', label: 'कोंकणी (Konkani)' },
  { code: 'mai', label: 'मैथिली (Maithili)' },
  { code: 'ne', label: 'नेपाली (Nepali)' },
  { code: 'sa', label: 'संस्कृतम् (Sanskrit)' },
  { code: 'sd', label: 'सिंधी (Sindhi)' },
  { code: 'doi', label: 'डोगरी (Dogri)' },
  { code: 'ks', label: 'कश्मीरी (Kashmiri)' },
  { code: 'mni', label: 'মৈতৈলোন্ (Manipuri)' },
  { code: 'brx', label: 'बड़ो (Bodo)' },
  { code: 'sat', label: 'ᱥᱟᱱᱛᱟᱲᱤ (Santali)' },
];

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

/**
 * Product lines AnexSECURE supports. CCTV = surveillance, IAS = intrusion alarm,
 * ACS = access control & time attendance, AFAS = automatic fire alarm.
 */
export const PRODUCT_LINES = ['CCTV', 'IAS', 'ACS', 'AFAS'] as const;
export type ProductLine = (typeof PRODUCT_LINES)[number];

export const PRODUCT_LINE_LABELS: Record<ProductLine, string> = {
  CCTV: 'CCTV & Surveillance',
  IAS: 'Intrusion Alarm System',
  ACS: 'Access Control & Time Attendance',
  AFAS: 'Fire Alarm System',
};

/** Compact names for chips and filters, e.g. "Fire Alarm (AFAS)". */
export const PRODUCT_LINE_SHORT_LABELS: Record<ProductLine, string> = {
  CCTV: 'CCTV',
  IAS: 'Intrusion Alarm (IAS)',
  ACS: 'Access Control (ACS)',
  AFAS: 'Fire Alarm (AFAS)',
};

/**
 * Retired product lines. Their rows stay in the database (old tickets, rate cards and
 * partner skills keep their history) but they can no longer be picked anywhere.
 */
export const RETIRED_PRODUCT_LINE_LABELS: Record<string, string> = {
  ROUTER: 'Routers & Networking (retired)',
  FIREWALL: 'Firewalls (retired)',
  OT_SHIELD: 'OT Shield (retired)',
};

export function isProductLine(code: string | null | undefined): code is ProductLine {
  return !!code && (PRODUCT_LINES as readonly string[]).includes(code);
}

/** Display name for any product-line code, including retired ones from old records. */
export function productLineLabel(code: string | null | undefined): string {
  if (!code) return 'Unknown';
  if (isProductLine(code)) return PRODUCT_LINE_LABELS[code];
  return RETIRED_PRODUCT_LINE_LABELS[code] ?? code.replace(/_/g, ' ');
}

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
