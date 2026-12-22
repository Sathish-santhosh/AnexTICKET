import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { generateTotpCode } from '../../src/common/crypto/totp.util';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';

const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const SEED_TOTP_SECRET = process.env.SEED_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

export function setTestEnv(): void {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL =
    process.env.DATABASE_URL ||
    'postgresql://anexticket_admin:CHANGE_ME_LOCAL_ONLY@localhost:5434/anexticket?schema=public';
  process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6380';
  process.env.S3_ENDPOINT = process.env.S3_ENDPOINT || 'http://localhost:4566';
  process.env.S3_REGION = process.env.S3_REGION || 'ap-south-1';
  process.env.S3_FORCE_PATH_STYLE = 'true';
  process.env.OTP_PROVIDER = 'console';
  process.env.DEV_EXPOSE_OTP_PREVIEW = 'true';
  process.env.OTP_HMAC_PEPPER =
    process.env.OTP_HMAC_PEPPER || 'dev-only-replace-with-64-hex-chars-otp-hmac-pepper-0123456789abcdef';
  process.env.CSRF_SECRET =
    process.env.CSRF_SECRET || 'dev-only-replace-with-64-hex-chars-csrf-secret-0123456789abcdef';
  process.env.INTERNAL_SERVICE_JWT_SECRET =
    process.env.INTERNAL_SERVICE_JWT_SECRET || 'dev-only-replace-with-64-hex-chars-service-secret-0123456789';
  process.env.DATA_ENCRYPTION_KEY =
    process.env.DATA_ENCRYPTION_KEY || 'dev-only-replace-with-64-hex-chars-data-enc-key-0123456789abcdef';
}

/** Boots the real AppModule. With `listen`, binds a random local port (needed for socket.io clients). */
export async function createTestApp(opts: { listen?: boolean } = {}): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  if (opts.listen) await app.listen(0, '127.0.0.1');
  else await app.init();
  const redis = app.get(RedisService);
  await redis.ensureConnected();
  const throttleKeys = await redis.client.keys('throttle:*');
  if (throttleKeys.length > 0) await redis.client.del(...throttleKeys);
  return app;
}

export async function loginSeededAdmin(app: INestApplication, email: string): Promise<string> {
  const login = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: SEED_PASSWORD, portal: 'ADMIN' })
    .expect(200);
  if (login.body.data.accessToken) return login.body.data.accessToken as string;
  const verify = await request(app.getHttpServer())
    .post('/api/v1/auth/2fa/verify')
    .send({ challengeToken: login.body.data.challengeToken, code: generateTotpCode(SEED_TOTP_SECRET) })
    .expect(200);
  return verify.body.data.accessToken as string;
}

export async function registerCustomer(
  app: INestApplication,
  phone: string,
  fullName: string,
  email?: string,
): Promise<{ token: string; userId: string }> {
  const otp = await request(app.getHttpServer())
    .post('/api/v1/auth/otp/send')
    .send({ phone, audience: 'PORTAL' })
    .expect(200);
  const reg = await request(app.getHttpServer())
    .post('/api/v1/auth/register/customer')
    .send({
      accountType: 'INDIVIDUAL',
      fullName,
      phone,
      ...(email ? { email } : {}),
      otpCode: otp.body.data.devPreviewOtp,
      addressLine: '12 Second Avenue, Anna Nagar',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600040',
      preferredLanguage: 'en',
      acceptTerms: true,
    })
    .expect(201);
  return { token: reg.body.data.accessToken as string, userId: reg.body.data.user.id as string };
}

/** Removes everything the test created. Tickets need the purge flag (timeline is append-only). */
export async function purgeCustomers(prisma: PrismaService, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  const profiles = await prisma.customerProfile.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
  const customerIds = profiles.map((p) => p.id);
  const tickets = await prisma.ticket.findMany({ where: { customerId: { in: customerIds } }, select: { id: true } });
  const ticketIds = tickets.map((t) => t.id);
  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('app.allow_ticket_purge', 'on', true)`,
    prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } }),
  ]);
  const outbox = await prisma.outboxEvent.findMany({
    where: { aggregate: 'ticket', aggregateId: { in: ticketIds } },
    select: { id: true },
  });
  await prisma.notificationDelivery.deleteMany({ where: { outboxEventId: { in: outbox.map((o) => o.id) } } });
  await prisma.outboxEvent.deleteMany({ where: { id: { in: outbox.map((o) => o.id) } } });
  await prisma.customerDevice.deleteMany({ where: { customerId: { in: customerIds } } });
  await prisma.customerSite.deleteMany({ where: { customerId: { in: customerIds } } });
  await prisma.idempotencyKey.deleteMany({ where: { userId: { in: userIds } } });
  // Users stay (audit rows reference them) but are deactivated
  await prisma.user.updateMany({
    where: { id: { in: userIds } },
    data: { status: 'INACTIVE', deletedAt: new Date(), phone: null },
  });
}
