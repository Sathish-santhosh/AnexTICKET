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
