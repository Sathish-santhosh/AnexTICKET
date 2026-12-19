import { Language, RoleCode, UserStatus, UserType } from './enums';
import { PermissionCode } from './permissions';

export interface ApiMeta {
  page?: number;
  limit?: number;
  total?: number;
  cursor?: string | null;
  requestId?: string;
  timestamp?: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: ApiMeta;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details: ApiErrorDetail[];
  };
  requestId: string;
}

export interface PartnerProfileSummary {
  legalName: string;
  approvalStatus: string;
  status: string;
  tier: string;
  maxOpenTickets: number;
  openTicketCount: number;
  maxRadiusKm: number;
  documentsValid: boolean;
}

export interface AuthUserProfile {
  id: string;
  userType: UserType;
  phone: string | null;
  email: string | null;
  fullName: string;
  status: UserStatus;
  mfaEnabled: boolean;
  preferredLanguage: Language;
  partnerId: string | null;
  partnerSummary?: PartnerProfileSummary | null;
  roles: RoleCode[];
  permissions: PermissionCode[];
  lastLoginAt: string | null;
}

export interface LoginResponseData {
  requiresMfa: boolean;
  mfaSetupRequired?: boolean;
  challengeToken?: string;
  accessToken?: string;
  expiresInSeconds?: number;
  user?: AuthUserProfile;
  csrfToken?: string;
}

export interface PartnerRegistrationResponseData {
  submitted: true;
  status: 'PENDING_REVIEW';
  partnerId: string;
  message: string;
}

export interface AdminPartnerRow {
  id: string;
  legalName: string;
  tradeName: string | null;
  entityType: string;
  gstin: string | null;
  pan: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  serviceCategories: string[];
  teamSize: number;
  approvalStatus: string;
  rejectionReason: string | null;
  status: string;
  tier: string;
  maxOpenTickets: number;
  maxRadiusKm: number;
  openTicketCount: number;
  documentsValid: boolean;
  approvedAt: string | null;
  createdAt: string;
  owner: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    status: string;
  } | null;
}

export interface AppConfigData {
  appName: string;
  brandOwner: string;
  supportDeskName: string;
  tagline: string;
  apiVersion: string;
  environment: string;
  productLines: readonly string[];
  minAppVersion: {
    android: string;
    ios: string;
  };
  supportedLanguages: readonly Language[];
  support: {
    phone: string;
    email: string;
    hours: string;
    criticalCoverage: string;
  };
  features: {
    otpEnabled: boolean;
    adminMfaRequired: boolean;
    dataServiceConfigured: boolean;
  };
}
