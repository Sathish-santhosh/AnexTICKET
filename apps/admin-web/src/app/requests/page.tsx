'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Camera, ClipboardList, Search } from 'lucide-react';
import {
  PREFERRED_SLOT_LABELS,
  PRIORITIES,
  PRODUCT_LINES,
  TICKET_STATUSES,
  type AdminTicketSummary,
  type Priority,
  type ProductLine,
  type TicketStatus,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { useAuth } from '@/lib/auth-context';
import {
  useAdminTicketsQuery,
  useLiveAdminTickets,
  type AdminTicketFilters,
} from '@/lib/ticket-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge, StatusBadge, formatAge } from '@/components/ticket-ui';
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
        header: 'Request',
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
            <span className="block text-[11px] text-ink-500">{PRODUCT_LABEL[t.productLine]}</span>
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
          </div>
        ),
      },
      {
        key: 'location',
        header: 'Location',
        sortValue: (t) => t.pincode,
        render: (t) => (
          <div className="text-[12px] text-ink-700">
            {t.city}
            <div className="font-mono text-[11px] text-ink-500">{t.pincode}</div>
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
        header: 'SLA',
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
        key: 'age',
        header: 'Age',
        align: 'right',
        sortValue: (t) => t.ageMinutes,
        render: (t) => (
          <div className="text-right">
            <span
              className={`text-[12px] font-bold tabular-nums ${t.ageMinutes > 240 && (t.status === 'CREATED' || t.status === 'ADMIN_TRIAGE') ? 'text-brandRed' : 'text-ink-700'}`}
            >
              {formatAge(t.ageMinutes)}
            </span>
            {t.photoCount > 0 && (
              <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-ink-500">
                <Camera className="h-3 w-3" aria-hidden="true" /> {t.photoCount}
              </div>
            )}
          </div>
        ),
      },
    ],
    [live.recentIds],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <ClipboardList className="h-6 w-6 text-navy-900" /> Service Requests
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Customer requests in triage. Open one to allocate a verified nearby partner; engineer
              dispatch follows in Phase 4b.
            </p>
          </div>
          {canRead && (
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-[11px] font-bold sm:self-auto ${
                live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'animate-pulse bg-tealBrand' : 'bg-ink-400'}`}
              />
              {live.status === 'live' ? 'Live queue' : 'Connecting…'}
            </span>
          )}
        </div>

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view service requests (needs ticket:read_all).
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setFilter('status', t.value)}
              aria-pressed={filters.status === t.value}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-200 ease-out active:scale-[0.97] ${
                filters.status === t.value
                  ? 'bg-navy-900 text-white shadow-royal'
                  : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50 hover:text-ink-950'
              }`}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFilter('sla', filters.sla === 'BREACHED' ? '' : 'BREACHED')}
            aria-pressed={filters.sla === 'BREACHED'}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-200 ease-out active:scale-[0.97] ${
              filters.sla === 'BREACHED'
                ? 'bg-signalRed-600 text-white'
                : 'border border-signalRed-500/30 bg-canvas-card text-signalRed-700 hover:bg-signalRed-50'
            }`}
          >
            SLA breached
          </button>
        </div>

        <DataTable
          rows={tickets.data?.items ?? []}
          columns={columns}
          getRowId={(t) => t.id}
          loading={tickets.isPending && canRead}
          minWidthClass="min-w-[900px]"
          emptyTitle={tickets.isError ? 'Could not load requests' : 'No requests here'}
          emptyDescription={
            tickets.isError ? tickets.error.message : 'New customer requests appear here instantly.'
          }
          title={
            <div className="relative w-full max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400"
                aria-hidden="true"
              />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setFilters((f) => ({ ...f, page: 1 }));
                }}
                placeholder="Ticket no, customer, phone, pincode…"
                aria-label="Search requests"
                className="w-full rounded-xl border border-line bg-canvas-muted py-2 pl-9 pr-3 text-xs text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none"
              />
            </div>
          }
          toolbarRight={
            <div className="flex flex-wrap gap-2">
              <select
                value={filters.priority}
                onChange={(e) => setFilter('priority', e.target.value as Priority | '')}
                aria-label="Priority"
                className="rounded-xl border border-line bg-canvas-card px-2.5 py-2 text-xs font-semibold text-ink-900"
              >
                <option value="">All priorities</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0) + p.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
              <select
                value={filters.productLine}
                onChange={(e) => setFilter('productLine', e.target.value as ProductLine | '')}
                aria-label="Product line"
                className="rounded-xl border border-line bg-canvas-card px-2.5 py-2 text-xs font-semibold text-ink-900"
              >
                <option value="">All products</option>
                {PRODUCT_LINES.map((p) => (
                  <option key={p} value={p}>
                    {PRODUCT_LABEL[p]}
                  </option>
                ))}
              </select>
              <select
                value={STATUS_TABS.some((s) => s.value === filters.status) ? '' : filters.status}
                onChange={(e) => setFilter('status', e.target.value || 'OPEN')}
                aria-label="Exact status"
                className="rounded-xl border border-line bg-canvas-card px-2.5 py-2 text-xs font-semibold text-ink-900"
              >
                <option value="">Any status</option>
                {TICKET_STATUSES.map((s: TicketStatus) => (
                  <option key={s} value={s}>
                    {s.replace(/_/g, ' ').toLowerCase()}
                  </option>
                ))}
              </select>
            </div>
          }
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
