import { containsEicarTestSignature, sanitizeFileName, verifyFileMagicBytes } from './file-magic.util';

describe('file-magic.util', () => {
  it('accepts valid PDF, JPEG, PNG, and WebP magic headers matching declared MIME', () => {
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'ascii');
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = Buffer.concat([
      Buffer.from('RIFF', 'ascii'),
      Buffer.alloc(4),
      Buffer.from('WEBP', 'ascii'),
      Buffer.alloc(4),
    ]);

    expect(verifyFileMagicBytes(pdf, 'application/pdf')).toEqual({
      valid: true,
      detectedMime: 'application/pdf',
    });
    expect(verifyFileMagicBytes(jpg, 'image/jpeg')).toEqual({
      valid: true,
      detectedMime: 'image/jpeg',
    });
    expect(verifyFileMagicBytes(png, 'image/png')).toEqual({
      valid: true,
      detectedMime: 'image/png',
    });
    expect(verifyFileMagicBytes(webp, 'image/webp')).toEqual({
      valid: true,
      detectedMime: 'image/webp',
    });
  });

  it('rejects MIME spoofing, executables (PE/ELF), and HTML XSS payloads', () => {
    const pdf = Buffer.from('%PDF-1.4\ntest', 'ascii');
    const pe = Buffer.from([0x4d, 0x5a, 0x90, 0x00]);
    const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02]);
    const html = Buffer.from('<script>alert(1)</script>', 'utf8');

    expect(verifyFileMagicBytes(pdf, 'image/png').valid).toBe(false);
    expect(verifyFileMagicBytes(pe, 'application/pdf').valid).toBe(false);
    expect(verifyFileMagicBytes(elf, 'image/jpeg').valid).toBe(false);
    expect(verifyFileMagicBytes(html, 'application/pdf').valid).toBe(false);
  });

  it('detects EICAR antivirus test string and sanitizes unsafe file names', () => {
    const clean = Buffer.from('%PDF-1.7\nhello', 'ascii');
    const eicar = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      'ascii',
    );
    expect(containsEicarTestSignature(clean)).toBe(false);
    expect(containsEicarTestSignature(eicar)).toBe(true);
    expect(sanitizeFileName('../../etc/passwd<script>.pdf')).toBe('.._.._etc_passwd_script_.pdf');
  });
});
