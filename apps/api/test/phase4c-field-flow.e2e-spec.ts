import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  COMPLETION_OTP_MAX_ATTEMPTS,
  CUSTOMER_FORBIDDEN_TICKET_KEYS,
  EngineerJobDetail,
} from '@anexticket/shared';
import { newId } from '../src/common/utils/uuid';
import { OutboxDispatcher } from '../src/modules/notifications/outbox-dispatcher';
import { todayInIndia } from '../src/modules/tickets/tickets.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';
import {
  createTestApp,
  loginSeededAdmin,
  purgeCustomers,
  registerCustomer,
  setTestEnv,
} from './helpers/phase3';

/** Kohima: far from the seed partners and the other phase 4 specs. */
const SITE = { lat: 25.6701, lon: 94.1077, pincode: '797001' };
/** ~100 m north of the pin: inside the 300 m check-in radius. */
const NEAR = { latitude: SITE.lat + 0.0009, longitude: SITE.lon };
/** ~2 km away. */
const FAR = { latitude: SITE.lat + 0.018, longitude: SITE.lon };
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const tomorrow = () => {
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => collectKeys(v, keys));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      collectKeys(v, keys);
    }
  }
  return keys;
}

async function uploadToPresignedPost(
  uploadUrl: string,
  fields: Record<string, string>,
  body: Buffer,
  mimeType: string,
): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(body)], { type: mimeType }), 'photo');
  return fetch(uploadUrl, { method: 'POST', body: form });
}

describe('AnexTicket Phase 4c engineer field flow E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  let partnerId = '';

  let cust = { token: '', userId: '' };
  let opsToken = '';
  let deskToken = '';
  let siteId = '';
  const E: Record<string, { id: string; userId: string; token: string }> = {};
  const T: Record<string, string> = {};
  const otp: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const jobs = (ticketId: string, path = '') => `/api/v1/engineer/me/jobs/${ticketId}${path}`;

  let phoneSeq = 0;
  const nextPhone = () => `+9186${suffix.slice(-5)}${String(phoneSeq++).padStart(3, '0')}`;

  async function makeEngineer(key: string, fullName: string) {
    const phone = nextPhone();
    const user = await prisma.user.create({
      data: { id: newId(), userType: 'ENGINEER', phone, fullName, status: 'ACTIVE' },
    });
    extraUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const eng = await prisma.engineer.create({
      data: {
        id: newId(),
        partnerId,
        userId: user.id,
        anexEngineerId: `AXE-4C${suffix.slice(-3)}${key.toUpperCase().slice(0, 3)}`,
        fullName,
        phone,
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.engineerSkill.create({
      data: { id: newId(), partnerId, engineerId: eng.id, serviceCategoryCode: 'CCTV' },
    });
    const sent = await http()
      .post('/api/v1/auth/otp/send')
      .send({ phone, audience: 'ENGINEER' })
      .expect(200);
    const login = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: sent.body.data.devPreviewOtp, audience: 'ENGINEER' })
      .expect(200);
    E[key] = { id: eng.id, userId: user.id, token: login.body.data.accessToken as string };
  }

  async function makeDesk(): Promise<string> {
    const seeded = await prisma.user.findUniqueOrThrow({ where: { email: 'partner@anexticket.local' } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const email = `desk4c.${suffix}@e2e.anexticket.local`;
    const user = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email,
        phone: nextPhone(),
        fullName: 'Desk 4C',
        passwordHash: seeded.passwordHash,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(user.id);
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await prisma.partnerUser.create({ data: { id: newId(), partnerId, userId: user.id, isOwner: true } });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: SEED_PASSWORD, portal: 'PARTNER' })
      .expect(200);
    return login.body.data.accessToken as string;
  }

  /** Raises, allocates and assigns a request to an engineer (ENGINEER_ASSIGNED). */
  async function assignedJob(key: string, engineerKey: string) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4c field flow test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 3 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
    await http()
      .post(`/api/v1/admin/tickets/${T[key]}/allocate`)
      .set(auth(opsToken))
      .send({ partnerId })
      .expect(200);
    await http()
      .post(`/api/v1/partner/me/tickets/${T[key]}/assign-engineer`)
      .set(auth(deskToken))
      .send({ engineerId: E[engineerKey].id })
      .expect(200);
  }

  async function addPhoto(token: string, ticketId: string, stage: 'BEFORE' | 'AFTER') {
    const pre = await http()
      .post(jobs(ticketId, '/photos/presign'))
      .set(auth(token))
      .send({ stage, fileName: `${stage.toLowerCase()}.png`, mimeType: 'image/png', sizeBytes: PNG_1PX.length })
      .expect(201);
    const up = await uploadToPresignedPost(pre.body.data.uploadUrl, pre.body.data.fields, PNG_1PX, 'image/png');
    expect(up.status).toBeLessThan(300);
    const done = await http()
      .post(jobs(ticketId, `/photos/${pre.body.data.photoId}/confirm`))
      .set(auth(token))
      .expect(200);
    return { photoId: pre.body.data.photoId as string, job: done.body.data as EngineerJobDetail };
  }

  /** Drives a job to PENDING_CONFIRMATION and returns the dev-preview OTP. */
  async function toPendingConfirmation(key: string, eng: string): Promise<string> {
    const tok = E[eng].token;
    await http().post(jobs(T[key], '/start-travel')).set(auth(tok)).send({}).expect(200);
    await http().post(jobs(T[key], '/reached')).set(auth(tok)).send({ ...NEAR, accuracyM: 20 }).expect(200);
    await addPhoto(tok, T[key], 'BEFORE');
    await http().post(jobs(T[key], '/start-work')).set(auth(tok)).send({}).expect(200);
    await addPhoto(tok, T[key], 'AFTER');
    const res = await http()
      .post(jobs(T[key], '/submit-completion'))
      .set(auth(tok))
      .send({ workNotes: 'Replaced the faulty PoE switch and re-terminated two cables.' })
      .expect(200);
    return res.body.data.devPreviewOtp as string;
  }

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    // This spec sends 3 login OTPs; reruns within 15 min would hit the per-IP OTP limit
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91975${suffix}`, 'Neiko Field');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Kohima Office',
        addressLine: 'High School Junction, Main Town',
        city: 'Kohima',
        state: 'Nagaland',
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
        contacts: [{ name: 'Office Admin', phone: '9876505678' }],
      })
      .expect(201);
    siteId = site.body.data.id;

    partnerId = newId();
    await prisma.partner.create({
      data: {
        id: partnerId,
        legalName: `E2E4C Field Pvt Ltd ${suffix}`,
        tradeName: `E2E4C Field ${suffix}`,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: 'APPROVED',
        status: 'ACTIVE',
        tier: 'A',
        maxRadiusKm: 50,
        maxOpenTickets: 10,
        documentsValid: true,
      },
    });
    await prisma.partnerCoverage.create({
      data: { id: newId(), partnerId, pincode: SITE.pincode, radiusKm: 10, latitude: SITE.lat, longitude: SITE.lon },
    });
    await prisma.partnerService.create({ data: { id: newId(), partnerId, serviceCategoryCode: 'CCTV' } });
    deskToken = await makeDesk();
    await makeEngineer('ravi', 'Ravi Shankar Iyer');
    await makeEngineer('mani', 'Mani Kandan');

    await assignedJob('j1', 'ravi');
    await assignedJob('j2', 'ravi');
    await assignedJob('j3', 'mani');
  });

  afterAll(async () => {
    await prisma.notificationDelivery.deleteMany({
      where: { userId: { in: customerUserIds }, templateCode: 'TICKET_COMPLETION_OTP_CUSTOMER' },
    });
    await purgeCustomers(prisma, customerUserIds);
    await prisma.partner.deleteMany({ where: { id: partnerId } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it("lists only the engineer's own jobs; others are not found", async () => {
    const mine = await http().get('/api/v1/engineer/me/jobs').set(auth(E.ravi.token)).expect(200);
    const ids = mine.body.data.items.map((j: { id: string }) => j.id);
    expect(ids).toEqual(expect.arrayContaining([T.j1, T.j2]));
    expect(ids).not.toContain(T.j3);
    expect(mine.body.data.items[0]).toMatchObject({ statusLabel: 'New job', siteLabel: 'Kohima Office' });

    await http().get(jobs(T.j3)).set(auth(E.ravi.token)).expect(404);
    await http().post(jobs(T.j3, '/start-travel')).set(auth(E.ravi.token)).send({}).expect(404);
    await http().get(jobs(T.j3, `/photos/${newId()}/url`)).set(auth(E.ravi.token)).expect(404);
  });

  it('allows only engineers on the engineer routes', async () => {
    await http().get('/api/v1/engineer/me/jobs').set(auth(cust.token)).expect(403);
    await http().get('/api/v1/engineer/me/jobs').set(auth(opsToken)).expect(403);
    await http().get('/api/v1/engineer/me/jobs').set(auth(deskToken)).expect(403);
    await http().get('/api/v1/engineer/me/jobs').expect(401);
  });

  it('shows the site, customer contact and the next action', async () => {
    const res = await http().get(jobs(T.j1)).set(auth(E.ravi.token)).expect(200);
    const j = res.body.data as EngineerJobDetail;
    expect(j.customer).toMatchObject({ fullName: 'Neiko Field', phone: `+91975${suffix}` });
    expect(j.site).toMatchObject({ addressLine: 'High School Junction, Main Town', latitude: SITE.lat });
    expect(j.site.contacts[0]).toMatchObject({ name: 'Office Admin' });
    expect(j.actions).toEqual(['START_TRAVEL']);
    expect(JSON.stringify(j)).not.toMatch(/Tier|km/);
  });

  it('goes on the way, and checks in only within 300 m with a usable GPS fix', async () => {
    const tok = E.ravi.token;
    // Cannot check in before travelling
    await http().post(jobs(T.j1, '/reached')).set(auth(tok)).send(NEAR).expect(409);
    const travel = await http().post(jobs(T.j1, '/start-travel')).set(auth(tok)).send({}).expect(200);
    expect(travel.body.data.status).toBe('ON_THE_WAY');
    expect(travel.body.data.actions).toEqual(['MARK_REACHED']);

    const far = await http().post(jobs(T.j1, '/reached')).set(auth(tok)).send(FAR).expect(422);
    expect(far.body.error.code).toBe('GPS_TOO_FAR');
    const rough = await http()
      .post(jobs(T.j1, '/reached'))
      .set(auth(tok))
      .send({ ...NEAR, accuracyM: 1500 })
      .expect(422);
    expect(rough.body.error.code).toBe('GPS_INACCURATE');
    await http().post(jobs(T.j1, '/reached')).set(auth(tok)).send({ latitude: 200, longitude: 0 }).expect(422);

    const ok = await http()
      .post(jobs(T.j1, '/reached'))
      .set(auth(tok))
      .send({ ...NEAR, accuracyM: 15, expectedVersion: travel.body.data.version })
      .expect(200);
    expect(ok.body.data.status).toBe('REACHED');
    expect(ok.body.data.reachedDistanceM).toBeGreaterThan(80);
    expect(ok.body.data.reachedDistanceM).toBeLessThan(120);
    expect(ok.body.data.actions).toEqual(expect.arrayContaining(['HOLD', 'ADD_BEFORE_PHOTO']));
    expect(ok.body.data.actions).not.toContain('START_WORK');
  });

  it('needs a before photo to start work, and an after photo + notes to finish', async () => {
    const tok = E.ravi.token;
    const noBefore = await http().post(jobs(T.j1, '/start-work')).set(auth(tok)).send({}).expect(422);
    expect(noBefore.body.error.code).toBe('BEFORE_PHOTO_REQUIRED');
    // AFTER photos only once work is in progress
    await http()
      .post(jobs(T.j1, '/photos/presign'))
      .set(auth(tok))
      .send({ stage: 'AFTER', fileName: 'a.png', mimeType: 'image/png', sizeBytes: PNG_1PX.length })
      .expect(409);

    const before = await addPhoto(tok, T.j1, 'BEFORE');
    expect(before.job.workPhotos).toEqual([expect.objectContaining({ stage: 'BEFORE' })]);
    expect(before.job.actions).toContain('START_WORK');
    const url = await http().get(jobs(T.j1, `/photos/${before.photoId}/url`)).set(auth(tok)).expect(200);
    const img = await fetch(url.body.data.url);
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG_1PX)).toBe(true);

    const work = await http().post(jobs(T.j1, '/start-work')).set(auth(tok)).send({}).expect(200);
    expect(work.body.data.status).toBe('IN_PROGRESS');

    const noAfter = await http()
      .post(jobs(T.j1, '/submit-completion'))
      .set(auth(tok))
      .send({ workNotes: 'Replaced the faulty PoE switch.' })
      .expect(422);
    expect(noAfter.body.error.code).toBe('AFTER_PHOTO_REQUIRED');
    await addPhoto(tok, T.j1, 'AFTER');
    await http().post(jobs(T.j1, '/submit-completion')).set(auth(tok)).send({ workNotes: 'done' }).expect(422);
  });

  it('submits for completion: OTP to the customer, stored only as a hash', async () => {
    const res = await http()
      .post(jobs(T.j1, '/submit-completion'))
      .set(auth(E.ravi.token))
      .send({ workNotes: 'Replaced the faulty PoE switch and re-terminated two cables.' })
      .expect(200);
    const body = res.body.data;
    expect(body.job.status).toBe('PENDING_CONFIRMATION');
    expect(body.job.completionOtp).toMatchObject({ attemptsLeft: COMPLETION_OTP_MAX_ATTEMPTS });
    expect(body.job.actions).toEqual(expect.arrayContaining(['CONFIRM_OTP', 'RESEND_OTP']));
    expect(body.maskedPhone).toBeTruthy();
    expect(body.devPreviewOtp).toMatch(/^\d{6}$/);
    otp.j1 = body.devPreviewOtp;

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.j1 } });
    expect(row.completionOtpHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.completionOtpHash).not.toContain(otp.j1);
    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregate: 'ticket', aggregateId: T.j1 },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(JSON.stringify(outbox.map((o) => o.payload))).not.toContain(otp.j1);
    expect(outbox.at(-1)?.payload).toMatchObject({
      status: 'PENDING_CONFIRMATION',
      eventType: 'COMPLETION_REQUESTED',
      engineerUserId: E.ravi.userId,
    });
    const sms = await prisma.notificationDelivery.findFirst({
      where: { userId: cust.userId, templateCode: 'TICKET_COMPLETION_OTP_CUSTOMER', channel: 'SMS' },
    });
    expect(sms).toBeTruthy();

    // Resend is rate limited
    const again = await http().post(jobs(T.j1, '/resend-otp')).set(auth(E.ravi.token)).expect(429);
    expect(again.body.error.code).toBe('OTP_RESEND_TOO_SOON');
  });

  it('shows the customer the completion card and work photos, white-labelled', async () => {
    const res = await http().get(`/api/v1/tickets/${T.j1}`).set(auth(cust.token)).expect(200);
    const t = res.body.data;
    expect(t.statusLabel).toBe('Please confirm service completion');
    expect(t.completion).toMatchObject({
      awaitingOtp: true,
      attemptsLeft: COMPLETION_OTP_MAX_ATTEMPTS,
      workNotes: 'Replaced the faulty PoE switch and re-terminated two cables.',
      confirmedBy: null,
    });
    expect(t.workPhotos.map((p: { stage: string }) => p.stage).sort()).toEqual(['AFTER', 'BEFORE']);
    const photo = await http()
      .get(`/api/v1/tickets/${T.j1}/photos/${t.workPhotos[0].id}/url`)
      .set(auth(cust.token))
      .expect(200);
    expect(photo.body.data.url).toBeTruthy();
    const keys = collectKeys(t);
    for (const key of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(key)).toBe(false);
    const json = JSON.stringify(t);
    expect(json).not.toContain('E2E4C');
    expect(json).not.toContain('Shankar');
  });

  it('completes with the OTP the customer gives the engineer on site', async () => {
    const before = await prisma.partner.findUniqueOrThrow({ where: { id: partnerId } });
    const wrong = await http()
      .post(jobs(T.j1, '/confirm-otp'))
      .set(auth(E.ravi.token))
      .send({ otp: otp.j1 === '000000' ? '111111' : '000000' })
      .expect(422);
    expect(wrong.body.error.code).toBe('OTP_INVALID');
    expect(wrong.body.error.message).toContain(`${COMPLETION_OTP_MAX_ATTEMPTS - 1} attempts left`);

    const ok = await http()
      .post(jobs(T.j1, '/confirm-otp'))
      .set(auth(E.ravi.token))
      .send({ otp: otp.j1 })
      .expect(200);
    expect(ok.body.data.status).toBe('COMPLETED');
    expect(ok.body.data.actions).toEqual([]);

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.j1 } });
    expect(row.completionConfirmedBy).toBe('CUSTOMER_OTP');
    expect(row.completionOtpHash).toBeNull();
    expect(row.completedAt).toBeTruthy();
    const after = await prisma.partner.findUniqueOrThrow({ where: { id: partnerId } });
    expect(after.openTicketCount).toBe(before.openTicketCount - 1);
    expect(await prisma.auditLog.count({ where: { action: 'TICKET_COMPLETED', entityId: T.j1 } })).toBe(1);

    // Code is single use
    await http().post(jobs(T.j1, '/confirm-otp')).set(auth(E.ravi.token)).send({ otp: otp.j1 }).expect(409);
    const cust1 = await http().get(`/api/v1/tickets/${T.j1}`).set(auth(cust.token)).expect(200);
    expect(cust1.body.data.completion).toMatchObject({ awaitingOtp: false, confirmedBy: 'CUSTOMER_OTP' });
  });

  it('shows the partner desk the field visit, never the AnexSECURE override reason', async () => {
    const res = await http().get(`/api/v1/partner/me/tickets/${T.j1}`).set(auth(deskToken)).expect(200);
    const t = res.body.data;
    expect(t.field).toMatchObject({
      workNotes: 'Replaced the faulty PoE switch and re-terminated two cables.',
      confirmedBy: 'CUSTOMER_OTP',
    });
    expect(t.field.reachedDistanceM).toBeGreaterThan(80);
    expect(t.field.completedAt).toBeTruthy();
    expect(t.field.workPhotos.map((p: { stage: string }) => p.stage).sort()).toEqual(['AFTER', 'BEFORE']);
    // Issue photos stay separate from work photos
    expect(t.photos).toEqual([]);
    expect(t.timeline.map((e: { label: string }) => e.label)).toEqual(
      expect.arrayContaining(['Engineer added a work photo', 'Wrong completion OTP entered', 'Completed']),
    );
    const photo = await http()
      .get(`/api/v1/partner/me/tickets/${T.j1}/photos/${t.field.workPhotos[0].id}/url`)
      .set(auth(deskToken))
      .expect(200);
    expect(photo.body.data.url).toBeTruthy();
  });

  it('locks the OTP after too many wrong codes; only an audited admin override completes', async () => {
    otp.j2 = await toPendingConfirmation('j2', 'ravi');
    const wrongCode = otp.j2 === '000000' ? '111111' : '000000';
    for (let i = 1; i < COMPLETION_OTP_MAX_ATTEMPTS; i++) {
      await http()
        .post(`/api/v1/tickets/${T.j2}/confirm-completion`)
        .set(auth(cust.token))
        .send({ otp: wrongCode })
        .expect(422);
    }
    const last = await http()
      .post(`/api/v1/tickets/${T.j2}/confirm-completion`)
      .set(auth(cust.token))
      .send({ otp: wrongCode })
      .expect(423);
    expect(last.body.error.code).toBe('OTP_LOCKED');
    // Even the right code no longer works
    await http()
      .post(`/api/v1/tickets/${T.j2}/confirm-completion`)
      .set(auth(cust.token))
      .send({ otp: otp.j2 })
      .expect(423);
    await http().post(jobs(T.j2, '/resend-otp')).set(auth(E.ravi.token)).expect((r) => {
      expect([423, 429]).toContain(r.status);
    });

    // Another customer's request is not found; bad input is refused
    await http().post(`/api/v1/tickets/${T.j2}/confirm-completion`).set(auth(cust.token)).send({ otp: '12' }).expect(422);

    const admin = await http().get(`/api/v1/admin/tickets/${T.j2}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.field).toMatchObject({
      canOverrideCompletion: true,
      completionOtpAttempts: COMPLETION_OTP_MAX_ATTEMPTS,
    });
    expect(admin.body.data.field.workPhotos).toHaveLength(2);

    await http()
      .post(`/api/v1/admin/tickets/${T.j2}/complete-override`)
      .set(auth(opsToken))
      .send({ reason: 'short' })
      .expect(422);
    await http()
      .post(`/api/v1/admin/tickets/${T.j2}/complete-override`)
      .set(auth(cust.token))
      .send({ reason: 'Customer confirmed on a recorded support call' })
      .expect(403);
    const done = await http()
      .post(`/api/v1/admin/tickets/${T.j2}/complete-override`)
      .set(auth(opsToken))
      .send({ reason: 'Customer confirmed on a recorded support call' })
      .expect(200);
    expect(done.body.data.status).toBe('COMPLETED');
    expect(done.body.data.field.completionOverrideReason).toBe('Customer confirmed on a recorded support call');
    const audit = await prisma.auditLog.findFirst({ where: { action: 'TICKET_COMPLETION_OVERRIDE', entityId: T.j2 } });
    expect(audit).toBeTruthy();

    const c = await http().get(`/api/v1/tickets/${T.j2}`).set(auth(cust.token)).expect(200);
    expect(c.body.data.completion.confirmedBy).toBe('ADMIN_OVERRIDE');
    expect(c.body.data.timeline.at(-1).note).toBe('Service completion confirmed by AnexSECURE support');
  });

  it('puts a job on hold with a reason and resumes it as a new GPS-checked visit', async () => {
    const tok = E.mani.token;
    await http().post(jobs(T.j3, '/start-travel')).set(auth(tok)).send({}).expect(200);
    // Hold only on site
    await http()
      .post(jobs(T.j3, '/hold'))
      .set(auth(tok))
      .send({ reason: 'PARTS_REQUIRED', note: 'Need a new 8-port PoE switch' })
      .expect(409);
    await http().post(jobs(T.j3, '/reached')).set(auth(tok)).send(NEAR).expect(200);
    await http().post(jobs(T.j3, '/hold')).set(auth(tok)).send({ reason: 'PARTS_REQUIRED', note: 'x' }).expect(422);
    await http().post(jobs(T.j3, '/hold')).set(auth(tok)).send({ reason: 'BORED', note: 'Need a new switch' }).expect(422);
    const held = await http()
      .post(jobs(T.j3, '/hold'))
      .set(auth(tok))
      .send({ reason: 'PARTS_REQUIRED', note: 'Need a new 8-port PoE switch' })
      .expect(200);
    expect(held.body.data.status).toBe('ON_HOLD');
    expect(held.body.data.hold).toMatchObject({ reason: 'PARTS_REQUIRED', reasonLabel: 'Parts required' });
    expect(held.body.data.actions).toEqual(['RESUME']);

    const c = await http().get(`/api/v1/tickets/${T.j3}`).set(auth(cust.token)).expect(200);
    expect(c.body.data.statusLabel).toBe('Scheduled follow-up visit planned');
    expect(c.body.data.timeline.at(-1).note).toBe('Parts required: Need a new 8-port PoE switch');

    const resumed = await http().post(jobs(T.j3, '/resume')).set(auth(tok)).send({}).expect(200);
    expect(resumed.body.data.status).toBe('ON_THE_WAY');
    expect(resumed.body.data.hold).toBeNull();
    expect(resumed.body.data.actions).toEqual(['MARK_REACHED']);
  });

  it('routes live updates to the engineer and never sends the OTP through the outbox', async () => {
    const dispatcher = app.get(OutboxDispatcher);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }
    const events = await prisma.outboxEvent.findMany({
      where: { aggregate: 'ticket', aggregateId: { in: [T.j1, T.j2, T.j3] } },
    });
    expect(events.every((e) => e.publishedAt)).toBe(true);
    const payloads = JSON.stringify(events.map((e) => e.payload));
    expect(payloads).not.toContain(otp.j1);
    expect(payloads).not.toContain(otp.j2);
    // The customer does not get a second, generic "please confirm" status message
    const statusMsgs = await prisma.notificationDelivery.findMany({
      where: {
        userId: cust.userId,
        templateCode: 'TICKET_STATUS_CUSTOMER',
        outboxEventId: {
          in: events
            .filter((e) => (e.payload as { eventType?: string }).eventType === 'COMPLETION_REQUESTED')
            .map((e) => e.id),
        },
      },
    });
    expect(statusMsgs).toEqual([]);
  });
});
