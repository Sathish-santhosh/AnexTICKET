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
  /** Signed in with a temporary password: must set their own before using anything else. */
  mustChangePassword?: boolean;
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
  adminNotified?: boolean;
}

export interface PartnerRegistrationCheckResult {
  valid: boolean;
  hasExistingDraft?: boolean;
  conflicts: ApiErrorDetail[];
  warnings: ApiErrorDetail[];
}

export interface PartnerOnboardingProgress {
  companyComplete: boolean;
  documentsComplete: boolean;
  financialsComplete: boolean;
  coverageComplete: boolean;
  missingDocTypes: string[];
  resumeStep: 1 | 2 | 3 | 4 | 5;
  completedSteps: number;
}

export interface SavePartnerDraftResponseData {
  onboardingToken: string;
  expiresInSeconds: number;
  partner: AdminPartnerRow;
  onboardingProgress: PartnerOnboardingProgress;
}

export interface StagingPresignedPostPayload {
  stagingToken: string;
  uploadUrl: string;
  fields: Record<string, string>;
  bucket: string;
  s3Key: string;
  expiresInSeconds: number;
}

export interface VerifiedStagedDocument {
  verificationToken: string;
  docType: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: 'CLEAN' | 'QUARANTINED';
  docNumberMasked: string | null;
  expiresAt: string | null;
}

export interface CompletePartnerRegistrationResponseData {
  submitted: true;
  status: 'PENDING_REVIEW';
  partnerId: string;
  onboardingToken: string;
  expiresInSeconds: number;
  documentsCount: number;
  coverageCount: number;
  adminNotified: boolean;
  kybChecks: VerificationCheckRow[];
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

export interface PartnerDocumentRow {
  id: string;
  partnerId: string;
  docType: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  docNumberMasked: string | null;
  scanStatus: 'PENDING' | 'CLEAN' | 'QUARANTINED';
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface PartnerServiceRow {
  id: string;
  serviceCategoryCode: string;
  experienceYears: number;
  isActive: boolean;
  notes: string | null;
}

export interface PartnerCoverageRow {
  id: string;
  pincode: string;
  label: string | null;
  radiusKm: number;
  latitude: number;
  longitude: number;
  isActive: boolean;
  areaSqKm?: number | null;
}

export interface VerificationCheckRow {
  id: string;
  checkType: string;
  status: 'PENDING' | 'PASSED' | 'MANUAL_REVIEW' | 'FAILED';
  provider: string;
  providerRef: string | null;
  summary: Record<string, unknown> | null;
  checkedAt: string | null;
}

export interface PartnerStatusHistoryRow {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: string | null;
  note: string | null;
  createdAt: string;
}

export interface PartnerInfoMessageRow {
  id: string;
  senderSide: string;
  message: string;
  createdAt: string;
}

export interface PartnerFinancialMaskedView {
  bankName: string;
  accountHolderName: string;
  bankAccountLast4: string;
  ifscPrefix: string;
  turnoverBand: string;
  financialYear: string;
  annualTurnoverPaise: number | null;
  netWorthPaise: number | null;
  extractedFiguresJson: Record<string, unknown> | null;
  consentGivenAt: string;
  reviewStatus: string;
  reviewNotes: string | null;
  reviewedAt: string | null;
}

export interface EngineerRow {
  id: string;
  partnerId: string;
  partnerName?: string;
  userId: string;
  anexEngineerId: string;
  employeeCode: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  aadhaarLast4: string | null;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  rejectionReason: string | null;
  isActive: boolean;
  skills: string[];
  documentsCount: number;
  createdAt: string;
  /** Admin list extras */
  city?: string | null;
  experienceYears?: number | null;
  openJobs?: number;
}

export interface PartnerDossierData {
  partner: AdminPartnerRow;
  documents: PartnerDocumentRow[];
  services: PartnerServiceRow[];
  coverages: PartnerCoverageRow[];
  kybChecks: VerificationCheckRow[];
  statusHistory: PartnerStatusHistoryRow[];
  infoMessages: PartnerInfoMessageRow[];
  engineers: EngineerRow[];
  hasFinancials: boolean;
  expiringDocsCount: number;
  onboardingProgress?: PartnerOnboardingProgress;
}

export interface PresignedPostPayload {
  documentId: string;
  uploadUrl: string;
  fields: Record<string, string>;
  bucket: string;
  s3Key: string;
  expiresInSeconds: number;
}

export interface OnboardingSessionData {
  onboardingToken: string;
  expiresInSeconds: number;
  partner: AdminPartnerRow;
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

export interface PincodeLookupRecord {
  pincode: string;
  officeName: string;
  district: string;
  state: string;
  stateCode: string;
  latitude: number | null;
  longitude: number | null;
  block?: string | null;
  division?: string | null;
  branchType?: string | null;
  deliveryStatus?: string | null;
  source?: 'DB_CACHE' | 'INDIA_POST_LIVE';
}

/** Built-in tier defaults, used until the live tier list loads. Unknown tiers fall back to C. */
export const PARTNER_TIER_DEFAULTS: Record<string, { maxOpenTickets: number; maxRadiusKm: number }> & {
  A: { maxOpenTickets: number; maxRadiusKm: number };
  B: { maxOpenTickets: number; maxRadiusKm: number };
  C: { maxOpenTickets: number; maxRadiusKm: number };
} = {
  A: { maxOpenTickets: 30, maxRadiusKm: 50 },
  B: { maxOpenTickets: 15, maxRadiusKm: 25 },
  C: { maxOpenTickets: 5, maxRadiusKm: 10 },
};

export interface AdminMapPartnerPin {
  partnerId: string;
  legalName: string;
  city: string | null;
  state: string | null;
  pincode: string;
  tier: string;
  approvalStatus: string;
  status: string;
  radiusKm: number;
  serviceCategories: string[];
  teamSize: number;
  latitude: number;
  longitude: number;
  source: 'COVERAGE_ZONE' | 'HEAD_OFFICE';
}

export interface AdminMapCustomerCluster {
  pincode: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  count: number;
  individualCount: number;
  businessCount: number;
}

export interface AdminGeoOverviewData {
  partners: AdminMapPartnerPin[];
  customers: AdminMapCustomerCluster[];
  stats: {
    totalPartners: number;
    mappedPartners: number;
    unmappedPartners: number;
    totalCustomers: number;
    mappedCustomerCount: number;
    customerPincodes: number;
    tierBreakdown: Array<{ tier: string; count: number }>;
    categoryBreakdown: Array<{ category: string; count: number }>;
    customerTypeBreakdown: { individual: number; business: number };
  };
}
