import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CUSTOMER_FORBIDDEN_TICKET_KEYS, EngineerJobDetail } from '@anexticket/shared';
import { newId } from '../src/common/utils/uuid';
import { OutboxDispatcher } from '../src/modules/notifications/outbox-dispatcher';
import { SlaSweeper } from '../src/modules/tickets/sla.service';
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

/** Aizawl: far from the seed partners and the other phase 4 specs. */
const SITE = { lat: 23.7271, lon: 92.7176, pincode: '796001' };
const NEAR = { latitude: SITE.lat + 0.0009, longitude: SITE.lon, accuracyM: 20 };
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const HOUR = 3600 * 1000;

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

describe('AnexTicket Phase 4d quotes, rating, auto-close and SLA E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: SlaSweeper;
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

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const jobs = (ticketId: string, path = '') => `/api/v1/engineer/me/jobs/${ticketId}${path}`;
  const mine = (ticketId: string, path = '') => `/api/v1/tickets/${ticketId}${path}`;

  let phoneSeq = 0;
  const nextPhone = () => `+9185${suffix.slice(-5)}${String(phoneSeq++).padStart(3, '0')}`;

  async function makeEngineer(key: string, fullName: string) {
    const phone = nextPhone();
    const user = await prisma.user.create({ data: { id: newId(), userType: 'ENGINEER', phone, fullName, status: 'ACTIVE' } });
    extraUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const eng = await prisma.engineer.create({
      data: {
        id: newId(),
        partnerId,
        userId: user.id,
        anexEngineerId: `AXE-4D${suffix.slice(-3)}${key.toUpperCase().slice(0, 3)}`,
        fullName,
        phone,
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.engineerSkill.create({ data: { id: newId(), partnerId, engineerId: eng.id, serviceCategoryCode: 'CCTV' } });
    const sent = await http().post('/api/v1/auth/otp/send').send({ phone, audience: 'ENGINEER' }).expect(200);
    const login = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: sent.body.data.devPreviewOtp, audience: 'ENGINEER' })
      .expect(200);
    E[key] = { id: eng.id, userId: user.id, token: login.body.data.accessToken as string };
  }

  async function makeDesk(): Promise<string> {
    const seeded = await prisma.user.findUniqueOrThrow({ where: { email: 'partner@anexticket.local' } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const email = `desk4d.${suffix}@e2e.anexticket.local`;
    const user = await prisma.user.create({
      data: { id: newId(), userType: 'PARTNER_USER', email, phone: nextPhone(), fullName: 'Desk 4D', passwordHash: seeded.passwordHash, status: 'ACTIVE' },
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

  async function raise(key: string) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4d quote and rating test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: true, affectedDevices: 4 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
  }

  async function assign(key: string, engineerKey: string) {
    await http().post(`/api/v1/admin/tickets/${T[key]}/allocate`).set(auth(opsToken)).send({ partnerId }).expect(200);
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
    const form = new FormData();
    for (const [k, v] of Object.entries(pre.body.data.fields as Record<string, string>)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(PNG_1PX)], { type: 'image/png' }), 'photo');
    const up = await fetch(pre.body.data.uploadUrl, { method: 'POST', body: form });
    expect(up.status).toBeLessThan(300);
    await http().post(jobs(ticketId, `/photos/${pre.body.data.photoId}/confirm`)).set(auth(token)).expect(200);
  }

  /** ENGINEER_ASSIGNED -> IN_PROGRESS with an AFTER photo ready. */
  async function toInProgress(key: string, eng: string) {
    const tok = E[eng].token;
    await http().post(jobs(T[key], '/start-travel')).set(auth(tok)).send({}).expect(200);
    await http().post(jobs(T[key], '/reached')).set(auth(tok)).send(NEAR).expect(200);
    await addPhoto(tok, T[key], 'BEFORE');
    await http().post(jobs(T[key], '/start-work')).set(auth(tok)).send({}).expect(200);
    await addPhoto(tok, T[key], 'AFTER');
  }

  async function complete(key: string, eng: string) {
    const sent = await http()
      .post(jobs(T[key], '/submit-completion'))
      .set(auth(E[eng].token))
      .send({ workNotes: 'Replaced the PoE switch and re-terminated the uplink cable.' })
      .expect(200);
    await http()
      .post(mine(T[key], '/confirm-completion'))
      .set(auth(cust.token))
      .send({ otp: sent.body.data.devPreviewOtp })
      .expect(200);
  }

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    sweeper = app.get(SlaSweeper);
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91974${suffix}`, 'Lalremruata Close');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Aizawl Store',
        addressLine: 'Zarkawt Main Road',
        city: 'Aizawl',
        state: 'Mizoram',
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
        contacts: [{ name: 'Store Manager', phone: '9876504321' }],
      })
      .expect(201);
    siteId = site.body.data.id;

    partnerId = newId();
    await prisma.partner.create({
      data: {
        id: partnerId,
        legalName: `E2E4D Close Pvt Ltd ${suffix}`,
        tradeName: `E2E4D Close ${suffix}`,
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
    await makeEngineer('zora', 'Zoramthanga Pachuau');
    await makeEngineer('vana', 'Vanlal Ruata');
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

  it('starts the SLA clocks when the request is raised (CRITICAL runs 24x7)', async () => {
    await raise('sla');
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.sla } });
    expect(row.priority).toBe('CRITICAL');
    const policy = await prisma.slaPolicy.findUniqueOrThrow({ where: { priority: 'CRITICAL' } });
    expect(policy.calendar).toBe('ALWAYS_24X7');
    const at = (m: number) => row.createdAt.getTime() + m * 60_000;
    expect(row.slaAssignDueAt?.getTime()).toBe(at(policy.assignWithinMinutes));
    expect(row.slaReachDueAt?.getTime()).toBe(at(policy.reachWithinMinutes));
    expect(row.slaCompleteDueAt?.getTime()).toBe(at(policy.completeWithinMinutes));
    expect(row.slaEscalateAt?.getTime()).toBe(at(policy.escalateAfterMinutes));

    const admin = await http().get(`/api/v1/admin/tickets/${T.sla}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.sla).toMatchObject({ stage: 'ASSIGN', breached: false, paused: false, breachedStages: [] });
    expect(admin.body.data.sla.minutesLeft).toBeGreaterThan(policy.assignWithinMinutes - 3);

    // Customers never see SLA internals
    const c = await http().get(mine(T.sla)).set(auth(cust.token)).expect(200);
    expect(c.body.data.sla).toBeUndefined();
  });

  it('flags a missed SLA in the admin queue and the sweep records it once, internally', async () => {
    await prisma.ticket.update({
      where: { id: T.sla },
      data: { slaAssignDueAt: new Date(Date.now() - 5 * 60_000), slaRemindAt: new Date(Date.now() - 60_000) },
    });
    const queue = await http()
      .get('/api/v1/admin/tickets')
      .query({ status: 'OPEN', sla: 'BREACHED', pageSize: 100 })
      .set(auth(opsToken))
      .expect(200);
    const item = queue.body.data.items.find((i: { id: string }) => i.id === T.sla);
    expect(item.sla).toMatchObject({ stage: 'ASSIGN', breached: true, breachedStages: ['ASSIGN'] });

    await sweeper.sweepOnce();
    await sweeper.sweepOnce(); // second pass finds nothing new for this ticket
    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: T.sla, eventType: { in: ['SLA_BREACHED', 'SLA_REMINDER'] } },
    });
    expect(events.map((e) => e.eventType).sort()).toEqual(['SLA_BREACHED', 'SLA_REMINDER']);
    expect(events.every((e) => !e.visibleToCustomer && e.actorType === 'SYSTEM')).toBe(true);
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.sla } });
    expect(row.slaAssignBreachedAt).toBeTruthy();
    expect(row.slaRemindedAt).toBeTruthy();

    const outbox = await prisma.outboxEvent.findMany({ where: { aggregateId: T.sla, type: 'ticket.updated' } });
    expect(outbox.length).toBe(2);
    expect(outbox.every((o) => (o.payload as { internal?: boolean }).internal === true)).toBe(true);

    const c = await http().get(mine(T.sla)).set(auth(cust.token)).expect(200);
    expect(JSON.stringify(c.body.data.timeline)).not.toMatch(/SLA/);

    // Assigning later keeps the miss on record; the reach clock runs next
    await assign('sla', 'vana');
    const desk = await http().get(`/api/v1/partner/me/tickets/${T.sla}`).set(auth(deskToken)).expect(200);
    expect(desk.body.data.sla).toMatchObject({ stage: 'REACH', breached: false, breachedStages: ['ASSIGN'] });
    expect(desk.body.data.timeline.map((e: { label: string }) => e.label)).toEqual(
      expect.arrayContaining(['Target time missed', 'Target time reminder']),
    );
  });

  it('lets the engineer quote extra work, priced from the accepted rate card', async () => {
    await raise('q');
    await assign('q', 'zora');
    const tok = E.zora.token;
    // Not before the work has started
    await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'LABOUR', name: 'Extra cabling', quantity: 1, unitPricePaise: 20000 }] })
      .expect(409);
    await toInProgress('q', 'zora');

    const job = (await http().get(jobs(T.q)).set(auth(tok)).expect(200)).body.data as EngineerJobDetail;
    expect(job.actions).toEqual(expect.arrayContaining(['CREATE_QUOTE', 'SUBMIT_COMPLETION']));
    expect(job.rateCard.map((r) => r.code)).toContain('CCTV_LABOUR_HOUR');
    const labour = job.rateCard.find((r) => r.code === 'CCTV_LABOUR_HOUR')!;

    const unknown = await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'RATE_CARD', code: 'IAS_VISIT', quantity: 1 }] })
      .expect(422);
    expect(unknown.body.error.code).toBe('QUOTE_LINE_INVALID');
    await http().post(jobs(T.q, '/quotes')).set(auth(tok)).send({ lines: [] }).expect(422);
    await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'PART', name: 'Switch', quantity: 1, unitPricePaise: 10 }] })
      .expect(422);
    // Another engineer cannot quote on this job
    await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(E.vana.token))
      .send({ lines: [{ kind: 'LABOUR', name: 'Extra cabling', quantity: 1, unitPricePaise: 20000 }] })
      .expect(404);

    const res = await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({
        lines: [
          // A client-sent price on a rate-card line is ignored (not in the schema)
          { kind: 'RATE_CARD', code: 'CCTV_LABOUR_HOUR', quantity: 2, unitPricePaise: 1 },
          { kind: 'PART', name: '8-port PoE switch', quantity: 1, unitPricePaise: 450000 },
        ],
        note: 'Old switch burnt; needs replacement.',
      })
      .expect(200);
    const j = res.body.data as EngineerJobDetail;
    expect(j.quotes[0]).toMatchObject({ quoteNo: 1, status: 'PENDING', totalPaise: labour.pricePaise * 2 + 450000 });
    expect(j.quotes[0].lines[0]).toMatchObject({ kind: 'RATE_CARD', unitPricePaise: labour.pricePaise, amountPaise: labour.pricePaise * 2 });
    expect(j.actions).toContain('WITHDRAW_QUOTE');
    expect(j.actions).not.toContain('SUBMIT_COMPLETION');
    expect(j.actions).not.toContain('CREATE_QUOTE');

    const twice = await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'LABOUR', name: 'Extra cabling', quantity: 1, unitPricePaise: 20000 }] })
      .expect(409);
    expect(twice.body.error.code).toBe('QUOTE_PENDING');
    const blocked = await http()
      .post(jobs(T.q, '/submit-completion'))
      .set(auth(tok))
      .send({ workNotes: 'Replaced the PoE switch and re-terminated the uplink cable.' })
      .expect(422);
    expect(blocked.body.error.code).toBe('QUOTE_PENDING');
  });

  it('lets the customer decline or approve a quote, white-labelled and once only', async () => {
    const c = await http().get(mine(T.q)).set(auth(cust.token)).expect(200);
    const quote = c.body.data.quotes[0];
    expect(quote).toMatchObject({ status: 'PENDING', statusLabel: 'Waiting for approval' });
    const keys = collectKeys(c.body.data);
    for (const k of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(k)).toBe(false);
    expect(JSON.stringify(c.body.data)).not.toContain('E2E4D Close');

    await http().post(mine(T.q, `/quotes/${quote.id}/reject`)).set(auth(cust.token)).send({ reason: 'no' }).expect(422);
    const rejected = await http()
      .post(mine(T.q, `/quotes/${quote.id}/reject`))
      .set(auth(cust.token))
      .send({ reason: 'Too costly, please only repair the old switch' })
      .expect(200);
    expect(rejected.body.data.quotes[0]).toMatchObject({ status: 'REJECTED', rejectReason: 'Too costly, please only repair the old switch' });
    expect(rejected.body.data.timeline.at(-1)).toMatchObject({ label: 'You declined the quote' });
    await http().post(mine(T.q, `/quotes/${quote.id}/approve`)).set(auth(cust.token)).expect(409);

    // Second quote; withdrawn quotes are hidden from the customer
    const tok = E.zora.token;
    const second = await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'LABOUR', name: 'Repair old switch', quantity: 1, unitPricePaise: 150000 }] })
      .expect(200);
    const q2 = (second.body.data as EngineerJobDetail).quotes[0];
    await http().post(jobs(T.q, `/quotes/${q2.id}/withdraw`)).set(auth(tok)).expect(200);
    const third = await http()
      .post(jobs(T.q, '/quotes'))
      .set(auth(tok))
      .send({ lines: [{ kind: 'LABOUR', name: 'Repair old switch', quantity: 1, unitPricePaise: 120000 }] })
      .expect(200);
    const q3 = (third.body.data as EngineerJobDetail).quotes[0];
    expect(q3.quoteNo).toBe(3);

    const afterWithdraw = await http().get(mine(T.q)).set(auth(cust.token)).expect(200);
    expect(afterWithdraw.body.data.quotes.map((q: { quoteNo: number }) => q.quoteNo)).toEqual([3, 1]);
    await http().post(mine(T.q, `/quotes/${q2.id}/approve`)).set(auth(cust.token)).expect(404);

    const approved = await http().post(mine(T.q, `/quotes/${q3.id}/approve`)).set(auth(cust.token)).expect(200);
    expect(approved.body.data.quotes[0]).toMatchObject({ status: 'APPROVED', totalPaise: 120000 });
    await http().post(jobs(T.q, `/quotes/${q3.id}/withdraw`)).set(auth(tok)).expect(409);

    const desk = await http().get(`/api/v1/partner/me/tickets/${T.q}`).set(auth(deskToken)).expect(200);
    expect(desk.body.data.quotes.map((q: { status: string }) => q.status)).toEqual(['APPROVED', 'WITHDRAWN', 'REJECTED']);
    const job = (await http().get(jobs(T.q)).set(auth(tok)).expect(200)).body.data as EngineerJobDetail;
    expect(job.actions).toEqual(expect.arrayContaining(['SUBMIT_COMPLETION', 'CREATE_QUOTE']));
  });

  it('closes the request when the customer rates it, and flags low ratings', async () => {
    // Not before completion
    await http().post(mine(T.q, '/rate')).set(auth(cust.token)).send({ stars: 5 }).expect(409);
    await complete('q', 'zora');

    const done = await http().get(mine(T.q)).set(auth(cust.token)).expect(200);
    expect(done.body.data).toMatchObject({ status: 'COMPLETED', canRate: true, rating: null });
    const completedAt = new Date(done.body.data.completion.completedAt).getTime();
    expect(new Date(done.body.data.autoCloseAt).getTime()).toBe(completedAt + 72 * HOUR);

    await http().post(mine(T.q, '/rate')).set(auth(cust.token)).send({ stars: 6 }).expect(422);
    await http().post(mine(T.q, '/rate')).set(auth(cust.token)).send({ stars: 0 }).expect(422);
    const rated = await http()
      .post(mine(T.q, '/rate'))
      .set(auth(cust.token))
      .send({ stars: 2, comment: 'Took two visits to fix' })
      .expect(200);
    expect(rated.body.data).toMatchObject({
      status: 'CLOSED',
      canRate: false,
      autoCloseAt: null,
      rating: { stars: 2, comment: 'Took two visits to fix' },
    });
    expect(rated.body.data.timeline.at(-1)).toMatchObject({ status: 'CLOSED', note: 'Rated 2 of 5: Took two visits to fix' });
    const again = await http().post(mine(T.q, '/rate')).set(auth(cust.token)).send({ stars: 5 }).expect(409);
    expect(again.body.error.code).toBe('ALREADY_RATED');

    const admin = await http().get(`/api/v1/admin/tickets/${T.q}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data).toMatchObject({ closeReason: 'RATED', rating: { stars: 2 } });
    expect(admin.body.data.timeline.map((e: { eventType: string }) => e.eventType)).toContain('LOW_RATING');
    expect(rated.body.data.timeline.map((e: { note: string | null }) => e.note ?? '').join()).not.toMatch(/Low rating/);
    const partner = await prisma.partner.findUniqueOrThrow({ where: { id: partnerId } });
    expect(Number(partner.ratingAvg)).toBe(2);
    const desk = await http().get(`/api/v1/partner/me/tickets/${T.q}`).set(auth(deskToken)).expect(200);
    expect(desk.body.data.rating).toMatchObject({ stars: 2 });
  });

  it('auto-closes completed requests nobody rated after 72 hours', async () => {
    await raise('auto');
    await assign('auto', 'zora');
    await toInProgress('auto', 'zora');
    await complete('auto', 'zora');
    // Not yet due
    await sweeper.sweepOnce();
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: T.auto } })).status).toBe('COMPLETED');

    await prisma.ticket.update({ where: { id: T.auto }, data: { completedAt: new Date(Date.now() - 73 * HOUR) } });
    const res = await sweeper.sweepOnce();
    expect(res.autoClosed).toBeGreaterThanOrEqual(1);
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.auto } });
    expect(row).toMatchObject({ status: 'CLOSED', closeReason: 'AUTO_72H', ratingStars: null });
    expect(row.closedAt).toBeTruthy();

    const c = await http().get(mine(T.auto)).set(auth(cust.token)).expect(200);
    expect(c.body.data).toMatchObject({ status: 'CLOSED', canRate: false });
    expect(c.body.data.timeline.at(-1).note).toBe('Closed automatically 72 hours after completion');
    const late = await http().post(mine(T.auto, '/rate')).set(auth(cust.token)).send({ stars: 4 }).expect(409);
    expect(late.body.error.code).toBe('INVALID_STATUS');
  });

  it('pauses the completion clock on hold and races it again on the follow-up visit', async () => {
    const tok = E.vana.token;
    await http().post(jobs(T.sla, '/start-travel')).set(auth(tok)).send({}).expect(200);
    await http().post(jobs(T.sla, '/reached')).set(auth(tok)).send(NEAR).expect(200);
    const held = await http()
      .post(jobs(T.sla, '/hold'))
      .set(auth(tok))
      .send({ reason: 'PARTS_REQUIRED', note: 'Waiting for a new NVR' })
      .expect(200);
    expect(held.body.data.sla).toMatchObject({ stage: 'COMPLETE', paused: true });

    const before = await prisma.ticket.findUniqueOrThrow({ where: { id: T.sla } });
    // Pretend the hold began 2 hours ago
    await prisma.ticket.update({ where: { id: T.sla }, data: { heldAt: new Date(Date.now() - 2 * HOUR) } });
    const resumed = await http().post(jobs(T.sla, '/resume')).set(auth(tok)).send({}).expect(200);
    expect(resumed.body.data.status).toBe('ON_THE_WAY');
    // A follow-up visit races the completion clock, not the reach clock
    expect(resumed.body.data.sla).toMatchObject({ stage: 'COMPLETE', paused: false });

    const after = await prisma.ticket.findUniqueOrThrow({ where: { id: T.sla } });
    const shiftMin = (after.slaCompleteDueAt!.getTime() - before.slaCompleteDueAt!.getTime()) / 60_000;
    expect(shiftMin).toBeGreaterThanOrEqual(119);
    expect(shiftMin).toBeLessThanOrEqual(121);
  });

  it('pushes quote updates live and never texts the customer about their own rating', async () => {
    const dispatcher = app.get(OutboxDispatcher);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }
    const rated = await prisma.outboxEvent.findMany({ where: { aggregateId: T.q } });
    expect(rated.every((e) => e.publishedAt)).toBe(true);
    const ratedIds = rated.filter((e) => (e.payload as { eventType?: string }).eventType === 'RATED').map((e) => e.id);
    expect(ratedIds.length).toBe(1);
    const msgs = await prisma.notificationDelivery.findMany({ where: { outboxEventId: { in: ratedIds } } });
    expect(msgs).toEqual([]);
    expect(rated.some((e) => (e.payload as { eventType?: string }).eventType === 'QUOTE_SENT')).toBe(true);
  });
});
