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
 * Built-in product lines, seeded into `service_categories`. Admins can add, rename,
 * deactivate or delete lines at runtime (Settings → Products), so treat this list as
 * the default catalogue and read the live list from the API wherever users pick one.
 * CCTV = surveillance, IAS = intrusion alarm, ACS = access control & time attendance,
 * AFAS = automatic fire alarm.
 */
export const PRODUCT_LINES = ['CCTV', 'IAS', 'ACS', 'AFAS'] as const;
export type BuiltInProductLine = (typeof PRODUCT_LINES)[number];
/** Any product-line code: one of the built-ins or one an admin added. */
export type ProductLine = string;

export const PRODUCT_LINE_LABELS: Record<string, string> = {
  CCTV: 'CCTV & Surveillance',
  IAS: 'Intrusion Alarm System',
  ACS: 'Access Control & Time Attendance',
  AFAS: 'Fire Alarm System',
};

/** Compact names for chips and filters, e.g. "Fire Alarm (AFAS)". */
export const PRODUCT_LINE_SHORT_LABELS: Record<string, string> = {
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

/** One product line as the live catalogue returns it. */
export interface ProductLineOption {
  code: string;
  name: string;
  shortName: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
}

/** True for the four built-in codes only; use the live catalogue for admin-added lines. */
export function isBuiltInProductLine(code: string | null | undefined): code is BuiltInProductLine {
  return !!code && (PRODUCT_LINES as readonly string[]).includes(code);
}

/**
 * Kept for older call sites: means "is a built-in line". Prefer
 * `isBuiltInProductLine` or a lookup in the live catalogue.
 */
export const isProductLine = isBuiltInProductLine;

/** Display name for any product-line code. Pass the live catalogue to cover admin-added lines. */
export function productLineLabel(code: string | null | undefined, catalog?: readonly ProductLineOption[]): string {
  if (!code) return 'Unknown';
  const live = catalog?.find((l) => l.code === code);
  if (live) return live.name;
  return PRODUCT_LINE_LABELS[code] ?? RETIRED_PRODUCT_LINE_LABELS[code] ?? code.replace(/_/g, ' ');
}

/** Short chip label for any product-line code. */
export function productLineShortLabel(code: string | null | undefined, catalog?: readonly ProductLineOption[]): string {
  if (!code) return 'Unknown';
  const live = catalog?.find((l) => l.code === code);
  if (live) return live.shortName || live.name;
  return PRODUCT_LINE_SHORT_LABELS[code] ?? RETIRED_PRODUCT_LINE_LABELS[code] ?? code.replace(/_/g, ' ');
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

/** Built-in tiers. Admins can add more in Settings → Partner tiers, so read the live list. */
export const PARTNER_TIERS = ['A', 'B', 'C'] as const;
export type BuiltInPartnerTier = (typeof PARTNER_TIERS)[number];
/** Any tier code: A, B, C or one an admin added. */
export type PartnerTier = string;

export const OTP_PURPOSES = ['LOGIN', 'ARRIVAL', 'COMPLETION'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
