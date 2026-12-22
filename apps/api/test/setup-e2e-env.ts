/**
 * Runs before every e2e spec (jest setupFiles). Points the API at a dedicated
 * test database and Valkey DB index so e2e runs never touch local dev data
 * (they reset admin MFA, create users, tickets, OTP keys...).
 *
 * Local:  pnpm test:e2e:setup   (once: creates anexticket_test, migrates, seeds)
 *         pnpm test:e2e
 * CI:     set E2E_DATABASE_URL / E2E_REDIS_URL to the throwaway service URLs.
 */
import fs from 'node:fs';
import path from 'node:path';

export const E2E_DB_NAME = 'anexticket_test';

/** Dev DATABASE_URL from apps/api/.env with the database name swapped for the test DB. */
function localTestDbUrl(): string {
  const envFile = path.resolve(__dirname, '..', '.env');
  const line = fs.existsSync(envFile)
    ? fs
        .readFileSync(envFile, 'utf8')
        .split(/\r?\n/)
        .find((l) => l.startsWith('DATABASE_URL='))
    : undefined;
  const url = new URL(
    line
      ?.slice('DATABASE_URL='.length)
      .trim()
      .replace(/^["']|["']$/g, '') ||
      'postgresql://anexticket_admin:CHANGE_ME_LOCAL_ONLY@localhost:5434/anexticket?schema=public',
  );
  url.pathname = `/${E2E_DB_NAME}`;
  return url.toString();
}

process.env.DATABASE_URL = process.env.E2E_DATABASE_URL || localTestDbUrl();
process.env.REDIS_URL = process.env.E2E_REDIS_URL || 'redis://localhost:6380/1';
delete process.env.DATABASE_RW_URL;

// Safety net: outside CI, refuse to run against anything but a *_test database.
const dbName = new URL(process.env.DATABASE_URL).pathname.replace(/^\//, '');
if (!process.env.CI && !dbName.endsWith('_test')) {
  throw new Error(
    `e2e refused: DATABASE_URL points at "${dbName}". Use a *_test database (see test/setup-e2e-env.ts).`,
  );
}

// The SLA / auto-close sweep runs only when a spec calls SlaSweeper.sweepOnce() itself
process.env.SLA_SWEEP_MS = '0';
process.env.SCORECARD_SWEEP_MS = '0';
process.env.REPORT_POLL_MS = '0';
