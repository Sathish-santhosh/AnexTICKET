import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionCode } from '@anexticket/shared';
import {
  AUTHENTICATED_ONLY_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSIONS_KEY,
} from '../decorators/auth.decorators';
import { AppException } from '../exceptions/app-exception';
import { AuthenticatedPrincipal } from '../types/auth-principal';

/**
 * Deny-by-default authorization guard.
 * Every non-@Public route MUST declare either @RequirePermissions(...) or @AuthenticatedOnly().
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<PermissionCode[]>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const req = context.switchToHttp().getRequest<{ user?: AuthenticatedPrincipal }>();
    const user = req.user;
    if (!user) {
      throw new AppException('UNAUTHORIZED', 'Authentication required', HttpStatus.UNAUTHORIZED);
    }

    if (authenticatedOnly && (!requiredPermissions || requiredPermissions.length === 0)) {
      return true;
    }

    if (!requiredPermissions || requiredPermissions.length === 0) {
      // Fail closed: endpoints missing an explicit RBAC policy are denied by default
      throw new AppException(
        'FORBIDDEN_POLICY_MISSING',
        'Access denied by default policy',
        HttpStatus.FORBIDDEN,
      );
    }

    const granted = new Set<PermissionCode>(user.permissions);
    const missing = requiredPermissions.filter((perm) => !granted.has(perm));
    if (missing.length > 0) {
      throw new AppException(
        'FORBIDDEN',
        'You do not have permission to perform this action',
        HttpStatus.FORBIDDEN,
      );
    }

    return true;
  }
}
