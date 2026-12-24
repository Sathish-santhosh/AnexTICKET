import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ALLOW_PENDING_PASSWORD_KEY, IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { AppException } from '../exceptions/app-exception';
import { AuthenticatedPrincipal } from '../types/auth-principal';
import { AccessTokenVerifier } from './access-token.verifier';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: AccessTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthenticatedPrincipal }>();
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppException('UNAUTHORIZED', 'Missing bearer access token', HttpStatus.UNAUTHORIZED);
    }

    req.user = await this.verifier.verify(authHeader.slice(7).trim());

    // Temporary-password sessions may only set a new password (plus /auth/me and sign-out)
    if (req.user.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!allowed) {
        throw new AppException(
          'PASSWORD_CHANGE_REQUIRED',
          'Set your own password to continue.',
          HttpStatus.FORBIDDEN,
        );
      }
    }
    return true;
  }
}
