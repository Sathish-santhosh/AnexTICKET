'use client';

import type { EngineerJobDetail, OfflineActionType, TicketStatus, WorkPhotoStage } from '@anexticket/shared';

/**
 * Phase 4f: the engineer's offline outbox (design pack 02 §891, ADR 012).
 * Every field action is written here with its own clientActionId (sent as the
 * Idempotency-Key), the status it was made in (expectedFrom) and the device
 * time, then synced in order by `offline-sync.ts`. Photos are kept as blobs
 * and presigned only at sync time. The last job details seen online are cached
 * so the job page still opens without signal.
 *
 * Plain IndexedDB, no extra dependency. Actions are tagged with the engineer's
 * user id and only that engineer's queue is synced (a shared phone never sends
 * one engineer's work with another's session); they survive sign-out so nothing
 * is lost. The cached job details (customer contact) are wiped on sign-out.
 */

const DB_NAME = 'anexticket-engineer';
const DB_VERSION = 1;
const ACTIONS = 'actions';
const JOBS = 'jobs';

export interface QueuedPhoto {
  blob: Blob;
  name: string;
  type: string;
  stage: WorkPhotoStage;
  /** Set after presign: a retry re-uses the same attachment row. */
  photoId?: string;
  /** Set after the bytes reached storage: a retry only confirms. */
  uploaded?: boolean;
}

export interface QueuedAction {
  /** clientActionId: the Idempotency-Key of every attempt. */
  id: string;
  /** Global order of capture (the outbox is replayed in this order). */
  seq: number;
  userId: string;
  ticketId: string;
  type: OfflineActionType;
  /** Status the job showed on this phone when the engineer acted. */
  expectedFrom: TicketStatus;
  clientAt: string;
  payload: Record<string, unknown>;
  photo?: QueuedPhoto;
  /** PENDING = waiting to sync; REJECTED = the server refused it (kept until dismissed). */
  state: 'PENDING' | 'REJECTED';
  error?: { code: string; message: string; status: number };
  attempts: number;
}

export interface CachedJob {
  id: string;
  job: EngineerJobDetail;
  savedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const listeners = new Set<() => void>();

export function offlineStoreAvailable(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openDb(): Promise<IDBDatabase> {
  if (!offlineStoreAvailable()) return Promise.reject(new Error('Offline storage is not available in this browser'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ACTIONS)) {
        const store = db.createObjectStore(ACTIONS, { keyPath: 'id' });
        store.createIndex('seq', 'seq');
      }
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Could not open offline storage'));
    };
  });
  return dbPromise;
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        t.oncomplete = () => resolve(req ? req.result : undefined);
        t.onerror = () => reject(t.error ?? new Error('Offline storage error'));
        t.onabort = () => reject(t.error ?? new Error('Offline storage aborted'));
      }),
  );
}

function notify(): void {
  listeners.forEach((l) => l());
}

/** Re-render hook: called after any outbox change. */
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** An Idempotency-Key that also works on plain-http LAN test URLs (no randomUUID there). */
export function newClientActionId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

let lastSeq = 0;
/** Strictly increasing even when two actions share a millisecond. */
export function nextSeq(): number {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

export async function enqueueAction(action: QueuedAction): Promise<void> {
  await tx(ACTIONS, 'readwrite', (s) => s.put(action));
  notify();
}

export async function updateAction(action: QueuedAction): Promise<void> {
  await tx(ACTIONS, 'readwrite', (s) => s.put(action));
  notify();
}

export async function removeAction(id: string): Promise<void> {
  await tx(ACTIONS, 'readwrite', (s) => s.delete(id));
  notify();
}

/** One engineer's queued actions in capture order (optionally one job's). */
export async function listActions(userId: string, ticketId?: string): Promise<QueuedAction[]> {
  if (!offlineStoreAvailable()) return [];
  const all = ((await tx<QueuedAction[]>(ACTIONS, 'readonly', (s) => s.index('seq').getAll())) ?? []) as QueuedAction[];
  return all.filter((a) => a.userId === userId && (!ticketId || a.ticketId === ticketId));
}

export async function cacheJob(job: EngineerJobDetail): Promise<void> {
  if (!offlineStoreAvailable()) return;
  await tx(JOBS, 'readwrite', (s) => s.put({ id: job.id, job, savedAt: new Date().toISOString() } satisfies CachedJob));
}

export async function getCachedJob(id: string): Promise<CachedJob | null> {
  if (!offlineStoreAvailable()) return null;
  return ((await tx<CachedJob>(JOBS, 'readonly', (s) => s.get(id))) as CachedJob | undefined) ?? null;
}

export async function listCachedJobs(): Promise<CachedJob[]> {
  if (!offlineStoreAvailable()) return [];
  return ((await tx<CachedJob[]>(JOBS, 'readonly', (s) => s.getAll())) ?? []) as CachedJob[];
}

/** Sign-out: no customer contact details stay on a shared phone (queued work is kept). */
export async function clearCachedJobs(): Promise<void> {
  if (!offlineStoreAvailable()) return;
  await tx(JOBS, 'readwrite', (s) => s.clear()).catch(() => undefined);
}
