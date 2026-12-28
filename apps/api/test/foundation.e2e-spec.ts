import { INestApplication, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { generateTotpCode } from '../src/common/crypto/totp.util';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const SEED_TOTP_SECRET =
  process.env.SEED_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

describe('AnexTicket Phase 1 Foundation E2E (Postgres + PostGIS + Valkey + RLS)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DEV_EXPOSE_OTP_PREVIEW = 'true';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://anexticket_admin:CHANGE_ME_LOCAL_ONLY@localhost:5434/anexticket?schema=public';
    process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6380';
    process.env.OTP_HMAC_PEPPER =
      process.env.OTP_HMAC_PEPPER || 'dev-only-replace-with-64-hex-chars-otp-hmac-pepper-0123456789abcdef';
    process.env.CSRF_SECRET =
      process.env.CSRF_SECRET || 'dev-only-replace-with-64-hex-chars-csrf-secret-0123456789abcdef';
    process.env.INTERNAL_SERVICE_JWT_SECRET =
      process.env.INTERNAL_SERVICE_JWT_SECRET ||
      'dev-only-replace-with-64-hex-chars-service-secret-0123456789';
    process.env.DATA_ENCRYPTION_KEY =
      process.env.DATA_ENCRYPTION_KEY ||
      'dev-only-replace-with-64-hex-chars-data-enc-key-0123456789abcdef';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    await redis.ensureConnected();
    const throttleKeys = await redis.client.keys('throttle:*');
    if (throttleKeys.length > 0) await redis.client.del(...throttleKeys);
    // The seeded demo engineer phone is used on every run: reset its OTP send counters (e2e Redis DB only)
    await redis.client.del('otp:send:15m:+919000000020', 'otp:send:day:+919000000020');
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves /health/live and /health/ready with postgres & valkey UP', async () => {
    const live = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(live.body.success).toBe(true);
    expect(live.body.data.status).toBe('ok');

    const ready = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(ready.body.data.status).toBe('ready');
    expect(ready.body.data.checks).toEqual({ postgres: 'up', valkey: 'up' });
  });

  it('exposes public /api/v1/app/config and protects private routes by default', async () => {
    const cfg = await request(app.getHttpServer()).get('/api/v1/app/config').expect(200);
    expect(cfg.body.data.appName).toBe('AnexTicket');
    expect(cfg.body.data.features.adminMfaRequired).toBe(true);

    await request(app.getHttpServer()).get('/api/v1/settings/master-data').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/audit-logs').expect(401);
  });

  it('enforces Admin mandatory TOTP 2FA (first-time QR setup + verify), audit access, and hash-chain verification', async () => {
    // Reset admin MFA state to verify full first-time QR enrollment end-to-end
    await prisma.user.update({
      where: { email: 'admin@anexticket.local' },
      data: { mfaEnabled: false, totpSecretEnc: null },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        identifier: 'admin@anexticket.local',
        password: SEED_PASSWORD,
        portal: 'ADMIN',
      })
      .expect(200);

    expect(loginRes.body.data.requiresMfa).toBe(true);
    expect(loginRes.body.data.mfaSetupRequired).toBe(true);
    expect(loginRes.body.data.challengeToken).toBeTruthy();
    expect(loginRes.body.data.accessToken).toBeUndefined();

    // First-time setup returns secret + otpauthUri containing AnexTicket issuer & email
    const setupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/setup')
      .send({ challengeToken: loginRes.body.data.challengeToken })
      .expect(200);
    expect(setupRes.body.data.otpauthUri).toContain('otpauth://totp/AnexTicket');
    expect(setupRes.body.data.otpauthUri).toContain('admin%40anexticket.local');

    const code = generateTotpCode(setupRes.body.data.secret);
    const mfaRes = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/verify')
      .send({ challengeToken: loginRes.body.data.challengeToken, code })
      .expect(200);

    const token = mfaRes.body.data.accessToken as string;
    expect(token).toBeTruthy();
    expect(mfaRes.body.data.user.roles).toContain('SUPER_ADMIN');

    // Second login must now require MFA_VERIFY (mfaSetupRequired: false)
    const secondLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        identifier: 'admin@anexticket.local',
        password: SEED_PASSWORD,
        portal: 'ADMIN',
      })
      .expect(200);
    expect(secondLogin.body.data.requiresMfa).toBe(true);
    expect(secondLogin.body.data.mfaSetupRequired).toBe(false);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meRes.body.data.email).toBe('admin@anexticket.local');

    const geoRes = await request(app.getHttpServer())
      .get('/api/v1/geo/pincodes/600040')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(geoRes.body.data[0].district).toBe('Chennai');

    const verifyRes = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs/verify')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(verifyRes.body.data.valid).toBe(true);

    // Leave local dev admin unenrolled so user can scan QR on next browser login
    await prisma.user.update({
      where: { email: 'admin@anexticket.local' },
      data: { mfaEnabled: false, totpSecretEnc: null },
    });
  });

  it('denies Support Agent from reading audit logs (RBAC)', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        identifier: 'support@anexticket.local',
        password: SEED_PASSWORD,
        portal: 'ADMIN',
      })
      .expect(200);
    const mfaRes = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/verify')
      .send({
        challengeToken: loginRes.body.data.challengeToken,
        code: generateTotpCode(SEED_TOTP_SECRET),
      })
      .expect(200);

    const token = mfaRes.body.data.accessToken as string;
    await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('rotates opaque refresh tokens and revokes family on reuse outside grace window', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/v1/auth/login')
      .send({
        identifier: 'partner@anexticket.local',
        password: SEED_PASSWORD,
        portal: 'PARTNER',
      })
      .expect(200);
    expect(login.body.data.accessToken).toBeTruthy();

    const firstCookies = login.headers['set-cookie'] as unknown as string[];
    const oldRefreshCookie = firstCookies.find((c) => c.startsWith('at_refresh='))!.split(';')[0];

    const rotated = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(rotated.body.data.accessToken).toBeTruthy();

    // Expire grace window in DB to simulate delayed attacker replay
    await prisma.$executeRaw`UPDATE "sessions" SET "grace_expires_at" = NOW() - INTERVAL '5 seconds' WHERE "rotated_at" IS NOT NULL`;

    const replay = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [oldRefreshCookie])
      .expect(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Legitimate rotated token in same family must now be revoked too
    const afterRevoke = await agent.post('/api/v1/auth/refresh').expect(401);
    expect(afterRevoke.body.error.code).toBe('SESSION_REVOKED');
  });

  it('blocks OTP brute force after 5 wrong attempts', async () => {
    const phone = '+919888877776';
    await redis.client.del(`otp:send:15m:${phone}`, `otp:send:day:${phone}`);
    await prisma.otpRequest.deleteMany({ where: { phone } });

    const sendRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/send')
      .send({ phone, audience: 'CUSTOMER' })
      .expect(200);
    const otp = sendRes.body.data.devPreviewOtp as string;
    const wrongOtp = otp === '000000' ? '111111' : '000000';

    for (let i = 0; i < 4; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/otp/verify')
        .send({ phone, code: wrongOtp, audience: 'CUSTOMER' })
        .expect(401);
    }

    const fifth = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: wrongOtp, audience: 'CUSTOMER' })
      .expect(429);
    expect(fifth.body.error.code).toBe('OTP_ATTEMPTS_EXCEEDED');

    // Even the real OTP must now fail after lockout
    await request(app.getHttpServer())
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: otp, audience: 'CUSTOMER' })
      .expect(429);
  });

  it('enforces PostgreSQL Row-Level Security on partner-scoped tables using app_rw', async () => {
    const partners = await prisma.partner.findMany({ orderBy: { legalName: 'asc' } });
    expect(partners.length).toBeGreaterThanOrEqual(2);
    const partnerA = partners[0];

    const visibleRows = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE app_rw`);
      await tx.$executeRaw`SELECT set_config('app.partner_id', ${partnerA.id}, true)`;
      return tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "partners"`;
    });

    expect(visibleRows).toHaveLength(1);
    expect(visibleRows[0].id).toBe(partnerA.id);
  });

  it('prevents mutation of append-only audit_logs via DB trigger', async () => {
    await expect(
      prisma.$executeRaw`UPDATE "audit_logs" SET "action" = 'TAMPERED' WHERE "id" = (SELECT MIN("id") FROM "audit_logs")`,
    ).rejects.toThrow(/append-only/);
  });

  it('supports unified PORTAL login, full customer registration, partner approval gate, admin auto-approved partner creation, and password reset', async () => {
    const suffix = `${Date.now()}`.slice(-6);
    const custPhone = `+9197${suffix}11`.slice(0, 13);
    const custEmail = `e2e.cust.${suffix}@anexticket.local`;
    const partnerEmail = `e2e.part.${suffix}@anexticket.local`;
    const partnerPhone = `+9196${suffix}22`.slice(0, 13);
    const adminPartnerEmail = `e2e.apart.${suffix}@anexticket.local`;
    const adminPartnerPhone = `+9195${suffix}33`.slice(0, 13);
    const companyName = `E2E Test Partner ${suffix} Pvt Ltd`;
    const adminCompanyName = `E2E Direct Partner ${suffix} Pvt Ltd`;

    // 1. Customer OTP + Full Business Registration
    const otpRes = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/send')
      .send({ phone: custPhone, audience: 'PORTAL' })
      .expect(200);

    const custReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register/customer')
      .send({
        accountType: 'BUSINESS',
        fullName: 'E2E Customer',
        companyName: `E2E Client Corp ${suffix}`,
        phone: custPhone,
        otpCode: otpRes.body.data.devPreviewOtp,
        email: custEmail,
        password: 'CustPass@2027!',
        addressLine: '14 Anna Nagar East',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600102',
        preferredLanguage: 'en',
        acceptTerms: true,
      })
      .expect(201);
    expect(custReg.body.data.user.userType).toBe('CUSTOMER');
    expect(custReg.body.data.user.partnerSummary).toBeUndefined();

    const custProfile = await prisma.customerProfile.findUnique({
      where: { userId: custReg.body.data.user.id },
    });
    expect(custProfile?.city).toBe('Chennai');
    expect(custProfile?.accountType).toBe('BUSINESS');

    // 2. Customer AND seeded Field Engineer both sign in through unified PORTAL login
    const custLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: custEmail, password: 'CustPass@2027!', portal: 'PORTAL' })
      .expect(200);
    expect(custLogin.body.data.user.email).toBe(custEmail);

    const engOtp = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/send')
      .send({ phone: '+919000000020', audience: 'PORTAL' })
      .expect(200);
    const engLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+919000000020', code: engOtp.body.data.devPreviewOtp, audience: 'PORTAL' })
      .expect(200);
    expect(engLogin.body.data.user.userType).toBe('ENGINEER');

    // 3. Partner Self-Registration creates PENDING_REVIEW with NO session & blocks login
    const partnerReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register/partner')
      .send({
        companyName,
        entityType: 'PVT_LTD',
        contactName: 'E2E Partner Owner',
        email: partnerEmail,
        phone: partnerPhone,
        password: 'PartnerPass@2027!',
        addressLine: '42 Mount Road, Guindy',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600032',
        serviceCategories: ['CCTV', 'AFAS'],
        maxRadiusKm: 25,
        teamSize: 4,
        acceptTerms: true,
      })
      .expect(201);
    expect(partnerReg.body.data.submitted).toBe(true);
    expect(partnerReg.body.data.status).toBe('PENDING_REVIEW');
    expect(partnerReg.body.data.accessToken).toBeUndefined();

    const blockedLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: partnerEmail, password: 'PartnerPass@2027!', portal: 'PARTNER' })
      .expect(403);
    expect(blockedLogin.body.error.code).toBe('PARTNER_PENDING_APPROVAL');

    // 4. Verification Officer logs in & approves self-registered partner
    const officerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'verify@anexticket.local', password: SEED_PASSWORD, portal: 'ADMIN' })
      .expect(200);
    const officerMfa = await request(app.getHttpServer())
      .post('/api/v1/auth/2fa/verify')
      .send({
        challengeToken: officerLogin.body.data.challengeToken,
        code: generateTotpCode(SEED_TOTP_SECRET),
      })
      .expect(200);
    const officerToken = officerMfa.body.data.accessToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${partnerReg.body.data.partnerId}/approve`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ tier: 'B', maxOpenTickets: 12 })
      .expect(200);

    // Approved partner can now sign in!
    const partnerAgent = request.agent(app.getHttpServer());
    const approvedLogin = await partnerAgent
      .post('/api/v1/auth/login')
      .send({ identifier: partnerEmail, password: 'PartnerPass@2027!', portal: 'PARTNER' })
      .expect(200);
    expect(approvedLogin.body.data.user.partnerSummary.approvalStatus).toBe('APPROVED');

    // 5. Admin-created Partner is AUTO-APPROVED immediately and can sign in right away
    const adminCreated = await request(app.getHttpServer())
      .post('/api/v1/admin/partners')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        companyName: adminCompanyName,
        entityType: 'LLP',
        contactName: 'Direct Owner',
        email: adminPartnerEmail,
        phone: adminPartnerPhone,
        password: 'DirectPass@2027!',
        addressLine: '10 MG Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560001',
        serviceCategories: ['IAS', 'ACS'],
        maxRadiusKm: 50,
        teamSize: 8,
        tier: 'A',
        maxOpenTickets: 20,
      })
      .expect(201);
    expect(adminCreated.body.data.approvalStatus).toBe('APPROVED');

    // 5b. Add Partner wizard: admin adds an extra coverage PIN and bank details on the partner's behalf
    const adminCreatedId = adminCreated.body.data.id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/admin/partners/${adminCreatedId}/coverage`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ pincode: '600017', radiusKm: 25 })
      .expect(201);
    const fin = await request(app.getHttpServer())
      .put(`/api/v1/admin/partners/${adminCreatedId}/financials`)
      .set('Authorization', `Bearer ${officerToken}`)
      .send({
        bankName: 'State Bank of India',
        accountHolderName: adminCompanyName,
        bankAccountNumber: '123456789012',
        ifscCode: 'SBIN0001234',
        annualTurnoverPaise: 250000000,
        turnoverBand: '2CR_TO_10CR',
        financialYear: '2025-26',
        consentGiven: true,
      })
      .expect(200);
    expect(JSON.stringify(fin.body)).not.toContain('123456789012');
    const dossierAfter = await request(app.getHttpServer())
      .get(`/api/v1/admin/partners/${adminCreatedId}`)
      .set('Authorization', `Bearer ${officerToken}`)
      .expect(200);
    expect(JSON.stringify(dossierAfter.body.data)).toContain('600017');
    await request(app.getHttpServer())
      .post('/api/v1/admin/partners/00000000-0000-4000-8000-000000000000/coverage')
      .set('Authorization', `Bearer ${officerToken}`)
      .send({ pincode: '600017', radiusKm: 10 })
      .expect(404);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: adminPartnerEmail, password: 'DirectPass@2027!', portal: 'PARTNER' })
      .expect(200);

    // 6. Forgot password anti-enumeration & reset revokes active partner session
    const ghostRes = await request(app.getHttpServer())
      .post('/api/v1/auth/password/forgot')
      .send({ identifier: `nobody.${suffix}@example.com`, portal: 'PARTNER' })
      .expect(200);
    const realRes = await request(app.getHttpServer())
      .post('/api/v1/auth/password/forgot')
      .send({ identifier: partnerEmail, portal: 'PARTNER' })
      .expect(200);
    expect(ghostRes.body.data.message).toBe(realRes.body.data.message);
    expect(realRes.body.data.devPreviewOtp).toBeUndefined();

    const resetCode = '654321';
    const { hmacSha256Hex } = await import('../src/common/crypto/crypto.util');
    const codeHash = hmacSha256Hex(
      `PARTNER:${partnerEmail}:RESET:${resetCode}`,
      process.env.OTP_HMAC_PEPPER!,
    );
    await redis.setString(
      `pwdreset:code:PARTNER:${partnerEmail}`,
      JSON.stringify({ userId: approvedLogin.body.data.user.id, codeHash, attempts: 0 }),
      600,
    );

    await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .send({
        identifier: partnerEmail,
        portal: 'PARTNER',
        code: resetCode,
        newPassword: 'PartnerNew@2028!',
      })
      .expect(200);

    await partnerAgent.post('/api/v1/auth/refresh').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: partnerEmail, password: 'PartnerNew@2028!', portal: 'PARTNER' })
      .expect(200);

    // Soft-deactivate audited test rows (append-only audit_logs trigger blocks hard delete)
    await prisma.user.updateMany({
      where: { email: { in: [custEmail, partnerEmail, adminPartnerEmail] } },
      data: { status: 'INACTIVE', deletedAt: new Date() },
    });
    await prisma.partner.updateMany({
      where: { legalName: { in: [companyName, adminCompanyName] } },
      data: { status: 'INACTIVE' },
    });
  });
});
