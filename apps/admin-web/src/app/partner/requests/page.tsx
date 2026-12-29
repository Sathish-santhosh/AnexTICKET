'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlarmClock,
  CheckCircle2,
  ClipboardList,
  Download,
  Inbox,
  RefreshCw,
  UserRoundCheck,
  UserRoundX,
} from 'lucide-react';
import {
  PARTNER_TICKET_FILTERS,
  PREFERRED_SLOT_LABELS,
  type PartnerTicketFilter,
  type PartnerTicketSummary,
  type Priority,
  type ProductLine,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { Banner, FilterSelect, PageHeader, StatTiles, ViewButton, type StatTile } from '@/components/list-kit';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge, StatusBadge, formatAge } from '@/components/ticket-ui';
import { useProductLines } from '@/lib/product-lines';
import { PartnerComplaintFlag } from '@/components/complaints-ui';
import { usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import {
  fetchAllPartnerTickets,
  useLivePartnerTickets,
  usePartnerTicketsQuery,
  type PartnerTicketExtraFilters,
} from '@/lib/partner-ticket-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const FILTER_LABELS: Record<PartnerTicketFilter, string> = {
  ACTIVE: 'Active',
  ALLOCATED: 'Needs engineer',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  DONE: 'Done',
  ALL: 'All',
};
const PRIORITIES: Priority[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];
const FILTER_KEYS = ['q', 'priority', 'productLine', 'engineerId', 'sla', 'from', 'to'] as const;

function readFilters(sp: URLSearchParams): PartnerTicketExtraFilters {
  const f: Record<string, string> = {};
  for (const k of FILTER_KEYS) {
    const v = sp.get(k);
    if (v) f[k] = v;
  }
  return f as PartnerTicketExtraFilters;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote everything; neutralise spreadsheet formulas
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows: PartnerTicketSummary[]): string {
  const header = ['Ticket no', 'Status', 'Priority', 'Product', 'Issue', 'City', 'Pincode', 'Visit date', 'Slot', 'Allocated at', 'Engineer', 'Engineer ID', 'Target missed', 'Complaint open'];
  const lines = rows.map((t) =>
    [
      t.ticketNo,
      t.statusLabel,
      t.priority,
      PRODUCT_LABEL[t.productLine],
      t.issueName,
      t.city,
      t.pincode,
      t.preferredDate,
      PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0],
      t.allocatedAt ? new Date(t.allocatedAt).toLocaleString('en-IN') : '',
      t.engineer?.fullName ?? '',
      t.engineer?.anexEngineerId ?? '',
      t.sla.breachedStages.length ? t.sla.breachedStages.join(' ') : t.sla.breached ? 'yes' : '',
      t.disputed ? 'yes' : '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.map(csvCell).join(','), ...lines].join('\r\n');
}

function PartnerRequestsInner() {
  const productLines = useProductLines();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('ticket:assign_engineer'));

  const initialStatus = searchParams.get('status');
  const [status, setStatus] = useState<PartnerTicketFilter>(
    PARTNER_TICKET_FILTERS.includes(initialStatus as PartnerTicketFilter) ? (initialStatus as PartnerTicketFilter) : 'ACTIVE',
  );
  const [filters, setFilters] = useState<PartnerTicketExtraFilters>(() => readFilters(new URLSearchParams(searchParams.toString())));
  const [qInput, setQInput] = useState(filters.q ?? '');
  const debouncedQ = useDebouncedValue(qInput.trim(), 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const effective = useMemo(() => ({ ...filters, q: debouncedQ || undefined }), [filters, debouncedQ]);
  const activeFilterCount = Object.values(effective).filter(Boolean).length;

  // Keep the URL in step so a filtered view can be bookmarked or shared
  useEffect(() => {
    const params = new URLSearchParams();
    if (status !== 'ACTIVE') params.set('status', status);
    for (const [k, v] of Object.entries(effective)) if (v) params.set(k, String(v));
    const next = params.toString();
    if (next !== searchParams.toString()) router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [status, effective, pathname, router, searchParams]);

  useEffect(() => setPage(1), [status, effective]);

  const list = usePartnerTicketsQuery(status, page, canRead, effective, pageSize);
  const live = useLivePartnerTickets(canRead);
  const dossier = usePartnerSelfDossierQuery(canRead);
  const dash = usePartnerDashboardQuery(canRead && hasPermission('dashboard:partner_read'));

  const data = list.data;
  const k = dash.data?.tickets;
  const assignedCount = dash.data?.byStatus.find((x) => x.status === 'ENGINEER_ASSIGNED')?.count ?? 0;
  const tiles: StatTile[] = [
    { key: 'ACTIVE', label: 'Active', value: k?.active ?? '-', hint: k ? `${k.inField} in the field · ${k.onHold} on hold` : undefined, icon: ClipboardList, tone: 'navy' },
    { key: 'ALLOCATED', label: 'Needs an engineer', value: k?.awaitingEngineer ?? '-', hint: k?.awaitingEngineer ? 'Assign now' : 'All assigned', icon: UserRoundX, tone: k?.awaitingEngineer ? 'red' : 'ink' },
    { key: 'ENGINEER_ASSIGNED', label: 'Engineer assigned', value: k ? assignedCount : '-', hint: 'Not started travelling yet', icon: UserRoundCheck, tone: 'teal' },
    { key: 'SLA', label: 'Past due now', value: k?.slaBreachedNow ?? '-', hint: k ? `${k.slaMissedThisMonth} missed this month` : undefined, icon: AlarmClock, tone: k?.slaBreachedNow ? 'orange' : 'ink' },
    { key: 'DONE', label: 'Done', value: k ? k.completedTotal + k.cancelledTotal : '-', hint: k ? `${k.completedThisMonth} completed this month` : undefined, icon: CheckCircle2, tone: 'green' },
    { key: 'ALL', label: 'Everything', value: k ? k.active + k.completedTotal + k.cancelledTotal : '-', hint: 'Every request you have had', icon: Inbox, tone: 'ink' },
  ];
  const activeTile = filters.sla === 'BREACHED' && status === 'ACTIVE' ? 'SLA' : status;

  const columns: DataTableColumn<PartnerTicketSummary>[] = [
    {
      key: 'ticket',
      header: 'Request',
      sortValue: (t) => t.minutesSinceAllocation ?? 0,
      render: (t) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-navy-700">{t.ticketNo}</span>
            {live.recentIds[t.id] && <span className="chip-teal rounded-full px-1.5 py-0.5 text-[9px] font-bold">LIVE</span>}
            {t.disputed && <PartnerComplaintFlag />}
          </div>
          <div className="max-w-[260px] truncate text-[13px] font-semibold text-ink-950" title={t.issueName}>
            {t.issueName}
          </div>
          <div className="text-[11px] text-ink-500">
            {PRODUCT_LABEL[t.productLine] ?? t.productLine}
            {t.minutesSinceAllocation !== null && <> · allocated {formatAge(t.minutesSinceAllocation)} ago</>}
          </div>
        </div>
      ),
    },
    {
      key: 'where',
      header: 'Location & visit',
      sortValue: (t) => t.preferredDate,
      render: (t) => (
        <div className="text-[12px] text-ink-700">
          {t.city} <span className="font-mono text-[11px] text-ink-500">{t.pincode}</span>
          <div className="text-[11px] text-ink-500">
            {new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ·{' '}
            {PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0]}
          </div>
        </div>
      ),
    },
    { key: 'priority', header: 'Priority', sortValue: (t) => PRIORITIES.indexOf(t.priority), render: (t) => <PriorityBadge priority={t.priority} /> },
    {
      key: 'sla',
      header: 'Target time',
      sortValue: (t) => (t.sla.minutesLeft === null ? Number.MAX_SAFE_INTEGER : t.sla.minutesLeft),
      render: (t) => <SlaBadge sla={t.sla} compact />,
    },
    { key: 'status', header: 'Status', sortValue: (t) => t.status, render: (t) => <StatusBadge status={t.status} label={t.statusLabel} /> },
    {
      key: 'engineer',
      header: 'Engineer',
      sortValue: (t) => t.engineer?.fullName ?? '',
      render: (t) =>
        t.engineer ? (
          <div className="text-[12px]">
            <span className="inline-flex items-center gap-1 font-semibold text-ink-950">
              <UserRoundCheck className="h-3.5 w-3.5 text-tealBrand-600" aria-hidden="true" /> {t.engineer.fullName}
            </span>
            <div className="font-mono text-[11px] text-ink-500">{t.engineer.anexEngineerId}</div>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-signalRed-700">
            <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" /> No engineer
          </span>
        ),
    },
    {
      key: 'view',
      header: '',
      align: 'right',
      render: (t) => <ViewButton href={`/partner/requests/${t.id}`} label={t.status === 'ALLOCATED' ? 'Assign' : 'View'} />,
    },
  ];

  const setFilter = <K extends keyof PartnerTicketExtraFilters>(key: K, value: PartnerTicketExtraFilters[K] | '') =>
    setFilters((prev) => ({ ...prev, [key]: value || undefined }));

  async function downloadCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const rows = await fetchAllPartnerTickets(status, effective);
      const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `service-requests-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={ClipboardList}
          title="Service requests"
          subtitle="Requests AnexSECURE allocated to your company. Open one to see the full details and photos, and to assign the nearest free engineer."
          badge={
            canRead ? (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'live-dot bg-tealBrand' : 'bg-ink-400'}`} aria-hidden="true" />
                {live.status === 'live' ? 'Live' : 'Connecting…'}
              </span>
            ) : undefined
          }
          actions={[
            { label: 'Needs an engineer', hint: 'Requests waiting for you to assign', icon: UserRoundX, onClick: () => setStatus('ALLOCATED') },
            { label: 'Past due now', icon: AlarmClock, onClick: () => { setStatus('ACTIVE'); setFilter('sla', 'BREACHED'); } },
            { label: exporting ? 'Preparing CSV…' : 'Download CSV', hint: 'Every request matching these filters', icon: Download, onClick: () => void downloadCsv(), disabled: exporting || !data?.total },
            { label: 'Refresh', icon: RefreshCw, onClick: () => { void list.refetch(); void dash.refetch(); } },
          ]}
        />

        {user && !canRead && <Banner kind="err">Your role can&apos;t view service requests.</Banner>}
        {exportError && <Banner kind="err" onClose={() => setExportError(null)}>{exportError}</Banner>}
        {list.isError && <Banner kind="err">{list.error.message}</Banner>}

        {canRead && (
          <>
            <StatTiles
              items={tiles}
              loading={dash.isPending && dash.fetchStatus !== 'idle'}
              active={activeTile}
              onSelect={(key) => {
                if (key === 'SLA') {
                  setStatus('ACTIVE');
                  setFilter('sla', filters.sla === 'BREACHED' ? '' : 'BREACHED');
                  return;
                }
                setFilter('sla', '');
                setStatus(key as PartnerTicketFilter);
              }}
            />

            <DataTable
              rows={data?.items ?? []}
              columns={columns}
              getRowId={(t) => t.id}
              loading={list.isPending}
              minWidthClass="min-w-[980px]"
              onRowClick={(t) => router.push(`/partner/requests/${t.id}`)}
              emptyTitle={activeFilterCount > 0 ? 'No requests match these filters' : 'No requests here'}
              emptyDescription={activeFilterCount > 0 ? 'Clear a filter to see more.' : 'New allocations appear here live.'}
              searchValue={qInput}
              onSearchChange={setQInput}
              searchPlaceholder="Search request, city, PIN, customer"
              filters={
                <>
                  <FilterSelect
                    label="Status"
                    allLabel="Active"
                    value={status === 'ACTIVE' ? '' : status}
                    onChange={(v) => setStatus((v || 'ACTIVE') as PartnerTicketFilter)}
                    options={PARTNER_TICKET_FILTERS.filter((f) => f !== 'ACTIVE').map((f) => ({ value: f, label: FILTER_LABELS[f] }))}
                  />
                  <FilterSelect
                    label="Priority"
                    value={filters.priority ?? ''}
                    onChange={(v) => setFilter('priority', v as Priority)}
                    options={PRIORITIES.map((p) => ({ value: p, label: p.charAt(0) + p.slice(1).toLowerCase() }))}
                  />
                  <FilterSelect
                    label="Product"
                    value={filters.productLine ?? ''}
                    onChange={(v) => setFilter('productLine', v as ProductLine)}
                    options={productLines.lines.map((l) => ({ value: l.code, label: l.name }))}
                  />
                  <FilterSelect
                    label="Engineer"
                    value={filters.engineerId ?? ''}
                    onChange={(v) => setFilter('engineerId', v)}
                    options={[
                      { value: 'UNASSIGNED', label: 'No engineer yet' },
                      ...(dossier.data?.engineers ?? []).map((e) => ({ value: e.id, label: e.fullName })),
                    ]}
                  />
                  <FilterSelect
                    label="Target time"
                    value={filters.sla ?? ''}
                    onChange={(v) => setFilter('sla', v as 'BREACHED' | 'MISSED')}
                    options={[
                      { value: 'BREACHED', label: 'Past due now' },
                      { value: 'MISSED', label: 'Missed any step' },
                    ]}
                  />
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-3 text-[11px] font-semibold text-ink-500">
                    From
                    <input
                      type="date"
                      aria-label="Allocated from"
                      className="bg-transparent text-[11px] font-bold text-ink-950 outline-none"
                      value={filters.from ?? ''}
                      max={filters.to}
                      onChange={(e) => setFilter('from', e.target.value)}
                    />
                  </label>
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-3 text-[11px] font-semibold text-ink-500">
                    To
                    <input
                      type="date"
                      aria-label="Allocated to"
                      className="bg-transparent text-[11px] font-bold text-ink-950 outline-none"
                      value={filters.to ?? ''}
                      min={filters.from}
                      onChange={(e) => setFilter('to', e.target.value)}
                    />
                  </label>
                </>
              }
              activeFilterCount={activeFilterCount + (status !== 'ACTIVE' ? 1 : 0)}
              onClearFilters={() => {
                setFilters({});
                setQInput('');
                setStatus('ACTIVE');
              }}
              pageSizeOptions={[10, 25, 50]}
              serverPagination={
                data
                  ? {
                      page,
                      pageSize,
                      total: data.total,
                      onPageChange: setPage,
                      onPageSizeChange: (n) => {
                        setPageSize(n);
                        setPage(1);
                      },
                    }
                  : undefined
              }
            />
          </>
        )}
      </div>
    </AdminShell>
  );
}

export default function PartnerRequestsPage() {
  return (
    <Suspense fallback={null}>
      <PartnerRequestsInner />
    </Suspense>
  );
}
