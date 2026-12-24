const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Lightweight browser-side pre-upload check (size, MIME, and file magic bytes)
 * so spoofed or oversized files are rejected immediately before hitting S3.
 * Server-side magic-byte + malware scan still runs authoritatively on confirm/verify.
 */
export async function validateUploadFileClient(
  file: File,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (file.size <= 0) {
    return { ok: false, reason: 'Selected file is empty.' };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, reason: 'File exceeds the 10 MB maximum size limit.' };
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      reason: 'Only PDF, JPEG, PNG, or WebP files are allowed.',
    };
  }

  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (header.length < 4) {
      return { ok: false, reason: 'File appears empty or corrupted.' };
    }
    if (file.type === 'application/pdf') {
      const isPdf =
        header.length >= 5 &&
        header[0] === 0x25 &&
        header[1] === 0x50 &&
        header[2] === 0x44 &&
        header[3] === 0x46 &&
        header[4] === 0x2d;
      if (!isPdf) {
        return { ok: false, reason: 'File content is not a valid PDF (%PDF- signature missing).' };
      }
    } else if (file.type === 'image/jpeg') {
      if (!(header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff)) {
        return { ok: false, reason: 'File content is not a valid JPEG image.' };
      }
    } else if (file.type === 'image/png') {
      const isPng =
        header.length >= 8 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47;
      if (!isPng) {
        return { ok: false, reason: 'File content is not a valid PNG image.' };
      }
    } else if (file.type === 'image/webp') {
      const riff = String.fromCharCode(header[0], header[1], header[2], header[3]);
      const webp = String.fromCharCode(header[8], header[9], header[10], header[11]);
      if (header.length < 12 || riff !== 'RIFF' || webp !== 'WEBP') {
        return { ok: false, reason: 'File content is not a valid WebP image.' };
      }
    }
  } catch {
    return { ok: false, reason: 'Could not read selected file for verification.' };
  }

  return { ok: true };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
