'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@anexticket/api-client';
import type {
  ControlCentreDto,
  CoverageGapDto,
  AddServiceRangeInput,
  CreateHolidayInput,
  CreateTierInput,
  CreateIssueTypeInput,
  CreateProductLineInput,
  CreateReportInput,
  OpsDashboardDto,
  OpsTrendDto,
  TrendBucket,
  OpsMapDto,
  OpsSettingsDto,
  PartnerScorecardDto,
  PartnerTier,
  Priority,
  ReportJobDto,
  ScoreBand,
  ScorecardListDto,
  TicketMapDto,
  UpdateIssueTypeInput,
  UpdateProductLineInput,
  UpdateSlaPolicyInput,
  UpdateTemplateInput,
  UpdateTierInput,
} from '@anexticket/shared';

/** Phase 5: control centre, dashboards, scorecards, reports and settings screens. */

export const opsKeys = {
  controlCentre: ['admin', 'ops', 'control-centre'] as const,
  summary: (days: number) => ['admin', 'ops', 'summary', days] as const,
  map: ['admin', 'ops', 'map'] as const,
  ticketPins: ['admin', 'ops', 'ticket-pins'] as const,
  gaps: (days: number) => ['admin', 'ops', 'gaps', days] as const,
  trend: (bucket: string) => ['admin', 'ops', 'trend', bucket] as const,
  scorecards: (band: string, q: string) => ['admin', 'ops', 'scorecards', band, q] as const,
  myScorecard: ['partner', 'scorecard'] as const,
  reports: ['admin', 'ops', 'reports'] as const,
  settings: ['admin', 'ops', 'settings'] as const,
};

const get = async <T>(path: string) => (await apiRequest<T>(path)).data;
const send = async <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) =>
  (await apiRequest<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).data;

export function useControlCentreQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.controlCentre,
    queryFn: () => get<ControlCentreDto>('/admin/control-centre'),
    enabled,
    // Realtime events refresh it too; this catches clocks running out with no event
    refetchInterval: 60_000,
  });
}

export function useOpsSummaryQuery(days: number, enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.summary(days),
    queryFn: () => get<OpsDashboardDto>(`/admin/dashboard/summary?days=${days}`),
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useOpsTrendQuery(bucket: TrendBucket, enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.trend(bucket),
    queryFn: () => get<OpsTrendDto>(`/admin/dashboard/trend?bucket=${bucket}`),
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useOpsMapQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.map,
    queryFn: () => get<OpsMapDto>('/admin/dashboard/map'),
    enabled,
    refetchInterval: 120_000,
  });
}

/** Open tickets at their site + 5 nearest approved partners (linked dashboard maps). */
export function useTicketPinsQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.ticketPins,
    queryFn: () => get<TicketMapDto>('/admin/dashboard/ticket-pins'),
    enabled,
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });
}

export function useCoverageGapsQuery(days: number, enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.gaps(days),
    queryFn: () => get<CoverageGapDto[]>(`/admin/dashboard/coverage-gaps?days=${days}`),
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useScorecardsQuery(band: ScoreBand | 'ALL', q: string, enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.scorecards(band, q),
    queryFn: () => {
      const p = new URLSearchParams({ band });
      if (q) p.set('q', q);
      return get<ScorecardListDto>(`/admin/partner-scorecards?${p.toString()}`);
    },
    enabled,
    placeholderData: (prev) => prev,
  });
}

export function useRecomputeScorecards() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => send<{ partners: number }>('/admin/partner-scorecards/recompute', 'POST'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin', 'ops', 'scorecards'] }),
  });
}

export function useMyScorecardQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.myScorecard,
    queryFn: () => get<PartnerScorecardDto>('/partner/me/scorecard'),
    enabled,
    retry: false,
  });
}

export function useReportsQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.reports,
    queryFn: () => get<ReportJobDto[]>('/admin/reports'),
    enabled,
    // Poll only while something is still being built
    refetchInterval: (query) =>
      query.state.data?.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING') ? 3_000 : false,
  });
}

export function useCreateReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReportInput) => send<ReportJobDto>('/admin/reports', 'POST', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: opsKeys.reports }),
  });
}

/** Fetches a short-lived link and starts the download. */
export function useDownloadReport() {
  return useMutation({
    mutationFn: async (id: string) => {
      const link = await get<{ url: string }>(`/admin/reports/${id}/download`);
      window.location.assign(link.url);
      return link;
    },
  });
}

export function useOpsSettingsQuery(enabled: boolean) {
  return useQuery({
    queryKey: opsKeys.settings,
    queryFn: () => get<OpsSettingsDto>('/admin/ops-settings'),
    enabled,
  });
}

function useSettingsMutation<TVars>(request: (vars: TVars) => Promise<OpsSettingsDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      qc.setQueryData(opsKeys.settings, data);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'ops', 'control-centre'] });
      // Product pickers everywhere read the public catalogue
      void qc.invalidateQueries({ queryKey: ['catalog', 'product-lines'] });
      void qc.invalidateQueries({ queryKey: ['catalog', 'service-ranges'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'partner-tiers'] });
    },
  });
}

export const useUpdateSlaPolicy = () =>
  useSettingsMutation(({ priority, input }: { priority: Priority; input: UpdateSlaPolicyInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/sla-policies/${priority}`, 'PUT', input),
  );

export const useAddHoliday = () =>
  useSettingsMutation((input: CreateHolidayInput) => send<OpsSettingsDto>('/admin/ops-settings/holidays', 'POST', input));

export const useRemoveHoliday = () =>
  useSettingsMutation((id: string) => send<OpsSettingsDto>(`/admin/ops-settings/holidays/${id}`, 'DELETE'));

export const useUpdateTier = () =>
  useSettingsMutation(({ code, input }: { code: string; input: UpdateTierInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/tiers/${code}`, 'PUT', input),
  );

export const useUpdateTemplate = () =>
  useSettingsMutation(({ id, input }: { id: string; input: UpdateTemplateInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/templates/${id}`, 'PUT', input),
  );

export const useUpdateRules = () =>
  useSettingsMutation(({ key, value }: { key: string; value: Record<string, unknown> }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/rules/${key}`, 'PUT', { value }),
  );

// Products (product lines) and their issue types
export const useAddProductLine = () =>
  useSettingsMutation((input: CreateProductLineInput) => send<OpsSettingsDto>('/admin/ops-settings/product-lines', 'POST', input));

export const useUpdateProductLine = () =>
  useSettingsMutation(({ code, input }: { code: string; input: UpdateProductLineInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/product-lines/${encodeURIComponent(code)}`, 'PUT', input),
  );

export const useRemoveProductLine = () =>
  useSettingsMutation((code: string) => send<OpsSettingsDto>(`/admin/ops-settings/product-lines/${encodeURIComponent(code)}`, 'DELETE'));

export const useAddIssueType = () =>
  useSettingsMutation(({ line, input }: { line: string; input: CreateIssueTypeInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/product-lines/${encodeURIComponent(line)}/issue-types`, 'POST', input),
  );

export const useUpdateIssueType = () =>
  useSettingsMutation(({ code, input }: { code: string; input: UpdateIssueTypeInput }) =>
    send<OpsSettingsDto>(`/admin/ops-settings/issue-types/${encodeURIComponent(code)}`, 'PUT', input),
  );

export const useRemoveIssueType = () =>
  useSettingsMutation((code: string) => send<OpsSettingsDto>(`/admin/ops-settings/issue-types/${encodeURIComponent(code)}`, 'DELETE'));

// Partner tiers and service range options
export const useAddTier = () =>
  useSettingsMutation((input: CreateTierInput) => send<OpsSettingsDto>('/admin/ops-settings/tiers', 'POST', input));

export const useRemoveTier = () =>
  useSettingsMutation((code: string) => send<OpsSettingsDto>(`/admin/ops-settings/tiers/${encodeURIComponent(code)}`, 'DELETE'));

export const useAddServiceRange = () =>
  useSettingsMutation((input: AddServiceRangeInput) => send<OpsSettingsDto>('/admin/ops-settings/service-ranges', 'POST', input));

export const useRemoveServiceRange = () =>
  useSettingsMutation((km: number) => send<OpsSettingsDto>(`/admin/ops-settings/service-ranges/${km}`, 'DELETE'));
