import { RoleCode, UserType, PermissionCode } from '@anexticket/shared';

export interface AuthenticatedPrincipal {
  userId: string;
  userType: UserType;
  partnerId: string | null;
  roles: RoleCode[];
  permissions: PermissionCode[];
  sessionEpoch: number;
  sessionId?: string;
  /** Signed in with a temporary password; only password-change endpoints are open. */
  mustChangePassword?: boolean;
}

export interface RequestMeta {
  requestId: string;
  ipAddress: string;
  userAgent: string;
}
