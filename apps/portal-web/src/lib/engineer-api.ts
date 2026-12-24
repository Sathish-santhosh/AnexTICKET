'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError, apiRequest, connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import {
  REALTIME_EVENTS,
  type CompletionOtpSentResponse,
  type CreateQuoteInput,
  type EngineerJobDetail,
  type EngineerJobRealtimeEvent,
  type EngineerJobSummary,
  type EngineerProfile,
  type EngineerStats,
  type OfflineActionType,
  type Paginated,
  type ProductLine,
  type TicketStatus,
  type TicketPhotoUploadTicket,
  type WorkPhotoStage,
} from '@anexticket/shared';

/**
 * Phase 4c field engineer data layer (`/engineer/me/jobs`).
 * Every call goes through `apiRequest` (bearer token + silent refresh on 401).
 */

export type JobListFilter = 'ACTIVE' | 'DONE' | 'ALL';

export const engineerKeys = {
  jobs: () => ['engineer', 'jobs'] as const,
  jobList: (status: JobListFilter, page: number, filters: JobListExtraFilters = {}) =>
    ['engineer', 'jobs', 'list', status, page, filters] as const,
  job: (id: string) => ['engineer', 'jobs', 'detail', id] as const,
  stats: ['engineer', 'me', 'stats'] as const,
  profile: ['engineer', 'me', 'profile'] as const,
};

/** Search and product filters on top of the status tab. */
export type JobListExtraFilters = { q?: string; productLine?: ProductLine };

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
const base = (id: string) => `/engineer/me/jobs/${id}`;

export function useMyJobs(status: JobListFilter, page = 1, enabled = true, filters: JobListExtraFilters = {}) {
  return useQuery({
    queryKey: engineerKeys.jobList(status, page, filters),
    queryFn: async () => {
      const params = new URLSearchParams({ status, page: String(page), pageSize: '25' });
      if (filters.q) params.set('q', filters.q);
      if (filters.productLine) params.set('productLine', filters.productLine);
      return (await apiRequest<Paginated<EngineerJobSummary>>(`/engineer/me/jobs?${params.toString()}`)).data;
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useEngineerStats(enabled = true) {
  return useQuery({
    queryKey: engineerKeys.stats,
    queryFn: async () => (await apiRequest<EngineerStats>('/engineer/me/stats')).data,
    enabled,
    staleTime: 30_000,
  });
}

export function useEngineerProfile(enabled = true) {
  return useQuery({
    queryKey: engineerKeys.profile,
    queryFn: async () => (await apiRequest<EngineerProfile>('/engineer/me/profile')).data,
    enabled,
  });
}

export function useMyJob(id: string, enabled = true) {
  return useQuery({
    queryKey: engineerKeys.job(id),
    queryFn: async () => (await apiRequest<EngineerJobDetail>(base(id))).data,
    enabled: enabled && Boolean(id),
  });
}

/** Keeps the list in step after any change to one job. */
function useJobCache(id: string) {
  const qc = useQueryClient();
  return (job: EngineerJobDetail) => {
    qc.setQueryData(engineerKeys.job(id), job);
    void qc.invalidateQueries({ queryKey: ['engineer', 'jobs', 'list'] });
  };
}

/** Sends the customer a quote for extra work (IN_PROGRESS, one pending at a time). */
export function useCreateQuote(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async (input: CreateQuoteInput) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/quotes`, { method: 'POST', ...json(input) })).data,
    onSuccess: store,
  });
}

export function useWithdrawQuote(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async (quoteId: string) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/quotes/${quoteId}/withdraw`, { method: 'POST' })).data,
    onSuccess: store,
  });
}

export function useResendOtp(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async () =>
      (await apiRequest<CompletionOtpSentResponse>(`${base(id)}/resend-otp`, { method: 'POST' })).data,
    onSuccess: (res) => store(res.job),
  });
}

export function useConfirmOtp(id: string) {
  const store = useJobCache(id);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (otp: string) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/confirm-otp`, { method: 'POST', ...json({ otp }) })).data,
    onSuccess: store,
    // A wrong code burns an attempt: refresh the counter
    onError: () => void qc.invalidateQueries({ queryKey: engineerKeys.job(id) }),
  });
}

/** Uploads one work photo: presign -> direct POST to S3 -> confirm (server checks the file). */
export async function uploadWorkPhoto(id: string, stage: WorkPhotoStage, file: File): Promise<EngineerJobDetail> {
  const presign = (
    await apiRequest<TicketPhotoUploadTicket>(`${base(id)}/photos/presign`, {
      method: 'POST',
      ...json({ stage, fileName: file.name || `${stage.toLowerCase()}.jpg`, mimeType: file.type, sizeBytes: file.size }),
    })
  ).data;
  const form = new FormData();
  Object.entries(presign.fields).forEach(([k, v]) => form.append(k, v));
  form.append('file', file);
  const res = await fetch(presign.uploadUrl, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Photo upload failed (${res.status})`);
  return (await apiRequest<EngineerJobDetail>(`${base(id)}/photos/${presign.photoId}/confirm`, { method: 'POST' })).data;
}

// -----------------------------------------------------------------------------
// Phase 4f: status-envelope senders (shared by live calls and the offline outbox)
// -----------------------------------------------------------------------------

/** What a queued action carries instead of the version (ADR 012). */
export interface ActionEnvelope {
  expectedFrom: TicketStatus;
  clientAt: string;
}

const ACTION_PATH: Record<Exclude<OfflineActionType, 'ADD_PHOTO'>, string> = {
  START_TRAVEL: 'start-travel',
  MARK_REACHED: 'reached',
  START_WORK: 'start-work',
  HOLD: 'hold',
  RESUME: 'resume',
  SUBMIT_COMPLETION: 'submit-completion',
  ADD_NOTE: 'notes',
};

export interface JobActionResult {
  job: EngineerJobDetail;
  /** SUBMIT_COMPLETION only. */
  otp?: { maskedPhone: string | null; devPreviewOtp?: string };
}

/**
 * Sends one field action with its clientActionId as the Idempotency-Key. The
 * body is identical on every attempt (live or replayed from the outbox), so a
 * retry after a lost response replays the first outcome instead of acting twice.
 */
export async function sendJobAction(
  ticketId: string,
  type: Exclude<OfflineActionType, 'ADD_PHOTO'>,
  payload: Record<string, unknown>,
  env: ActionEnvelope,
  clientActionId: string,
): Promise<JobActionResult> {
  const data = (
    await apiRequest<EngineerJobDetail | CompletionOtpSentResponse>(`${base(ticketId)}/${ACTION_PATH[type]}`, {
      method: 'POST',
      headers: { 'Idempotency-Key': clientActionId },
      ...json({ ...payload, ...env }),
    })
  ).data;
  if (type === 'SUBMIT_COMPLETION') {
    const r = data as CompletionOtpSentResponse;
    return { job: r.job, otp: { maskedPhone: r.maskedPhone, devPreviewOtp: r.devPreviewOtp } };
  }
  return { job: data as EngineerJobDetail };
}

/** Presign (with the capture envelope) and upload; returns the attachment id to confirm. */
export async function presignAndUploadPhoto(
  ticketId: string,
  stage: WorkPhotoStage,
  blob: Blob,
  name: string,
  env: ActionEnvelope,
): Promise<string> {
  const presign = (
    await apiRequest<TicketPhotoUploadTicket>(`${base(ticketId)}/photos/presign`, {
      method: 'POST',
      ...json({ stage, fileName: name, mimeType: blob.type, sizeBytes: blob.size, ...env }),
    })
  ).data;
  const form = new FormData();
  Object.entries(presign.fields).forEach(([k, v]) => form.append(k, v));
  form.append('file', blob, name);
  const res = await fetch(presign.uploadUrl, { method: 'POST', body: form });
  if (!res.ok) throw new PhotoUploadError(res.status);
  return presign.photoId;
}

export async function confirmPhoto(ticketId: string, photoId: string): Promise<EngineerJobDetail> {
  return (await apiRequest<EngineerJobDetail>(`${base(ticketId)}/photos/${photoId}/confirm`, { method: 'POST' })).data;
}

/** Storage refused the upload (an expired one-time URL): presign again on the next attempt. */
export class PhotoUploadError extends Error {
  constructor(public readonly status: number) {
    super(`Photo upload failed (${status})`);
    this.name = 'PhotoUploadError';
  }
}

/**
 * True when the call may still succeed later unchanged: no network, server or
 * proxy down, rate limit, expired upload URL, ended session. Anything else is
 * the server's answer (409 / 422 / 404 …) and is shown to the engineer instead.
 */
export function isRetryable(e: unknown): boolean {
  if (e instanceof PhotoUploadError) return true;
  // 401: the session ended (refresh failed); keep the work queued until the engineer signs in again
  if (e instanceof ApiClientError) {
    return e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
  }
  // fetch() itself failed (offline, DNS, connection reset)
  return e instanceof TypeError || (e instanceof Error && /network|fetch|load failed/i.test(e.message));
}

export async function fetchJobPhotoUrl(jobId: string, photoId: string): Promise<string> {
  return (await apiRequest<{ url: string; expiresInSeconds: number }>(`${base(jobId)}/photos/${photoId}/url`)).data.url;
}

/** Live job updates (assigned, cancelled, confirmed by the customer): refetch over REST. */
export function useLiveJobs(enabled: boolean, onUpdate?: (e: EngineerJobRealtimeEvent) => void): RealtimeStatus {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  useEffect(() => {
    if (!enabled) return;
    return connectRealtime({
      onStatus: setStatus,
      onReady: () => void qc.invalidateQueries({ queryKey: engineerKeys.jobs() }),
      events: {
        [REALTIME_EVENTS.engineerJobUpdated]: (payload) => {
          const e = payload as EngineerJobRealtimeEvent;
          void qc.invalidateQueries({ queryKey: engineerKeys.job(e.ticketId) });
          void qc.invalidateQueries({ queryKey: ['engineer', 'jobs', 'list'] });
          void qc.invalidateQueries({ queryKey: engineerKeys.stats });
          onUpdateRef.current?.(e);
        },
      },
    });
  }, [enabled, qc]);
  return enabled ? status : 'offline';
}

/** Browser GPS as a promise (high accuracy, 20 s timeout, no cached fix older than 30 s). */
export function getCurrentFix(): Promise<{ latitude: number; longitude: number; accuracyM: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This browser cannot share your location'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyM: Math.round(pos.coords.accuracy),
        }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Location permission is off. Allow location for this site and retry.'
              : 'Could not get your location. Move to open sky and retry.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}
