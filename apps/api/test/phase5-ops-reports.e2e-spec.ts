import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  ControlCentreDto,
  CoverageGapDto,
  DEFAULT_SCORECARD_RULES,
  OpsDashboardDto,
  OpsMapDto,
  OpsSettingsDto,
  ReportJobDto,
  ScorecardListDto,
  TicketMapDto,
} from '@anexticket/shared';
import { newId } from '../src/common/utils/uuid';
import { ReportsService } from '../src/modules/ops/reports.service';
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

/** Port Blair (covered by the test partner) and Itanagar (no partner: a coverage gap). */
const COVERED = { lat: 11.6234, lon: 92.7265, pincode: '744101', city: 'Port Blair', state: 'Andaman and Nicobar Islands' };
const GAP = { lat: 27.0844, lon: 93.6053, pincode: '791111', city: 'Itanagar', state: 'Arunachal Pradesh' };
const HOUR = 3600 * 1000;
const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';

const tomorrow = () => {
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

describe('AnexTicket Phase 5 admin operations and reports E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  const suffix = Date.now().toString().slice(-7);
  const customerUserIds: string[] = [];
  const extraUserIds: string[] = [];
  let partnerId = '';
  let desk = { token: '', userId: '' };
  let engineerId = '';
  let cust = { token: '', userId: '' };
  let opsToken = '';
  let superToken = '';
  const sites: Record<string, string> = {};
  const T: Record<string, string> = {};
  let originalScorecardRules: unknown = null;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function raise(key: string, site: 'covered' | 'gap', assign = false) {
    const res = await http()
      .post('/api/v1/tickets')
      .set(auth(cust.token))
      .send({
        siteId: sites[site],
        productLine: 'CCTV',
        issueTypeCode: 'CCTV_ALL_CAMERAS_DOWN',
        description: `Phase 5 operations test request ${key}.`,
        priorityAnswers: { systemDown: true, securityRisk: false, affectedDevices: 2 },
        preferredDate: tomorrow(),
        preferredSlot: 'MORNING',
        acceptRateCard: true,
      })
      .expect(201);
    T[key] = res.body.data.id;
    if (!assign) return;
    await http().post(`/api/v1/admin/tickets/${T[key]}/allocate`).set(auth(opsToken)).send({ partnerId }).expect(200);
    await http()
      .post(`/api/v1/partner/me/tickets/${T[key]}/assign-engineer`)
      .set(auth(desk.token))
      .send({ engineerId })
      .expect(200);
  }

  async function addSite(key: 'covered' | 'gap', s: typeof COVERED) {
    const res = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({
        label: `${s.city} branch`,
        addressLine: 'Main Road',
        city: s.city,
        state: s.state,
        pincode: s.pincode,
        latitude: s.lat,
        longitude: s.lon,
        contacts: [{ name: 'Branch Manager', phone: '9876505432' }],
      })
      .expect(201);
    sites[key] = res.body.data.id;
  }

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '0';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    reports = app.get(ReportsService);
    const redis = app.get(RedisService);
    const ipKeys = await redis.client.keys('otp:send:ip:*127.0.0.1*');
    if (ipKeys.length > 0) await redis.client.del(...ipKeys);

    cust = await registerCustomer(app, `+91975${suffix}`, 'Tenzin Ops');
    customerUserIds.push(cust.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    // A pre-enrolled Super Admin (the seeded one enrols 2FA on first login)
    const ops = await prisma.user.findUniqueOrThrow({ where: { email: 'ops@anexticket.local' } });
    const superEmail = `super5.${suffix}@e2e.anexticket.local`;
    const superUser = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'ADMIN',
        email: superEmail,
        fullName: 'E2E Super Admin',
        passwordHash: ops.passwordHash,
        mfaEnabled: true,
        totpSecretEnc: ops.totpSecretEnc,
        status: 'ACTIVE',
      },
    });
    extraUserIds.push(superUser.id);
    const superRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
    await prisma.userRole.create({ data: { userId: superUser.id, roleId: superRole.id } });
    superToken = await loginSeededAdmin(app, superEmail);
    await addSite('covered', COVERED);
    await addSite('gap', GAP);

    partnerId = newId();
    await prisma.partner.create({
      data: {
        id: partnerId,
        legalName: `E2E5 Island Security Pvt Ltd ${suffix}`,
        tradeName: `E2E5 Island ${suffix}`,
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
      data: { id: newId(), partnerId, pincode: COVERED.pincode, radiusKm: 10, latitude: COVERED.lat, longitude: COVERED.lon },
    });
    await prisma.partnerService.create({ data: { id: newId(), partnerId, serviceCategoryCode: 'CCTV' } });

    const seeded = await prisma.user.findUniqueOrThrow({ where: { email: 'partner@anexticket.local' } });
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { code: 'PARTNER_OWNER' } });
    const deskEmail = `desk5.${suffix}@e2e.anexticket.local`;
    const deskUser = await prisma.user.create({
      data: {
        id: newId(),
        userType: 'PARTNER_USER',
        email: deskEmail,
        phone: `+9189${suffix}1`,
        fullName: 'Desk 5',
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

    const engUser = await prisma.user.create({
      data: { id: newId(), userType: 'ENGINEER', phone: `+9189${suffix}2`, fullName: 'Rahul Andaman', status: 'ACTIVE' },
    });
    extraUserIds.push(engUser.id);
    const engRole = await prisma.role.findUniqueOrThrow({ where: { code: 'ENGINEER' } });
    await prisma.userRole.create({ data: { userId: engUser.id, roleId: engRole.id } });
    engineerId = newId();
    await prisma.engineer.create({
      data: {
        id: engineerId,
        partnerId,
        userId: engUser.id,
        anexEngineerId: `AXE-5${suffix.slice(-5)}`,
        fullName: 'Rahul Andaman',
        phone: `+9189${suffix}2`,
        verificationStatus: 'VERIFIED',
      },
    });
    await prisma.engineerSkill.create({ data: { id: newId(), partnerId, engineerId, serviceCategoryCode: 'CCTV' } });

    originalScorecardRules = (await prisma.appSetting.findUnique({ where: { key: 'scorecard_rules' } }))?.value ?? null;
  });

  afterAll(async () => {
    if (originalScorecardRules) {
      await prisma.appSetting.update({ where: { key: 'scorecard_rules' }, data: { value: originalScorecardRules as object } });
    }
    await prisma.reportJob.deleteMany({ where: { requestedByUserId: { in: [...extraUserIds, cust.userId] } } });
    await purgeCustomers(prisma, customerUserIds);
    if (partnerId) await prisma.partner.deleteMany({ where: { id: partnerId } });
    await prisma.user.updateMany({
      where: { id: { in: extraUserIds } },
      data: { status: 'INACTIVE', deletedAt: new Date(), phone: null, email: null },
    });
    await app.close();
  });

  it('lists what needs action now, most urgent first, with live counters', async () => {
    await raise('wait', 'gap');
    // Waiting 5 h with the assign clock already missed
    await prisma.ticket.update({
      where: { id: T.wait },
      data: { createdAt: new Date(Date.now() - 5 * HOUR), slaAssignDueAt: new Date(Date.now() - HOUR) },
    });
    await raise('otp', 'covered', true);
    // Waiting for the customer's OTP for a day and a half
    await prisma.ticket.update({
      where: { id: T.otp },
      data: {
        status: 'PENDING_CONFIRMATION',
        completionOtpSentAt: new Date(Date.now() - 36 * HOUR),
        slaCompleteDueAt: null,
        slaReachDueAt: null,
      },
    });

    await http().get('/api/v1/admin/control-centre').set(auth(cust.token)).expect(403);
    const res = await http().get('/api/v1/admin/control-centre').set(auth(opsToken)).expect(200);
    const cc = res.body.data as ControlCentreDto;
    expect(cc.counters.waitingAllocation).toBeGreaterThanOrEqual(1);
    expect(cc.counters.awaitingOtp).toBeGreaterThanOrEqual(1);
    expect(cc.counters.slaBreached).toBeGreaterThanOrEqual(1);
    expect(cc.counters.createdToday).toBeGreaterThanOrEqual(2);

    const wait = cc.needsAction.find((i) => i.ticketId === T.wait);
    expect(wait).toMatchObject({ reason: 'SLA_BREACHED', reasonLabel: 'Target missed', city: GAP.city });
    expect(wait?.reasons).toEqual(['SLA_BREACHED', 'WAITING_ALLOCATION']);
    const otp = cc.needsAction.find((i) => i.ticketId === T.otp);
    expect(otp).toMatchObject({ reason: 'OTP_PENDING_LONG', partnerName: `E2E5 Island ${suffix}` });
    // SLA misses come before OTP follow-ups
    expect(cc.needsAction.findIndex((i) => i.ticketId === T.wait)).toBeLessThan(cc.needsAction.findIndex((i) => i.ticketId === T.otp));
  });

  it('summarises the period, the India map and the coverage gaps', async () => {
    await http().get('/api/v1/admin/dashboard/summary?days=5').set(auth(opsToken)).expect(422);
    const sum = (await http().get('/api/v1/admin/dashboard/summary?days=7').set(auth(opsToken)).expect(200)).body.data as OpsDashboardDto;
    expect(sum.days).toBe(7);
    expect(sum.daily).toHaveLength(7);
    expect(sum.daily[6].date).toBe(todayInIndia());
    expect(sum.totals.created).toBeGreaterThanOrEqual(2);
    expect(sum.byPriority.map((p) => p.priority)).toEqual(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']);
    expect(sum.byState.find((s) => s.state === GAP.state)).toMatchObject({ open: expect.any(Number), breached: 1 });

    const map = (await http().get('/api/v1/admin/dashboard/map').set(auth(opsToken)).expect(200)).body.data as OpsMapDto;
    expect(map.points.find((p) => p.pincode === GAP.pincode)).toMatchObject({ open: 1, breached: 1, city: GAP.city });
    expect(map.partners.some((p) => p.name === `E2E5 Island ${suffix}` && p.radiusKm === 10)).toBe(true);

    // Linked dashboard maps: open tickets at their site with the 5 nearest approved partners
    const pins = (await http().get('/api/v1/admin/dashboard/ticket-pins').set(auth(opsToken)).expect(200)).body.data as TicketMapDto;
    expect(pins.totalOpen).toBeGreaterThanOrEqual(pins.tickets.length);
    const gapPin = pins.tickets.find((t) => t.id === T.wait);
    expect(gapPin).toMatchObject({ city: GAP.city, pincode: GAP.pincode, slaBreached: true, categoryCode: 'CCTV' });
    expect(gapPin!.nearbyPartners.length).toBeLessThanOrEqual(5);
    const kms = gapPin!.nearbyPartners.map((p) => p.distanceKm);
    expect(kms).toEqual([...kms].sort((a, b) => a - b));
    expect(gapPin!.nearbyPartners.every((p) => !p.withinRadius)).toBe(true);
    const coveredPin = pins.tickets.find((t) => Object.values(T).includes(t.id) && t.pincode === COVERED.pincode);
    // Earlier runs leave partners at the same spot (0 km ties), so look the test partner up instead of taking [0]
    const ours = coveredPin!.nearbyPartners.find((p) => p.partnerId === partnerId);
    if (ours) {
      expect(ours).toMatchObject({ withinRadius: true, name: `E2E5 Island ${suffix}` });
      expect(ours.distanceKm).toBeLessThan(1);
    } else {
      // pushed out only by 5 other partners at the same spot
      expect(coveredPin!.nearbyPartners.filter((p) => p.distanceKm < 1)).toHaveLength(5);
    }

    const gaps = (await http().get('/api/v1/admin/dashboard/coverage-gaps?days=30').set(auth(opsToken)).expect(200)).body.data as CoverageGapDto[];
    const gap = gaps.find((g) => g.pincode === GAP.pincode);
    expect(gap).toMatchObject({ requests: 1, waiting: 1, state: GAP.state });
    // Port Blair is covered by the test partner
    expect(gaps.some((g) => g.pincode === COVERED.pincode)).toBe(false);
  });

  it('scores partners nightly and shows each partner its own card', async () => {
    // Weights must add up to 100; only Super Admin may change rules
    const bad = await http()
      .put('/api/v1/admin/ops-settings/rules/scorecard_rules')
      .set(auth(superToken))
      .send({ value: { ...DEFAULT_SCORECARD_RULES, weights: { ...DEFAULT_SCORECARD_RULES.weights, onTime: 50 } } })
      .expect(422);
    expect(bad.body.error.message).toMatch(/add up to 100/);
    await http()
      .put('/api/v1/admin/ops-settings/rules/scorecard_rules')
      .set(auth(opsToken))
      .send({ value: { ...DEFAULT_SCORECARD_RULES, minCompleted: 2 } })
      .expect(403);
    await http()
      .put('/api/v1/admin/ops-settings/rules/scorecard_rules')
      .set(auth(superToken))
      .send({ value: { ...DEFAULT_SCORECARD_RULES, minCompleted: 2 } })
      .expect(200);

    // Two completed visits: one on time and rated 5, one late, held once and rated 3, with a complaint
    await raise('s1', 'covered', true);
    await raise('s2', 'covered', true);
    const now = Date.now();
    await prisma.ticket.update({
      where: { id: T.s1 },
      data: {
        status: 'CLOSED',
        reachedAt: new Date(now - 6 * HOUR),
        slaReachDueAt: new Date(now - 5 * HOUR),
        completedAt: new Date(now - 4 * HOUR),
        closedAt: new Date(now - 3 * HOUR),
        ratingStars: 5,
        ratedAt: new Date(now - 3 * HOUR),
      },
    });
    await prisma.ticket.update({
      where: { id: T.s2 },
      data: {
        status: 'CLOSED',
        reachedAt: new Date(now - 4 * HOUR),
        slaReachDueAt: new Date(now - 6 * HOUR),
        slaReachBreachedAt: new Date(now - 6 * HOUR),
        completedAt: new Date(now - 2 * HOUR),
        closedAt: new Date(now - HOUR),
        ratingStars: 3,
        ratedAt: new Date(now - HOUR),
      },
    });
    await prisma.ticketEvent.create({
      data: { id: newId(), ticketId: T.s2, fromStatus: 'IN_PROGRESS', toStatus: 'ON_HOLD', eventType: 'STATUS_CHANGED', actorType: 'ENGINEER' },
    });
    await prisma.complaint.create({
      data: {
        id: newId(),
        ticketId: T.s2,
        raisedByUserId: cust.userId,
        category: 'QUALITY',
        description: 'Second visit needed because a camera was left unaligned.',
        ackDueAt: new Date(now + 48 * HOUR),
        resolveDueAt: new Date(now + 7 * 24 * HOUR),
      },
    });

    await http().get('/api/v1/partner/me/scorecard').set(auth(desk.token)).expect(404);
    const rc = await http().post('/api/v1/admin/partner-scorecards/recompute').set(auth(opsToken)).expect(200);
    expect(rc.body.data.partners).toBeGreaterThanOrEqual(1);

    const list = (await http().get(`/api/v1/admin/partner-scorecards?q=${encodeURIComponent(`E2E5 Island ${suffix}`)}`).set(auth(opsToken)).expect(200))
      .body.data as ScorecardListDto;
    expect(list.asOf).toBe(todayInIndia());
    expect(list.items).toHaveLength(1);
    const card = list.items[0];
    expect(card).toMatchObject({
      completed: 2,
      onTimePct: 50,
      ratingAvg: 4,
      firstVisitFixPct: 50,
      complaints: 1,
      complaintRatePct: 50,
      moves: 0,
      movesRatePct: 0,
    });
    // 30*0.5 + 25*0.75 + 15*0.5 + 15*0.5 + 15*1 = 63.75 -> 64 -> GOOD (60..79)
    expect(card).toMatchObject({ score: 64, band: 'GOOD', bandLabel: 'Good' });

    const mine = await http().get('/api/v1/partner/me/scorecard').set(auth(desk.token)).expect(200);
    expect(mine.body.data).toMatchObject({ partnerId, score: 64 });
    await http().get('/api/v1/admin/partner-scorecards').set(auth(desk.token)).expect(403);
  });

  it('exports reports in the background and hands out an audited download link', async () => {
    const today = todayInIndia();
    await http()
      .post('/api/v1/admin/reports')
      .set(auth(opsToken))
      .send({ type: 'TICKETS', format: 'XLSX', from: today, to: '2020-01-01' })
      .expect(422);
    await http().post('/api/v1/admin/reports').set(auth(cust.token)).send({ type: 'TICKETS', from: today, to: today }).expect(403);

    const xlsx = (await http().post('/api/v1/admin/reports').set(auth(opsToken)).send({ type: 'TICKETS', format: 'XLSX', from: today, to: today }).expect(201))
      .body.data as ReportJobDto;
    expect(xlsx).toMatchObject({ status: 'QUEUED', typeLabel: 'Service requests', fileName: null });
    const early = await http().get(`/api/v1/admin/reports/${xlsx.id}/download`).set(auth(opsToken)).expect(409);
    expect(early.body.error.code).toBe('REPORT_NOT_READY');
    const csv = (await http().post('/api/v1/admin/reports').set(auth(opsToken)).send({ type: 'COMPLAINTS', format: 'CSV', from: today, to: today }).expect(201))
      .body.data as ReportJobDto;

    await reports.runOnce(10);
    const listed = (await http().get('/api/v1/admin/reports').set(auth(opsToken)).expect(200)).body.data as ReportJobDto[];
    const x = listed.find((r) => r.id === xlsx.id);
    expect(x).toMatchObject({ status: 'DONE', fileName: `anexticket-tickets-${today}-to-${today}.xlsx` });
    expect(x?.rowCount).toBeGreaterThanOrEqual(4);

    const link = await http().get(`/api/v1/admin/reports/${xlsx.id}/download`).set(auth(opsToken)).expect(200);
    const file = await fetch(link.body.data.url);
    expect(file.status).toBe(200);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes.subarray(0, 2).toString()).toBe('PK'); // xlsx is a zip

    const csvLink = await http().get(`/api/v1/admin/reports/${csv.id}/download`).set(auth(opsToken)).expect(200);
    const text = await (await fetch(csvLink.body.data.url)).text();
    expect(text.replace(/^\uFEFF/, '').split('\r\n')[0]).toMatch(/^Ticket no,Raised \(IST\),Category,Status/);
    expect(text).toContain('Second visit needed because a camera was left unaligned.');

    const audits = await prisma.auditLog.count({ where: { entity: 'report_job', entityId: xlsx.id, action: 'REPORT_DOWNLOADED' } });
    expect(audits).toBe(1);
  });

  it('lets Super Admin edit SLA policies and holidays with version checks and audit', async () => {
    await http().get('/api/v1/admin/ops-settings').set(auth(cust.token)).expect(403);
    const s = (await http().get('/api/v1/admin/ops-settings').set(auth(superToken)).expect(200)).body.data as OpsSettingsDto;
    expect(s.slaPolicies.map((p) => p.priority)).toEqual(['CRITICAL', 'HIGH', 'NORMAL', 'LOW']);
    expect(s.rules.scorecard.minCompleted).toBe(2);
    const low = s.slaPolicies.find((p) => p.priority === 'LOW')!;
    const body = {
      assignWithinMinutes: low.assignWithinMinutes,
      reachWithinMinutes: low.reachWithinMinutes,
      completeWithinMinutes: low.completeWithinMinutes,
      reminderAfterMinutes: low.reminderAfterMinutes,
      escalateAfterMinutes: low.escalateAfterMinutes,
      calendar: low.calendar,
    };
    await http()
      .put('/api/v1/admin/ops-settings/sla-policies/LOW')
      .set(auth(superToken))
      .send({ ...body, reachWithinMinutes: body.assignWithinMinutes - 1, expectedVersion: low.version })
      .expect(422);
    const stale = await http()
      .put('/api/v1/admin/ops-settings/sla-policies/LOW')
      .set(auth(superToken))
      .send({ ...body, expectedVersion: low.version + 99 })
      .expect(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    await http().put('/api/v1/admin/ops-settings/sla-policies/LOW').set(auth(opsToken)).send({ ...body, expectedVersion: low.version }).expect(403);
    const ok = await http()
      .put('/api/v1/admin/ops-settings/sla-policies/LOW')
      .set(auth(superToken))
      .send({ ...body, expectedVersion: low.version })
      .expect(200);
    expect((ok.body.data as OpsSettingsDto).slaPolicies.find((p) => p.priority === 'LOW')?.version).toBe(low.version + 1);

    const date = `${new Date().getUTCFullYear() + 1}-08-15`;
    const added = await http()
      .post('/api/v1/admin/ops-settings/holidays')
      .set(auth(superToken))
      .send({ date, name: 'E2E Independence Day', stateCode: null })
      .expect(201);
    const h = (added.body.data as OpsSettingsDto).holidays.find((x) => x.date === date && x.name === 'E2E Independence Day');
    expect(h).toBeTruthy();
    const dup = await http()
      .post('/api/v1/admin/ops-settings/holidays')
      .set(auth(superToken))
      .send({ date, name: 'E2E Independence Day again', stateCode: null })
      .expect(409);
    expect(dup.body.error.code).toBe('HOLIDAY_EXISTS');
    await http().delete(`/api/v1/admin/ops-settings/holidays/${h!.id}`).set(auth(superToken)).expect(200);

    const audit = await prisma.auditLog.findMany({
      where: { action: { in: ['SLA_POLICY_UPDATED', 'HOLIDAY_ADDED', 'HOLIDAY_REMOVED'] }, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    expect(audit.map((a) => a.action).sort()).toEqual(expect.arrayContaining(['HOLIDAY_ADDED', 'HOLIDAY_REMOVED', 'SLA_POLICY_UPDATED']));
    await http().put('/api/v1/admin/ops-settings/rules/not_a_rule').set(auth(superToken)).send({ value: {} }).expect(404);
  });
});
