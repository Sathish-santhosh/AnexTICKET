import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CUSTOMER_FORBIDDEN_TICKET_KEYS, PartnerTicketDetail } from '@anexticket/shared';
import { newId } from '../src/common/utils/uuid';
import { OutboxDispatcher } from '../src/modules/notifications/outbox-dispatcher';
import { todayInIndia } from '../src/modules/tickets/tickets.service';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  createTestApp,
  loginSeededAdmin,
  purgeCustomers,
  registerCustomer,
  setTestEnv,
} from './helpers/phase3';

/** Near Shillong: far from the seed partners and from the Phase 4a spec's partners. */
const SITE = { lat: 25.5788, lon: 91.8933, pincode: '793001' };
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';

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

describe('AnexTicket Phase 4b partner desk and engineer assignment E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  const partnerIds: string[] = [];

  let cust = { token: '', userId: '' };
  let opsToken = '';
  let siteId = '';
  const P: Record<string, string> = {};
  const E: Record<string, string> = {};
  const desk: Record<string, string> = {};
  const T: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  let phoneSeq = 0;
  const nextPhone = () => `+9187${suffix.slice(-5)}${String(phoneSeq++).padStart(3, '0')}`;

  async function makePartner(key: string): Promise<string> {
    const id = newId();
    await prisma.partner.create({
      data: {
        id,
        legalName: `E2E4B ${key} Pvt Ltd ${suffix}`,
        tradeName: `E2E4B ${key} ${suffix}`,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: 'APPROVED',
        status: 'ACTIVE',
        tier: 'A',
        maxRadiusKm: 50,
        maxOpenTickets: 10,
        documentsValid: true,
      },
    });
    partnerIds.push(id);
    await prisma.partnerCoverage.create({
      data: {
        id: newId(),
        partnerId: id,
        pincode: SITE.pincode,
        radiusKm: 10,
        latitude: SITE.lat,
        longitude: SITE.lon,
      },
    });
    await prisma.partnerService.create({
      data: { id: newId(), partnerId: id, serviceCategoryCode: 'CCTV' },
    });
    P[key] = id;
    return id;
  }

  async function makeEngineer(
    key: string,
    partnerId: string,
    fullName: string,
    opts: { status?: 'VERIFIED' | 'PENDING'; skill?: string | null; email?: string } = {},
  ) {
    const user = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'ENGINEER',
        phone: nextPhone(),
        email: opts.email ?? null,
        fullName,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(user.id);
    const eng = await prisma.engineer.create({
      data: {
        id: newId(),
        partnerId,
        userId: user.id,
        anexEngineerId: `AXE-4B${suffix.slice(-3)}${key.toUpperCase().slice(0, 3)}`,
        fullName,
        phone: user.phone as string,
        verificationStatus: opts.status ?? 'VERIFIED',
      },
    });
    if (opts.skill !== null) {
      await prisma.engineerSkill.create({
        data: {
          id: newId(),
          partnerId,
          engineerId: eng.id,
          serviceCategoryCode: opts.skill ?? 'CCTV',
        },
      });
    }
    E[key] = eng.id;
  }

  async function makeDeskUser(key: string, partnerId: string): Promise<string> {
    const seeded = await prisma.user.findUniqueOrThrow({
      where: { email: 'partner@anexticket.local' },
    });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const email = `desk4b.${key.toLowerCase()}.${suffix}@e2e.anexticket.local`;
    const user = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email,
        phone: nextPhone(),
        fullName: `Desk ${key}`,
        passwordHash: seeded.passwordHash,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(user.id);
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await prisma.partnerUser.create({
      data: { id: newId(), partnerId, userId: user.id, isOwner: true },
    });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: SEED_PASSWORD, portal: 'PARTNER' })
      .expect(200);
    return login.body.data.accessToken as string;
  }

  async function raiseTicket(key: string) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4b assignment test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 3 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
  }

  const allocate = (ticketId: string, partnerId: string, note?: string) =>
    http()
      .post(`/api/v1/admin/tickets/${ticketId}/allocate`)
      .set(auth(opsToken))
      .send({ partnerId, ...(note ? { note } : {}) })
      .expect(200);

  const assign = (
    token: string,
    ticketId: string,
    engineerId: string,
    extra: Record<string, unknown> = {},
  ) =>
    http()
      .post(`/api/v1/partner/me/tickets/${ticketId}/assign-engineer`)
      .set(auth(token))
      .send({ engineerId, ...extra });

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);

    cust = await registerCustomer(app, `+91976${suffix}`, 'Ibanshan Assign');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Police Bazar Shop',
        addressLine: 'GS Road, Police Bazar',
        city: 'Shillong',
        state: 'Meghalaya',
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
        contacts: [{ name: 'Store Manager', phone: '9876501234' }],
      })
      .expect(201);
    siteId = site.body.data.id;

    await makePartner('Alpha');
    await makePartner('Beta');
    await makeEngineer('ravi', P.Alpha, 'Ravi Shankar Iyer', {
      email: `ravi4b.${suffix}@e2e.anexticket.local`,
    });
    await makeEngineer('mani', P.Alpha, 'Mani Kandan');
    await makeEngineer('router', P.Alpha, 'Rohit Router', { skill: 'ROUTER' });
    await makeEngineer('pending', P.Alpha, 'Pending Person', { status: 'PENDING' });
    await makeEngineer('beta', P.Beta, 'Bala Beta');
    desk.Alpha = await makeDeskUser('Alpha', P.Alpha);
    desk.Beta = await makeDeskUser('Beta', P.Beta);

    for (const k of ['a1', 'a2', 'a3', 'triage']) await raiseTicket(k);
    await allocate(T.a1, P.Alpha, 'Shop opens at 10 AM');
    await allocate(T.a2, P.Alpha);
    await allocate(T.a3, P.Alpha);
  });

  afterAll(async () => {
    await purgeCustomers(prisma, customerUserIds);
    await prisma.partner.deleteMany({ where: { id: { in: partnerIds } } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it('lists only the requests allocated to your company', async () => {
    const mine = await http()
      .get('/api/v1/partner/me/tickets?status=ALLOCATED')
      .set(auth(desk.Alpha))
      .expect(200);
    const ids = mine.body.data.items.map((t: { id: string }) => t.id);
    expect(ids).toEqual(expect.arrayContaining([T.a1, T.a2, T.a3]));
    expect(ids).not.toContain(T.triage);
    expect(mine.body.data.items[0]).toMatchObject({
      statusLabel: 'Assign an engineer',
      engineer: null,
    });

    const theirs = await http()
      .get('/api/v1/partner/me/tickets?status=ALL')
      .set(auth(desk.Beta))
      .expect(200);
    const betaIds = theirs.body.data.items.map((t: { id: string }) => t.id);
    for (const id of [T.a1, T.a2, T.a3, T.triage]) expect(betaIds).not.toContain(id);
  });

  it('shows the visit details and assignable engineers, never AnexSECURE-internal notes', async () => {
    const res = await http()
      .get(`/api/v1/partner/me/tickets/${T.a1}`)
      .set(auth(desk.Alpha))
      .expect(200);
    const t = res.body.data as PartnerTicketDetail;
    expect(t.customer).toMatchObject({ fullName: 'Ibanshan Assign', phone: `+91976${suffix}` });
    expect(t.site).toMatchObject({ addressLine: 'GS Road, Police Bazar', pincode: SITE.pincode });
    expect(t.site.contacts[0]).toMatchObject({ name: 'Store Manager', phone: '+919876501234' });
    expect(t.allocationNote).toBe('Shop opens at 10 AM');
    expect(t.canAssignEngineer).toBe(true);
    // Verified only (pending excluded), skilled first; other companies' engineers never listed
    const listed = t.assignableEngineers.map((e) => e.id);
    expect(listed).toEqual(expect.arrayContaining([E.ravi, E.mani, E.router]));
    expect(listed).not.toContain(E.pending);
    expect(listed).not.toContain(E.beta);
    expect(t.assignableEngineers.find((e) => e.id === E.router)?.hasSkill).toBe(false);
    expect(t.assignableEngineers[t.assignableEngineers.length - 1].id).toBe(E.router);
    // The allocation event shows, but its internal note (distance, tier) does not
    const allocated = t.timeline.find((e) => e.label === 'Allocated to you by AnexSECURE');
    expect(allocated?.note).toBeNull();
    expect(JSON.stringify(t.timeline)).not.toMatch(/Tier|km/);
  });

  it("treats another company's or an unallocated request as not found", async () => {
    await http().get(`/api/v1/partner/me/tickets/${T.a1}`).set(auth(desk.Beta)).expect(404);
    await http().get(`/api/v1/partner/me/tickets/${T.triage}`).set(auth(desk.Alpha)).expect(404);
    await assign(desk.Beta, T.a1, E.beta).expect(404);
    await http()
      .get(`/api/v1/partner/me/tickets/${T.a1}/photos/${newId()}/url`)
      .set(auth(desk.Beta))
      .expect(404);
  });

  it('allows only partner desk roles', async () => {
    await http().get('/api/v1/partner/me/tickets').set(auth(cust.token)).expect(403);
    await http().get('/api/v1/partner/me/tickets').set(auth(opsToken)).expect(403);
    await assign(opsToken, T.a1, E.ravi).expect(403);
    await http().get('/api/v1/partner/me/tickets').expect(401);
  });

  it('refuses engineers who are not verified, not skilled or not yours, and stale versions', async () => {
    const other = await assign(desk.Alpha, T.a1, E.beta).expect(422);
    expect(other.body.error.code).toBe('ENGINEER_NOT_ELIGIBLE');
    expect(other.body.error.message).toContain('not found in your company');
    const pending = await assign(desk.Alpha, T.a1, E.pending).expect(422);
    expect(pending.body.error.message).toContain('not verified');
    const unskilled = await assign(desk.Alpha, T.a1, E.router).expect(422);
    expect(unskilled.body.error.message).toContain('CCTV skill');
    await assign(desk.Alpha, T.a1, 'nope').expect(422);
    const detail = await http()
      .get(`/api/v1/partner/me/tickets/${T.a1}`)
      .set(auth(desk.Alpha))
      .expect(200);
    await assign(desk.Alpha, T.a1, E.ravi, {
      expectedVersion: detail.body.data.version + 3,
    }).expect(409);
  });

  it('assigns an engineer: ENGINEER_ASSIGNED, timeline, audit and outbox', async () => {
    const detail = await http()
      .get(`/api/v1/partner/me/tickets/${T.a1}`)
      .set(auth(desk.Alpha))
      .expect(200);
    const res = await assign(desk.Alpha, T.a1, E.ravi, {
      expectedVersion: detail.body.data.version,
    }).expect(200);
    const t = res.body.data as PartnerTicketDetail;
    expect(t.status).toBe('ENGINEER_ASSIGNED');
    expect(t.statusLabel).toBe('Engineer assigned');
    expect(t.engineer).toMatchObject({ id: E.ravi, fullName: 'Ravi Shankar Iyer' });
    expect(t.canAssignEngineer).toBe(false);
    // Phase 4e: the desk may swap the engineer; the current one is not offered again
    expect(t.canChangeEngineer).toBe(true);
    expect(t.assignableEngineers.map((e) => e.id)).not.toContain(E.ravi);

    // Assign is only for a new allocation; a swap goes through change-engineer (Phase 4e)
    await assign(desk.Alpha, T.a1, E.mani).expect(409);

    const admin = await http().get(`/api/v1/admin/tickets/${T.a1}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.engineer).toMatchObject({ id: E.ravi, fullName: 'Ravi Shankar Iyer' });
    expect(admin.body.data.allocation.partnerId).toBe(P.Alpha);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'TICKET_ENGINEER_ASSIGNED', entityId: T.a1 },
    });
    expect(audit).toBeTruthy();
    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregate: 'ticket', aggregateId: T.a1 },
      orderBy: { createdAt: 'asc' },
    });
    expect(outbox[outbox.length - 1].payload).toMatchObject({
      status: 'ENGINEER_ASSIGNED',
      eventType: 'ENGINEER_ASSIGNED',
      partnerId: P.Alpha,
    });
  });

  it('shows the customer only the engineer first name and AnexSECURE ID (white-label)', async () => {
    const res = await http().get(`/api/v1/tickets/${T.a1}`).set(auth(cust.token)).expect(200);
    const t = res.body.data;
    expect(t.status).toBe('ENGINEER_ASSIGNED');
    expect(t.statusLabel).toBe('AnexSECURE certified engineer assigned');
    expect(t.engineer).toEqual({
      firstName: 'Ravi',
      anexEngineerId: expect.stringMatching(/^AXE-4B/),
    });
    const keys = collectKeys(t);
    for (const key of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(key)).toBe(false);
    const json = JSON.stringify(t);
    expect(json).not.toContain('E2E4B');
    expect(json).not.toContain('Shankar');
    expect(json).not.toContain('Shop opens at 10 AM');
    const last = t.timeline[t.timeline.length - 1];
    expect(last.status).toBe('ENGINEER_ASSIGNED');
    expect(last.note).toMatch(/^Your engineer: Ravi \(AnexSECURE ID AXE-4B/);
  });

  it('gives a request to exactly one engineer when two desk users race', async () => {
    const results = await Promise.all([
      assign(desk.Alpha, T.a2, E.ravi),
      assign(desk.Alpha, T.a2, E.mani),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const engineerId = (await prisma.ticket.findUniqueOrThrow({ where: { id: T.a2 } })).engineerId;
    expect([E.ravi, E.mani]).toContain(engineerId);
    // Ravi now has active jobs: the desk sees the load on the next request
    const next = await http()
      .get(`/api/v1/partner/me/tickets/${T.a3}`)
      .set(auth(desk.Alpha))
      .expect(200);
    const ravi = (next.body.data as PartnerTicketDetail).assignableEngineers.find(
      (e) => e.id === E.ravi,
    );
    expect(ravi?.activeJobs).toBeGreaterThanOrEqual(1);
  });

  it('alerts the engineer and emails the customer without partner details', async () => {
    const dispatcher = app.get(OutboxDispatcher);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }
    const ravi = await prisma.engineer.findUniqueOrThrow({ where: { id: E.ravi } });
    const engineerMail = await prisma.notificationDelivery.findMany({
      where: { userId: ravi.userId, templateCode: 'TICKET_ASSIGNED_ENGINEER' },
    });
    expect(engineerMail.map((d) => [d.channel, d.status])).toEqual(
      expect.arrayContaining([['EMAIL', 'SENT']]),
    );
    const customerMail = await prisma.notificationDelivery.count({
      where: { userId: cust.userId, templateCode: 'TICKET_STATUS_CUSTOMER' },
    });
    expect(customerMail).toBeGreaterThan(0);
  });
});
