'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import {
  REALTIME_EVENTS,
  type CompletionOtpSentResponse,
  type CreateQuoteInput,
  type EngineerJobDetail,
  type EngineerJobRealtimeEvent,
  type EngineerJobSummary,
  type HoldJobInput,
  type MarkReachedInput,
  type Paginated,
  type SubmitCompletionInput,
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
  jobList: (status: JobListFilter, page: number) => ['engineer', 'jobs', 'list', status, page] as const,
  job: (id: string) => ['engineer', 'jobs', 'detail', id] as const,
};

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });
const base = (id: string) => `/engineer/me/jobs/${id}`;

export function useMyJobs(status: JobListFilter, page = 1, enabled = true) {
  return useQuery({
    queryKey: engineerKeys.jobList(status, page),
    queryFn: async () =>
      (await apiRequest<Paginated<EngineerJobSummary>>(`/engineer/me/jobs?status=${status}&page=${page}&pageSize=25`)).data,
    enabled,
    placeholderData: (prev) => prev,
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

type Step = 'start-travel' | 'start-work' | 'resume';

/** Plain status steps that take only the version the engineer was looking at. */
export function useJobStep(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async ({ step, expectedVersion }: { step: Step; expectedVersion: number }) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/${step}`, { method: 'POST', ...json({ expectedVersion }) })).data,
    onSuccess: store,
  });
}

export function useMarkReached(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async (input: MarkReachedInput) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/reached`, { method: 'POST', ...json(input) })).data,
    onSuccess: store,
  });
}

export function useHoldJob(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async (input: HoldJobInput) =>
      (await apiRequest<EngineerJobDetail>(`${base(id)}/hold`, { method: 'POST', ...json(input) })).data,
    onSuccess: store,
  });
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

export function useSubmitCompletion(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async (input: SubmitCompletionInput) =>
      (await apiRequest<CompletionOtpSentResponse>(`${base(id)}/submit-completion`, { method: 'POST', ...json(input) }))
        .data,
    onSuccess: (res) => store(res.job),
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
async function uploadWorkPhoto(id: string, stage: WorkPhotoStage, file: File): Promise<EngineerJobDetail> {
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

export function useUploadWorkPhotos(id: string) {
  const store = useJobCache(id);
  return useMutation({
    mutationFn: async ({ stage, files }: { stage: WorkPhotoStage; files: File[] }) => {
      let latest: EngineerJobDetail | null = null;
      for (const f of files) latest = await uploadWorkPhoto(id, stage, f);
      return latest;
    },
    onSuccess: (job) => {
      if (job) store(job);
    },
  });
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
