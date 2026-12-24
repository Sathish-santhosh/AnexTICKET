import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../exceptions/app-exception';
import { AuthenticatedPrincipal } from '../types/auth-principal';
import { JwtTokenService } from '../../modules/auth/jwt-token.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

/**
 * Verifies an access token and its session epoch (instant revocation on suspension).
 * Shared by the HTTP guard and the realtime socket handshake.
 */
@Injectable()
export class AccessTokenVerifier {
  constructor(
    private readonly jwtTokens: JwtTokenService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async verify(token: string): Promise<AuthenticatedPrincipal> {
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

    return {
      userId: claims.sub,
      userType: claims.userType,
      partnerId: claims.partnerId,
      roles: claims.roles,
      permissions: claims.permissions,
      sessionEpoch: claims.epoch,
      sessionId: claims.sid,
      ...(claims.pwc === true ? { mustChangePassword: true } : {}),
    };
  }
}
