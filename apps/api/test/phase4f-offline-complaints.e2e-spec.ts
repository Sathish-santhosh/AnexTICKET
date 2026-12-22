import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { EngineerJobDetail } from '@anexticket/shared';
import { newId } from '../src/common/utils/uuid';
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

/** Agartala: far from the seed partners and the other phase 4 specs. */
const SITE = { lat: 23.8315, lon: 91.2868, pincode: '799001' };
const NEAR = { latitude: SITE.lat + 0.0009, longitude: SITE.lon, accuracyM: 20 };
const HOUR = 3600 * 1000;
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
const COMPLAINT_TEXT = 'The engineer left loose cables near the rack and two cameras still flicker at night.';

const tomorrow = () => {
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('AnexTicket Phase 4f offline sync + complaints E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: SlaSweeper;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  let partnerId = '';
  let desk = { token: '', userId: '' };
  let eng = { id: '', userId: '', token: '' };
  let cust = { token: '', userId: '' };
  let opsToken = '';
  let siteId = '';
  const T: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const jobs = (ticketId: string, path = '') => `/api/v1/engineer/me/jobs/${ticketId}${path}`;
  const mine = (ticketId: string, path = '') => `/api/v1/tickets/${ticketId}${path}`;
  const env = (expectedFrom: string) => ({ expectedFrom, clientAt: new Date().toISOString() });
  let keySeq = 0;
  const key = () => `e2e4f-${suffix}-${keySeq++}`;

  async function raise(k: string, assign = true) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId,
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 4f offline and complaints test request ${k}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 3 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[k] = res.body.data.id;
    if (!assign) return;
    await http().post(`/api/v1/admin/tickets/${T[k]}/allocate`).set(auth(opsToken)).send({ partnerId }).expect(200);
    await http()
      .post(`/api/v1/partner/me/tickets/${T[k]}/assign-engineer`)
      .set(auth(desk.token))
      .send({ engineerId: eng.id })
      .expect(200);
  }

  /** presign (optionally with the capture envelope) -> upload -> confirm. */
  async function addPhoto(ticketId: string, stage: 'BEFORE' | 'AFTER', capturedIn?: string, expectPresign = 201) {
    const pre = await http()
      .post(jobs(ticketId, '/photos/presign'))
      .set(auth(eng.token))
      .send({
        stage,
        fileName: `${stage.toLowerCase()}.png`,
        mimeType: 'image/png',
        sizeBytes: PNG_1PX.length,
        ...(capturedIn ? env(capturedIn) : {}),
      })
      .expect(expectPresign);
    if (expectPresign !== 201) return pre;
    const form = new FormData();
    for (const [k, v] of Object.entries(pre.body.data.fields as Record<string, string>)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(PNG_1PX)], { type: 'image/png' }), 'photo');
    const up = await fetch(pre.body.data.uploadUrl, { method: 'POST', body: form });
    expect(up.status).toBeLessThan(300);
    return http().post(jobs(ticketId, `/photos/${pre.body.data.photoId}/confirm`)).set(auth(eng.token)).expect(200);
  }

  const eventCount = (ticketId: string, eventType: string) =>
    prisma.ticketEvent.count({ where: { ticketId, eventType } });

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    sweeper = app.get(SlaSweeper);
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91974${suffix}`, 'Rina Debbarma');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: 'Agartala Store',
        addressLine: 'HGB Road',
        city: 'Agartala',
        state: 'Tripura',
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
        legalName: `E2E4F Tripura Services Pvt Ltd ${suffix}`,
        tradeName: `E2E4F Tripura ${suffix}`,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: 'APPROVED',
        status: 'ACTIVE',
        tier: 'A',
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
    const deskEmail = `desk4f.${suffix}@e2e.anexticket.local`;
    const deskUser = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email: deskEmail,
        phone: `+9188${suffix}1`,
        fullName: 'Desk 4F',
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
    desk = { token: login.body.data.accessToken as string, userId: deskUser.id };

    const phone = `+9188${suffix}2`;
    const engUser = await prisma.user.create({
      data: { id: newId(), userType: 'ENGINEER', phone, fullName: 'Biplab Reang', status: 'ACTIVE' },
    });
    extraUserIds.push(engUser.id);
    const engRole = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: engUser.id, roleId: engRole.id } });
    const e = await prisma.engineer.create({
      data: {
        id: newId(),
        partnerId,
        userId: engUser.id,
        anexEngineerId: `AXE-4F${suffix.slice(-4)}`,
        fullName: 'Biplab Reang',
        phone,
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.engineerSkill.create({ data: { id: newId(), partnerId, engineerId: e.id, serviceCategoryCode: 'CCTV' } });
    const sent = await http().post('/api/v1/auth/otp/send').send({ phone, audience: 'ENGINEER' }).expect(200);
    const otp = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone, code: sent.body.data.devPreviewOtp, audience: 'ENGINEER' })
      .expect(200);
    eng = { id: e.id, userId: engUser.id, token: otp.body.data.accessToken as string };
  });

  afterAll(async () => {
    await purgeCustomers(prisma, customerUserIds);
    await prisma.idempotencyKey.deleteMany({ where: { userId: { in: extraUserIds } } });
    await prisma.notificationDelivery.deleteMany({ where: { userId: { in: extraUserIds } } });
    await prisma.partner.deleteMany({ where: { id: partnerId } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  // ---------------------------------------------------------------------------
  // Offline sync (ADR 012)
  // ---------------------------------------------------------------------------

  it('replays a repeated action from its Idempotency-Key instead of acting twice', async () => {
    await raise('a');
    const k = key();
    const body = env('ENGINEER_ASSIGNED');
    const first = await http().post(jobs(T.a, '/start-travel')).set(auth(eng.token)).set('Idempotency-Key', k).send(body).expect(200);
    expect(first.body.data.status).toBe('ON_THE_WAY');
    // The phone lost the response and sends the same action again
    const again = await http().post(jobs(T.a, '/start-travel')).set(auth(eng.token)).set('Idempotency-Key', k).send(body).expect(200);
    expect(again.body.data.status).toBe('ON_THE_WAY');
    expect(await eventCount(T.a, 'STATUS_CHANGED')).toBeGreaterThan(0);
    expect(
      await prisma.ticketEvent.count({ where: { ticketId: T.a, toStatus: 'ON_THE_WAY' } }),
    ).toBe(1);

    const reused = await http()
      .post(jobs(T.a, '/start-travel'))
      .set(auth(eng.token))
      .set('Idempotency-Key', k)
      .send(env('ON_THE_WAY'))
      .expect(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const bad = await http().post(jobs(T.a, '/start-travel')).set(auth(eng.token)).set('Idempotency-Key', 'short').send(body).expect(400);
    expect(bad.body.error.code).toBe('INVALID_IDEMPOTENCY_KEY');

    // Two copies of the same queued check-in racing each other: one move, same answer
    const k2 = key();
    const reachBody = { ...NEAR, ...env('ON_THE_WAY') };
    const [r1, r2] = await Promise.all([
      http().post(jobs(T.a, '/reached')).set(auth(eng.token)).set('Idempotency-Key', k2).send(reachBody),
      http().post(jobs(T.a, '/reached')).set(auth(eng.token)).set('Idempotency-Key', k2).send(reachBody),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(r1.body.data.status).toBe('REACHED');
    expect(r2.body.data.status).toBe('REACHED');
    expect(await prisma.ticketEvent.count({ where: { ticketId: T.a, toStatus: 'REACHED' } })).toBe(1);
  });

  it('applies a queue made offline in order by expectedFrom, never by the stale version', async () => {
    await raise('b');
    const job0 = await http().get(jobs(T.b)).set(auth(eng.token)).expect(200);
    const staleVersion = (job0.body.data as EngineerJobDetail).version;
    const send = (path: string, body: Record<string, unknown>) =>
      http().post(jobs(T.b, path)).set(auth(eng.token)).set('Idempotency-Key', key()).send(body);

    // Every queued action still carries the version the phone saw at the start: it is ignored
    await send('/start-travel', { ...env('ENGINEER_ASSIGNED'), expectedVersion: staleVersion }).expect(200);
    await send('/reached', { ...NEAR, ...env('ON_THE_WAY'), expectedVersion: staleVersion }).expect(200);
    await addPhoto(T.b, 'BEFORE', 'REACHED');
    await send('/start-work', { ...env('REACHED'), expectedVersion: staleVersion }).expect(200);
    await send('/notes', { note: 'Desk only: switch port 4 was loose.', ...env('IN_PROGRESS') }).expect(200);
    await addPhoto(T.b, 'AFTER', 'IN_PROGRESS');
    const done = await send('/submit-completion', {
      workNotes: 'Replaced the rack fan and re-seated the port 4 uplink.',
      ...env('IN_PROGRESS'),
      expectedVersion: staleVersion,
    }).expect(200);
    T.bOtp = done.body.data.devPreviewOtp;
    const job = done.body.data.job as EngineerJobDetail;
    expect(job.status).toBe('PENDING_CONFIRMATION');
    expect(job.workPhotos.map((p) => p.capturedStatus).sort()).toEqual(['IN_PROGRESS', 'REACHED']);
    expect(job.timeline.some((e) => e.label === 'Work note' && e.note?.includes('port 4 was loose'))).toBe(true);

    // Work notes are for the engineer and desk, not the customer
    const c = await http().get(mine(T.b)).set(auth(cust.token)).expect(200);
    expect(JSON.stringify(c.body.data)).not.toContain('port 4 was loose');
  });

  it('rejects a status change that is no longer valid with 409, keeps its note and gives the same answer on retry', async () => {
    await raise('c');
    await http().post(jobs(T.c, '/start-travel')).set(auth(eng.token)).send({}).expect(200);
    const k = key();
    const body = { reason: 'PARTS_REQUIRED', note: 'Need a 12V adapter for camera 2', ...env('IN_PROGRESS') };
    const res = await http().post(jobs(T.c, '/hold')).set(auth(eng.token)).set('Idempotency-Key', k).send(body).expect(409);
    expect(res.body.error.code).toBe('STALE_ACTION');
    expect(res.body.error.message).toMatch(/on the way/);
    const retry = await http().post(jobs(T.c, '/hold')).set(auth(eng.token)).set('Idempotency-Key', k).send(body).expect(409);
    expect(retry.body.error.code).toBe('STALE_ACTION');

    const notes = await prisma.ticketEvent.findMany({ where: { ticketId: T.c, eventType: 'WORK_NOTE_ADDED' } });
    expect(notes).toHaveLength(1);
    expect(notes[0].note).toContain('Need a 12V adapter');
    expect(notes[0].visibleToCustomer).toBe(false);
    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: T.c } });
    expect(row.status).toBe('ON_THE_WAY');
    const audit = await prisma.auditLog.count({ where: { entityId: T.c, action: 'TICKET_FIELD_ACTION_REJECTED' } });
    expect(audit).toBe(1);
  });

  it('keeps photos taken offline even when the queued status change was rejected', async () => {
    await raise('d');
    await http().post(jobs(T.d, '/start-travel')).set(auth(eng.token)).send({}).expect(200);
    await http().post(jobs(T.d, '/reached')).set(auth(eng.token)).send(NEAR).expect(200);

    // Queue: start work (refused: no before photo reached the server), after photo, finish
    const sw = await http()
      .post(jobs(T.d, '/start-work'))
      .set(auth(eng.token))
      .set('Idempotency-Key', key())
      .send(env('REACHED'))
      .expect(422);
    expect(sw.body.error.code).toBe('BEFORE_PHOTO_REQUIRED');
    // An online AFTER photo is still refused on site before work starts…
    await addPhoto(T.d, 'AFTER', undefined, 409);
    // …but one taken offline while the phone showed IN_PROGRESS is kept
    const kept = await addPhoto(T.d, 'AFTER', 'IN_PROGRESS');
    const job = kept.body.data as EngineerJobDetail;
    expect(job.status).toBe('REACHED');
    expect(job.workPhotos).toHaveLength(1);
    expect(job.workPhotos[0]).toMatchObject({ stage: 'AFTER', capturedStatus: 'IN_PROGRESS' });
    expect(job.workPhotos[0].capturedAt).toBeTruthy();

    const fin = await http()
      .post(jobs(T.d, '/submit-completion'))
      .set(auth(eng.token))
      .set('Idempotency-Key', key())
      .send({ workNotes: 'Cleaned the lens housing and replaced two BNC connectors.', ...env('IN_PROGRESS') })
      .expect(409);
    expect(fin.body.error.code).toBe('STALE_ACTION');
    expect(fin.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'note' })]));
    const notes = await prisma.ticketEvent.findMany({ where: { ticketId: T.d, eventType: 'WORK_NOTE_ADDED' } });
    expect(notes.map((n) => n.note).join(' ')).toContain('replaced two BNC connectors');

    // A photo is refused only on a cancelled job
    await prisma.ticket.update({ where: { id: T.d }, data: { status: 'CANCELLED' } });
    await addPhoto(T.d, 'BEFORE', 'REACHED', 409);
  });

  // ---------------------------------------------------------------------------
  // Complaints
  // ---------------------------------------------------------------------------

  it('allows a complaint only once an engineer is assigned, one open at a time', async () => {
    await raise('e', false);
    const early = await http().post(mine(T.e, '/complaints')).set(auth(cust.token)).send({ category: 'QUALITY', description: COMPLAINT_TEXT }).expect(409);
    expect(early.body.error.code).toBe('COMPLAINT_NOT_ALLOWED');
    const before = await http().get(mine(T.e)).set(auth(cust.token)).expect(200);
    expect(before.body.data).toMatchObject({ canComplain: false, complaints: [] });

    await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'QUALITY', description: 'too short' }).expect(422);
    await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'NOISE', description: COMPLAINT_TEXT }).expect(422);
    // Engineers and partners cannot raise one
    await http().post(mine(T.b, '/complaints')).set(auth(eng.token)).send({ category: 'QUALITY', description: COMPLAINT_TEXT }).expect(403);

    const ok = await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'DAMAGE', description: COMPLAINT_TEXT }).expect(200);
    expect(ok.body.data.canComplain).toBe(false);
    expect(ok.body.data.complaints).toHaveLength(1);
    expect(ok.body.data.complaints[0]).toMatchObject({ category: 'DAMAGE', status: 'OPEN', statusLabel: 'Received' });
    // White-label: no staff or partner fields for the customer
    expect(Object.keys(ok.body.data.complaints[0])).not.toContain('ownerName');
    expect(Object.keys(ok.body.data.complaints[0])).not.toContain('partnerName');

    const dup = await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'OTHER', description: COMPLAINT_TEXT }).expect(409);
    expect(dup.body.error.code).toBe('COMPLAINT_ALREADY_OPEN');
  });

  it('flags the request as disputed for admin and partner; only AnexSECURE sees the text', async () => {
    const admin = await http().get(`/api/v1/admin/tickets/${T.b}`).set(auth(opsToken)).expect(200);
    expect(admin.body.data.disputed).toBe(true);
    expect(admin.body.data.complaints[0]).toMatchObject({
      description: COMPLAINT_TEXT,
      status: 'OPEN',
      canAcknowledge: true,
      canResolve: true,
      raisedByName: 'Rina Debbarma',
    });
    const queue = await http().get('/api/v1/admin/complaints').set(auth(opsToken)).expect(200);
    expect(queue.body.data.items.map((c: { ticketId: string }) => c.ticketId)).toContain(T.b);
    const list = await http().get(`/api/v1/admin/tickets?q=${encodeURIComponent(admin.body.data.ticketNo)}`).set(auth(opsToken)).expect(200);
    expect(list.body.data.items[0].disputed).toBe(true);

    const partner = await http().get(`/api/v1/partner/me/tickets/${T.b}`).set(auth(desk.token)).expect(200);
    expect(partner.body.data.disputed).toBe(true);
    expect(JSON.stringify(partner.body.data)).not.toContain('loose cables');
    expect(JSON.stringify(partner.body.data)).not.toContain('Damage to property');

    const job = await http().get(jobs(T.b)).set(auth(eng.token)).expect(200);
    expect(JSON.stringify(job.body.data.timeline)).not.toMatch(/complaint/i);
    expect(JSON.stringify(job.body.data)).not.toContain('loose cables');

    // Customers and engineers cannot use the support queue
    await http().get('/api/v1/admin/complaints').set(auth(cust.token)).expect(403);
    await http().post(`/api/v1/admin/complaints/${admin.body.data.complaints[0].id}/resolve`).set(auth(eng.token)).send({ resolution: 'Trying to close it myself' }).expect(403);
  });

  it('acknowledges, holds the auto-close while disputed, stamps the resolve SLA, then resolves and lets it close', async () => {
    const admin = await http().get(`/api/v1/admin/tickets/${T.b}`).set(auth(opsToken)).expect(200);
    const id = admin.body.data.complaints[0].id as string;

    const ack = await http()
      .post(`/api/v1/admin/complaints/${id}/acknowledge`)
      .set(auth(opsToken))
      .send({ note: 'Sorry about this. We are arranging a free revisit.' })
      .expect(200);
    expect(ack.body.data).toMatchObject({ status: 'ACKNOWLEDGED', canAcknowledge: false, canResolve: true });
    expect(ack.body.data.ownerName).toBeTruthy();
    await http().post(`/api/v1/admin/complaints/${id}/acknowledge`).set(auth(opsToken)).send({}).expect(409);
    const c1 = await http().get(mine(T.b)).set(auth(cust.token)).expect(200);
    expect(c1.body.data.complaints[0]).toMatchObject({ status: 'ACKNOWLEDGED', ackNote: 'Sorry about this. We are arranging a free revisit.' });

    // Complete the visit, then let 73 hours pass: the dispute holds the auto-close
    await http().post(mine(T.b, '/confirm-completion')).set(auth(cust.token)).send({ otp: T.bOtp }).expect(200);
    await prisma.ticket.update({ where: { id: T.b }, data: { completedAt: new Date(Date.now() - 73 * HOUR) } });
    await sweeper.sweepOnce();
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: T.b } })).status).toBe('COMPLETED');
    const c2 = await http().get(mine(T.b)).set(auth(cust.token)).expect(200);
    expect(c2.body.data.autoCloseAt).toBeNull();

    // Resolve due time passes: stamped once, internal escalation event
    await prisma.complaint.update({ where: { id }, data: { resolveDueAt: new Date(Date.now() - HOUR) } });
    const swept = await sweeper.sweepOnce();
    expect(swept.complaintsOverdue).toBeGreaterThanOrEqual(1);
    await sweeper.sweepOnce();
    expect(await eventCount(T.b, 'COMPLAINT_RESOLVE_OVERDUE')).toBe(1);
    expect((await prisma.complaint.findUniqueOrThrow({ where: { id } })).resolveBreachedAt).toBeTruthy();
    const overdue = await http().get('/api/v1/admin/complaints?overdue=true').set(auth(opsToken)).expect(200);
    expect(overdue.body.data.items.map((c: { id: string }) => c.id)).toContain(id);

    await http().post(`/api/v1/admin/complaints/${id}/resolve`).set(auth(opsToken)).send({ resolution: 'short' }).expect(422);
    const res = await http()
      .post(`/api/v1/admin/complaints/${id}/resolve`)
      .set(auth(opsToken))
      .send({ resolution: 'Revisit done free of charge; cables dressed and both cameras replaced.' })
      .expect(200);
    expect(res.body.data).toMatchObject({ status: 'RESOLVED', canResolve: false });
    await http().post(`/api/v1/admin/complaints/${id}/resolve`).set(auth(opsToken)).send({ resolution: 'Resolving it a second time' }).expect(409);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: T.b } })).isDisputed).toBe(false);
    const c3 = await http().get(mine(T.b)).set(auth(cust.token)).expect(200);
    expect(c3.body.data.complaints[0]).toMatchObject({
      status: 'RESOLVED',
      resolution: 'Revisit done free of charge; cables dressed and both cameras replaced.',
    });

    // Dispute over: the overdue auto-close now runs
    const closed = await sweeper.sweepOnce();
    expect(closed.autoClosed).toBeGreaterThanOrEqual(1);
    expect(await prisma.ticket.findUniqueOrThrow({ where: { id: T.b } })).toMatchObject({ status: 'CLOSED', closeReason: 'AUTO_72H' });
  });

  it('accepts a new complaint up to 7 days after close, not later, and stamps a missed acknowledgement', async () => {
    const c = await http().get(mine(T.b)).set(auth(cust.token)).expect(200);
    expect(c.body.data.canComplain).toBe(true);
    await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'BILLING', description: 'I was asked to pay cash for the revisit that was promised free.' }).expect(200);
    const open = await prisma.complaint.findFirstOrThrow({ where: { ticketId: T.b, status: 'OPEN' } });
    await prisma.complaint.update({ where: { id: open.id }, data: { ackDueAt: new Date(Date.now() - HOUR) } });
    await sweeper.sweepOnce();
    expect((await prisma.complaint.findUniqueOrThrow({ where: { id: open.id } })).ackBreachedAt).toBeTruthy();
    expect(await eventCount(T.b, 'COMPLAINT_ACK_OVERDUE')).toBe(1);
    // Resolving it directly also acknowledges it
    const res = await http()
      .post(`/api/v1/admin/complaints/${open.id}/resolve`)
      .set(auth(opsToken))
      .send({ resolution: 'Refunded the cash amount; partner reminded of the free revisit rule.' })
      .expect(200);
    expect(res.body.data.acknowledgedAt).toBeTruthy();

    await prisma.ticket.update({ where: { id: T.b }, data: { closedAt: new Date(Date.now() - 8 * 24 * HOUR) } });
    const late = await http().post(mine(T.b, '/complaints')).set(auth(cust.token)).send({ category: 'OTHER', description: 'Raising this much later than the allowed window.' }).expect(409);
    expect(late.body.error.code).toBe('COMPLAINT_NOT_ALLOWED');
  });
});
