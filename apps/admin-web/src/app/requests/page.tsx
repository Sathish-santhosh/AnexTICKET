'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlarmClock, Camera, ClipboardList, Download, RefreshCw } from 'lucide-react';
import {
  PREFERRED_SLOT_LABELS,
  PRIORITIES,
  TICKET_STATUSES,
  type AdminTicketSummary,
  type Priority,
  type ProductLine,
  type TicketStatus,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { Banner, FilterSelect, PageHeader, TabPills, ViewButton } from '@/components/list-kit';
import { useAuth } from '@/lib/auth-context';
import {
  useAdminTicketsQuery,
  useLiveAdminTickets,
  type AdminTicketFilters,
} from '@/lib/ticket-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge, StatusBadge, formatAge } from '@/components/ticket-ui';
import { useProductLines } from '@/lib/product-lines';
import { DisputedBadge } from '@/components/complaints-ui';

const STATUS_TABS: Array<{ value: string; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'CREATED', label: 'New' },
  { value: 'ADMIN_TRIAGE', label: 'In triage' },
  { value: 'ALLOCATED', label: 'Allocated' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'ALL', label: 'All' },
];

export default function AdminRequestsPage() {
  const productLines = useProductLines();
  const router = useRouter();
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('ticket:read_all'));
  const [filters, setFilters] = useState<AdminTicketFilters>({
    status: 'OPEN',
    priority: '',
    productLine: '',
    sla: '',
    q: '',
    page: 1,
    pageSize: 25,
  });
  const [search, setSearch] = useState('');
  // Deep link from notifications: /requests?status=ADMIN_TRIAGE or ?sla=BREACHED
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const status = sp.get('status');
    const sla = sp.get('sla');
    if (!status && !sla) return;
    setFilters((f) => ({
      ...f,
      ...(status && /^[A-Z_]{2,40}$/.test(status) ? { status } : {}),
      ...(sla === 'BREACHED' ? { sla: 'BREACHED' as const, status: status ?? 'OPEN' } : {}),
      page: 1,
    }));
  }, []);
  const q = useDebouncedValue(search, 300);
  const effective = useMemo(() => ({ ...filters, q }), [filters, q]);
  const tickets = useAdminTicketsQuery(effective, canRead);
  const live = useLiveAdminTickets(canRead);

  const setFilter = <K extends keyof AdminTicketFilters>(k: K, v: AdminTicketFilters[K]) =>
    setFilters((f) => ({ ...f, [k]: v, page: k === 'page' ? (v as number) : 1 }));

  const columns = useMemo<DataTableColumn<AdminTicketSummary>[]>(
    () => [
      {
        key: 'ticket',
        header: 'Request · age',
        sortValue: (t) => t.ageMinutes,
        render: (t) => (
          <Link href={`/requests/${t.id}`} className="group block min-w-0">
            <span className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-navy-700 group-hover:underline">
                {t.ticketNo}
              </span>
              {live.recentIds[t.id] && Date.now() - live.recentIds[t.id] < 120_000 && (
                <span className="chip-teal rounded-full px-1.5 py-0.5 text-[9px] font-bold">
                  LIVE
                </span>
              )}
            </span>
            <span className="block truncate text-[13px] font-semibold text-ink-950">
              {t.issueName}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-ink-500">
              {PRODUCT_LABEL[t.productLine]} ·
              <span
                className={`font-bold tabular-nums ${t.ageMinutes > 240 && (t.status === 'CREATED' || t.status === 'ADMIN_TRIAGE') ? 'text-brandRed' : 'text-ink-700'}`}
              >
                {formatAge(t.ageMinutes)}
              </span>
              {t.photoCount > 0 && (
                <span className="inline-flex items-center gap-0.5" title={`${t.photoCount} photo(s)`}>
                  <Camera className="h-3 w-3" aria-hidden="true" /> {t.photoCount}
                </span>
              )}
            </span>
          </Link>
        ),
      },
      {
        key: 'customer',
        header: 'Customer',
        sortValue: (t) => t.customerName,
        render: (t) => (
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink-950">{t.customerName}</div>
            <div className="truncate text-[11px] text-ink-500">
              {t.customerType === 'BUSINESS' ? (t.companyName ?? 'Business') : 'Individual'}
            </div>
            <div className="truncate text-[11px] text-ink-500">
              {t.city} · <span className="font-mono">{t.pincode}</span>
            </div>
          </div>
        ),
      },
      {
        key: 'priority',
        header: 'Priority',
        sortValue: (t) => PRIORITIES.indexOf(t.priority),
        render: (t) => <PriorityBadge priority={t.priority} />,
      },
      {
        key: 'sla',
        header: 'Target time',
        sortValue: (t) => (t.sla.minutesLeft === null ? Number.MAX_SAFE_INTEGER : t.sla.minutesLeft),
        render: (t) => <SlaBadge sla={t.sla} compact />,
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (t) => t.status,
        render: (t) => (
          <div>
            <div className="flex flex-wrap items-center gap-1">
              <StatusBadge status={t.status} />
              {t.disputed && <DisputedBadge />}
            </div>
            {t.partnerName && (
              <div
                className="mt-0.5 max-w-[160px] truncate text-[11px] text-ink-500"
                title={t.partnerName}
              >
                {t.partnerName}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'visit',
        header: 'Preferred visit',
        sortValue: (t) => t.preferredDate,
        render: (t) => (
          <div className="text-[12px] text-ink-700">
            {new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
            })}
            <div className="text-[11px] text-ink-500">
              {PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0]}
            </div>
          </div>
        ),
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (t) => <ViewButton href={`/requests/${t.id}`} label={t.status === 'CREATED' || t.status === 'ADMIN_TRIAGE' ? 'Assign' : 'View'} />,
      },
    ],
    [live.recentIds],
  );

  const rows = tickets.data?.items ?? [];
  const activeFilterCount =
    [filters.priority, filters.productLine, filters.sla].filter(Boolean).length + (search ? 1 : 0) + (filters.status !== 'OPEN' ? 1 : 0);

  function exportCsv() {
    const header = ['Request', 'Issue', 'Product', 'Customer', 'City', 'Pincode', 'Priority', 'Status', 'Partner', 'Preferred date', 'Age (min)', 'Photos'];
    const lines = rows.map((t) =>
      [t.ticketNo, t.issueName, PRODUCT_LABEL[t.productLine], t.customerName, t.city, t.pincode, t.priority, t.status, t.partnerName ?? '', t.preferredDate, t.ageMinutes, t.photoCount]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'service-requests.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={ClipboardList}
          title="Service requests"
          subtitle="Every customer request. Open one to see the full details and photos, and to assign a nearby partner: each partner shows distance, estimated drive time, workload and rating."
          badge={
            canRead ? (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'live-dot bg-tealBrand' : 'bg-ink-400'}`} />
                {live.status === 'live' ? 'Live' : 'Connecting…'}
              </span>
            ) : undefined
          }
          actions={[
            { label: 'Waiting for a partner', hint: 'New and in-triage requests', icon: ClipboardList, onClick: () => setFilter('status', 'ADMIN_TRIAGE') },
            { label: 'Target missed', icon: AlarmClock, onClick: () => setFilter('sla', 'BREACHED') },
            { label: 'Download this page (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            { label: 'Refresh', icon: RefreshCw, onClick: () => void tickets.refetch() },
          ]}
        />

        {!canRead && user && <Banner kind="err">Your role can&apos;t view service requests (needs request access).</Banner>}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(t) => t.id}
          loading={tickets.isPending && canRead}
          minWidthClass="min-w-[900px]"
          emptyTitle={tickets.isError ? 'Could not load requests' : 'No requests here'}
          emptyDescription={
            tickets.isError ? tickets.error.message : 'New customer requests appear here instantly.'
          }
          onRowClick={(t) => router.push(`/requests/${t.id}`)}
          searchValue={search}
          onSearchChange={(v) => {
            setSearch(v);
            setFilters((f) => ({ ...f, page: 1 }));
          }}
          searchPlaceholder="Search request, customer, phone, PIN"
          filters={
            <>
              <TabPills
                value={STATUS_TABS.some((st) => st.value === filters.status) ? filters.status : ''}
                onChange={(v) => setFilter('status', v)}
                options={STATUS_TABS}
                label="Request status"
              />
              <FilterSelect
                label="Priority"
                value={filters.priority}
                onChange={(v) => setFilter('priority', v as Priority | '')}
                options={PRIORITIES.map((p) => ({ value: p, label: p.charAt(0) + p.slice(1).toLowerCase() }))}
              />
              <FilterSelect
                label="Product"
                value={filters.productLine}
                onChange={(v) => setFilter('productLine', v as ProductLine | '')}
                options={productLines.lines.map((l) => ({ value: l.code, label: l.name }))}
              />
              <FilterSelect
                label="Exact status"
                allLabel="Any"
                value={STATUS_TABS.some((st) => st.value === filters.status) ? '' : filters.status}
                onChange={(v) => setFilter('status', v || 'OPEN')}
                options={TICKET_STATUSES.map((st: TicketStatus) => ({ value: st, label: st.replace(/_/g, ' ').toLowerCase() }))}
              />
              <button
                type="button"
                onClick={() => setFilter('sla', filters.sla === 'BREACHED' ? '' : 'BREACHED')}
                aria-pressed={filters.sla === 'BREACHED'}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition ${
                  filters.sla === 'BREACHED'
                    ? 'bg-signalRed-600 text-white'
                    : 'border border-signalRed-500/30 bg-canvas-card text-signalRed-700 hover:bg-signalRed-50'
                }`}
              >
                <AlarmClock className="h-3.5 w-3.5" /> Target missed
              </button>
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setSearch('');
            setFilters((f) => ({ ...f, status: 'OPEN', priority: '', productLine: '', sla: '', page: 1 }));
          }}
          serverPagination={
            tickets.data
              ? {
                  page: filters.page,
                  pageSize: filters.pageSize,
                  total: tickets.data.total,
                  onPageChange: (p) => setFilters((f) => ({ ...f, page: p })),
                  onPageSizeChange: (s) => setFilters((f) => ({ ...f, pageSize: s, page: 1 })),
                }
              : undefined
          }
        />
      </div>
    </AdminShell>
  );
}
