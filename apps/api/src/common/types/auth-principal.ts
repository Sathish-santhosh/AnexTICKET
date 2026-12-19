import { RoleCode, UserType, PermissionCode } from '@anexticket/shared';

export interface AuthenticatedPrincipal {
  userId: string;
  userType: UserType;
  partnerId: string | null;
  roles: RoleCode[];
  permissions: PermissionCode[];
  sessionEpoch: number;
  sessionId?: string;
}

export interface RequestMeta {
  requestId: string;
  ipAddress: string;
  userAgent: string;
}
