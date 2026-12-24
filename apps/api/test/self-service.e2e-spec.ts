import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { AccountSettings, EngineerProfile, EngineerStats, PartnerDashboard } from '@anexticket/shared';
import { decryptSecret } from '../src/common/crypto/crypto.util';
import { newId } from '../src/common/utils/uuid';
import { loadEnv } from '../src/config/env.config';
import { todayInIndia } from '../src/modules/tickets/tickets.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import { engineerKyc } from './helpers/kyc';
import { createTestApp, loginSeededAdmin, purgeCustomers, registerCustomer, setTestEnv } from './helpers/phase3';

const SITE = { lat: 11.6234, lon: 92.7265, pincode: '744101', city: 'Port Blair', state: 'Andaman and Nicobar Islands' };
const HOUR = 3600 * 1000;
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const NEW_PASSWORD = 'Desk@Self2027!';

const tomorrow = () => {
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('AnexTicket self-service (partner dashboard, engineer stats, account settings) E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  let partnerId = '';
  let desk = { token: '', userId: '', email: '' };
  let eng = { id: '', userId: '', token: '', anexId: '' };
  let cust = { token: '', userId: '' };
  let opsToken = '';
  let siteId = '';
  const T: Record<string, string> = {};
  const ticketNo: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function raise(key: string, assign: boolean) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Self-service test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 2 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
    ticketNo[key] = res.body.data.ticketNo;
    await http().post(`/api/v1/admin/tickets/${T[key]}/allocate`).set(auth(opsToken)).send({ partnerId }).expect(200);
    if (assign) {
      await http()
        .post(`/api/v1/partner/me/tickets/${T[key]}/assign-engineer`)
        .set(auth(desk.token))
        .send({ engineerId: eng.id })
        .expect(200);
    }
  }

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91976${suffix}`, 'Meera Self');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Aberdeen Bazaar shop',
        addressLine: 'Main Road',
        city: SITE.city,
        state: SITE.state,
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
        contacts: [{ name: 'Shop Manager', phone: '9876505433' }],
      })
      .expect(201);
    siteId = site.body.data.id;

    partnerId = newId();
    await prisma.partner.create({
      data: {
        id: partnerId,
        legalName: `E2E Self Security Pvt Ltd ${suffix}`,
        tradeName: `E2E Self ${suffix}`,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: 'APPROVED',
        status: 'ACTIVE',
        tier: 'B',
        city: 'Port Blair',
        maxRadiusKm: 50,
        maxOpenTickets: 20,
        documentsValid: true,
      },
    });
    await prisma.partnerCoverage.create({
      data: { id: newId(), partnerId, pincode: SITE.pincode, radiusKm: 10, latitude: SITE.lat, longitude: SITE.lon },
    });
    await prisma.partnerService.create({ data: { id: newId(), partnerId, serviceCategoryCode: 'CCTV' } });

    const seeded = await prisma.user.findUniqueOrThrow({ where: { email: 'partner@anexticket.local' } });
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const deskEmail = `deskself.${suffix}@e2e.anexticket.local`;
    const deskUser = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email: deskEmail,
        phone: `+9188${suffix}1`,
        fullName: 'Desk Self',
        passwordHash: seeded.passwordHash,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(deskUser.id);
    await prisma.userRole.create({ data: { userId: deskUser.id, roleId: ownerRole.id } });
    await prisma.partnerUser.create({ data: { id: newId(), partnerId, userId: deskUser.id, isOwner: true } });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ identifier: deskEmail, password: SEED_PASSWORD, portal: 'PARTNER' })
      .expect(200);
    desk = { token: login.body.data.accessToken as string, userId: deskUser.id, email: deskEmail };

    const engPhone = `+9188${suffix}2`;
    const engUser = await prisma.user.create({
      data: { id: newId(), userType: 'ENGINEER', phone: engPhone, fullName: 'Arun Havelock', status: 'ACTIVE' },
    });
    extraUserIds.push(engUser.id);
    const engRole = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: engUser.id, roleId: engRole.id } });
    const engineerId = newId();
    const anexId = `AXE-S${suffix.slice(-5)}`;
    await prisma.engineer.create({
      data: {
        id: engineerId,
        partnerId,
        userId: engUser.id,
        anexEngineerId: anexId,
        fullName: 'Arun Havelock',
        phone: engPhone,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date(),
      },
    });
    await prisma.engineerSkill.create({ data: { id: newId(), partnerId, engineerId, serviceCategoryCode: 'CCTV' } });
    const sent = await http().post('/api/v1/auth/otp/send').send({ phone: engPhone, audience: 'ENGINEER' }).expect(200);
    const engLogin = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone: engPhone, code: sent.body.data.devPreviewOtp, audience: 'ENGINEER' })
      .expect(200);
    eng = { id: engineerId, userId: engUser.id, token: engLogin.body.data.accessToken as string, anexId };

    // One waiting for an engineer, one in hand, one completed and rated 4★ on time
    await raise('waiting', false);
    await raise('active', true);
    await raise('done', true);
    const now = Date.now();
    await prisma.ticket.update({
      where: { id: T.done },
      data: {
        status: 'COMPLETED',
        reachedAt: new Date(now - 2 * HOUR),
        slaReachDueAt: new Date(now - HOUR),
        workStartedAt: new Date(now - 90 * 60_000),
        completedAt: new Date(now - 30 * 60_000),
        ratingStars: 4,
        ratingComment: 'Quick and tidy work',
        ratedAt: new Date(now - 10 * 60_000),
      },
    });
  });

  afterAll(async () => {
    await purgeCustomers(prisma, customerUserIds);
    if (partnerId) await prisma.partner.deleteMany({ where: { id: partnerId } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it('gives the partner a company dashboard with engineers, requests, quality and a trend', async () => {
    await http().get('/api/v1/partner/me/dashboard').set(auth(cust.token)).expect(403);
    await http().get('/api/v1/partner/me/dashboard').set(auth(eng.token)).expect(403);
    const d = (await http().get('/api/v1/partner/me/dashboard').set(auth(desk.token)).expect(200)).body.data as PartnerDashboard;

    expect(d.company).toMatchObject({ tradeName: `E2E Self ${suffix}`, tier: 'B', coveragePincodes: 1 });
    expect(d.engineers).toMatchObject({ total: 1, verified: 1, pending: 0, busy: 1, free: 0 });
    expect(d.tickets).toMatchObject({
      active: 2,
      awaitingEngineer: 1,
      inField: 1,
      receivedThisMonth: 3,
      completedThisMonth: 1,
      completedTotal: 1,
    });
    expect(d.quality).toMatchObject({ ratingAvg: 4, ratingCount: 1, onTimeRate: 100 });
    expect(d.quality.avgCompletionMinutes).not.toBeNull();
    expect(d.trend).toHaveLength(6);
    expect(d.trend[5]).toMatchObject({ received: 3, completed: 1 });
    expect(d.byProduct).toEqual([{ productLine: 'CCTV', count: 3 }]);
    expect(d.engineerRows[0]).toMatchObject({
      id: eng.id,
      activeJobs: 1,
      completedThisMonth: 1,
      completedTotal: 1,
      ratingAvg: 4,
      skills: ['CCTV'],
    });
  });

  it('filters the partner request list by engineer, search, product, SLA and dates', async () => {
    const list = async (qs: string) =>
      (await http().get(`/api/v1/partner/me/tickets?${qs}`).set(auth(desk.token)).expect(200)).body.data as {
        items: Array<{ id: string }>;
        total: number;
      };

    expect((await list('status=ALL&engineerId=UNASSIGNED')).items.map((t) => t.id)).toEqual([T.waiting]);
    expect((await list(`status=ALL&engineerId=${eng.id}`)).total).toBe(2);
    expect((await list(`status=ALL&q=${ticketNo.active}`)).items.map((t) => t.id)).toEqual([T.active]);
    expect((await list('status=ALL&q=port%20blair')).total).toBe(3);
    expect((await list('status=ALL&productLine=IAS')).total).toBe(0);
    expect((await list(`status=ALL&from=${todayInIndia()}&to=${todayInIndia()}`)).total).toBe(3);
    expect((await list(`status=ALL&from=${tomorrow()}`)).total).toBe(0);

    await prisma.ticket.update({ where: { id: T.active }, data: { slaReachBreachedAt: new Date() } });
    expect((await list('status=ALL&sla=MISSED')).items.map((t) => t.id)).toEqual([T.active]);
    await prisma.ticket.update({ where: { id: T.active }, data: { slaReachBreachedAt: null } });

    await http().get(`/api/v1/partner/me/tickets?from=${tomorrow()}&to=${todayInIndia()}`).set(auth(desk.token)).expect(422);
    await http().get('/api/v1/partner/me/tickets?engineerId=nobody').set(auth(desk.token)).expect(422);
  });

  it('shows the engineer their own numbers, profile and searchable jobs', async () => {
    await http().get('/api/v1/engineer/me/stats').set(auth(desk.token)).expect(403);
    const s = (await http().get('/api/v1/engineer/me/stats').set(auth(eng.token)).expect(200)).body.data as EngineerStats;
    expect(s).toMatchObject({ activeJobs: 1, completedToday: 1, completedThisMonth: 1, completedTotal: 1, ratingAvg: 4, ratingCount: 1, onTimeRate: 100, avgWorkMinutes: 60 });
    expect(s.trend).toHaveLength(6);
    expect(s.recentRatings[0]).toMatchObject({ ticketNo: ticketNo.done, stars: 4, comment: 'Quick and tidy work' });

    const p = (await http().get('/api/v1/engineer/me/profile').set(auth(eng.token)).expect(200)).body.data as EngineerProfile;
    expect(p).toMatchObject({ anexEngineerId: eng.anexId, verificationStatus: 'VERIFIED', partner: { name: `E2E Self ${suffix}` } });
    expect(p.skills).toEqual([{ productLine: 'CCTV', level: 'CERTIFIED' }]);

    const jobs = await http().get(`/api/v1/engineer/me/jobs?status=ALL&q=${ticketNo.done}`).set(auth(eng.token)).expect(200);
    expect(jobs.body.data.items.map((j: { id: string }) => j.id)).toEqual([T.done]);
    const none = await http().get('/api/v1/engineer/me/jobs?status=ALL&productLine=AFAS').set(auth(eng.token)).expect(200);
    expect(none.body.data.total).toBe(0);
  });

  it('lets the customer search and filter their requests', async () => {
    const mine = async (qs: string) =>
      (await http().get(`/api/v1/tickets/my?${qs}`).set(auth(cust.token)).expect(200)).body.data as { total: number; items: Array<{ id: string }> };
    expect((await mine(`q=${ticketNo.waiting}`)).items.map((t) => t.id)).toEqual([T.waiting]);
    expect((await mine('q=self-service%20test')).total).toBe(3);
    expect((await mine(`siteId=${siteId}`)).total).toBe(3);
    expect((await mine('productLine=ACS')).total).toBe(0);
  });

  it('lets the partner change contact details and request a change to verified details', async () => {
    await http().patch('/api/v1/partner/me/contact').set(auth(desk.token)).send({ pincode: '12' }).expect(422);
    await http().patch('/api/v1/partner/me/contact').set(auth(desk.token)).send({}).expect(422);
    const res = await http()
      .patch('/api/v1/partner/me/contact')
      .set(auth(desk.token))
      .send({ contactPhone: '9876501234', addressLine: '12 Marine Hill', pincode: '744102' })
      .expect(200);
    expect(res.body.data).toMatchObject({ contactPhone: '+919876501234', addressLine: '12 Marine Hill', pincode: '744102' });

    await http().post('/api/v1/partner/me/change-requests').set(auth(desk.token)).send({ field: 'GSTIN', newValue: '35ABCDE1234F1Z5', reason: 'no' }).expect(422);
    await http()
      .post('/api/v1/partner/me/change-requests')
      .set(auth(desk.token))
      .send({ field: 'GSTIN', newValue: '35ABCDE1234F1Z5', reason: 'New GST registration after moving office' })
      .expect(201);
    const msgs = await prisma.partnerInfoMessage.findMany({ where: { partnerId } });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ senderSide: 'PARTNER' });
    expect(msgs[0]!.message).toContain('GSTIN → "35ABCDE1234F1Z5"');
    // The legal identity itself is untouched
    expect((await prisma.partner.findUniqueOrThrow({ where: { id: partnerId } })).gstin).toBeNull();
  });

  it('lets an engineer change language but not their verified name, and set a first password', async () => {
    const s = (await http().get('/api/v1/account/settings').set(auth(eng.token)).expect(200)).body.data as AccountSettings;
    expect(s).toMatchObject({ userType: 'ENGINEER', canEditName: false, hasPassword: false });
    await http().patch('/api/v1/account/settings').set(auth(eng.token)).send({ fullName: 'Someone Else' }).expect(403);
    const upd = await http().patch('/api/v1/account/settings').set(auth(eng.token)).send({ preferredLanguage: 'ta' }).expect(200);
    expect(upd.body.data).toMatchObject({ preferredLanguage: 'ta' });

    await http().post('/api/v1/account/password').set(auth(eng.token)).send({ newPassword: 'weak' }).expect(422);
    await http().post('/api/v1/account/password').set(auth(eng.token)).send({ newPassword: NEW_PASSWORD }).expect(200);
    // Every session is signed out
    await http().get('/api/v1/account/settings').set(auth(eng.token)).expect(401);
  });

  it('adds an engineer with full KYC: field errors, encrypted Aadhaar and bank, duplicates, profile flag', async () => {
    const add = () => http().post('/api/v1/partner/me/engineers').set(auth(desk.token));
    const kyc = engineerKyc(`${suffix}5`);
    const base = { fullName: 'Kiran Neil', phone: `+9188${suffix}3`, email: `kiran.${suffix}@example.com`, skills: ['CCTV'], ...kyc };
    const aadhaar = String(kyc.aadhaarNumber);
    const account = String(kyc.bankAccountNumber);

    // Each bad value comes back on its own field
    const bad = await add().send({ ...base, aadhaarNumber: '1234 5678 9012', bankIfsc: 'SBIN1234', aadhaarConsent: false }).expect(422);
    expect((bad.body.error.details as Array<{ field?: string }>).map((x) => x.field).sort()).toEqual([
      'aadhaarConsent',
      'aadhaarNumber',
      'bankIfsc',
    ]);
    const mismatch = await add().send({ ...base, bankAccountNumberConfirm: '999999999' }).expect(422);
    expect(mismatch.body.error.details).toEqual([{ field: 'bankAccountNumberConfirm', message: 'Account numbers do not match' }]);
    // Email is mandatory: login details are sent there
    const noEmail = await add().send({ ...base, email: undefined }).expect(422);
    expect((noEmail.body.error.details as Array<{ field?: string }>).map((x) => x.field)).toEqual(['email']);
    // A malformed email is reported on the email field
    expect((await add().send({ ...base, email: 'not-an-email' }).expect(422)).body.error.details[0].field).toBe('email');

    const res = await add().send(base).expect(201);
    const created = res.body.data as { id: string; userId: string; aadhaarLast4: string };
    extraUserIds.push(created.userId);
    expect(created.aadhaarLast4).toBe(aadhaar.slice(-4));
    // Email delivery is skipped under NODE_ENV=test; the account still waits for a first-login password change
    expect(res.body.data.onboardingEmail).toMatchObject({ sent: false, email: base.email });
    const login = await prisma.user.findUniqueOrThrow({ where: { id: created.userId }, select: { mustChangePassword: true, tempPasswordExpiresAt: true, passwordHash: true } });
    expect(login.mustChangePassword).toBe(true);
    expect(login.passwordHash).toBeTruthy();
    const ttlDays = ((login.tempPasswordExpiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(ttlDays).toBeGreaterThan(6.9);
    expect(ttlDays).toBeLessThanOrEqual(7);
    // Partner can re-send the invite (new temporary password) while login is pending
    const resend = await http().post(`/api/v1/partner/me/engineers/${created.id}/onboarding-email`).set(auth(desk.token)).send({}).expect(200);
    expect(resend.body.data).toMatchObject({ sent: false, email: base.email });
    const afterResend = await prisma.user.findUniqueOrThrow({ where: { id: created.userId }, select: { passwordHash: true } });
    expect(afterResend.passwordHash).not.toBe(login.passwordHash);
    expect(JSON.stringify(res.body)).not.toContain(aadhaar);
    expect(JSON.stringify(res.body)).not.toContain(account);

    // Stored as ciphertext + last 4; the audit row holds no PII
    const row = await prisma.engineer.findUniqueOrThrow({ where: { id: created.id } });
    expect(row).toMatchObject({
      verificationStatus: 'PENDING',
      gender: 'MALE',
      city: 'Bengaluru',
      pincode: '560048',
      bankIfsc: 'SBIN0001234',
      bankAccountLast4: account.slice(-4),
      aadhaarLast4: aadhaar.slice(-4),
    });
    expect(row.aadhaarConsentAt).toBeInstanceOf(Date);
    expect(row.aadhaarEnc).not.toContain(aadhaar);
    expect(row.bankAccountEnc).not.toContain(account);
    expect(decryptSecret(row.aadhaarEnc ?? '', loadEnv().DATA_ENCRYPTION_KEY)).toBe(aadhaar);
    expect(decryptSecret(row.bankAccountEnc ?? '', loadEnv().DATA_ENCRYPTION_KEY)).toBe(account);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entity: 'engineer', entityId: created.id, action: 'ENGINEER_CREATED' },
      select: { before: true, after: true },
    });
    expect(JSON.stringify(audit)).not.toContain(aadhaar);
    expect(JSON.stringify(audit)).not.toContain(account);

    // Same Aadhaar or same phone again: 409 on that field
    const dupAadhaar = await add().send({ ...base, phone: `+9188${suffix}4`, email: `kiran2.${suffix}@example.com` }).expect(409);
    expect(dupAadhaar.body.error).toMatchObject({ code: 'AADHAAR_ALREADY_REGISTERED', details: [{ field: 'aadhaarNumber' }] });
    const dupPhone = await add().send({ ...base, ...engineerKyc(`${suffix}6`), email: `kiran3.${suffix}@example.com` }).expect(409);
    expect(dupPhone.body.error).toMatchObject({ code: 'PHONE_ALREADY_REGISTERED', details: [{ field: 'phone' }] });
    const dupEmail = await add().send({ ...base, ...engineerKyc(`${suffix}7`), phone: `+9188${suffix}5`, email: base.email.toUpperCase() }).expect(409);
    expect(dupEmail.body.error).toMatchObject({ code: 'EMAIL_ALREADY_REGISTERED', details: [{ field: 'email' }] });

    // Dashboard rows flag who still lacks KYC
    const d = (await http().get('/api/v1/partner/me/dashboard').set(auth(desk.token)).expect(200)).body.data as PartnerDashboard;
    const rows = new Map(d.engineerRows.map((e) => [e.id, e]));
    expect(rows.get(created.id)).toMatchObject({ profileComplete: true, verificationStatus: 'PENDING', loginPending: true });
    expect(rows.get(eng.id)?.profileComplete).toBe(false);
  });

  it('changes the partner password only with the current one, then signs every session out', async () => {
    await http()
      .post('/api/v1/account/password')
      .set(auth(desk.token))
      .send({ currentPassword: 'Wrong@Pass2027', newPassword: NEW_PASSWORD })
      .expect(400);
    await http()
      .post('/api/v1/account/password')
      .set(auth(desk.token))
      .send({ currentPassword: SEED_PASSWORD, newPassword: NEW_PASSWORD })
      .expect(200);
    await http().get('/api/v1/partner/me/dashboard').set(auth(desk.token)).expect(401);
    await http()
      .post('/api/v1/auth/login')
      .send({ identifier: desk.email, password: NEW_PASSWORD, portal: 'PARTNER' })
      .expect(200);
  });
});
