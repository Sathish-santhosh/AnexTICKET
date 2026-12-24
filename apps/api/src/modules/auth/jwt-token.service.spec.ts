import { resetEnvCacheForTests } from '../../config/env.config';
import { JwtTokenService } from './jwt-token.service';

describe('JwtTokenService (ES256)', () => {
  beforeAll(() => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
    process.env.OTP_HMAC_PEPPER = 'test-pepper-0123456789abcdef0123456789';
    process.env.CSRF_SECRET = 'test-csrf-0123456789abcdef0123456789abcdef';
    process.env.INTERNAL_SERVICE_JWT_SECRET = 'test-svc-0123456789abcdef0123456789abcdef';
    process.env.DATA_ENCRYPTION_KEY = 'test-enc-0123456789abcdef0123456789abcdef';
    resetEnvCacheForTests();
  });

  it('signs and verifies ES256 access tokens with claims and kid', () => {
    const svc = new JwtTokenService();
    const { token, expiresInSeconds } = svc.signAccessToken({
      sub: 'user-123',
      userType: 'ADMIN',
      partnerId: null,
      roles: ['SUPER_ADMIN'],
      permissions: ['settings:read', 'audit:read'],
      epoch: 3,
      sid: 'sess-1',
    });
    expect(expiresInSeconds).toBe(600); // Admin shorter TTL
    const verified = svc.verifyAccessToken(token);
    expect(verified.sub).toBe('user-123');
    expect(verified.epoch).toBe(3);
    expect(verified.roles).toEqual(['SUPER_ADMIN']);
    expect(verified.pwc).toBeUndefined();
  });

  it('carries the pending-password-change flag through sign and verify', () => {
    const svc = new JwtTokenService();
    const base = { sub: 'eng-1', userType: 'ENGINEER' as const, partnerId: 'p-1', roles: [], permissions: [], epoch: 1, sid: 's' };
    expect(svc.verifyAccessToken(svc.signAccessToken({ ...base, pwc: true }).token).pwc).toBe(true);
    expect(svc.verifyAccessToken(svc.signAccessToken({ ...base, pwc: false }).token).pwc).toBeUndefined();
  });

  it('rejects tampered access tokens', () => {
    const svc = new JwtTokenService();
    const { token } = svc.signAccessToken({
      sub: 'user-123',
      userType: 'CUSTOMER',
      partnerId: null,
      roles: ['CUSTOMER'],
      permissions: ['settings:read'],
      epoch: 1,
    });
    const broken = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
    expect(() => svc.verifyAccessToken(broken)).toThrow('Access token is invalid or expired');
  });

  it('keeps MFA challenge tokens strictly separate from access tokens', () => {
    const svc = new JwtTokenService();
    const challenge = svc.signMfaChallengeToken({
      sub: 'admin-1',
      purpose: 'MFA_VERIFY',
      portal: 'ADMIN',
    });
    expect(() => svc.verifyAccessToken(challenge)).toThrow();
    expect(svc.verifyMfaChallengeToken(challenge).purpose).toBe('MFA_VERIFY');
  });
});
