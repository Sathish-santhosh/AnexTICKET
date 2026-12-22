import {
  computeAuditRowHash,
  decryptSecret,
  encryptSecret,
  hmacSha256Hex,
  maskPhone,
  timingSafeEqualHex,
} from './crypto.util';
import { buildTotpUri, generateTotpCode, generateTotpSecret, verifyTotpCode } from './totp.util';

describe('Crypto & TOTP utilities', () => {
  const key = 'unit-test-encryption-key-0123456789abcdef';

  it('encrypts and decrypts secrets round-trip with AES-256-GCM', () => {
    const encrypted = encryptSecret('JBSWY3DPEHPK3PXP', key);
    expect(encrypted).not.toContain('JBSWY3DPEHPK3PXP');
    expect(encrypted.split('.')).toHaveLength(3);
    expect(decryptSecret(encrypted, key)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('fails decryption if ciphertext is tampered with', () => {
    const encrypted = encryptSecret('sensitive-data', key);
    const parts = encrypted.split('.');
    // Flip a bit in the first ciphertext byte (the last base64url char may only carry padding bits).
    const data = Buffer.from(parts[2], 'base64url');
    data[0] ^= 0x01;
    parts[2] = data.toString('base64url');
    expect(() => decryptSecret(parts.join('.'), key)).toThrow();
  });

  it('computes HMAC-SHA256 OTP hashes with timing-safe comparison', () => {
    const pepper = 'test-pepper-0123456789abcdef0123456789';
    const hashA = hmacSha256Hex('+919000000030:LOGIN:482913', pepper);
    const hashB = hmacSha256Hex('+919000000030:LOGIN:482913', pepper);
    const hashC = hmacSha256Hex('+919000000030:LOGIN:482914', pepper);
    expect(timingSafeEqualHex(hashA, hashB)).toBe(true);
    expect(timingSafeEqualHex(hashA, hashC)).toBe(false);
  });

  it('chains audit row hashes deterministically', () => {
    const genesis = '0'.repeat(64);
    const h1 = computeAuditRowHash(genesis, {
      actorUserId: 'u1',
      action: 'LOGIN',
      entity: 'user',
      entityId: 'u1',
      reason: null,
      createdAtIso: '2026-12-19T00:00:00.000Z',
    });
    const h1Tampered = computeAuditRowHash(genesis, {
      actorUserId: 'u2',
      action: 'LOGIN',
      entity: 'user',
      entityId: 'u1',
      reason: null,
      createdAtIso: '2026-12-19T00:00:00.000Z',
    });
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(h1Tampered);
  });

  it('masks Indian phone numbers safely', () => {
    expect(maskPhone('+919876543210')).toBe('+91******3210');
    expect(maskPhone(null)).toBe('****');
  });

  it('generates and verifies RFC 6238 TOTP codes with drift window', () => {
    const secret = generateTotpSecret();
    const now = 1_766_120_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, now)).toBe(true);
    expect(verifyTotpCode(secret, code, 1, now + 29_000)).toBe(true);
    expect(verifyTotpCode(secret, '000000', 0, now)).toBe(code === '000000');
    expect(buildTotpUri(secret, 'admin@anexticket.local')).toContain('otpauth://totp/AnexTicket');
  });
});
