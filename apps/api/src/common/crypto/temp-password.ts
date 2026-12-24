import { randomInt } from 'node:crypto';

// No look-alike characters (0/O, 1/l/I) so the password can be typed from a phone screen.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*!?';

/** How long an emailed temporary password works before the partner must resend it. */
export const TEMP_PASSWORD_TTL_DAYS = 7;

function pick(chars: string): string {
  return chars[randomInt(chars.length)];
}

/**
 * Random temporary password that always meets the strong-password rule
 * (upper, lower, digit and symbol, 12 characters by default).
 */
export function generateTempPassword(length = 12): string {
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < Math.max(length, 8)) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function tempPasswordExpiry(from = new Date()): Date {
  return new Date(from.getTime() + TEMP_PASSWORD_TTL_DAYS * 24 * 60 * 60 * 1000);
}
