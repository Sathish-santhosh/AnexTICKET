import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import { PermissionCode } from '@anexticket/shared';
import { AuthenticatedPrincipal } from '../types/auth-principal';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRED_PERMISSIONS_KEY = 'requiredPermissions';
export const AUTHENTICATED_ONLY_KEY = 'authenticatedOnly';
export const ALLOW_PENDING_PASSWORD_KEY = 'allowPendingPassword';

/** Marks an endpoint as intentionally public (bypasses deny-by-default JWT guard). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Marks an endpoint as accessible to any authenticated user regardless of role. */
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY_KEY, true);

/**
 * Lets a user who signed in with a temporary password reach this endpoint. Everything else
 * answers 403 PASSWORD_CHANGE_REQUIRED until they set their own password.
 */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);

/** Enforces fine-grained RBAC permissions (all specified permissions required). */
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedPrincipal => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthenticatedPrincipal }>();
    return request.user;
  },
);
