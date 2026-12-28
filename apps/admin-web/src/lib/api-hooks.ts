'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AdminEngineerDetail,
  AdminUserDetail,
  AdminUserRow,
  AdminUsersSummary,
  AuditLogRow,
  AuditSummary,
  AdminGeoOverviewData,
  AdminPartnerRow,
  EngineerRow,
  CompletePartnerRegistrationResponseData,
  OnboardingSessionData,
  PartnerCoverageRow,
  PartnerDocumentRow,
  PartnerDossierData,
  PartnerFinancialMaskedView,
  PartnerRegistrationCheckResult,
  PresignedPostPayload,
  SavePartnerDraftResponseData,
  StagingPresignedPostPayload,
  VerificationCheckRow,
  VerifiedStagedDocument,
} from '@anexticket/shared';
import { apiRequest, checkApiReady, queryKeys } from '@anexticket/api-client';

export interface OverviewResponse {
  counts: {
    users: number;
    activePartners: number;
    serviceCategories: number;
    issueTypes: number;
    pincodesLoaded: number;
    auditRecords: number;
  };
  recentAudits: Array<{
    id: string;
    action: string;
    entity: string;
    entityId: string | null;
    createdAt: string;
    actor: { fullName: string; userType: string } | null;
  }>;
}

export interface SettingItem {
  key: string;
  description: string | null;
  value: Record<string, unknown>;
  version: number;
}

export interface MasterDataResponse {
  slaPolicies: Array<{
    id: string;
    priority: string;
    assignWithinMinutes: number;
    reachWithinMinutes: number;
    completeWithinMinutes: number;
    reminderAfterMinutes: number;
    escalateAfterMinutes: number;
    calendar: string;
  }>;
  dispatchPolicies: Array<{
    id: string;
    waveNo: number;
    minRadiusKm: number;
    maxRadiusKm: number;
    maxPartners: number;
    windowMinutes: number;
  }>;
  settings: SettingItem[];
}

/** @deprecated use AuditLogRow from @anexticket/shared */
export type AuditRow = AuditLogRow;

/** @deprecated use AdminUserRow from @anexticket/shared */
export type UserRow = AdminUserRow;

export function useApiHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health.ready,
    queryFn: checkApiReady,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}

export function useAdminOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.admin.overview,
    queryFn: async () => (await apiRequest<OverviewResponse>('/admin/overview')).data,
    enabled,
  });
}

export function useAdminGeoOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'overview', 'maps'] as const,
    queryFn: async () => (await apiRequest<AdminGeoOverviewData>('/admin/overview/maps')).data,
    enabled,
    staleTime: 60_000,
  });
}

export function useMasterDataQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.settings.masterData,
    queryFn: async () => (await apiRequest<MasterDataResponse>('/settings/master-data')).data,
    enabled,
  });
}

export interface PagedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface AuditFilters {
  q?: string;
  group?: string;
  entity?: string;
  from?: string;
  to?: string;
}

export function useAuditLogsQuery(filters: AuditFilters, page = 1, limit = 10, enabled = true) {
  const params: Record<string, string> = { page: String(page), limit: String(limit) };
  for (const [k, v] of Object.entries(filters)) if (v && v.trim()) params[k] = v.trim();
  const qs = new URLSearchParams(params).toString();

  return useQuery({
    queryKey: ['admin', 'audit-logs', qs] as const,
    queryFn: async (): Promise<PagedResult<AuditLogRow>> => {
      const res = await apiRequest<AuditLogRow[]>(`/admin/audit-logs?${qs}`);
      return {
        items: res.data,
        page: res.meta?.page ?? page,
        limit: res.meta?.limit ?? limit,
        total: res.meta?.total ?? res.data.length,
      };
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useAuditSummaryQuery(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'audit-logs', 'summary'] as const,
    queryFn: async () => (await apiRequest<AuditSummary>('/admin/audit-logs/summary')).data,
    enabled,
    staleTime: 30_000,
  });
}

export function useVerifyAuditChainMutation() {
  return useMutation({
    mutationFn: async () =>
      (await apiRequest<{ valid: boolean; checked: number; brokenAtId?: string }>('/admin/audit-logs/verify')).data,
  });
}

export interface UserFilters {
  q?: string;
  group?: string;
  status?: string;
}

export function useAdminUsersQuery(filters: UserFilters, page = 1, limit = 10, enabled = true) {
  const params: Record<string, string> = { page: String(page), limit: String(limit) };
  for (const [k, v] of Object.entries(filters)) if (v && v.trim()) params[k] = v.trim();
  const qs = new URLSearchParams(params).toString();
  return useQuery({
    queryKey: ['admin', 'users', 'list', qs] as const,
    queryFn: async (): Promise<PagedResult<AdminUserRow>> => {
      const res = await apiRequest<AdminUserRow[]>(`/admin/users?${qs}`);
      return {
        items: res.data,
        page: res.meta?.page ?? page,
        limit: res.meta?.limit ?? limit,
        total: res.meta?.total ?? res.data.length,
      };
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useAdminUsersSummaryQuery(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'users', 'summary'] as const,
    queryFn: async () => (await apiRequest<AdminUsersSummary>('/admin/users/summary')).data,
    enabled,
    staleTime: 30_000,
  });
}

export function useAdminUserDetailQuery(userId: string | null) {
  return useQuery({
    queryKey: ['admin', 'users', 'detail', userId] as const,
    queryFn: async () => (await apiRequest<AdminUserDetail>(`/admin/users/${userId}`)).data,
    enabled: Boolean(userId),
  });
}

function useUserAction<TVars>(path: (v: TVars) => string, body?: (v: TVars) => unknown) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: TVars) =>
      (
        await apiRequest(path(vars), {
          method: 'POST',
          ...(body ? { body: JSON.stringify(body(vars)) } : {}),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export const useRevokeUserSessionsMutation = () =>
  useUserAction<string>((id) => `/admin/users/${id}/revoke-sessions`);
export const useUnlockUserMutation = () => useUserAction<string>((id) => `/admin/users/${id}/unlock`);

export function useSuspendUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) =>
      (
        await apiRequest(`/admin/users/${userId}/suspend`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useReactivateUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      (await apiRequest(`/admin/users/${userId}/reactivate`, { method: 'POST' })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useUpdateSettingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: Record<string, unknown> }) =>
      (
        await apiRequest(`/admin/settings/${key}`, {
          method: 'PUT',
          body: JSON.stringify({ value }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.settings.masterData });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export interface PincodeRow {
  pincode: string;
  officeName: string;
  district: string;
  state: string;
  stateCode?: string;
  latitude: number | null;
  longitude: number | null;
  block?: string | null;
  division?: string | null;
  branchType?: string | null;
  deliveryStatus?: string | null;
  source?: 'DB_CACHE' | 'INDIA_POST_LIVE';
}

export function usePincodeSearchQuery(query: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.geo.pincodes(query),
    queryFn: async () =>
      (await apiRequest<PincodeRow[]>(`/geo/pincodes?q=${encodeURIComponent(query.trim())}`)).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function usePublicPincodeLookupQuery(pincode: string, enabled = true) {
  const clean = pincode.trim();
  const isValid = /^\d{6}$/.test(clean);
  return useQuery({
    queryKey: ['geo', 'public', 'pincode', clean] as const,
    queryFn: async () =>
      (await apiRequest<PincodeRow[]>(`/geo/public/pincodes/${clean}`, {}, false)).data,
    enabled: enabled && isValid,
    staleTime: 10 * 60_000,
    retry: 1,
  });
}

export function useAdminPartnersQuery(status = 'ALL', enabled = true) {
  const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  return useQuery({
    queryKey: ['admin', 'partners', status] as const,
    queryFn: async () =>
      (
        await apiRequest<{
          items: AdminPartnerRow[];
          pendingCount: number;
          infoRequestedCount?: number;
        }>(`/admin/partners${qs}`)
      ).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export interface PartnerTierRow {
  code: string;
  name: string;
  description: string | null;
  defaultMaxOpenTickets: number;
  defaultMaxRadiusKm: number;
}

export function usePartnerTiersQuery(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'partner-tiers'] as const,
    queryFn: async () => (await apiRequest<PartnerTierRow[]>('/admin/partner-tiers')).data,
    enabled,
    staleTime: 60_000,
  });
}

export function useAdminPartnerDossierQuery(partnerId: string, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'partners', 'dossier', partnerId] as const,
    queryFn: async () => (await apiRequest<PartnerDossierData>(`/admin/partners/${partnerId}`)).data,
    enabled: enabled && Boolean(partnerId),
  });
}

export function useAdminPartnerFinancialsQuery(partnerId: string, enabled = false) {
  return useQuery({
    queryKey: ['admin', 'partners', 'financials', partnerId] as const,
    queryFn: async () =>
      (await apiRequest<PartnerFinancialMaskedView | null>(`/admin/partners/${partnerId}/financials`))
        .data,
    enabled: enabled && Boolean(partnerId),
    retry: false,
  });
}

function invalidatePartnerQueries(qc: ReturnType<typeof useQueryClient>, partnerId?: string) {
  void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
  if (partnerId) {
    void qc.invalidateQueries({ queryKey: ['admin', 'partners', 'dossier', partnerId] });
    void qc.invalidateQueries({ queryKey: ['admin', 'partners', 'financials', partnerId] });
  }
  void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
  void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
}

export function useReviewFinancialsMutation(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      decision: 'APPROVED' | 'REJECTED';
      reviewNotes?: string;
      extractedFiguresJson?: Record<string, unknown>;
    }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/financials/review`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => invalidatePartnerQueries(qc, partnerId),
  });
}

export function useRunKybChecksMutation(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (checkTypes?: string[]) =>
      (
        await apiRequest<VerificationCheckRow[]>(`/admin/partners/${partnerId}/kyb/run`, {
          method: 'POST',
          body: JSON.stringify(checkTypes?.length ? { checkTypes } : {}),
        })
      ).data,
    onSuccess: () => invalidatePartnerQueries(qc, partnerId),
  });
}

export function useRequestPartnerInfoMutation(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (message: string) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/request-info`, {
          method: 'POST',
          body: JSON.stringify({ message }),
        })
      ).data,
    onSuccess: () => invalidatePartnerQueries(qc, partnerId),
  });
}

export function useSuspendPartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ partnerId, reason }: { partnerId: string; reason: string }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/suspend`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        })
      ).data,
    onSuccess: (_data, vars) => invalidatePartnerQueries(qc, vars.partnerId),
  });
}

export function useReactivatePartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (partnerId: string) =>
      (await apiRequest(`/admin/partners/${partnerId}/reactivate`, { method: 'POST' })).data,
    onSuccess: (_data, partnerId) => invalidatePartnerQueries(qc, partnerId),
  });
}

export function useAssignPartnerTierMutation(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      tier: string;
      maxOpenTickets?: number;
      maxRadiusKm?: number;
    }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/tier`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => invalidatePartnerQueries(qc, partnerId),
  });
}

export function useReviewPartnerDocumentMutation(partnerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      docId,
      decision,
      rejectionReason,
    }: {
      docId: string;
      decision: 'APPROVED' | 'REJECTED';
      rejectionReason?: string;
    }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/documents/${docId}/review`, {
          method: 'POST',
          body: JSON.stringify({ decision, rejectionReason }),
        })
      ).data,
    onSuccess: () => invalidatePartnerQueries(qc, partnerId),
  });
}

export async function getAdminPartnerDocDownloadUrl(partnerId: string, docId: string) {
  return (
    await apiRequest<{ url: string; expiresInSeconds: number }>(
      `/admin/partners/${partnerId}/documents/${docId}/download`,
    )
  ).data;
}

export function useAdminEngineersQuery(status = 'ALL', enabled = true) {
  const qs = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  return useQuery({
    queryKey: ['admin', 'engineers', status] as const,
    queryFn: async () => (await apiRequest<EngineerRow[]>(`/admin/engineers${qs}`)).data,
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useAdminEngineerDetailQuery(engineerId: string | null) {
  return useQuery({
    queryKey: ['admin', 'engineers', 'detail', engineerId] as const,
    queryFn: async () => (await apiRequest<AdminEngineerDetail>(`/admin/engineers/${engineerId}`)).data,
    enabled: Boolean(engineerId),
  });
}

export function useVerifyEngineerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      engineerId,
      decision,
      rejectionReason,
    }: {
      engineerId: string;
      decision: 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
      rejectionReason?: string;
    }) =>
      (
        await apiRequest<EngineerRow>(`/admin/engineers/${engineerId}/verify`, {
          method: 'POST',
          body: JSON.stringify({ decision, rejectionReason }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'engineers'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'partners', 'dossier'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Partner Self Desk (/partner/me/*)
// ---------------------------------------------------------------------------

export function usePartnerSelfDossierQuery(enabled = true) {
  return useQuery({
    queryKey: ['partner', 'me', 'dossier'] as const,
    queryFn: async () => (await apiRequest<PartnerDossierData>('/partner/me/dossier')).data,
    enabled,
  });
}

export function usePartnerAddCoverageMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { pincode: string; radiusKm: number; label?: string }) =>
      (
        await apiRequest<PartnerCoverageRow>('/partner/me/coverage', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dossier'] });
    },
  });
}

export function usePartnerRemoveCoverageMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (coverageId: string) =>
      (await apiRequest(`/partner/me/coverage/${coverageId}`, { method: 'DELETE' })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dossier'] });
    },
  });
}

export function usePartnerUpdateServicesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (services: Array<{ serviceCategoryCode: string; experienceYears: number; notes?: string }>) =>
      (
        await apiRequest('/partner/me/services', {
          method: 'PUT',
          body: JSON.stringify({ services }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dossier'] });
    },
  });
}

export function usePartnerCreateEngineerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Record<string, unknown>) =>
      (
        await apiRequest<EngineerRow>('/partner/me/engineers', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dossier'] });
    },
  });
}

export async function uploadFileToPresignedPost(
  presigned: Pick<PresignedPostPayload, 'uploadUrl' | 'fields'>,
  file: File,
): Promise<void> {
  const form = new FormData();
  for (const [k, v] of Object.entries(presigned.fields)) {
    form.append(k, v);
  }
  form.append('file', file);
  const res = await fetch(presigned.uploadUrl, { method: 'POST', body: form });
  if (!res.ok) {
    throw new Error(`Storage upload failed (${res.status}). Check file size/type and retry.`);
  }
}

export async function partnerUploadDocument(
  file: File,
  meta: { docType: string; docNumberMasked?: string; expiresAt?: string },
): Promise<PartnerDocumentRow> {
  const presigned = (
    await apiRequest<PresignedPostPayload>('/partner/me/documents/presign', {
      method: 'POST',
      body: JSON.stringify({
        docType: meta.docType,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        ...(meta.docNumberMasked ? { docNumberMasked: meta.docNumberMasked } : {}),
        ...(meta.expiresAt ? { expiresAt: meta.expiresAt } : {}),
      }),
    })
  ).data;
  await uploadFileToPresignedPost(presigned, file);
  return (
    await apiRequest<PartnerDocumentRow>('/partner/me/documents/confirm', {
      method: 'POST',
      body: JSON.stringify({ documentId: presigned.documentId }),
    })
  ).data;
}

export async function partnerUploadEngineerDocument(
  engineerId: string,
  file: File,
  meta: { docType: string; numberLast4?: string; expiresAt?: string },
): Promise<void> {
  const presigned = (
    await apiRequest<PresignedPostPayload>(`/partner/me/engineers/${engineerId}/documents/presign`, {
      method: 'POST',
      body: JSON.stringify({
        docType: meta.docType,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        ...(meta.numberLast4 ? { numberLast4: meta.numberLast4 } : {}),
        ...(meta.expiresAt ? { expiresAt: meta.expiresAt } : {}),
      }),
    })
  ).data;
  await uploadFileToPresignedPost(presigned, file);
  await apiRequest(`/partner/me/engineers/${engineerId}/documents/confirm`, {
    method: 'POST',
    body: JSON.stringify({ documentId: presigned.documentId }),
  });
}

export async function getPartnerSelfDocDownloadUrl(docId: string) {
  return (
    await apiRequest<{ url: string; expiresInSeconds: number }>(
      `/partner/me/documents/${docId}/download`,
    )
  ).data;
}

// ---------------------------------------------------------------------------
// Scoped Unapproved Applicant Onboarding (/partner-onboarding/*)
// ---------------------------------------------------------------------------

export async function onboardingRequest<T>(
  path: string,
  token: string | null,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await apiRequest<T>(
    `/partner-onboarding${path}`,
    {
      ...options,
      headers,
    },
    false,
  );
  return res.data;
}

export function startOnboardingSession(email: string, password: string) {
  return onboardingRequest<OnboardingSessionData>('/session', null, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function savePartnerDraft(payload: Record<string, unknown>) {
  return onboardingRequest<SavePartnerDraftResponseData>('/draft', null, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function checkPartnerRegistration(payload: {
  email: string;
  phone: string;
  gstin?: string;
  pan?: string;
  companyName?: string;
}) {
  return onboardingRequest<PartnerRegistrationCheckResult>('/check', null, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function stagingUploadAndVerifyDocument(
  file: File,
  meta: { docType: string; docNumberMasked?: string; expiresAt?: string },
): Promise<VerifiedStagedDocument> {
  const presigned = await onboardingRequest<StagingPresignedPostPayload>(
    '/staging/presign',
    null,
    {
      method: 'POST',
      body: JSON.stringify({
        docType: meta.docType,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        ...(meta.docNumberMasked ? { docNumberMasked: meta.docNumberMasked } : {}),
        ...(meta.expiresAt ? { expiresAt: meta.expiresAt } : {}),
      }),
    },
  );
  await uploadFileToPresignedPost(presigned, file);
  return onboardingRequest<VerifiedStagedDocument>('/staging/verify', null, {
    method: 'POST',
    body: JSON.stringify({ stagingToken: presigned.stagingToken }),
  });
}

export function submitCompletePartnerRegistration(payload: Record<string, unknown>) {
  return onboardingRequest<CompletePartnerRegistrationResponseData>('/register-complete', null, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function onboardingUploadDocument(
  token: string,
  file: File,
  meta: { docType: string; docNumberMasked?: string; expiresAt?: string },
): Promise<PartnerDocumentRow> {
  const presigned = await onboardingRequest<PresignedPostPayload>('/documents/presign', token, {
    method: 'POST',
    body: JSON.stringify({
      docType: meta.docType,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      ...(meta.docNumberMasked ? { docNumberMasked: meta.docNumberMasked } : {}),
      ...(meta.expiresAt ? { expiresAt: meta.expiresAt } : {}),
    }),
  });
  await uploadFileToPresignedPost(presigned, file);
  return onboardingRequest<PartnerDocumentRow>('/documents/confirm', token, {
    method: 'POST',
    body: JSON.stringify({ documentId: presigned.documentId }),
  });
}

/** Add Partner wizard follow-ups (admin on behalf of a just-created partner). */
export async function adminAddPartnerCoverage(partnerId: string, input: { pincode: string; radiusKm: number }) {
  return (
    await apiRequest(`/admin/partners/${partnerId}/coverage`, { method: 'POST', body: JSON.stringify(input) })
  ).data;
}

export async function adminSavePartnerFinancials(partnerId: string, input: Record<string, unknown>) {
  return (
    await apiRequest(`/admin/partners/${partnerId}/financials`, { method: 'PUT', body: JSON.stringify(input) })
  ).data;
}

export async function adminUploadPartnerDocument(
  partnerId: string,
  file: File,
  meta: { docType: string; docNumberMasked?: string },
): Promise<PartnerDocumentRow> {
  const presigned = (
    await apiRequest<PresignedPostPayload>(`/admin/partners/${partnerId}/documents/presign`, {
      method: 'POST',
      body: JSON.stringify({
        docType: meta.docType,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        ...(meta.docNumberMasked ? { docNumberMasked: meta.docNumberMasked } : {}),
      }),
    })
  ).data;
  await uploadFileToPresignedPost(presigned, file);
  return (
    await apiRequest<PartnerDocumentRow>(`/admin/partners/${partnerId}/documents/confirm`, {
      method: 'POST',
      body: JSON.stringify({ documentId: presigned.documentId }),
    })
  ).data;
}

export function useCreatePartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Record<string, unknown>) =>
      (
        await apiRequest<AdminPartnerRow>('/admin/partners', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useApprovePartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      partnerId,
      tier = 'C',
      maxOpenTickets = 10,
      maxRadiusKm,
    }: {
      partnerId: string;
      tier?: string;
      maxOpenTickets?: number;
      maxRadiusKm?: number;
    }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/approve`, {
          method: 'POST',
          body: JSON.stringify({ tier, maxOpenTickets, maxRadiusKm }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}

export function useRejectPartnerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ partnerId, reason }: { partnerId: string; reason: string }) =>
      (
        await apiRequest(`/admin/partners/${partnerId}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partners'] });
      void qc.invalidateQueries({ queryKey: queryKeys.admin.overview });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
  });
}
