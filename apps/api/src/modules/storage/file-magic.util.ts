const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export interface MagicCheckResult {
  valid: boolean;
  detectedMime: string | null;
  reason?: string;
}

/**
 * Inspects leading magic bytes of an uploaded object to defeat spoofed Content-Type
 * headers and dangerous executables / HTML XSS payloads.
 */
export function verifyFileMagicBytes(buffer: Buffer, declaredMime: string): MagicCheckResult {
  if (buffer.length < 4) {
    return { valid: false, detectedMime: null, reason: 'File is empty or truncated' };
  }

  // Reject executable signatures (Windows PE/MZ, Linux ELF, Mach-O)
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46)
  ) {
    return { valid: false, detectedMime: 'application/octet-stream', reason: 'Executable files are forbidden' };
  }

  // Detect PDF (%PDF-)
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return declaredMime === 'application/pdf'
      ? { valid: true, detectedMime: 'application/pdf' }
      : { valid: false, detectedMime: 'application/pdf', reason: 'Declared MIME does not match PDF content' };
  }

  // Detect JPEG (FF D8 FF)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return declaredMime === 'image/jpeg'
      ? { valid: true, detectedMime: 'image/jpeg' }
      : { valid: false, detectedMime: 'image/jpeg', reason: 'Declared MIME does not match JPEG content' };
  }

  // Detect PNG (89 50 4E 47 0D 0A 1A 0A)
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return declaredMime === 'image/png'
      ? { valid: true, detectedMime: 'image/png' }
      : { valid: false, detectedMime: 'image/png', reason: 'Declared MIME does not match PNG content' };
  }

  // Detect WebP (RIFF....WEBP)
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return declaredMime === 'image/webp'
      ? { valid: true, detectedMime: 'image/webp' }
      : { valid: false, detectedMime: 'image/webp', reason: 'Declared MIME does not match WebP content' };
  }

  return {
    valid: false,
    detectedMime: null,
    reason: 'Unsupported or corrupted file signature. Only valid PDF, JPEG, PNG, or WebP files are allowed.',
  };
}

export function containsEicarTestSignature(buffer: Buffer): boolean {
  return buffer.toString('latin1').includes(EICAR_SIGNATURE);
}

export function sanitizeFileName(raw: string): string {
  const base = raw.replace(/[\\/]/g, '_').replace(/[^a-zA-Z0-9._-]/g, '_').trim();
  return (base || 'document').slice(0, 120);
}
