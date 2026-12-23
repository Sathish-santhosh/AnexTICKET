import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CUSTOMER_FORBIDDEN_TICKET_KEYS } from '@anexticket/shared';
import { RateCardService } from '../src/modules/rate-card/rate-card.service';
import { todayInIndia } from '../src/modules/tickets/tickets.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, loginSeededAdmin, purgeCustomers, registerCustomer, setTestEnv } from './helpers/phase3';

// 1×1 transparent PNG
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const HTML_AS_PNG = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');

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

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe('AnexTicket Phase 3 customer requests E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const userIds: string[] = [];

  let custA = { token: '', userId: '' };
  let custB = { token: '', userId: '' };
  let opsToken = '';
  let supportToken = '';
  let siteA1 = '';
  let siteA2 = '';
  let siteB1 = '';
  let deviceA1 = '';
  let ticket1 = '';
  let ticket2 = '';
  const today = todayInIndia();

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const ticketBody = (siteId: string, overrides: Record<string, unknown> = {}) => ({
    siteId,
    productLine: 'CCTV',
    issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
    description: 'The recorder shows no cameras since this morning.',
    priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 8 },
    preferredDate: addDays(today, 1),
    preferredSlot: 'MORNING',
    acceptRateCard: true,
    ...overrides,
  });

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    custA = await registerCustomer(app, `+91971${suffix}`, 'Asha Phase3');
    custB = await registerCustomer(app, `+91972${suffix}`, 'Bala Phase3');
    userIds.push(custA.userId, custB.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    supportToken = await loginSeededAdmin(app, 'support@anexticket.local');
  });

  afterAll(async () => {
    await purgeCustomers(prisma, userIds);
    await app.close();
  });

  it('returns and updates the own profile', async () => {
    const me = await http().get('/api/v1/customers/me').set(auth(custA.token)).expect(200);
    expect(me.body.data.fullName).toBe('Asha Phase3');
    expect(me.body.data.pincode).toBe('600040');
    const upd = await http()
      .patch('/api/v1/customers/me')
      .set(auth(custA.token))
      .send({ fullName: 'Asha Kumar', city: 'Chennai' })
      .expect(200);
    expect(upd.body.data.fullName).toBe('Asha Kumar');
    await http().get('/api/v1/customers/me').set(auth(opsToken)).expect(403);
  });

  it('creates sites with map pin and contacts; first site is the default', async () => {
    const s1 = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(custA.token))
      .send({
        label: 'Home',
        addressLine: '12 Second Avenue, Anna Nagar',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600040',
        latitude: 13.085,
        longitude: 80.2101,
        contacts: [{ name: 'Asha', phone: '9876543210' }],
      })
      .expect(201);
    siteA1 = s1.body.data.id;
    expect(s1.body.data.isDefault).toBe(true);
    expect(s1.body.data.contacts[0]).toMatchObject({ phone: '+919876543210', isPrimary: true });

    const s2 = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(custA.token))
      .send({
        label: 'Shop',
        addressLine: '5 Usman Road, T Nagar',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600017',
        latitude: 13.0418,
        longitude: 80.2341,
        isDefault: true,
      })
      .expect(201);
    siteA2 = s2.body.data.id;
    const list = await http().get('/api/v1/customers/me/sites').set(auth(custA.token)).expect(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([siteA2, siteA1]);
    expect(list.body.data.filter((s: { isDefault: boolean }) => s.isDefault)).toHaveLength(1);

    // PostGIS point filled by the trigger
    const [row] = await prisma.$queryRaw<Array<{ lat: number }>>`
      SELECT ST_Y(location::geometry) AS lat FROM customer_sites WHERE id = ${siteA1}::uuid`;
    expect(row.lat).toBeCloseTo(13.085, 4);

    // Outside India is rejected
    await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(custA.token))
      .send({ label: 'Abroad', addressLine: '1 Main Street', city: 'London', state: 'London', pincode: '600001', latitude: 51.5, longitude: -0.12 })
      .expect(422);

    const b1 = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(custB.token))
      .send({ label: 'Office', addressLine: '9 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', latitude: 12.9716, longitude: 77.5946 })
      .expect(201);
    siteB1 = b1.body.data.id;

    // Contacts: add then remove
    const withContact = await http()
      .post(`/api/v1/customers/me/sites/${siteA2}/contacts`)
      .set(auth(custA.token))
      .send({ name: 'Shop manager', phone: '+919123456789', designation: 'Manager' })
      .expect(201);
    const contactId = withContact.body.data.contacts[0].id;
    await http().delete(`/api/v1/customers/me/sites/${siteA2}/contacts/${contactId}`).set(auth(custA.token)).expect(200);
  });

  it('keeps sites and devices private to their owner', async () => {
    await http().get(`/api/v1/customers/me/sites/${siteB1}`).set(auth(custA.token)).expect(404);
    await http().patch(`/api/v1/customers/me/sites/${siteB1}`).set(auth(custA.token)).send({ label: 'Mine now' }).expect(404);

    const catalog = await http().get('/api/v1/catalog').set(auth(custA.token)).expect(200);
    const nvr = catalog.body.data.deviceTypes.find((d: { code: string }) => d.code === 'DVR_NVR');
    const dev = await http()
      .post('/api/v1/customers/me/devices')
      .set(auth(custA.token))
      .send({ siteId: siteA1, deviceTypeId: nvr.id, model: 'NVR-16', quantity: 1, installDate: '2025-01-10', warrantyTill: '2027-01-10' })
      .expect(201);
    deviceA1 = dev.body.data.id;
    expect(dev.body.data.siteLabel).toBe('Home');

    await http()
      .post('/api/v1/customers/me/devices')
      .set(auth(custB.token))
      .send({ siteId: siteA1, deviceTypeId: nvr.id })
      .expect(404);
    await http()
      .post('/api/v1/customers/me/devices')
      .set(auth(custA.token))
      .send({ siteId: siteA1, deviceTypeId: nvr.id, installDate: '2026-05-01', warrantyTill: '2026-01-01' })
      .expect(422);
    const devs = await http().get(`/api/v1/customers/me/devices?siteId=${siteA1}`).set(auth(custA.token)).expect(200);
    expect(devs.body.data).toHaveLength(1);
  });

  it('shows the rate card for every product line before booking', async () => {
    const catalog = await http().get('/api/v1/catalog').set(auth(custA.token)).expect(200);
    const lines = catalog.body.data.productLines as Array<{ code: string; issueTypes: unknown[]; rateCard: Array<{ pricePaise: number }> }>;
    expect(lines.map((l) => l.code)).toEqual(['CCTV', 'ROUTER', 'FIREWALL', 'OT_SHIELD']);
    for (const l of lines) {
      expect(l.issueTypes.length).toBeGreaterThan(0);
      expect(l.rateCard.length).toBeGreaterThan(0);
    }
  });

  it('creates a request idempotently, straight into admin triage', async () => {
    const key = `p3-${suffix}-create-1`;
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(custA.token))
      .set('Idempotency-Key', key)
      .send(ticketBody(siteA1, { deviceId: deviceA1 }))
      .expect(201);
    const t = res.body.data;
    ticket1 = t.id;
    expect(t.ticketNo).toMatch(/^AS-\d{4}-\d{6}$/);
    expect(t.status).toBe('ADMIN_TRIAGE');
    expect(t.statusLabel).toBe('AnexSECURE team reviewing your request');
    // CCTV_ALL_CAMERAS_DOWN default is CRITICAL; answers never lower it
    expect(t.priority).toBe('CRITICAL');
    expect(t.timeline.map((e: { status: string }) => e.status)).toEqual(['CREATED', 'ADMIN_TRIAGE']);
    expect(t.rateCard.length).toBeGreaterThan(0);
    expect(t.device.name).toContain('NVR-16');
    expect(t.canCancel).toBe(true);

    const replay = await http()
      .post('/api/v1/tickets')
      .set(auth(custA.token))
      .set('Idempotency-Key', key)
      .send(ticketBody(siteA1, { deviceId: deviceA1 }))
      .expect(201);
    expect(replay.body.data.id).toBe(ticket1);
    expect(await prisma.ticket.count({ where: { createdByUserId: custA.userId } })).toBe(1);

    await http()
      .post('/api/v1/tickets')
      .set(auth(custA.token))
      .set('Idempotency-Key', key)
      .send(ticketBody(siteA1, { description: 'A completely different problem text.' }))
      .expect(409);

    const outbox = await prisma.outboxEvent.findMany({ where: { aggregate: 'ticket', aggregateId: ticket1 } });
    expect(outbox.map((o) => o.type)).toEqual(['ticket.created']);
  });

  it('raises priority from the answers and validates the request', async () => {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(custA.token))
      .send(
        ticketBody(siteA2, {
          productLine: 'ROUTER',
          issueTypeCode: 'ROUTER_CONFIG_UPDATE',
          priorityAnswers: { systemDown: false, securityRisk: true, affectedDevices: 1 },
          preferredSlot: 'ANYTIME',
        }),
      );
    if (res.status !== 201) {
      throw new Error(`ROUTER issue create failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    ticket2 = res.body.data.id;
    expect(res.body.data.priority).toBe('HIGH'); // NORMAL raised by the security-risk answer

    await http().post('/api/v1/tickets').set(auth(custA.token)).send(ticketBody(siteA1, { preferredDate: addDays(today, -1) })).expect(422);
    await http().post('/api/v1/tickets').set(auth(custA.token)).send(ticketBody(siteA1, { preferredDate: addDays(today, 31) })).expect(422);
    await http().post('/api/v1/tickets').set(auth(custA.token)).send(ticketBody(siteA1, { acceptRateCard: false })).expect(422);
    await http().post('/api/v1/tickets').set(auth(custA.token)).send(ticketBody(siteA1, { issueTypeCode: 'FW_APPLIANCE_DOWN' })).expect(422);
    await http().post('/api/v1/tickets').set(auth(custA.token)).send(ticketBody(siteA2, { deviceId: deviceA1 })).expect(400);
    await http().post('/api/v1/tickets').set(auth(custB.token)).send(ticketBody(siteA1)).expect(404);
    await http().post('/api/v1/tickets').set(auth(custA.token)).set('Idempotency-Key', 'bad key!').send(ticketBody(siteA1)).expect(400);
  });

  it('lets only the owner read a request', async () => {
    await http().get(`/api/v1/tickets/${ticket1}`).set(auth(custB.token)).expect(404);
    const mine = await http().get('/api/v1/tickets/my?status=OPEN').set(auth(custA.token)).expect(200);
    expect(mine.body.data.total).toBe(2);
    const theirs = await http().get('/api/v1/tickets/my').set(auth(custB.token)).expect(200);
    expect(theirs.body.data.total).toBe(0);
    await http().get('/api/v1/admin/tickets').set(auth(custA.token)).expect(403);
  });

  it('never shows partner identity to the customer (white-label contract)', async () => {
    // Simulate a Phase 4 allocation to make sure nothing leaks once a partner is set
    const partner = await prisma.partner.findFirst({ where: { approvalStatus: 'APPROVED' }, select: { id: true } });
    if (partner) await prisma.ticket.update({ where: { id: ticket1 }, data: { partnerId: partner.id } });
    try {
      const responses = await Promise.all([
        http().get(`/api/v1/tickets/${ticket1}`).set(auth(custA.token)).expect(200),
        http().get('/api/v1/tickets/my').set(auth(custA.token)).expect(200),
      ]);
      for (const res of responses) {
        const keys = collectKeys(res.body);
        for (const forbidden of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(keys.has(forbidden)).toBe(false);
        expect(JSON.stringify(res.body)).not.toMatch(/partner/i);
      }
    } finally {
      await prisma.ticket.update({ where: { id: ticket1 }, data: { partnerId: null } });
    }
  });

  it('accepts clean issue photos and rejects spoofed files', async () => {
    const pre = await http()
      .post(`/api/v1/tickets/${ticket1}/photos/presign`)
      .set(auth(custA.token))
      .send({ fileName: 'nvr screen.png', mimeType: 'image/png', sizeBytes: PNG_1PX.length })
      .expect(201);
    const up = await uploadToPresignedPost(pre.body.data.uploadUrl, pre.body.data.fields, PNG_1PX, 'image/png');
    expect(up.status).toBeLessThan(300);
    const confirmed = await http()
      .post(`/api/v1/tickets/${ticket1}/photos/${pre.body.data.photoId}/confirm`)
      .set(auth(custA.token))
      .expect(200);
    expect(confirmed.body.data.photos).toHaveLength(1);
    expect(confirmed.body.data.timeline.at(-1).label).toBe('Photo added to your request');

    const url = await http()
      .get(`/api/v1/tickets/${ticket1}/photos/${pre.body.data.photoId}/url`)
      .set(auth(custA.token))
      .expect(200);
    const img = await fetch(url.body.data.url);
    expect(Buffer.from(await img.arrayBuffer()).equals(PNG_1PX)).toBe(true);
    await http().get(`/api/v1/tickets/${ticket1}/photos/${pre.body.data.photoId}/url`).set(auth(custB.token)).expect(404);

    const bad = await http()
      .post(`/api/v1/tickets/${ticket1}/photos/presign`)
      .set(auth(custA.token))
      .send({ fileName: 'evil.png', mimeType: 'image/png', sizeBytes: HTML_AS_PNG.length })
      .expect(201);
    await uploadToPresignedPost(bad.body.data.uploadUrl, bad.body.data.fields, HTML_AS_PNG, 'image/png');
    await http()
      .post(`/api/v1/tickets/${ticket1}/photos/${bad.body.data.photoId}/confirm`)
      .set(auth(custA.token))
      .expect(400);

    await http()
      .post(`/api/v1/tickets/${ticket1}/photos/presign`)
      .set(auth(custA.token))
      .send({ fileName: 'doc.pdf', mimeType: 'application/pdf', sizeBytes: 100 })
      .expect(422);
  });

  it('shows the queue to admins, most urgent first, with full details', async () => {
    const list = await http().get('/api/v1/admin/tickets?status=ADMIN_TRIAGE&pageSize=100').set(auth(opsToken)).expect(200);
    const ids = list.body.data.items.map((t: { id: string }) => t.id);
    expect(ids).toEqual(expect.arrayContaining([ticket1, ticket2]));
    const search = await http()
      .get(`/api/v1/admin/tickets?q=${encodeURIComponent('Asha Kumar')}`)
      .set(auth(opsToken))
      .expect(200);
    expect(search.body.data.total).toBe(2);
    expect(search.body.data.items[0].id).toBe(ticket1); // CRITICAL before HIGH
    expect(search.body.data.items[0].photoCount).toBe(1);

    const detail = await http().get(`/api/v1/admin/tickets/${ticket1}`).set(auth(supportToken)).expect(200);
    expect(detail.body.data.customer.phone).toBe(`+91971${suffix}`);
    expect(detail.body.data.site.contacts).toHaveLength(1);
    expect(detail.body.data.timeline.map((e: { eventType: string }) => e.eventType)).toEqual([
      'CREATED',
      'STATUS_CHANGED',
      'PHOTO_ADDED',
    ]);
    await http().get('/api/v1/admin/tickets?status=NOPE').set(auth(opsToken)).expect(422);
  });

  it('cancels: customer while in review, admin with a reason; support cannot cancel', async () => {
    const c = await http()
      .post(`/api/v1/tickets/${ticket2}/cancel`)
      .set(auth(custA.token))
      .send({ reason: 'Fixed it myself' })
      .expect(200);
    expect(c.body.data.status).toBe('CANCELLED');
    expect(c.body.data.canCancel).toBe(false);
    await http().post(`/api/v1/tickets/${ticket2}/cancel`).set(auth(custA.token)).send({ reason: 'Again please' }).expect(409);
    await http().post(`/api/v1/tickets/${ticket1}/cancel`).set(auth(custB.token)).send({ reason: 'Not mine at all' }).expect(404);

    await http().post(`/api/v1/admin/tickets/${ticket1}/cancel`).set(auth(supportToken)).send({ reason: 'Duplicate request' }).expect(403);
    const a = await http()
      .post(`/api/v1/admin/tickets/${ticket1}/cancel`)
      .set(auth(opsToken))
      .send({ reason: 'Duplicate of an earlier request' })
      .expect(200);
    expect(a.body.data.status).toBe('CANCELLED');
    const seen = await http().get(`/api/v1/tickets/${ticket1}`).set(auth(custA.token)).expect(200);
    expect(seen.body.data.timeline.at(-1)).toMatchObject({
      status: 'CANCELLED',
      label: 'Cancelled',
      note: 'Cancelled by AnexSECURE support: Duplicate of an earlier request',
    });

    // Timeline rows cannot be edited
    await expect(
      prisma.$executeRaw`UPDATE ticket_events SET note = 'x' WHERE ticket_id = ${ticket1}::uuid`,
    ).rejects.toThrow(/append-only/);
  });

  it('archives a site only when it has no open requests', async () => {
    const open = await http()
      .post('/api/v1/tickets')
      .set(auth(custA.token))
      .send(ticketBody(siteA2))
      .expect(201);
    await http().delete(`/api/v1/customers/me/sites/${siteA2}`).set(auth(custA.token)).expect(409);
    await http().post(`/api/v1/tickets/${open.body.data.id}/cancel`).set(auth(custA.token)).send({ reason: 'Not needed now' }).expect(200);
    await http().delete(`/api/v1/customers/me/sites/${siteA2}`).set(auth(custA.token)).expect(200);
    const list = await http().get('/api/v1/customers/me/sites').set(auth(custA.token)).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: siteA1, isDefault: true });
  });

  it('lets admins read the rate card; only settings:write may change it', async () => {
    const rc = await http().get('/api/v1/admin/rate-card').set(auth(opsToken)).expect(200);
    expect(rc.body.data.length).toBeGreaterThan(0);
    await http().put('/api/v1/admin/rate-card').set(auth(opsToken)).send({ items: rc.body.data }).expect(403);

    // Round trip through the service with one price changed, then restore it
    const service = app.get(RateCardService);
    const items = rc.body.data as Array<Record<string, unknown> & { pricePaise: number }>;
    const meta = { requestId: 'p3-test', ipAddress: '127.0.0.1', userAgent: 'jest' };
    const changed = await service.replace(
      { items: items.map((i, idx) => ({ ...i, pricePaise: idx === 0 ? i.pricePaise + 100 : i.pricePaise })) } as never,
      custA.userId,
      meta,
    );
    expect(changed[0].pricePaise).toBe(items[0].pricePaise + 100);
    const restored = await service.replace({ items } as never, custA.userId, meta);
    expect(restored.map((r) => [r.code, r.pricePaise, r.isActive])).toEqual(
      items.map((r) => [r.code, r.pricePaise, r.isActive]),
    );
  });
});
