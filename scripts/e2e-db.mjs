// Creates (if missing), migrates and seeds the local e2e database `anexticket_test`
// inside the anexticket-postgres container. Dev DB `anexticket` is never touched.
// Usage: pnpm test:e2e:setup
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTAINER = 'anexticket-postgres';
const DB = 'anexticket_test';

// Same credentials as the dev DATABASE_URL in apps/api/.env, only the database name differs.
function testDbUrl() {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  const envFile = path.join(root, 'apps', 'api', '.env');
  const line = fs.existsSync(envFile)
    ? fs
        .readFileSync(envFile, 'utf8')
        .split(/\r?\n/)
        .find((l) => l.startsWith('DATABASE_URL='))
    : undefined;
  if (!line) throw new Error('DATABASE_URL not found in apps/api/.env (or set E2E_DATABASE_URL)');
  const url = new URL(
    line
      .slice('DATABASE_URL='.length)
      .trim()
      .replace(/^["']|["']$/g, ''),
  );
  url.pathname = `/${DB}`;
  return url.toString();
}
const DATABASE_URL = testDbUrl();

const psql = (sql) =>
  execFileSync(
    'docker',
    ['exec', CONTAINER, 'psql', '-U', 'anexticket_admin', '-d', 'postgres', '-tAc', sql],
    {
      encoding: 'utf8',
    },
  ).trim();

if (psql(`SELECT 1 FROM pg_database WHERE datname = '${DB}'`) !== '1') {
  psql(`CREATE DATABASE ${DB}`);
  console.log(`Created database ${DB}`);
} else {
  console.log(`Database ${DB} already exists`);
}

const env = { ...process.env, DATABASE_URL, NODE_ENV: 'development' };
delete env.DATABASE_RW_URL;
// Static command strings only (shell needed for pnpm.cmd on Windows).
const pnpm = (script) =>
  execSync(`pnpm --filter @anexticket/api ${script}`, { cwd: root, env, stdio: 'inherit' });

pnpm('db:migrate:deploy');
pnpm('db:seed');
console.log(`e2e database ready: ${DB}`);
