import { INestApplication } from '@nestjs/common';
import { AddressInfo } from 'node:net';
import { Socket, io } from 'socket.io-client';
import request from 'supertest';
import {
  AdminTicketRealtimeEvent,
  CUSTOMER_FORBIDDEN_TICKET_KEYS,
  CustomerTicketRealtimeEvent,
  REALTIME_EVENTS,
  REALTIME_NAMESPACE,
} from '@anexticket/shared';
import { OutboxDispatcher } from '../src/modules/notifications/outbox-dispatcher';
import { todayInIndia } from '../src/modules/tickets/tickets.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, loginSeededAdmin, purgeCustomers, registerCustomer, setTestEnv } from './helpers/phase3';

const MAILPIT_API = process.env.MAILPIT_API_URL || 'http://127.0.0.1:8025/api/v1';

function nextEvent<T>(socket: Socket, event: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Buffers events on shared rooms so stale outbox rows from earlier runs cannot steal a match. */
function collectEvents<T>(socket: Socket, event: string) {
  const seen: T[] = [];
  const waiters: Array<{ match: (p: T) => boolean; resolve: (p: T) => void; timer: NodeJS.Timeout }> = [];
  const onEvent = (payload: T) => {
    const idx = waiters.findIndex((w) => w.match(payload));
    if (idx >= 0) {
      const [w] = waiters.splice(idx, 1);
      clearTimeout(w.timer);
      w.resolve(payload);
    } else {
      seen.push(payload);
    }
  };
  socket.on(event, onEvent);
  return {
    waitFor(match: (p: T) => boolean, timeoutMs = 5000): Promise<T> {
      const hit = seen.find(match);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const entry: (typeof waiters)[number] = {
          match,
          resolve,
          timer: setTimeout(() => {
            const idx = waiters.indexOf(entry);
            if (idx >= 0) waiters.splice(idx, 1);
            reject(new Error(`Timed out waiting for ${event}`));
          }, timeoutMs),
        };
        waiters.push(entry);
      });
    },
    stop(): void {
      socket.off(event, onEvent);
      waiters.forEach((w) => clearTimeout(w.timer));
      waiters.length = 0;
    },
  };
}

describe('AnexTicket Phase 3 live updates and notifications E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl = '';
  const suffix = Date.now().toString().slice(-7);
  const email = `p3.live.${suffix}@example.test`;
  const userIds: string[] = [];
  const sockets: Socket[] = [];
  let cust = { token: '', userId: '' };
  let other = { token: '', userId: '' };
  let opsToken = '';
  let siteId = '';
  let ticketId = '';
  let ticketNo = '';

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function connect(token: string | null): Promise<Socket> {
    const socket = io(`${baseUrl}${REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      auth: token ? { token } : {},
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return socket;
  }

  async function connectReady(token: string): Promise<Socket> {
    const socket = await connect(token);
    await nextEvent(socket, REALTIME_EVENTS.ready);
    return socket;
  }

  beforeAll(async () => {
    setTestEnv();
    process.env.OUTBOX_POLL_MS = '150';
    app = await createTestApp({ listen: true });
    prisma = app.get(PrismaService);
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
    cust = await registerCustomer(app, `+91973${suffix}`, 'Chitra Live', email);
    other = await registerCustomer(app, `+91974${suffix}`, 'Dev Other');
    userIds.push(cust.userId, other.userId);
    opsToken = await loginSeededAdmin(app, 'ops@anexticket.local');
    const site = await http()
      .post('/api/v1/customers/me/sites')
      .set(auth(cust.token))
      .send({ label: 'Office', addressLine: '22 Rajaji Salai, Parrys', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001', latitude: 13.0895, longitude: 80.2877 })
      .expect(201);
    siteId = site.body.data.id;
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await purgeCustomers(prisma, userIds);
    await app.close();
  });

  it('rejects sockets without a valid token', async () => {
    const anon = await connect(null);
    // Listen for disconnect first: the server sends the error and the disconnect in the same tick
    const disconnected = nextEvent(anon, 'disconnect');
    const err = await nextEvent<{ code: string }>(anon, 'realtime.error');
    expect(err.code).toBe('UNAUTHORIZED');
    await disconnected;

    const forged = await connect('not-a-jwt');
    expect((await nextEvent<{ code: string }>(forged, 'realtime.error')).code).toBe('UNAUTHORIZED');
  });

  it('pushes a new request to its customer and the admin queue, not to other customers', async () => {
    const mine = await connectReady(cust.token);
    const theirs = await connectReady(other.token);
    const admin = await connectReady(opsToken);
    const leaked: unknown[] = [];
    theirs.on(REALTIME_EVENTS.customerTicketUpdated, (p) => leaked.push(p));
    theirs.on(REALTIME_EVENTS.adminTicketUpdated, (p) => leaked.push(p));
    mine.on(REALTIME_EVENTS.adminTicketUpdated, (p) => leaked.push(p));

    const customerEvent = nextEvent<CustomerTicketRealtimeEvent>(mine, REALTIME_EVENTS.customerTicketUpdated);
    const adminFeed = collectEvents<AdminTicketRealtimeEvent>(admin, REALTIME_EVENTS.adminTicketUpdated);
    try {
      const created = await http()
        .post('/api/v1/tickets')
        .set(auth(cust.token))
        .send({
          siteId,
          productLine: 'AFAS',
          issueTypeCode: 'AFAS_DETECTOR_FAULT',
          description: 'Smoke detectors on the second floor show a fault.',
          priorityAnswers: { systemDown: false, securityRisk: false, affectedDevices: 1 },
          preferredDate: todayInIndia(),
          acceptRateCard: true,
        })
        .expect(201);
      ticketId = created.body.data.id;
      ticketNo = created.body.data.ticketNo;

      const c = await customerEvent;
      expect(c).toMatchObject({ ticketId, ticketNo, status: 'ADMIN_TRIAGE', statusLabel: 'AnexSECURE team reviewing your request' });
      for (const key of CUSTOMER_FORBIDDEN_TICKET_KEYS) expect(Object.keys(c)).not.toContain(key);
      const a = await adminFeed.waitFor((p) => p.ticketId === ticketId);
      expect(a).toMatchObject({ ticketId, eventType: 'CREATED', productLine: 'AFAS', priority: 'HIGH' });

      await new Promise((r) => setTimeout(r, 600));
      expect(leaked).toEqual([]);
    } finally {
      adminFeed.stop();
    }
  });

  it('pushes status changes live (admin cancel reaches the customer)', async () => {
    const mine = await connectReady(cust.token);
    const update = nextEvent<CustomerTicketRealtimeEvent>(mine, REALTIME_EVENTS.customerTicketUpdated);
    await http()
      .post(`/api/v1/admin/tickets/${ticketId}/cancel`)
      .set(auth(opsToken))
      .send({ reason: 'Raised twice by mistake' })
      .expect(200);
    expect(await update).toMatchObject({ ticketId, status: 'CANCELLED', statusLabel: 'Cancelled' });
  });

  it('sends the customer email and records SMS honestly as not sent (console provider, DLT pending)', async () => {
    const dispatcher = app.get(OutboxDispatcher);
    // An event is marked published when it is claimed, so wait for the delivery rows themselves
    // (the background poller may still be mid-send when the outbox looks drained).
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && (await prisma.notificationDelivery.count({ where: { userId: cust.userId } })) < 4) {
      await dispatcher.drainOnce();
      await new Promise((r) => setTimeout(r, 150));
    }
    const deliveries = await prisma.notificationDelivery.findMany({ where: { userId: cust.userId } });
    // Show provider errors first: they explain any FAILED row below
    expect(deliveries.filter((d) => d.status === 'FAILED').map((d) => d.error)).toEqual([]);
    // Sort in JS: Postgres orders enum columns by declaration order (SMS before EMAIL), not alphabetically
    const rows = deliveries
      .map((d) => [d.templateCode, d.channel, d.status])
      .sort((x, y) => (x[0] + x[1]).localeCompare(y[0] + y[1]));
    expect(rows).toEqual([
      ['TICKET_RECEIVED_CUSTOMER', 'SMS', 'SKIPPED'],
      ['TICKET_RECEIVED_CUSTOMER', 'EMAIL', 'SENT'],
      ['TICKET_STATUS_CUSTOMER', 'SMS', 'SKIPPED'],
      ['TICKET_STATUS_CUSTOMER', 'EMAIL', 'SENT'],
    ].sort((x, y) => (x[0] + x[1]).localeCompare(y[0] + y[1])));
    expect(deliveries.every((d) => !d.recipientMasked?.includes(suffix))).toBe(true);

    const mail = (await (await fetch(`${MAILPIT_API}/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
      messages: Array<{ Subject: string }>;
    };
    const subjects = mail.messages.map((m) => m.Subject);
    expect(subjects).toEqual(
      expect.arrayContaining([`AnexSECURE request ${ticketNo} received`, `AnexSECURE request ${ticketNo}: Cancelled`]),
    );
    expect(subjects.join(' ')).not.toMatch(/partner/i);

    // Re-running the relay never sends twice
    await prisma.outboxEvent.updateMany({ where: { aggregateId: ticketId }, data: { publishedAt: null } });
    await dispatcher.drainOnce();
    expect(await prisma.notificationDelivery.count({ where: { userId: cust.userId } })).toBe(4);
  });
});
