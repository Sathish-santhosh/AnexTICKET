import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CUSTOMER_FORBIDDEN_TICKET_KEYS, EngineerJobDetail } from '@anexticket/shared';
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

/** Shillong: far from the seed partners and the other phase 4 specs. */
const SITE = { lat: 25.5788, lon: 91.8933, pincode: '793001' };
const NEAR = { latitude: SITE.lat + 0.0009, longitude: SITE.lon, accuracyM: 20 };
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const REASON = 'Engineer is unwell and cannot travel today';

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

describe('AnexTicket Phase 4e reassign / change engineer E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  const P: Record<string, string> = {};
  const desk: Record<string, { token: string; userId: string }> = {};

  let cust = { token: '', userId: '' };
  let opsToken = '';
  let siteId = '';
  const E: Record<string, { id: string; userId: string; token: string }> = {};
  const T: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const jobs = (ticketId: string, path = '') => `/api/v1/engineer/me/jobs/${ticketId}${path}`;
  const deskUrl = (ticketId: string, path = '') => `/api/v1/partner/me/tickets/${ticketId}${path}`;

  let phoneSeq = 0;
  const nextPhone = () => `+9184${suffix.slice(-5)}${String(phoneSeq++).padStart(3, '0')}`;

  async function makePartner(key: string, withService = true) {
    const id = newId();
    P[key] = id;
    await prisma.partner.create({
      data: {
        id,
        legalName: `E2E4E ${key} Services Pvt Ltd ${suffix}`,
        tradeName: `E2E4E ${key} ${suffix}`,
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
      data: { id: newId(), partnerId: id, pincode: SITE.pincode, radiusKm: 10, latitude: SITE.lat, longitude: SITE.lon },
    });
    if (withService) await prisma.partnerService.create({ data: { id: newId(), partnerId: id, serviceCategoryCode: 'CCTV' } });
  }

  async function makeDesk(partnerKey: string) {
    const seeded = await prisma.user.findUniqueOrThrow({ where: { email: 'partner@anexticket.local' } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const email = `desk4e.${partnerKey}.${suffix}@e2e.anexticket.local`;
    const user = await prisma.user.create({
      data: { id: newId(), userType: 'PARTNER_USER', email, phone: nextPhone(), fullName: `Desk ${partnerKey}`, passwordHash: seeded.passwordHash, status: 'ACTIVE' },
    });
    extraUserIds.push(user.id);
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await prisma.partnerUser.create({ data: { id: newId(), partnerId: P[partnerKey], userId: user.id, isOwner: true } });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: SEED_PASSWORD, portal: 'PARTNER' })
      .expect(200);
    desk[partnerKey] = { token: login.body.data.accessToken as string, userId: user.id };
  }

  async function makeEngineer(key: string, partnerKey: string, fullName: string, skill = true) {
    const phone = nextPhone();
    const user = await prisma.user.create({ data: { id: newId(), userType: 'ENGINEER', phone, fullName, status: 'ACTIVE' } });
    extraUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const eng = await prisma.engineer.create({
      data: {
        id: newId(),
        partnerId: P[partnerKey],
        userId: user.id,
        anexEngineerId: `AXE-4E${suffix.slice(-3)}${key.toUpperCase().slice(0, 3)}`,
        fullName,
        phone,
        verificationStatus: 'VERIFIED',
      },
    });
    if (skill) {
      await prisma.engineerSkill.create({ data: { id: newId(), partnerId: P[partnerKey], engineerId: eng.id, serviceCategoryCode: 'CCTV' } });
    }
    const sent = await http().post('/api/v1/auth/otp/send').send({ phone, audience: 'ENGINEER' }).expect(200);
    const login = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: sent.body.data.devPreviewOtp, audience: 'ENGINEER' })
      .expect(200);
    E[key] = { id: eng.id, userId: user.id, token: login.body.data.accessToken as string };
  }

  async function raise(key: string, partnerKey: string, engineerKey?: string) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4e reassign test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: true, affectedDevices: 4 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
    await http().post(`/api/v1/admin/tickets/${T[key]}/allocate`).set(auth(opsToken)).send({ partnerId: P[partnerKey] }).expect(200);
    if (engineerKey) {
      await http()
        .post(deskUrl(T[key], '/assign-engineer'))
        .set(auth(desk[partnerKey].token))
        .send({ engineerId: E[engineerKey].id })
        .expect(200);
    }
  }

  async function addPhoto(token: string, ticketId: string, stage: 'BEFORE' | 'AFTER') {
    const pre = await http()
      .post(jobs(ticketId, '/photos/presign'))
      .set(auth(token))
      .send({ stage, fileName: `${stage.toLowerCase()}.png`, mimeType: 'image/png', sizeBytes: PNG_1PX.length })
      .expect(201);
    const form = new FormData();
    for (const [k, v] of Object.entries(pre.body.data.fields as Record<string, string>)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(PNG_1PX)], { type: 'image/png' }), 'photo');
    const up = await fetch(pre.body.data.uploadUrl, { method: 'POST', body: form });
    expect(up.status).toBeLessThan(300);
    await http().post(jobs(ticketId, `/photos/${pre.body.data.photoId}/confirm`)).set(auth(token)).expect(200);
  }

  const openCount = async (key: string) =>
    (await prisma.partner.findUniqueOrThrow({ where: { id: P[key] } })).openTicketCount;

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91973${suffix}`, 'Iarap Reassign');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Shillong Office',
        addressLine: 'Police Bazar Road',
        city: 'Shillong',
        state: 'Meghalaya',
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
        contacts: [{ name: 'Front Desk', phone: '9876503210' }],
      })
      .expect(201);
    siteId = site.body.data.id;

    await makePartner('one');
    await makePartner('two');
    await makePartner('noservice', false);
    await makeDesk('one');
    await makeDesk('two');
    await makeEngineer('arun', 'one', 'Arun Kharkongor');
    await makeEngineer('bijoy', 'one', 'Bijoy Lyngdoh');
    await makeEngineer('nos', 'one', 'Niki NoSkill', false);
    await makeEngineer('chris', 'two', 'Chris Marbaniang');
    await makeEngineer('dora', 'noservice', 'Dora Syiem');
  });

  afterAll(async () => {
    await purgeCustomers(prisma, customerUserIds);
    await prisma.notificationDelivery.deleteMany({ where: { userId: { in: extraUserIds } } });
    await prisma.partner.deleteMany({ where: { id: { in: Object.values(P) } } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it('lets the desk hand a job to another engineer; the old engineer loses it', async () => {
    await raise('c', 'one', 'arun');
    const tok = desk.one.token;
    const before = await http().get(deskUrl(T.c)).set(auth(tok)).expect(200);
    expect(before.body.data).toMatchObject({ canChangeEngineer: true, canReturnToAdmin: true });
    // The current engineer is not offered again
    expect(before.body.data.assignableEngineers.map((e: { id: string }) => e.id)).not.toContain(E.arun.id);

    const short = await http().post(deskUrl(T.c, '/change-engineer')).set(auth(tok)).send({ engineerId: E.bijoy.id, reason: 'ill' }).expect(422);
    expect(short.body.error.code).toBe('VALIDATION_ERROR');
    const same = await http().post(deskUrl(T.c, '/change-engineer')).set(auth(tok)).send({ engineerId: E.arun.id, reason: REASON }).expect(422);
    expect(same.body.error.code).toBe('SAME_ENGINEER');
    const unskilled = await http().post(deskUrl(T.c, '/change-engineer')).set(auth(tok)).send({ engineerId: E.nos.id, reason: REASON }).expect(422);
    expect(unskilled.body.error.code).toBe('ENGINEER_NOT_ELIGIBLE');
    // Another company's engineer, and another company's desk
    await http().post(deskUrl(T.c, '/change-engineer')).set(auth(tok)).send({ engineerId: E.chris.id, reason: REASON }).expect(422);
    await http().post(deskUrl(T.c, '/change-engineer')).set(auth(desk.two.token)).send({ engineerId: E.chris.id, reason: REASON }).expect(404);

    const changed = await http()
      .post(deskUrl(T.c, '/change-engineer'))
      .set(auth(tok))
      .send({ engineerId: E.bijoy.id, reason: REASON, expectedVersion: before.body.data.version })
      .expect(200);
    expect(changed.body.data).toMatchObject({ status: 'ENGINEER_ASSIGNED', engineer: { id: E.bijoy.id } });
    expect(changed.body.data.timeline.map((e: { label: string }) => e.label)).toContain('Engineer changed');

    await http().get(jobs(T.c)).set(auth(E.arun.token)).expect(404);
    await http().post(jobs(T.c, '/start-travel')).set(auth(E.arun.token)).send({}).expect(404);
    const job = await http().get(jobs(T.c)).set(auth(E.bijoy.token)).expect(200);
    expect((job.body.data as EngineerJobDetail).actions).toEqual(['START_TRAVEL']);

    const c = await http().get(`/api/v1/tickets/${T.c}`).set(auth(cust.token)).expect(200);
    expect(c.body.data.engineer).toMatchObject({ firstName: 'Bijoy' });
    expect(c.body.data.timeline.at(-1).note).toMatch(/^Your engineer has changed: Bijoy/);
    expect(JSON.stringify(c.body.data)).not.toContain(REASON);

    const admin = await http().get(`/api/v1/admin/tickets/${T.c}`).set(auth(opsToken)).expect(200);
    const ev = admin.body.data.timeline.find((e: { eventType: string }) => e.eventType === 'ENGINEER_CHANGED');
    expect(ev).toMatchObject({ visibleToCustomer: false, note: `Arun Kharkongor -> Bijoy Lyngdoh: ${REASON}` });
    // Capacity is unchanged by an engineer swap
    expect(await openCount('one')).toBe(1);
  });

  it('blocks the swap while the engineer is on site, and withdraws a pending quote after hold', async () => {
    const b = E.bijoy.token;
    await http().post(jobs(T.c, '/start-travel')).set(auth(b)).send({}).expect(200);
    await http().post(jobs(T.c, '/reached')).set(auth(b)).send(NEAR).expect(200);
    const onSite = await http().post(deskUrl(T.c, '/change-engineer')).set(auth(desk.one.token)).send({ engineerId: E.arun.id, reason: REASON }).expect(409);
    expect(onSite.body.error.message).toMatch(/hold first/);
    const view = await http().get(deskUrl(T.c)).set(auth(desk.one.token)).expect(200);
    expect(view.body.data).toMatchObject({ canChangeEngineer: false, canReturnToAdmin: false });

    await addPhoto(b, T.c, 'BEFORE');
    await http().post(jobs(T.c, '/start-work')).set(auth(b)).send({}).expect(200);
    await http()
      .post(jobs(T.c, '/quotes'))
      .set(auth(b))
      .send({ lines: [{ kind: 'PART', name: 'New 8-channel NVR', quantity: 1, unitPricePaise: 1200000 }] })
      .expect(200);
    await http().post(jobs(T.c, '/hold')).set(auth(b)).send({ reason: 'PARTS_REQUIRED', note: 'Need a new NVR from stock' }).expect(200);

    await http().post(deskUrl(T.c, '/change-engineer')).set(auth(desk.one.token)).send({ engineerId: E.arun.id, reason: REASON }).expect(200);
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.c } });
    expect(row).toMatchObject({ status: 'ENGINEER_ASSIGNED', engineerId: E.arun.id, holdReason: null });
    const quotes = await prisma.ticketQuote.findMany({ where: { ticketId: T.c } });
    expect(quotes.map((q) => q.status)).toEqual(['WITHDRAWN']);

    // The new engineer sees the earlier photos and a revisit (completion clock)
    const job = (await http().get(jobs(T.c)).set(auth(E.arun.token)).expect(200)).body.data as EngineerJobDetail;
    expect(job.workPhotos.map((p) => p.stage)).toEqual(['BEFORE']);
    expect(job.sla.stage).toBe('COMPLETE');
    await http().get(jobs(T.c)).set(auth(E.bijoy.token)).expect(404);
  });

  it('lets the desk return a request to AnexSECURE before the visit begins', async () => {
    await raise('r', 'one');
    expect(await openCount('one')).toBe(2);
    await http().post(deskUrl(T.r, '/return')).set(auth(desk.one.token)).send({ reason: 'busy' }).expect(422);
    const res = await http()
      .post(deskUrl(T.r, '/return'))
      .set(auth(desk.one.token))
      .send({ reason: 'No engineer free near Shillong this week' })
      .expect(200);
    expect(res.body.data).toEqual({ ticketId: T.r, returned: true });
    await http().get(deskUrl(T.r)).set(auth(desk.one.token)).expect(404);
    expect(await openCount('one')).toBe(1);

    const admin = await http().get(`/api/v1/admin/tickets/${T.r}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data).toMatchObject({ status: 'ADMIN_TRIAGE', canAllocate: true, canReallocate: false, allocation: null });
    expect(admin.body.data.timeline.map((e: { eventType: string }) => e.eventType)).toContain('PARTNER_RETURNED');
    const c = await http().get(`/api/v1/tickets/${T.r}`).set(auth(cust.token)).expect(200);
    expect(c.body.data.timeline.at(-1).note).toBe("We're arranging the right engineer for your visit");

    // It can be allocated again, to the same or another partner
    await http().post(`/api/v1/admin/tickets/${T.r}/allocate`).set(auth(opsToken)).send({ partnerId: P.two }).expect(200);
    // Once the engineer is travelling, the desk can no longer return it
    await http().post(deskUrl(T.r, '/assign-engineer')).set(auth(desk.two.token)).send({ engineerId: E.chris.id }).expect(200);
    await http().post(jobs(T.r, '/start-travel')).set(auth(E.chris.token)).send({}).expect(200);
    await http().post(deskUrl(T.r, '/return')).set(auth(desk.two.token)).send({ reason: 'Changed our mind about this one' }).expect(409);
  });

  it('lets AnexSECURE move a request to another partner, releasing the old capacity', async () => {
    await raise('m', 'one', 'arun');
    await http().post(jobs(T.m, '/start-travel')).set(auth(E.arun.token)).send({}).expect(200);
    expect(await openCount('one')).toBe(2);
    const twoBefore = await openCount('two');

    const admin = await http().get(`/api/v1/admin/tickets/${T.m}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.canReallocate).toBe(true);
    const url = `/api/v1/admin/tickets/${T.m}/reallocate`;
    const same = await http().post(url).set(auth(opsToken)).send({ partnerId: P.one, reason: 'Partner one is too slow here' }).expect(422);
    expect(same.body.error.code).toBe('SAME_PARTNER');
    const bad = await http().post(url).set(auth(opsToken)).send({ partnerId: P.noservice, reason: 'Partner one is too slow here' }).expect(422);
    expect(bad.body.error.code).toBe('PARTNER_NOT_ELIGIBLE');
    await http().post(url).set(auth(desk.one.token)).send({ partnerId: P.two, reason: 'Partner one is too slow here' }).expect(403);

    const moved = await http()
      .post(url)
      .set(auth(opsToken))
      .send({ partnerId: P.two, reason: 'Partner one is too slow here', note: 'Customer is waiting since morning', expectedVersion: admin.body.data.version })
      .expect(200);
    expect(moved.body.data).toMatchObject({ status: 'ALLOCATED', engineer: null, allocation: { partnerId: P.two, note: 'Customer is waiting since morning' } });
    expect(moved.body.data.timeline.map((e: { eventType: string }) => e.eventType)).toEqual(
      expect.arrayContaining(['PARTNER_REALLOCATED', 'PARTNER_ALLOCATED']),
    );
    expect(await openCount('one')).toBe(1);
    expect(await openCount('two')).toBe(twoBefore + 1);

    await http().get(deskUrl(T.m)).set(auth(desk.one.token)).expect(404);
    await http().get(jobs(T.m)).set(auth(E.arun.token)).expect(404);
    const two = await http().get(deskUrl(T.m)).set(auth(desk.two.token)).expect(200);
    expect(two.body.data).toMatchObject({ allocationNote: 'Customer is waiting since morning', canAssignEngineer: true });
    // The new desk never sees the old partner or AnexSECURE's reason
    const twoJson = JSON.stringify(two.body.data);
    expect(twoJson).not.toContain('E2E4E one');
    expect(twoJson).not.toContain('too slow');

    const c = await http().get(`/api/v1/tickets/${T.m}`).set(auth(cust.token)).expect(200);
    expect(c.body.data.engineer).toBeNull();
    const keys = collectKeys(c.body.data);
    for (const k of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(k)).toBe(false);
    expect(JSON.stringify(c.body.data)).not.toMatch(/E2E4E|too slow/);
  });

  it('refuses to move a request while the engineer is on site', async () => {
    await raise('s', 'two', 'chris');
    await http().post(jobs(T.s, '/start-travel')).set(auth(E.chris.token)).send({}).expect(200);
    await http().post(jobs(T.s, '/reached')).set(auth(E.chris.token)).send(NEAR).expect(200);
    const res = await http()
      .post(`/api/v1/admin/tickets/${T.s}/reallocate`)
      .set(auth(opsToken))
      .send({ partnerId: P.one, reason: 'Testing an on-site move attempt' })
      .expect(409);
    expect(res.body.error.message).toMatch(/hold first/);
    const admin = await http().get(`/api/v1/admin/tickets/${T.s}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.canReallocate).toBe(false);
  });

  it('tells the new desk and engineer, never texts the customer about moves, and updates old rooms', async () => {
    const dispatcher = app.get(OutboxDispatcher);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }
    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: { in: [T.c, T.r, T.m] } } });
    expect(events.every((e) => e.publishedAt)).toBe(true);
    const byType = (t: string) => events.filter((e) => (e.payload as { eventType?: string }).eventType === t);

    const moves = [...byType('PARTNER_RETURNED'), ...byType('PARTNER_REALLOCATED')];
    expect(moves.length).toBe(2);
    const customerMsgs = await prisma.notificationDelivery.findMany({
      where: { userId: cust.userId, outboxEventId: { in: moves.map((e) => e.id) } },
    });
    expect(customerMsgs).toEqual([]);

    const realloc = byType('PARTNER_REALLOCATED')[0];
    expect(realloc.payload).toMatchObject({ partnerId: P.two, previousPartnerId: P.one, previousEngineerUserId: E.arun.userId });
    const deskAlert = await prisma.notificationDelivery.findMany({
      where: { outboxEventId: realloc.id, templateCode: 'TICKET_ALLOCATED_PARTNER' },
    });
    expect(deskAlert.map((d) => d.userId)).toContain(desk.two.userId);

    // The swapped-in engineer gets the usual new-job alert. Bijoy's was drained after the job moved
    // on to Arun, so it is stale and skipped: only the engineer who still has the job is told.
    const swaps = byType('ENGINEER_ASSIGNED').filter((e) => (e.payload as { previousEngineerUserId?: string }).previousEngineerUserId);
    expect(swaps.length).toBe(2);
    const engAlerts = await prisma.notificationDelivery.findMany({
      where: { outboxEventId: { in: swaps.map((e) => e.id) }, templateCode: 'TICKET_ASSIGNED_ENGINEER' },
    });
    expect(engAlerts.map((d) => d.userId)).toEqual([E.arun.userId]);
  });
});
