import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function deriveKey(rawSecret: string): Buffer {
  return crypto.createHash('sha256').update(rawSecret, 'utf8').digest();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hmacSha256Hex(value: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(value, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Encrypts sensitive field values (e.g., TOTP secrets, KYB payloads) using AES-256-GCM.
 */
export function encryptSecret(plaintext: string, rawKey: string): string {
  const key = deriveKey(rawKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string, rawKey: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(rawKey);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64url'), {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  const num = crypto.randomInt(0, max);
  return num.toString().padStart(digits, '0');
}

/**
 * Generates deterministic SHA-256 hash chain entry for append-only audit_logs.
 */
export function computeAuditRowHash(
  prevHash: string,
  payload: {
    actorUserId: string | null;
    action: string;
    entity: string;
    entityId: string | null;
    reason: string | null;
    createdAtIso: string;
  },
): string {
  const canonical = JSON.stringify({
    prevHash,
    actorUserId: payload.actorUserId,
    action: payload.action,
    entity: payload.entity,
    entityId: payload.entityId,
    reason: payload.reason,
    createdAtIso: payload.createdAtIso,
  });
  return sha256Hex(canonical);
}

/**
 * Masks phone number for structured logging / PII protection (e.g., +91******1234).
 */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone || phone.length < 4) return '****';
  return `${phone.slice(0, 3)}******${phone.slice(-4)}`;
}
