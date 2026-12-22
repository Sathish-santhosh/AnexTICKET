'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@anexticket/api-client';
import {
  AFTER_PHOTO_STATUSES,
  BEFORE_PHOTO_STATUSES,
  ENGINEER_STATUS_LABELS,
  HOLD_REASON_LABELS,
  OFFLINE_ACTION_NEXT_STATUS,
  WORK_PHOTO_MAX_PER_STAGE,
  type EngineerJobAction,
  type EngineerJobDetail,
  type HoldReason,
  type OfflineActionType,
  type TicketStatus,
  type WorkPhotoStage,
} from '@anexticket/shared';
import { useAuth } from '@/lib/auth-context';
import {
  confirmPhoto,
  engineerKeys,
  isRetryable,
  presignAndUploadPhoto,
  sendJobAction,
  useMyJob,
  type JobActionResult,
} from '@/lib/engineer-api';
import {
  cacheJob,
  enqueueAction,
  getCachedJob,
  listActions,
  newClientActionId,
  nextSeq,
  offlineStoreAvailable,
  removeAction,
  subscribeOutbox,
  updateAction,
  type QueuedAction,
} from '@/lib/offline-outbox';

/**
 * Phase 4f: engineer offline sync (ADR 012).
 * - Every field action goes through `useFieldActions().perform`: sent at once
 *   when online and nothing is waiting, otherwise written to the outbox. A
 *   network failure moves the action to the outbox with the SAME
 *   clientActionId, so if the first attempt did reach the server the replay is
 *   answered from the Idempotency-Key instead of acting twice.
 * - `syncOutbox` replays the queue in capture order. A network / server error
 *   stops the run (order is kept, retried later); a server refusal (409 / 422 …)
 *   marks only that action REJECTED with the server's message and the run goes
 *   on: later actions carry their own expectedFrom, so they still apply.
 * - Photos are presigned at sync time, never at capture time.
 */

// -----------------------------------------------------------------------------
// Connectivity + outbox subscriptions
// -----------------------------------------------------------------------------

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** The signed-in engineer's queued actions (optionally one job's), live. */
export function useOutbox(ticketId?: string): QueuedAction[] {
  const { user } = useAuth();
  const userId = user?.userType === 'ENGINEER' ? user.id : null;
  const [actions, setActions] = useState<QueuedAction[]>([]);
  useEffect(() => {
    if (!userId || !offlineStoreAvailable()) return;
    let alive = true;
    const load = () =>
      void listActions(userId, ticketId)
        .then((a) => alive && setActions(a))
        .catch(() => undefined);
    load();
    const off = subscribeOutbox(load);
    return () => {
      alive = false;
      off();
    };
  }, [userId, ticketId]);
  return actions;
}

// -----------------------------------------------------------------------------
// Sync engine
// -----------------------------------------------------------------------------

let running: Promise<void> | null = null;

function errorOf(e: unknown): { code: string; message: string; status: number } {
  if (e instanceof ApiClientError) return { code: e.code, message: e.message, status: e.status };
  return { code: 'FAILED', message: (e as Error)?.message ?? 'Not applied', status: 0 };
}

async function syncPhoto(a: QueuedAction): Promise<EngineerJobDetail> {
  const p = a.photo!;
  if (!p.uploaded || !p.photoId) {
    try {
      p.photoId = await presignAndUploadPhoto(a.ticketId, p.stage, p.blob, p.name, {
        expectedFrom: a.expectedFrom,
        clientAt: a.clientAt,
      });
    } catch (e) {
      p.photoId = undefined;
      throw e;
    }
    p.uploaded = true;
    await updateAction(a);
  }
  return confirmPhoto(a.ticketId, p.photoId!);
}

/** Replays the engineer's outbox in order. Single-flight: concurrent calls share one run. */
export function syncOutbox(userId: string, qc?: QueryClient): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      const queue = (await listActions(userId)).filter((a) => a.state === 'PENDING');
      for (const a of queue) {
        let job: EngineerJobDetail | null = null;
        try {
          if (a.type === 'ADD_PHOTO') {
            job = await syncPhoto(a);
          } else {
            job = (await sendJobAction(a.ticketId, a.type, a.payload, { expectedFrom: a.expectedFrom, clientAt: a.clientAt }, a.id))
              .job;
          }
          await removeAction(a.id);
        } catch (e) {
          if (isRetryable(e)) {
            a.attempts += 1;
            await updateAction(a);
            break; // keep the order: try again on the next run
          }
          a.state = 'REJECTED';
          a.error = errorOf(e);
          await updateAction(a);
          void qc?.invalidateQueries({ queryKey: engineerKeys.job(a.ticketId) });
          continue;
        }
        if (job) {
          qc?.setQueryData(engineerKeys.job(a.ticketId), job);
          void cacheJob(job).catch(() => undefined);
        }
      }
    } finally {
      running = null;
      void qc?.invalidateQueries({ queryKey: ['engineer', 'jobs', 'list'] });
    }
  })();
  return running;
}

/**
 * Mounted once for a signed-in engineer (PortalShell): syncs on reconnect, on
 * returning to the app and every 20 s while something is waiting.
 */
export function useOutboxSync(enabled: boolean): void {
  const { user } = useAuth();
  const qc = useQueryClient();
  const pending = useOutbox().filter((a) => a.state === 'PENDING').length;
  const userId = enabled && user?.userType === 'ENGINEER' ? user.id : null;

  useEffect(() => {
    if (!userId || !offlineStoreAvailable()) return;
    const run = () => {
      if (navigator.onLine) void syncOutbox(userId, qc);
    };
    run();
    const onVisible = () => document.visibilityState === 'visible' && run();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, qc]);

  useEffect(() => {
    if (!userId || pending === 0) return;
    const t = window.setInterval(() => {
      if (navigator.onLine) void syncOutbox(userId, qc);
    }, 20_000);
    return () => window.clearInterval(t);
  }, [userId, pending, qc]);
}

// -----------------------------------------------------------------------------
// Job view: live, else the cached copy, with queued actions applied
// -----------------------------------------------------------------------------

export interface PendingPhoto {
  actionId: string;
  stage: WorkPhotoStage;
  name: string;
}

export interface JobView {
  /** The job as the engineer should see it now (queued status changes applied). */
  job: EngineerJobDetail;
  /** Actions waiting to sync for this job, in order. */
  pending: QueuedAction[];
  /** Actions the server refused (kept on the phone until dismissed). */
  rejected: QueuedAction[];
  pendingPhotos: PendingPhoto[];
  /** 'cached' when the server could not be reached and the saved copy is shown. */
  source: 'live' | 'cached';
  savedAt: string | null;
}

function actionsFor(
  status: TicketStatus,
  before: number,
  after: number,
  pendingQuote: boolean,
): EngineerJobAction[] {
  const a: EngineerJobAction[] = [];
  switch (status) {
    case 'ENGINEER_ASSIGNED':
      a.push('START_TRAVEL');
      break;
    case 'ON_THE_WAY':
      a.push('MARK_REACHED');
      break;
    case 'REACHED':
      if (before > 0) a.push('START_WORK');
      a.push('HOLD');
      break;
    case 'IN_PROGRESS':
      if (after > 0 && !pendingQuote) a.push('SUBMIT_COMPLETION');
      a.push(pendingQuote ? 'WITHDRAW_QUOTE' : 'CREATE_QUOTE', 'HOLD');
      break;
    case 'ON_HOLD':
      a.push('RESUME');
      break;
    case 'PENDING_CONFIRMATION':
      a.push('CONFIRM_OTP', 'RESEND_OTP');
      break;
    default:
      break;
  }
  if (BEFORE_PHOTO_STATUSES.includes(status) && before < WORK_PHOTO_MAX_PER_STAGE) a.push('ADD_BEFORE_PHOTO');
  if (AFTER_PHOTO_STATUSES.includes(status) && after < WORK_PHOTO_MAX_PER_STAGE) a.push('ADD_AFTER_PHOTO');
  return a;
}

/** Applies queued actions to the last known job, the same way the server will. */
export function projectJob(job: EngineerJobDetail, pending: QueuedAction[]): EngineerJobDetail {
  if (pending.length === 0) return job;
  let status = job.status;
  let before = job.workPhotos.filter((p) => p.stage === 'BEFORE').length;
  let after = job.workPhotos.length - before;
  let hold = job.hold;
  let workNotes = job.workNotes;
  for (const a of pending) {
    if (a.type === 'ADD_PHOTO' && a.photo) {
      if (a.photo.stage === 'BEFORE') before += 1;
      else after += 1;
      continue;
    }
    const next = OFFLINE_ACTION_NEXT_STATUS[a.type];
    if (!next) continue;
    status = next;
    if (a.type === 'HOLD') {
      const reason = a.payload.reason as HoldReason;
      hold = { reason, reasonLabel: HOLD_REASON_LABELS[reason] ?? reason, note: (a.payload.note as string) ?? null };
    }
    if (a.type === 'RESUME') hold = null;
    if (a.type === 'SUBMIT_COMPLETION') workNotes = (a.payload.workNotes as string) ?? workNotes;
  }
  const pendingQuote = job.actions.includes('WITHDRAW_QUOTE');
  return {
    ...job,
    status,
    statusLabel: ENGINEER_STATUS_LABELS[status],
    hold: status === 'ON_HOLD' ? hold : null,
    workNotes,
    // The OTP exists only once the server has sent it
    completionOtp: status === job.status ? job.completionOtp : null,
    actions: actionsFor(status, before, after, status === 'IN_PROGRESS' && pendingQuote),
  };
}

export function useJobView(id: string, enabled: boolean) {
  const query = useMyJob(id, enabled);
  const [cached, setCached] = useState<{ job: EngineerJobDetail; savedAt: string } | null>(null);
  const [cacheChecked, setCacheChecked] = useState(false);
  const actions = useOutbox(id);

  // Keep a copy for the next time there is no signal
  useEffect(() => {
    if (query.data) void cacheJob(query.data).catch(() => undefined);
  }, [query.data]);

  useEffect(() => {
    let alive = true;
    void getCachedJob(id)
      .then((c) => alive && setCached(c ? { job: c.job, savedAt: c.savedAt } : null))
      .catch(() => undefined)
      .finally(() => alive && setCacheChecked(true));
    return () => {
      alive = false;
    };
  }, [id]);

  const live = query.data ?? null;
  const offlineError = query.isError && isRetryable(query.error);
  // No signal (request failed on the network, or React Query paused it offline): use the saved copy
  const noSignal = offlineError || query.fetchStatus === 'paused';
  const base = live ?? (cached && noSignal ? cached.job : null);
  const pending = actions.filter((a) => a.state === 'PENDING');
  const view: JobView | null = base
    ? {
        job: projectJob(base, pending),
        pending,
        rejected: actions.filter((a) => a.state === 'REJECTED'),
        pendingPhotos: pending
          .filter((a) => a.type === 'ADD_PHOTO' && a.photo)
          .map((a) => ({ actionId: a.id, stage: a.photo!.stage, name: a.photo!.name })),
        source: live ? 'live' : 'cached',
        savedAt: live ? null : (cached?.savedAt ?? null),
      }
    : null;
  return {
    view,
    noSignalNoCopy: !view && cacheChecked && noSignal,
    error: !view && query.isError && !offlineError ? query.error : null,
    isLoading: !view && !(cacheChecked && noSignal) && !(query.isError && !offlineError),
  };
}

// -----------------------------------------------------------------------------
// Performing an action: live when possible, queued otherwise
// -----------------------------------------------------------------------------

export interface PerformOutcome {
  queued: boolean;
  result?: JobActionResult;
}

export function useFieldActions(view: JobView | null) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Synchronous guard: `busy` state and the IndexedDB-backed `view.pending` update too late to stop
  // a double tap from queueing the same action twice (the 2nd would then fail as STALE_ACTION).
  const inFlightRef = useRef(false);

  const perform = useCallback(
    async (
      type: Exclude<OfflineActionType, 'ADD_PHOTO'>,
      payload: Record<string, unknown>,
    ): Promise<PerformOutcome | null> => {
      if (!view || !user || inFlightRef.current) return null;
      inFlightRef.current = true;
      try {
      setError(null);
      const action: QueuedAction = {
        id: newClientActionId(),
        seq: nextSeq(),
        userId: user.id,
        ticketId: view.job.id,
        type,
        expectedFrom: view.job.status,
        clientAt: new Date().toISOString(),
        payload,
        state: 'PENDING',
        attempts: 0,
      };
      const queue = async (): Promise<PerformOutcome> => {
        await enqueueAction(action);
        if (navigator.onLine) void syncOutbox(user.id, qc);
        return { queued: true };
      };
      // Offline, or something for this job is still waiting: queue it to keep the order
      if (offlineStoreAvailable() && (!online || view.pending.length > 0)) return queue();
      setBusy(true);
      try {
        const result = await sendJobAction(action.ticketId, type, payload, {
          expectedFrom: action.expectedFrom,
          clientAt: action.clientAt,
        }, action.id);
        qc.setQueryData(engineerKeys.job(action.ticketId), result.job);
        void qc.invalidateQueries({ queryKey: ['engineer', 'jobs', 'list'] });
        return { queued: false, result };
      } catch (e) {
        if (isRetryable(e) && offlineStoreAvailable()) return queue();
        setError((e as Error).message);
        return null;
      } finally {
        setBusy(false);
      }
      } finally {
        inFlightRef.current = false;
      }
    },
    [view, user, online, qc],
  );

  /** Photos: live upload when online; otherwise (or on a network failure) kept on the phone. */
  const queuePhotos = useCallback(
    async (stage: WorkPhotoStage, files: File[]): Promise<number> => {
      if (!view || !user || !offlineStoreAvailable()) return 0;
      for (const f of files) {
        await enqueueAction({
          id: newClientActionId(),
          seq: nextSeq(),
          userId: user.id,
          ticketId: view.job.id,
          type: 'ADD_PHOTO',
          expectedFrom: view.job.status,
          clientAt: new Date().toISOString(),
          payload: {},
          photo: { blob: f, name: f.name || `${stage.toLowerCase()}.jpg`, type: f.type, stage },
          state: 'PENDING',
          attempts: 0,
        });
      }
      if (navigator.onLine) void syncOutbox(user.id, qc);
      return files.length;
    },
    [view, user, qc],
  );

  return { perform, queuePhotos, busy, error, setError, online };
}

/** Engineer dismisses a refused action after reading why (its note / photo was kept on the server when possible). */
export async function dismissRejected(id: string): Promise<void> {
  await removeAction(id);
}
