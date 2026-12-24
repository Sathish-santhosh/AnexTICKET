import crypto from 'crypto';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('AnexTicket'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  DATABASE_RW_URL: z.string().optional(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_DOMAIN: z.string().optional(),
  SWAGGER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  JWT_KID: z.string().default('anexticket-dev-key-1'),
  JWT_PRIVATE_KEY_PEM: z.string().optional(),
  JWT_PUBLIC_KEY_PEM: z.string().optional(),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_ADMIN_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
  JWT_ISSUER: z.string().default('anexticket-api'),
  JWT_AUDIENCE: z.string().default('anexticket-clients'),
  OTP_HMAC_PEPPER: z.string().min(32),
  CSRF_SECRET: z.string().min(32),
  INTERNAL_SERVICE_JWT_SECRET: z.string().min(32),
  DATA_ENCRYPTION_KEY: z.string().min(32),
  OTP_PROVIDER: z.enum(['console', 'msg91']).default('console'),
  /** Request notification SMS: console logs only (dev); msg91 sends through MSG91 Flow with DLT templates. */
  NOTIFY_SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
  /** Outbox poll interval for live updates and notifications; 0 turns the dispatcher off. */
  OUTBOX_POLL_MS: z.coerce.number().int().min(0).max(60000).default(1000),
  /** SLA breach / reminder / escalation and 72 h auto-close sweep interval; 0 turns it off. */
  SLA_SWEEP_MS: z.coerce.number().int().min(0).max(3600000).default(60000),
  // Phase 5: nightly scorecards are checked hourly; reports are polled every 5 s (0 = off, e2e drives them)
  SCORECARD_SWEEP_MS: z.coerce.number().int().min(0).max(86400000).default(3600000),
  REPORT_POLL_MS: z.coerce.number().int().min(0).max(600000).default(5000),
  DEV_EXPOSE_OTP_PREVIEW: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('no-reply@anexticket.local'),
  BREVO_API_KEY: z.string().optional(),
  EMAIL_SENDER_NAME: z.string().default('AnexSecure Support'),
  EMAIL_SENDER_EMAIL: z.string().default('no-reply@anexticket.local'),
  ADMIN_NOTIFY_EMAIL: z.string().optional(),
  NEXT_PUBLIC_ADMIN_URL: z.string().default('http://localhost:3001'),
  /** Customer & engineer portal; engineer onboarding links point here (universal-link host for the app). */
  NEXT_PUBLIC_PORTAL_URL: z.string().default('http://localhost:3000'),
  /** PKCS#12 (.p12/.pfx) signing certificate for partner certificates, base64. Dev self-signs when unset. */
  PARTNER_CERT_P12_BASE64: z.string().optional(),
  PARTNER_CERT_P12_PASSPHRASE: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  S3_BUCKET_PARTNER_DOCS: z.string().default('anexticket-local-partner-docs'),
  S3_BUCKET_TICKET_MEDIA: z.string().default('anexticket-local-ticket-media'),
  S3_BUCKET_EXPORTS: z.string().default('anexticket-local-exports'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  KYB_PROVIDER: z.enum(['sandbox', 'live']).default('sandbox'),
  KYB_WEBHOOK_SECRET: z.string().min(16).default('dev-only-kyb-webhook-secret-0123456789'),
  MSG91_BASE_URL: z.string().url().default('https://control.msg91.com/api/v5'),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_SENDER_ID: z.string().default('ANXTKT'),
  MSG91_TEMPLATE_ID_OTP: z.string().optional(),
  MSG91_TEMPLATE_ID_RESET: z.string().optional(),
  MSG91_OTP_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(60).default(5),
  INDIA_POST_API_URL: z.string().url().default('https://api.postalpincode.in'),
  GEOCODER_API_URL: z.string().url().default('https://nominatim.openstreetmap.org'),
  GEOCODER_USER_AGENT: z.string().default('AnexTicket/1.0 (https://anexticket.local)'),
  DATA_SERVICE_URL: z.string().optional(),
  NEXT_PUBLIC_SUPPORT_PHONE: z.string().default('+91 1800-000-0000'),
  NEXT_PUBLIC_SUPPORT_EMAIL: z.string().default('support@anexticket.local'),
});

export type AppEnv = z.infer<typeof envSchema> & {
  resolvedJwtPrivateKeyPem: string;
  resolvedJwtPublicKeyPem: string;
  allowedOrigins: string[];
};

let cachedEnv: AppEnv | null = null;

export function loadEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const env = parsed.data;
  const isProd = env.NODE_ENV === 'production';

  // Production guardrails: forbid dev placeholder secrets & require explicit ES256 keys
  if (isProd) {
    const secrets = [
      ['OTP_HMAC_PEPPER', env.OTP_HMAC_PEPPER],
      ['CSRF_SECRET', env.CSRF_SECRET],
      ['INTERNAL_SERVICE_JWT_SECRET', env.INTERNAL_SERVICE_JWT_SECRET],
      ['DATA_ENCRYPTION_KEY', env.DATA_ENCRYPTION_KEY],
    ] as const;
    for (const [name, value] of secrets) {
      if (value.startsWith('dev-only') || value.startsWith('ci-only')) {
        throw new Error(`Production startup refused: ${name} uses a placeholder value`);
      }
    }
    if (!env.JWT_PRIVATE_KEY_PEM || !env.JWT_PUBLIC_KEY_PEM) {
      throw new Error(
        'Production startup refused: JWT_PRIVATE_KEY_PEM and JWT_PUBLIC_KEY_PEM are required',
      );
    }
    if (env.OTP_PROVIDER === 'msg91' && (!env.MSG91_AUTH_KEY || !env.MSG91_TEMPLATE_ID_OTP)) {
      throw new Error(
        'Production startup refused: MSG91_AUTH_KEY and MSG91_TEMPLATE_ID_OTP are required when OTP_PROVIDER=msg91',
      );
    }
    if (env.KYB_PROVIDER === 'live' && env.KYB_WEBHOOK_SECRET.startsWith('dev-only')) {
      throw new Error(
        'Production startup refused: KYB_WEBHOOK_SECRET uses a placeholder value',
      );
    }
  }

  let privateKeyPem = env.JWT_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n');
  let publicKeyPem = env.JWT_PUBLIC_KEY_PEM?.replace(/\\n/g, '\n');

  if (!privateKeyPem || !publicKeyPem) {
    const pair = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    privateKeyPem = pair.privateKey;
    publicKeyPem = pair.publicKey;
  }

  const allowedOrigins = env.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  cachedEnv = {
    ...env,
    resolvedJwtPrivateKeyPem: privateKeyPem,
    resolvedJwtPublicKeyPem: publicKeyPem,
    allowedOrigins,
  };
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
