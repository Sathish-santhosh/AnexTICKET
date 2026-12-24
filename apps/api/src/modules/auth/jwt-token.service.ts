import { HttpStatus, Injectable } from '@nestjs/common';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { PermissionCode, RoleCode, UserType } from '@anexticket/shared';
import { loadEnv } from '../../config/env.config';
import { AppException } from '../../common/exceptions/app-exception';

export interface AccessTokenClaims {
  sub: string;
  userType: UserType;
  partnerId: string | null;
  roles: RoleCode[];
  permissions: PermissionCode[];
  epoch: number;
  sid?: string;
  /** Password change pending (temporary password). */
  pwc?: boolean;
}

export interface MfaChallengeClaims {
  sub: string;
  purpose: 'MFA_VERIFY' | 'MFA_SETUP';
  portal: 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER' | 'PORTAL';
}

@Injectable()
export class JwtTokenService {
  signAccessToken(claims: AccessTokenClaims): { token: string; expiresInSeconds: number } {
    const env = loadEnv();
    const ttl =
      claims.userType === 'ADMIN' ? env.JWT_ADMIN_ACCESS_TTL_SECONDS : env.JWT_ACCESS_TTL_SECONDS;

    const options: SignOptions = {
      algorithm: 'ES256',
      keyid: env.JWT_KID,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      expiresIn: ttl,
    };

    const token = jwt.sign(
      {
        sub: claims.sub,
        userType: claims.userType,
        partnerId: claims.partnerId,
        roles: claims.roles,
        permissions: claims.permissions,
        epoch: claims.epoch,
        sid: claims.sid,
        // Present only while a temporary password must be replaced (see JwtAuthGuard)
        ...(claims.pwc ? { pwc: true } : {}),
        typ: 'access',
      },
      env.resolvedJwtPrivateKeyPem,
      options,
    );

    return { token, expiresInSeconds: ttl };
  }

  verifyAccessToken(token: string): AccessTokenClaims {
    const env = loadEnv();
    try {
      const payload = jwt.verify(token, env.resolvedJwtPublicKeyPem, {
        algorithms: ['ES256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      }) as JwtPayload;

      if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
        throw new Error('Invalid token type');
      }

      return {
        sub: payload.sub,
        userType: payload.userType as UserType,
        partnerId: (payload.partnerId as string | null) ?? null,
        roles: (payload.roles as RoleCode[]) ?? [],
        permissions: (payload.permissions as PermissionCode[]) ?? [],
        epoch: Number(payload.epoch ?? 0),
        sid: payload.sid as string | undefined,
        ...(payload.pwc === true ? { pwc: true } : {}),
      };
    } catch {
      throw new AppException(
        'INVALID_ACCESS_TOKEN',
        'Access token is invalid or expired',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  signMfaChallengeToken(claims: MfaChallengeClaims): string {
    const env = loadEnv();
    return jwt.sign(
      {
        sub: claims.sub,
        purpose: claims.purpose,
        portal: claims.portal,
        typ: 'mfa_challenge',
      },
      env.resolvedJwtPrivateKeyPem,
      {
        algorithm: 'ES256',
        keyid: env.JWT_KID,
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        expiresIn: 300, // 5 minutes
      },
    );
  }

  verifyMfaChallengeToken(token: string): MfaChallengeClaims {
    const env = loadEnv();
    try {
      const payload = jwt.verify(token, env.resolvedJwtPublicKeyPem, {
        algorithms: ['ES256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      }) as JwtPayload;

      if (payload.typ !== 'mfa_challenge' || typeof payload.sub !== 'string') {
        throw new Error('Invalid challenge token');
      }
      return {
        sub: payload.sub,
        purpose: payload.purpose as 'MFA_VERIFY' | 'MFA_SETUP',
        portal: payload.portal as 'ADMIN' | 'PARTNER' | 'CUSTOMER' | 'ENGINEER',
      };
    } catch {
      throw new AppException(
        'INVALID_MFA_CHALLENGE',
        'MFA challenge expired or invalid; please log in again',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}
