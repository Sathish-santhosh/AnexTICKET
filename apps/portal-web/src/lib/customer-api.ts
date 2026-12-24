'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import { useAuth } from '@/lib/auth-context';
import type {
  RaiseComplaintInput,
  RateTicketInput,
  CancelTicketInput,
  CreateTicketInput,
  CustomerCatalog,
  CustomerDeviceDto,
  CustomerDeviceInput,
  CustomerDeviceUpdateInput,
  CustomerProfileDto,
  CustomerProfileUpdateInput,
  CustomerSiteDto,
  CustomerSiteInput,
  CustomerSiteUpdateInput,
  CustomerTicketDetail,
  CustomerTicketSummary,
  DeviceImportResult,
  Paginated,
  ProductLine,
  SiteContactInput,
  TicketPhotoUploadTicket,
} from '@anexticket/shared';

/**
 * Phase 3 customer data layer: profile, sites, devices, catalog and service requests.
 * Every call goes through `apiRequest` (bearer token + silent refresh on 401).
 */

export type TicketListFilter = 'OPEN' | 'CLOSED' | 'ALL';
/** Search, product and site filters on top of the Open/Closed tab. */
export type TicketListExtraFilters = { q?: string; productLine?: ProductLine; siteId?: string };

export const customerKeys = {
  all: ['customer'] as const,
  profile: () => ['customer', 'profile'] as const,
  sites: () => ['customer', 'sites'] as const,
  devices: (siteId?: string) => ['customer', 'devices', siteId ?? 'all'] as const,
  catalog: () => ['customer', 'catalog'] as const,
  tickets: () => ['customer', 'tickets'] as const,
  ticketList: (status: TicketListFilter, page: number, pageSize: number, filters: TicketListExtraFilters = {}) =>
    ['customer', 'tickets', 'list', status, page, pageSize, filters] as const,
  ticket: (id: string) => ['customer', 'tickets', 'detail', id] as const,
};

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

// --- Profile ---------------------------------------------------------------

export function useCustomerProfile(enabled = true) {
  return useQuery({
    queryKey: customerKeys.profile(),
    queryFn: async () => (await apiRequest<CustomerProfileDto>('/customers/me')).data,
    enabled,
  });
}

export function useUpdateCustomerProfile() {
  const qc = useQueryClient();
  const { updateUser } = useAuth();
  return useMutation({
    mutationFn: async (input: CustomerProfileUpdateInput) =>
      (await apiRequest<CustomerProfileDto>('/customers/me', { method: 'PATCH', ...json(input) })).data,
    onSuccess: (profile) => {
      qc.setQueryData(customerKeys.profile(), profile);
      // the dashboard greeting and header read the auth profile, not this query
      updateUser({ fullName: profile.fullName });
    },
  });
}

// --- Sites & contacts --------------------------------------------------------

export function useCustomerSites(enabled = true) {
  return useQuery({
    queryKey: customerKeys.sites(),
    queryFn: async () => (await apiRequest<CustomerSiteDto[]>('/customers/me/sites')).data,
    enabled,
  });
}

function useSiteMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: customerKeys.sites() });
      void qc.invalidateQueries({ queryKey: ['customer', 'devices'] });
    },
  });
}

export function useCreateSite() {
  return useSiteMutation(async (input: CustomerSiteInput) =>
    (await apiRequest<CustomerSiteDto>('/customers/me/sites', { method: 'POST', ...json(input) })).data,
  );
}

export function useUpdateSite() {
  return useSiteMutation(async ({ siteId, input }: { siteId: string; input: CustomerSiteUpdateInput }) =>
    (await apiRequest<CustomerSiteDto>(`/customers/me/sites/${siteId}`, { method: 'PATCH', ...json(input) })).data,
  );
}

export function useArchiveSite() {
  return useSiteMutation(async (siteId: string) =>
    (await apiRequest<{ archived: true }>(`/customers/me/sites/${siteId}`, { method: 'DELETE' })).data,
  );
}

export function useAddSiteContact() {
  return useSiteMutation(async ({ siteId, input }: { siteId: string; input: SiteContactInput }) =>
    (await apiRequest<CustomerSiteDto>(`/customers/me/sites/${siteId}/contacts`, { method: 'POST', ...json(input) }))
      .data,
  );
}

export function useRemoveSiteContact() {
  return useSiteMutation(async ({ siteId, contactId }: { siteId: string; contactId: string }) =>
    (await apiRequest<unknown>(`/customers/me/sites/${siteId}/contacts/${contactId}`, { method: 'DELETE' })).data,
  );
}

// --- Devices -----------------------------------------------------------------

export function useCustomerDevices(siteId?: string, enabled = true) {
  return useQuery({
    queryKey: customerKeys.devices(siteId),
    queryFn: async () =>
      (
        await apiRequest<CustomerDeviceDto[]>(
          siteId ? `/customers/me/devices?siteId=${encodeURIComponent(siteId)}` : '/customers/me/devices',
        )
      ).data,
    enabled,
  });
}

export function useCreateDevice() {
  return useSiteMutation(async (input: CustomerDeviceInput) =>
    (await apiRequest<CustomerDeviceDto>('/customers/me/devices', { method: 'POST', ...json(input) })).data,
  );
}

export function useUpdateDevice() {
  return useSiteMutation(async ({ deviceId, input }: { deviceId: string; input: CustomerDeviceUpdateInput }) =>
    (await apiRequest<CustomerDeviceDto>(`/customers/me/devices/${deviceId}`, { method: 'PATCH', ...json(input) }))
      .data,
  );
}

export function useRemoveDevice() {
  return useSiteMutation(async (deviceId: string) =>
    (await apiRequest<{ removed: true }>(`/customers/me/devices/${deviceId}`, { method: 'DELETE' })).data,
  );
}

// --- Bulk product upload (.xlsx / .csv) -------------------------------------

const importRequest = async (file: File, dryRun: boolean) => {
  const body = new FormData();
  body.append('file', file);
  return (await apiRequest<DeviceImportResult>(`/customers/me/devices/import?dryRun=${dryRun}`, { method: 'POST', body })).data;
};

/** Checks the file and returns every row with its status; saves nothing. */
export function usePreviewDeviceImport() {
  return useMutation({ mutationFn: (file: File) => importRequest(file, true) });
}

/** Saves the valid rows of the file; rows with errors or duplicate serials are skipped. */
export function useCommitDeviceImport() {
  return useSiteMutation((file: File) => importRequest(file, false));
}

/** Excel template with the customer's own sites, device types and brands as dropdowns. */
export async function downloadDeviceImportTemplate(): Promise<void> {
  const t = (
    await apiRequest<{ fileName: string; contentBase64: string; mimeType: string }>('/customers/me/devices/import/template')
  ).data;
  const bytes = Uint8Array.from(atob(t.contentBase64), (c) => c.charCodeAt(0));
  saveBlob(new Blob([bytes], { type: t.mimeType }), t.fileName);
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Catalog (product lines, issue types, rate card) ------------------------

export function useCustomerCatalog(enabled = true) {
  return useQuery({
    queryKey: customerKeys.catalog(),
    queryFn: async () => (await apiRequest<CustomerCatalog>('/catalog')).data,
    enabled,
    staleTime: 10 * 60_000,
  });
}

// --- Service requests ----------------------------------------------------------

export function useMyTickets(
  status: TicketListFilter,
  page = 1,
  pageSize = 10,
  enabled = true,
  filters: TicketListExtraFilters = {},
) {
  return useQuery({
    queryKey: customerKeys.ticketList(status, page, pageSize, filters),
    queryFn: async () => {
      const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
      if (filters.q) params.set('q', filters.q);
      if (filters.productLine) params.set('productLine', filters.productLine);
      if (filters.siteId) params.set('siteId', filters.siteId);
      return (await apiRequest<Paginated<CustomerTicketSummary>>(`/tickets/my?${params.toString()}`)).data;
    },
    enabled,
    // Keep the old rows only while paging within the same filter; switching Open -> Closed
    // must show a loading state, not the previous filter's requests.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[3] === status ? prev : undefined),
  });
}

export function useMyTicket(ticketId: string, enabled = true) {
  return useQuery({
    queryKey: customerKeys.ticket(ticketId),
    queryFn: async () => (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}`)).data,
    enabled: enabled && Boolean(ticketId),
  });
}

function newIdempotencyKey(): string {
  return `web-${crypto.randomUUID()}`;
}

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    /** The same key is reused if React Query retries, so a request is never raised twice. */
    mutationFn: async ({ input, idempotencyKey }: { input: CreateTicketInput; idempotencyKey: string }) =>
      (
        await apiRequest<CustomerTicketDetail>('/tickets', {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          ...json(input),
        })
      ).data,
    onSuccess: (ticket) => {
      qc.setQueryData(customerKeys.ticket(ticket.id), ticket);
      void qc.invalidateQueries({ queryKey: customerKeys.tickets() });
      void qc.invalidateQueries({ queryKey: customerKeys.sites() });
    },
  });
}

export { newIdempotencyKey };

export function useCancelTicket(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CancelTicketInput) =>
      (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/cancel`, { method: 'POST', ...json(input) })).data,
    onSuccess: (ticket) => {
      qc.setQueryData(customerKeys.ticket(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: customerKeys.tickets() });
    },
  });
}

/**
 * Uploads one issue photo: presign -> direct POST to S3 -> confirm (server checks the file).
 * Returns the refreshed request.
 */
export async function uploadTicketPhoto(ticketId: string, file: File): Promise<CustomerTicketDetail> {
  const presign = (
    await apiRequest<TicketPhotoUploadTicket>(`/tickets/${ticketId}/photos/presign`, {
      method: 'POST',
      ...json({ fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
    })
  ).data;

  const form = new FormData();
  Object.entries(presign.fields).forEach(([k, v]) => form.append(k, v));
  form.append('file', file);
  const res = await fetch(presign.uploadUrl, { method: 'POST', body: form });
  if (!res.ok) {
    throw new Error(`Photo upload failed (${res.status})`);
  }

  return (
    await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/photos/${presign.photoId}/confirm`, {
      method: 'POST',
    })
  ).data;
}

/**
 * Uploads photos one by one. `onUploaded` fires per finished file so the caller can drop it
 * from the picker: after a partial failure, a retry must not send the already-uploaded ones again.
 */
export function useUploadTicketPhotos(ticketId: string, onUploaded?: (file: File) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (files: File[]) => {
      let latest: CustomerTicketDetail | null = null;
      for (const file of files) {
        latest = await uploadTicketPhoto(ticketId, file);
        onUploaded?.(file);
      }
      return latest;
    },
    onSettled: (ticket) => {
      if (ticket) qc.setQueryData(customerKeys.ticket(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: customerKeys.ticket(ticketId) });
    },
  });
}

/** Confirms the engineer finished, with the completion OTP from SMS (PENDING_CONFIRMATION -> COMPLETED). */
export function useConfirmCompletion(ticketId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (otp: string) =>
      (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/confirm-completion`, { method: 'POST', ...json({ otp }) }))
        .data,
    onSuccess: (ticket) => {
      qc.setQueryData(customerKeys.ticket(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: customerKeys.tickets() });
    },
    // A wrong code uses up an attempt: refresh the counter
    onError: () => void qc.invalidateQueries({ queryKey: customerKeys.ticket(ticketId) }),
  });
}

function useTicketMutation<TVars>(ticketId: string, request: (vars: TVars) => Promise<CustomerTicketDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (ticket) => {
      qc.setQueryData(customerKeys.ticket(ticketId), ticket);
      void qc.invalidateQueries({ queryKey: customerKeys.tickets() });
    },
    // A quote may have been answered or withdrawn meanwhile
    onError: () => void qc.invalidateQueries({ queryKey: customerKeys.ticket(ticketId) }),
  });
}

/** Approves the engineer's quote for extra work. */
export function useApproveQuote(ticketId: string) {
  return useTicketMutation(ticketId, async (quoteId: string) =>
    (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/quotes/${quoteId}/approve`, { method: 'POST' })).data,
  );
}

export function useRejectQuote(ticketId: string) {
  return useTicketMutation(ticketId, async ({ quoteId, reason }: { quoteId: string; reason: string }) =>
    (
      await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/quotes/${quoteId}/reject`, {
        method: 'POST',
        ...json({ reason }),
      })
    ).data,
  );
}

/** Rates the service 1–5, which closes the request. */
export function useRateTicket(ticketId: string) {
  return useTicketMutation(ticketId, async (input: RateTicketInput) =>
    (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/rate`, { method: 'POST', ...json(input) })).data,
  );
}

/** Phase 4f: raises a complaint on the request (AnexSECURE support answers it). */
export function useRaiseComplaint(ticketId: string) {
  return useTicketMutation(ticketId, async (input: RaiseComplaintInput) =>
    (await apiRequest<CustomerTicketDetail>(`/tickets/${ticketId}/complaints`, { method: 'POST', ...json(input) })).data,
  );
}

export async function fetchTicketPhotoUrl(ticketId: string, photoId: string): Promise<string> {
  return (await apiRequest<{ url: string; expiresInSeconds: number }>(`/tickets/${ticketId}/photos/${photoId}/url`))
    .data.url;
}
