import { INestApplication } from '@nestjs/common';
import { AddressInfo } from 'net';
import { Socket, io } from 'socket.io-client';
import request from 'supertest';
import {
  CUSTOMER_FORBIDDEN_TICKET_KEYS,
  PartnerCandidate,
  REALTIME_EVENTS,
  REALTIME_NAMESPACE,
} from '@anexticket/shared';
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

/** Site far from the Chennai seed partners, so only this spec's partners are nearby. */
const SITE = { lat: 34.1526, lon: 77.5771, pincode: '194101' };
const KM_PER_DEG_LAT = 111.2;
const north = (km: number) => SITE.lat + km / KM_PER_DEG_LAT;
const tomorrow = () => {
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

function waitForEvent<T>(
  socket: Socket,
  event: string,
  match: (p: T) => boolean,
  timeoutMs = 8000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!match(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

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

describe('AnexTicket Phase 4a partner allocation E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl = '';
  const sockets: Socket[] = [];
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  const partnerIds: string[] = [];
  const P: Record<string, string> = {};

  let cust = { token: '', userId: '' };
  let opsToken = '';
  let supportToken = '';
  let siteId = '';
  const tickets: Record<string, { id: string; ticketNo: string }> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  let phoneSeq = 0;
  const nextPhone = () => `+9196${suffix.slice(-5)}${String(phoneSeq++).padStart(3, '0')}`;

  async function makePartner(
    key: string,
    opts: {
      kmNorth: number;
      coverageRadiusKm?: number;
      tier?: 'A' | 'B' | 'C';
      maxRadiusKm?: number;
      maxOpenTickets?: number;
      documentsValid?: boolean;
      services?: string[];
      engineer?: 'VERIFIED' | 'PENDING' | null;
    },
  ): Promise<string> {
    const id = newId();
    await prisma.partner.create({
      data: {
        id,
        legalName: `E2E4A ${key} Pvt Ltd ${suffix}`,
        tradeName: `E2E4A ${key} ${suffix}`,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: 'APPROVED',
        status: 'ACTIVE',
        tier: opts.tier ?? 'A',
        maxRadiusKm: opts.maxRadiusKm ?? 50,
        maxOpenTickets: opts.maxOpenTickets ?? 5,
        documentsValid: opts.documentsValid ?? true,
        city: 'Leh',
        state: 'Ladakh',
        pincode: SITE.pincode,
      },
    });
    partnerIds.push(id);
    await prisma.partnerCoverage.create({
      data: {
        id: newId(),
        partnerId: id,
        // Only the nearest partner shares the site's pincode
        pincode: opts.kmNorth === 0 ? SITE.pincode : String(194200 + Math.round(opts.kmNorth)),
        radiusKm: opts.coverageRadiusKm ?? 10,
        latitude: north(opts.kmNorth),
        longitude: SITE.lon,
      },
    });
    for (const code of opts.services ?? ['CCTV']) {
      await prisma.partnerService.create({
        data: { id: newId(), partnerId: id, serviceCategoryCode: code },
      });
    }
    if (opts.engineer !== null) {
      const user = await prisma.user.create({
        data: {
          id: newId(),
          userType: 'ENGINEER',
          phone: nextPhone(),
          fullName: `Eng ${key}`,
          status: 'ACTIVE',
        },
      });
      extraUserIds.push(user.id);
      const eng = await prisma.engineer.create({
        data: {
          id: newId(),
          partnerId: id,
          userId: user.id,
          anexEngineerId: `AXE-4A${suffix.slice(-3)}${key.slice(0, 3).toUpperCase()}`,
          fullName: `Eng ${key}`,
          phone: user.phone as string,
          verificationStatus: opts.engineer ?? 'VERIFIED',
        },
      });
      await prisma.engineerSkill.create({
        data: { id: newId(), partnerId: id, engineerId: eng.id, serviceCategoryCode: 'CCTV' },
      });
    }
    P[key] = id;
    return id;
  }

  async function raiseTicket(key: string) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4a allocation test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 4 },
        preferredDate: tomorrow(),
        preferredSlot: 'ANYTIME',
        acceptRateCard: true,
      })
      .expect(201);
    tickets[key] = { id: res.body.data.id, ticketNo: res.body.data.ticketNo };
    return tickets[key];
  }

  const candidates = async (
    ticketId: string,
    includeIneligible = false,
  ): Promise<PartnerCandidate[]> => {
    const res = await http()
      .get(
        `/api/v1/admin/tickets/${ticketId}/partner-candidates?includeIneligible=${includeIneligible}`,
      )
      .set(auth(opsToken))
      .expect(200);
    const mine = new Set(partnerIds);
    return (res.body.data.candidates as PartnerCandidate[]).filter((c) => mine.has(c.partnerId));
  };

  const allocate = (ticketId: string, partnerId: string, extra: Record<string, unknown> = {}) =>
    http()
      .post(`/api/v1/admin/tickets/${ticketId}/allocate`)
      .set(auth(opsToken))
      .send({ partnerId, ...extra });

  const openCount = async (partnerId: string) =>
    (await prisma.partner.findUniqueOrThrow({ where: { id: partnerId } })).openTicketCount;

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0'; // drained by hand for deterministic assertions
    app = await createTestApp({ listen: true });
    prisma = app.get(PrismaService);
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;

    cust = await registerCustomer(app, `+91975${suffix}`, 'Tenzin Allocation');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    supportToken = await loginSeededAdmin(app, 'support@anexticket.local');

    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Leh Office',
        addressLine: 'Main Bazaar Road',
        city: 'Leh',
        state: 'Ladakh',
        pincode: SITE.pincode,
        latitude: SITE.lat,
        longitude: SITE.lon,
      })
      .expect(201);
    siteId = site.body.data.id;

    await makePartner('Near', { kmNorth: 0, tier: 'A', maxOpenTickets: 2 });
    await makePartner('Mid', { kmNorth: 20, tier: 'B', maxRadiusKm: 25, maxOpenTickets: 1 });
    await makePartner('NoEng', { kmNorth: 2, engineer: 'PENDING' });
    await makePartner('Docs', { kmNorth: 3, documentsValid: false });
    await makePartner('Router', { kmNorth: 4, services: ['ROUTER'] });
    await makePartner('Blocked', { kmNorth: 5 });
    await makePartner('Far', { kmNorth: 40, tier: 'C', maxRadiusKm: 10 });
    await makePartner('VeryFar', { kmNorth: 80 });
    const profile = await prisma.customerProfile.findUniqueOrThrow({
      where: { userId: cust.userId },
    });
    await prisma.partnerCustomerBlock.create({
      data: {
        id: newId(),
        partnerId: P.Blocked,
        customerId: profile.id,
        reason: 'E2E: customer complaint',
      },
    });

    for (const k of ['t1', 't2', 't3', 't4', 't5']) await raiseTicket(k);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await purgeCustomers(prisma, customerUserIds);
    await prisma.partner.deleteMany({ where: { id: { in: partnerIds } } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it('lists eligible partners nearest first, bucketed into 10 / 25 / 50 km rings', async () => {
    const res = await http()
      .get(`/api/v1/admin/tickets/${tickets.t1.id}/partner-candidates`)
      .set(auth(opsToken))
      .expect(200);
    expect(res.body.data.rings).toEqual([10, 25, 50]);
    expect(res.body.data.status).toBe('ADMIN_TRIAGE');

    const list = await candidates(tickets.t1.id);
    expect(list.map((c) => c.partnerId)).toEqual([P.Near, P.Mid]);
    expect(list[0]).toMatchObject({
      ringKm: 10,
      pincodeMatch: true,
      coversSite: true,
      eligible: true,
      reasons: [],
    });
    expect(list[0].distanceKm).toBeLessThan(0.5);
    expect(list[0].verifiedSkilledEngineers).toBe(1);
    // 20 km away, outside its 10 km circle, but inside its Tier B 25 km travel radius
    expect(list[1]).toMatchObject({
      ringKm: 25,
      pincodeMatch: false,
      coversSite: false,
      eligible: true,
    });
    expect(list[1].distanceKm).toBeGreaterThan(18);
    expect(list[1].distanceKm).toBeLessThan(22);
  });

  it('explains why nearby partners cannot take the request', async () => {
    const list = await candidates(tickets.t1.id, true);
    const byId = new Map(list.map((c) => [c.partnerId, c]));
    // Eligible ones come first
    expect(list.slice(0, 2).map((c) => c.partnerId)).toEqual([P.Near, P.Mid]);
    expect(byId.get(P.NoEng)?.reasons).toEqual(['NO_VERIFIED_ENGINEER']);
    expect(byId.get(P.Docs)?.reasons).toEqual(['DOCUMENTS_INVALID']);
    expect(byId.get(P.Router)?.reasons).toEqual(['NO_SERVICE_FOR_PRODUCT']);
    expect(byId.get(P.Blocked)?.reasons).toEqual(['BLOCKED_FOR_CUSTOMER']);
    expect(byId.get(P.Far)).toMatchObject({
      ringKm: 50,
      eligible: false,
      reasons: ['OUTSIDE_SERVICE_RADIUS'],
    });
    // Beyond the 50 km outer ring: not listed at all
    expect(byId.has(P.VeryFar)).toBe(false);
  });

  it('lets only roles with ticket:allocate_partner search and allocate', async () => {
    await http()
      .get(`/api/v1/admin/tickets/${tickets.t1.id}/partner-candidates`)
      .set(auth(supportToken))
      .expect(403);
    await http()
      .post(`/api/v1/admin/tickets/${tickets.t1.id}/allocate`)
      .set(auth(supportToken))
      .send({ partnerId: P.Near })
      .expect(403);
    await http()
      .post(`/api/v1/admin/tickets/${tickets.t1.id}/allocate`)
      .set(auth(cust.token))
      .send({ partnerId: P.Near })
      .expect(403);
    await http().get(`/api/v1/admin/tickets/${tickets.t1.id}/partner-candidates`).expect(401);
  });

  it('refuses ineligible or out-of-range partners and stale versions', async () => {
    const noEng = await allocate(tickets.t1.id, P.NoEng).expect(422);
    expect(noEng.body.error.code).toBe('PARTNER_NOT_ELIGIBLE');
    await allocate(tickets.t1.id, P.Blocked).expect(422);
    await allocate(tickets.t1.id, P.VeryFar).expect(422);
    await allocate(tickets.t1.id, newId()).expect(422);
    await allocate(tickets.t1.id, 'not-a-uuid').expect(422);

    const detail = await http()
      .get(`/api/v1/admin/tickets/${tickets.t1.id}`)
      .set(auth(opsToken))
      .expect(200);
    expect(detail.body.data).toMatchObject({
      canAllocate: true,
      allocation: null,
      partnerName: null,
    });
    await allocate(tickets.t1.id, P.Near, { expectedVersion: detail.body.data.version + 5 }).expect(
      409,
    );
    expect(await openCount(P.Near)).toBe(0);
  });

  it('allocates: ALLOCATED, capacity claimed, internal timeline, audit and outbox', async () => {
    const before = await http()
      .get(`/api/v1/admin/tickets/${tickets.t1.id}`)
      .set(auth(opsToken))
      .expect(200);
    const res = await allocate(tickets.t1.id, P.Near, {
      note: 'Gate code 4411 at reception',
      expectedVersion: before.body.data.version,
    }).expect(200);
    const t = res.body.data;
    expect(t.status).toBe('ALLOCATED');
    expect(t.canAllocate).toBe(false);
    expect(t.version).toBe(before.body.data.version + 1);
    expect(t.partnerName).toBe(`E2E4A Near ${suffix}`);
    expect(t.allocation).toMatchObject({
      partnerId: P.Near,
      tier: 'A',
      note: 'Gate code 4411 at reception',
      allocatedByName: expect.any(String),
    });
    const internal = t.timeline.find(
      (e: { eventType: string }) => e.eventType === 'PARTNER_ALLOCATED',
    );
    expect(internal).toMatchObject({ visibleToCustomer: false });
    expect(internal.note).toContain(`E2E4A Near ${suffix}`);
    expect(await openCount(P.Near)).toBe(1);

    // A second allocation of the same request is refused
    await allocate(tickets.t1.id, P.Mid).expect(409);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'TICKET_ALLOCATED', entityId: tickets.t1.id },
    });
    expect(audit?.reason).toBe('Gate code 4411 at reception');
    const outbox = await prisma.outboxEvent.findMany({
      where: { aggregate: 'ticket', aggregateId: tickets.t1.id },
      orderBy: { createdAt: 'asc' },
    });
    const last = outbox[outbox.length - 1].payload as Record<string, unknown>;
    expect(last).toMatchObject({
      status: 'ALLOCATED',
      partnerId: P.Near,
      eventType: 'PARTNER_ALLOCATED',
      note: null,
    });
  });

  it('never shows the partner to the customer after allocation (white-label contract)', async () => {
    const res = await http()
      .get(`/api/v1/tickets/${tickets.t1.id}`)
      .set(auth(cust.token))
      .expect(200);
    const t = res.body.data;
    expect(t.status).toBe('ALLOCATED');
    expect(t.statusLabel).toBe('Service team assigned by AnexSECURE');
    expect(t.canCancel).toBe(false);
    const keys = collectKeys(t);
    for (const key of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(key)).toBe(false);
    const json = JSON.stringify(t);
    expect(json).not.toContain('E2E4A');
    expect(json).not.toContain('Gate code');
    expect(t.timeline.map((e: { status: string | null }) => e.status)).toEqual([
      'CREATED',
      'ADMIN_TRIAGE',
      'ALLOCATED',
    ]);

    const list = await http().get('/api/v1/tickets/my').set(auth(cust.token)).expect(200);
    expect(JSON.stringify(list.body.data)).not.toContain('E2E4A');
    // Customers can no longer cancel on their own once a team is assigned
    await http()
      .post(`/api/v1/tickets/${tickets.t1.id}/cancel`)
      .set(auth(cust.token))
      .send({ reason: 'Changed my mind about it' })
      .expect(409);
  });

  it('gives a request to exactly one partner when two admins race', async () => {
    const results = await Promise.all([
      allocate(tickets.t4.id, P.Near),
      allocate(tickets.t4.id, P.Near),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await openCount(P.Near)).toBe(2);
  });

  it('never overshoots capacity when two requests race for the last slot', async () => {
    const results = await Promise.all([
      allocate(tickets.t2.id, P.Mid),
      allocate(tickets.t3.id, P.Mid),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.error.code).toBe('PARTNER_AT_CAPACITY');
    expect(await openCount(P.Mid)).toBe(1);
    const statuses = await prisma.ticket.findMany({
      where: { id: { in: [tickets.t2.id, tickets.t3.id] } },
      select: { status: true },
    });
    expect(statuses.map((s) => s.status).sort()).toEqual(['ADMIN_TRIAGE', 'ALLOCATED']);

    // Both partners are now full: they show up as AT_CAPACITY
    const waiting = await prisma.ticket.findFirstOrThrow({
      where: { id: { in: [tickets.t2.id, tickets.t3.id] }, status: 'ADMIN_TRIAGE' },
    });
    const list = await candidates(waiting.id, true);
    expect(list.find((c) => c.partnerId === P.Near)?.reasons).toEqual(['AT_CAPACITY']);
    expect(list.find((c) => c.partnerId === P.Mid)?.reasons).toEqual(['AT_CAPACITY']);
    expect(list.filter((c) => c.eligible)).toEqual([]);
  });

  it('frees the partner slot when an allocated request is cancelled', async () => {
    await http()
      .post(`/api/v1/admin/tickets/${tickets.t1.id}/cancel`)
      .set(auth(opsToken))
      .send({ reason: 'Customer site closed for renovation' })
      .expect(200);
    expect(await openCount(P.Near)).toBe(1);
  });

  it('shows the partner on allocated requests in the admin queue', async () => {
    const res = await http()
      .get(`/api/v1/admin/tickets?status=ALLOCATED&q=${tickets.t4.ticketNo}`)
      .set(auth(opsToken))
      .expect(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({
      status: 'ALLOCATED',
      partnerName: `E2E4A Near ${suffix}`,
    });
  });

  it('alerts the partner desk live and by email; the customer event stays white-labelled', async () => {
    // Partner desk user of "Near", with the seeded demo password and the PARTNER_OWNER role
    const seeded = await prisma.user.findUniqueOrThrow({
      where: { email: 'partner@anexticket.local' },
    });
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const deskEmail = `desk4a.${suffix}@e2e.anexticket.local`;
    const desk = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email: deskEmail,
        phone: nextPhone(),
        fullName: 'Desk Owner 4A',
        passwordHash: seeded.passwordHash,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(desk.id);
    await prisma.userRole.create({ data: { userId: desk.id, roleId: ownerRole.id } });
    await prisma.partnerUser.create({
      data: { id: newId(), partnerId: P.Near, userId: desk.id, isOwner: true },
    });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({
        identifier: deskEmail,
        password: process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!',
        portal: 'PARTNER',
      })
      .expect(200);
    const deskToken = login.body.data.accessToken as string;

    const connect = async (token: string) => {
      const socket = io(`${baseUrl}${REALTIME_NAMESPACE}`, {
        transports: ['websocket'],
        auth: { token },
        reconnection: false,
        forceNew: true,
      });
      sockets.push(socket);
      await waitForEvent(socket, REALTIME_EVENTS.ready, () => true);
      return socket;
    };
    const deskSocket = await connect(deskToken);
    const custSocket = await connect(cust.token);

    // Flush earlier events so the next drain only carries this allocation
    const dispatcher = app.get(OutboxDispatcher);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }

    const forPartner = waitForEvent<{ ticketId: string; status: string }>(
      deskSocket,
      REALTIME_EVENTS.partnerTicketUpdated,
      (p) => p.ticketId === tickets.t5.id,
    );
    const forCustomer = waitForEvent<Record<string, unknown>>(
      custSocket,
      REALTIME_EVENTS.customerTicketUpdated,
      (p) => p.ticketId === tickets.t5.id,
    );
    await allocate(tickets.t5.id, P.Near).expect(200);
    while ((await dispatcher.drainOnce()) > 0) {
      /* drain */
    }

    expect(await forPartner).toMatchObject({ ticketId: tickets.t5.id, status: 'ALLOCATED' });
    const c = await forCustomer;
    expect(c).toMatchObject({
      status: 'ALLOCATED',
      statusLabel: 'Service team assigned by AnexSECURE',
    });
    expect(Object.keys(c)).not.toContain('partnerId');

    const deliveries = await prisma.notificationDelivery.findMany({
      where: { userId: desk.id, templateCode: 'TICKET_ALLOCATED_PARTNER' },
    });
    expect(deliveries.map((d) => [d.channel, d.status])).toEqual(
      expect.arrayContaining([['EMAIL', 'SENT']]),
    );
    const customerMail = await prisma.notificationDelivery.findMany({
      where: { userId: cust.userId, templateCode: 'TICKET_STATUS_CUSTOMER' },
    });
    expect(customerMail.length).toBeGreaterThan(0);
  });
});
