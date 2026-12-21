import { HttpStatus, Injectable } from '@nestjs/common';
import jwt, { SignOptions } from 'jsonwebtoken';
import { AppException } from '../../common/exceptions/app-exception';
import { loadEnv } from '../../config/env.config';

export interface OnboardingTokenClaims {
  sub: string;
  partnerId: string;
  scope: 'ONBOARDING';
}

const ONBOARDING_AUDIENCE = 'anexticket-onboarding';
const ONBOARDING_TTL_SECONDS = 4 * 60 * 60; // 4 hours

/**
 * Separate-audience ES256 token strictly scoped to /partner-onboarding/* routes.
 * Cannot authenticate against JwtAuthGuard on any operational, Admin, or Partner Desk endpoint.
 */
@Injectable()
export class OnboardingTokenService {
  signToken(claims: Omit<OnboardingTokenClaims, 'scope'>): {
    token: string;
    expiresInSeconds: number;
  } {
    const env = loadEnv();
    const options: SignOptions = {
      algorithm: 'ES256',
      expiresIn: ONBOARDING_TTL_SECONDS,
      issuer: env.JWT_ISSUER,
      audience: ONBOARDING_AUDIENCE,
      keyid: env.JWT_KID,
    };
    const token = jwt.sign({ ...claims, scope: 'ONBOARDING' }, env.resolvedJwtPrivateKeyPem, options);
    return { token, expiresInSeconds: ONBOARDING_TTL_SECONDS };
  }

  verifyFromHeader(authHeader: string | undefined): OnboardingTokenClaims {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new AppException(
        'ONBOARDING_TOKEN_MISSING',
        'Onboarding session token is required',
        HttpStatus.UNAUTHORIZED,
      );
    }
    const raw = authHeader.slice(7).trim();
    const env = loadEnv();
    try {
      const decoded = jwt.verify(raw, env.resolvedJwtPublicKeyPem, {
        algorithms: ['ES256'],
        issuer: env.JWT_ISSUER,
        audience: ONBOARDING_AUDIENCE,
      }) as OnboardingTokenClaims;
      if (decoded.scope !== 'ONBOARDING' || !decoded.partnerId || !decoded.sub) {
        throw new Error('Invalid scope');
      }
      return decoded;
    } catch {
      throw new AppException(
        'ONBOARDING_TOKEN_INVALID',
        'Onboarding session expired or invalid. Please sign in to continue your application.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}
