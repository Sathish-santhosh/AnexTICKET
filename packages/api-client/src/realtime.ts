import { io, type Socket } from 'socket.io-client';
import { REALTIME_EVENTS, REALTIME_NAMESPACE } from '@anexticket/shared';
import { getAccessToken, getApiBaseUrl, tryRefreshSession } from './http-client';

export type RealtimeStatus = 'connecting' | 'live' | 'offline';

export interface RealtimeHandlers {
  /** Server event name -> handler, e.g. { [REALTIME_EVENTS.customerTicketUpdated]: fn } */
  events: Record<string, (payload: unknown) => void>;
  onStatus?: (status: RealtimeStatus) => void;
  /** Called after every (re)connect: refetch anything that may have changed while offline. */
  onReady?: () => void;
}

/** Minimum gap between token refresh attempts triggered by socket auth errors. */
const REFRESH_COOLDOWN_MS = 30_000;

/**
 * Opens the authenticated live-update socket (`/realtime`).
 * - The access token is read on every (re)connect, so a refreshed token is picked up.
 * - If the server rejects an expired token, the session is refreshed once and the socket reconnects.
 * Returns a function that closes the socket.
 */
export function connectRealtime(handlers: RealtimeHandlers): () => void {
  const origin = new URL(getApiBaseUrl()).origin;
  let lastRefreshAt = 0;
  let closed = false;

  const socket: Socket = io(`${origin}${REALTIME_NAMESPACE}`, {
    transports: ['websocket'],
    auth: (cb) => cb({ token: getAccessToken() ?? '' }),
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 10_000,
  });

  const setStatus = (s: RealtimeStatus) => {
    if (!closed) handlers.onStatus?.(s);
  };
  setStatus('connecting');

  socket.on(REALTIME_EVENTS.ready, () => {
    setStatus('live');
    handlers.onReady?.();
  });

  socket.on('realtime.error', async (err: { code?: string }) => {
    setStatus('offline');
    if (err?.code !== 'UNAUTHORIZED' || closed) return;
    const now = Date.now();
    if (now - lastRefreshAt < REFRESH_COOLDOWN_MS) return;
    lastRefreshAt = now;
    if (await tryRefreshSession()) {
      if (!closed) socket.connect();
    }
  });

  socket.on('disconnect', () => setStatus('offline'));
  socket.on('connect_error', () => setStatus('offline'));
  socket.io.on('reconnect_attempt', () => setStatus('connecting'));

  for (const [event, handler] of Object.entries(handlers.events)) {
    socket.on(event, handler);
  }

  return () => {
    closed = true;
    socket.removeAllListeners();
    socket.disconnect();
  };
}
