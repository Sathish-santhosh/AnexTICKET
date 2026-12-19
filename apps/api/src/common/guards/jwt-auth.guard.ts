import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { AppException } from '../exceptions/app-exception';
import { AuthenticatedPrincipal } from '../types/auth-principal';
import { JwtTokenService } from '../../modules/auth/jwt-token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtTokens: JwtTokenService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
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

    const token = authHeader.slice(7).trim();
    const claims = this.jwtTokens.verifyAccessToken(token);

    // Check instant suspension revocation via session_epoch (30s Valkey cache -> DB fallback)
    let activeEpoch = await this.redis.getSessionEpoch(claims.sub);
    if (activeEpoch === null) {
      const user = await this.prisma.user.findUnique({
        where: { id: claims.sub },
        select: { sessionEpoch: true, status: true, deletedAt: true },
      });
      if (!user || user.deletedAt || user.status !== 'ACTIVE') {
        throw new AppException(
          'ACCOUNT_INACTIVE',
          'Account is suspended or inactive',
          HttpStatus.UNAUTHORIZED,
        );
      }
      activeEpoch = user.sessionEpoch;
      await this.redis.setSessionEpoch(claims.sub, activeEpoch, 30);
    }

    if (claims.epoch !== activeEpoch) {
      throw new AppException(
        'SESSION_REVOKED',
        'Session has been revoked; please sign in again',
        HttpStatus.UNAUTHORIZED,
      );
    }

    req.user = {
      userId: claims.sub,
      userType: claims.userType,
      partnerId: claims.partnerId,
      roles: claims.roles,
      permissions: claims.permissions,
      sessionEpoch: claims.epoch,
      sessionId: claims.sid,
    };

    return true;
  }
}
