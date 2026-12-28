/**
 * People-facing view of accounts and the audit chain.
 *
 * RBAC keeps fine-grained admin roles (Super Admin, Operations Manager, …) for permissions,
 * but every screen groups people into four: Admin, Partner, Engineer and Customer.
 * Activity with no signed-in actor (seed, jobs, webhooks) shows as System.
 */

export const USER_GROUPS = ['ADMIN', 'PARTNER', 'ENGINEER', 'CUSTOMER'] as const;
export type UserGroup = (typeof USER_GROUPS)[number];
export type ActorGroup = UserGroup | 'SYSTEM';

export const USER_GROUP_LABELS: Record<ActorGroup, string> = {
  ADMIN: 'Admin',
  PARTNER: 'Partner',
  ENGINEER: 'Engineer',
  CUSTOMER: 'Customer',
  SYSTEM: 'System',
};

/** users.user_type value for each group. */
export const USER_GROUP_TO_TYPE: Record<UserGroup, 'ADMIN' | 'PARTNER_USER' | 'ENGINEER' | 'CUSTOMER'> = {
  ADMIN: 'ADMIN',
  PARTNER: 'PARTNER_USER',
  ENGINEER: 'ENGINEER',
  CUSTOMER: 'CUSTOMER',
};

export function userGroupOf(userType: string | null | undefined): ActorGroup {
  switch (userType) {
    case 'ADMIN':
      return 'ADMIN';
    case 'PARTNER_USER':
    case 'PARTNER':
      return 'PARTNER';
    case 'ENGINEER':
      return 'ENGINEER';
    case 'CUSTOMER':
      return 'CUSTOMER';
    default:
      return 'SYSTEM';
  }
}

export function isUserGroup(v: unknown): v is UserGroup {
  return typeof v === 'string' && (USER_GROUPS as readonly string[]).includes(v);
}

/* ───────────── Browser / device from the User-Agent header ───────────── */

export interface ClientInfo {
  browser: string;
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet' | 'Script' | 'Unknown';
  /** "Chrome 150 · Windows" style one-liner */
  label: string;
}

/** Small, dependency-free User-Agent reader: good enough to tell people which browser and device. */
export function describeUserAgent(ua: string | null | undefined): ClientInfo {
  const raw = (ua ?? '').trim();
  if (!raw || raw === 'unknown') {
    return { browser: 'Not recorded', os: '—', device: 'Unknown', label: 'Not recorded' };
  }
  const lower = raw.toLowerCase();
  const version = (re: RegExp) => raw.match(re)?.[1]?.split('.')[0] ?? '';

  // Scripts and tools first
  const tools: Array<[RegExp, string]> = [
    [/^jest|node-fetch|undici|^node\b/i, 'Server script'],
    [/postman/i, 'Postman'],
    [/curl\//i, 'curl'],
    [/windowspowershell|powershell/i, 'PowerShell'],
    [/python-requests|python\//i, 'Python script'],
    [/okhttp/i, 'Android app (OkHttp)'],
    [/dart|flutter/i, 'Mobile app'],
  ];
  for (const [re, name] of tools) {
    if (re.test(raw)) {
      const device = name.includes('app') ? 'Mobile' : 'Script';
      return { browser: name, os: /windows/i.test(raw) ? 'Windows' : '—', device, label: name };
    }
  }

  let browser = 'Browser';
  if (/headlesschrome/i.test(raw)) browser = `Headless Chrome ${version(/HeadlessChrome\/([\d.]+)/)}`;
  else if (/edg\//i.test(raw)) browser = `Edge ${version(/Edg\/([\d.]+)/)}`;
  else if (/opr\//i.test(raw)) browser = `Opera ${version(/OPR\/([\d.]+)/)}`;
  else if (/samsungbrowser/i.test(raw)) browser = `Samsung Internet ${version(/SamsungBrowser\/([\d.]+)/)}`;
  else if (/firefox|fxios/i.test(raw)) browser = `Firefox ${version(/(?:Firefox|FxiOS)\/([\d.]+)/)}`;
  else if (/crios/i.test(raw)) browser = `Chrome ${version(/CriOS\/([\d.]+)/)}`;
  else if (/chrome\//i.test(raw)) browser = `Chrome ${version(/Chrome\/([\d.]+)/)}`;
  else if (/safari/i.test(raw) && /version\//i.test(raw)) browser = `Safari ${version(/Version\/([\d.]+)/)}`;
  browser = browser.trim();

  let os = 'Other';
  if (/windows nt 10|windows nt 11/i.test(raw)) os = 'Windows';
  else if (/windows/i.test(raw)) os = 'Windows';
  else if (/iphone|ipad|ipod/i.test(raw)) os = 'iOS';
  else if (/android/i.test(raw)) os = `Android ${version(/Android ([\d.]+)/)}`.trim();
  else if (/mac os x|macintosh/i.test(raw)) os = 'macOS';
  else if (/cros/i.test(raw)) os = 'ChromeOS';
  else if (/linux/i.test(raw)) os = 'Linux';

  let device: ClientInfo['device'] = 'Desktop';
  if (/ipad|tablet/i.test(raw) || (/android/i.test(raw) && !/mobile/i.test(raw))) device = 'Tablet';
  else if (/mobi|iphone|ipod/i.test(lower)) device = 'Mobile';

  return { browser, os, device, label: `${browser} · ${os}` };
}

/* ───────────── Audit chain DTOs ───────────── */

export interface AuditActor {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  userType: string;
  group: ActorGroup;
}

export interface AuditLogRow {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  before: unknown;
  after: unknown;
  prevHash: string;
  rowHash: string;
  createdAt: string;
  actor: AuditActor | null;
  actorGroup: ActorGroup;
}

export interface AuditSummary {
  total: number;
  last24h: number;
  last7d: number;
  byGroup: Record<ActorGroup, number>;
  entities: Array<{ entity: string; count: number }>;
  topActions: Array<{ action: string; count: number }>;
}

/** Friendly names for audit entities. Unknown ones are title-cased. */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  user: 'User account',
  ticket: 'Service request',
  partner: 'Partner',
  partner_document: 'Partner document',
  partner_financial: 'Partner bank details',
  partner_tier: 'Partner tier',
  customer_site: 'Customer site',
  customer_device: 'Customer device',
  customer_profile: 'Customer profile',
  engineer: 'Engineer',
  rate_card: 'Rate card',
  session_family: 'Login session',
  app_setting: 'Platform setting',
  service_category: 'Product',
  issue_type: 'Issue type',
  complaint: 'Complaint',
  holiday: 'Holiday',
  sla_policy: 'SLA rule',
  notification_template: 'Message template',
  report_job: 'Report export',
  system: 'System',
};

export function auditEntityLabel(entity: string): string {
  return AUDIT_ENTITY_LABELS[entity] ?? titleCase(entity);
}

/** USER_SUSPENDED → "User suspended" */
export function humanizeAction(action: string): string {
  const s = action.replace(/[_.:-]+/g, ' ').trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function titleCase(s: string): string {
  return s
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ───────────── Users & access DTOs ───────────── */

export interface AdminUserRow {
  id: string;
  userType: string;
  group: ActorGroup;
  email: string | null;
  phone: string | null;
  fullName: string;
  status: string;
  mfaEnabled: boolean;
  sessionEpoch: number;
  lastLoginAt: string | null;
  createdAt: string;
  lockedUntil: string | null;
  /** Organisation the person belongs to: partner firm, engineer's partner, or customer company */
  organisation: string | null;
  activeSessions: number;
}

export interface AdminUsersSummary {
  total: number;
  byGroup: Record<UserGroup, number>;
  byStatus: Record<string, number>;
  mfaOn: number;
  lockedOut: number;
  activeLast7d: number;
}

export interface AdminUserSession {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
}

export interface AdminUserLoginAttempt {
  id: string;
  method: string;
  success: boolean;
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AdminUserActivity {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
  ipAddress: string | null;
  /** true when this user did it, false when it was done to this user's account */
  byUser: boolean;
  actorName: string | null;
}

export interface AdminUserDetail extends AdminUserRow {
  preferredLanguage: string;
  failedLoginCount: number;
  mustChangePassword: boolean;
  updatedAt: string;
  partner: {
    id: string;
    name: string;
    tier: string;
    city: string | null;
    approvalStatus: string;
    title: string | null;
    isOwner: boolean;
  } | null;
  engineer: {
    id: string;
    anexEngineerId: string;
    partnerId: string;
    partnerName: string;
    verificationStatus: string;
    skills: string[];
  } | null;
  customer: {
    accountType: string;
    companyName: string | null;
    city: string;
    state: string;
    sites: number;
    devices: number;
    requests: number;
  } | null;
  sessions: AdminUserSession[];
  loginAttempts: AdminUserLoginAttempt[];
  activity: AdminUserActivity[];
}
