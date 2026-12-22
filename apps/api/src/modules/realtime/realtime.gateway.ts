import { Logger, OnModuleDestroy } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type Redis from 'ioredis';
import { Namespace, Socket } from 'socket.io';
import { REALTIME_EVENTS, REALTIME_NAMESPACE } from '@anexticket/shared';
import { AccessTokenVerifier } from '../../common/guards/access-token.verifier';
import { AuthenticatedPrincipal } from '../../common/types/auth-principal';
import { loadEnv } from '../../config/env.config';
import { RedisService } from '../../redis/redis.service';

/** Redis channel shared by every API instance, so an event reaches sockets on all of them. */
export const REALTIME_CHANNEL = 'anexticket:realtime';

export const realtimeRooms = {
  customer: (userId: string) => `customer:${userId}`,
  adminTickets: 'admin:tickets',
  partner: (partnerId: string) => `partner:${partnerId}`,
  engineer: (userId: string) => `engineer:${userId}`,
} as const;

export interface RealtimeMessage {
  room: string;
  event: string;
  payload: unknown;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  // Non-browser clients (mobile apps, tests) send no Origin header
  if (!origin) return true;
  return loadEnv().allowedOrigins.includes(origin);
}

/**
 * Live updates over socket.io at /realtime.
 * - Handshake: `auth: { token: <access token> }` (same checks as the HTTP guard).
 * - Customers join their own room; admins with ticket:read_all join the request queue room.
 * - Payloads only say *what* changed; clients refetch details over REST (permission-checked).
 */
@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
  cors: {
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) =>
      cb(null, isAllowedOrigin(origin)),
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private subscriber: Redis | null = null;

  @WebSocketServer()
  namespace!: Namespace;

  constructor(
    private readonly verifier: AccessTokenVerifier,
    private readonly redis: RedisService,
  ) {}

  async afterInit(): Promise<void> {
    this.subscriber = this.redis.client.duplicate();
    this.subscriber.on('error', (err) => this.logger.warn(`Realtime subscriber error: ${err.message}`));
    this.subscriber.on('message', (_channel: string, raw: string) => {
      try {
        const msg = JSON.parse(raw) as RealtimeMessage;
        this.namespace.to(msg.room).emit(msg.event, msg.payload);
      } catch (err) {
        this.logger.warn(`Bad realtime message: ${(err as Error).message}`);
      }
    });
    await this.subscriber.subscribe(REALTIME_CHANNEL);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber) {
      this.subscriber.disconnect();
      this.subscriber = null;
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    const raw =
      (client.handshake.auth as { token?: unknown } | undefined)?.token ??
      client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (typeof raw !== 'string' || raw.length === 0) {
      client.emit('realtime.error', { code: 'UNAUTHORIZED', message: 'Missing access token' });
      client.disconnect(true);
      return;
    }
    let principal: AuthenticatedPrincipal;
    try {
      principal = await this.verifier.verify(raw);
    } catch {
      client.emit('realtime.error', { code: 'UNAUTHORIZED', message: 'Invalid or expired access token' });
      client.disconnect(true);
      return;
    }

    const rooms: string[] = [];
    if (principal.userType === 'CUSTOMER' && principal.permissions.includes('ticket:read_own')) {
      rooms.push(realtimeRooms.customer(principal.userId));
    }
    if (principal.userType === 'ADMIN' && principal.permissions.includes('ticket:read_all')) {
      rooms.push(realtimeRooms.adminTickets);
    }
    // Partner desk users get their own company's allocations only
    if (
      principal.userType === 'PARTNER_USER' &&
      principal.partnerId &&
      principal.permissions.includes('ticket:assign_engineer')
    ) {
      rooms.push(realtimeRooms.partner(principal.partnerId));
    }
    // Field engineers get their own jobs only
    if (principal.userType === 'ENGINEER' && principal.permissions.includes('ticket:read_assigned')) {
      rooms.push(realtimeRooms.engineer(principal.userId));
    }
    if (rooms.length === 0) {
      client.emit('realtime.error', { code: 'FORBIDDEN', message: 'No live updates for this account' });
      client.disconnect(true);
      return;
    }
    client.data.userId = principal.userId;
    await client.join(rooms);
    client.emit(REALTIME_EVENTS.ready, { rooms: rooms.length });
  }
}
