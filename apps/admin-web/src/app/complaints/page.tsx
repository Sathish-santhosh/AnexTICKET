'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { MessageSquareWarning } from 'lucide-react';
import {
  COMPLAINT_ACK_HOURS,
  COMPLAINT_RESOLVE_DAYS,
  type AdminComplaintDto,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { ComplaintDue, ComplaintStatusBadge } from '@/components/complaints-ui';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { StatusBadge } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import { type ComplaintFilters, type ComplaintStatusFilter, useAdminComplaintsQuery } from '@/lib/complaint-hooks';

const STATUS_TABS: Array<{ value: ComplaintStatusFilter; label: string }> = [
  { value: 'UNRESOLVED', label: 'Unresolved' },
  { value: 'OPEN', label: 'New' },
  { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'ALL', label: 'All' },
];

/** Phase 4f: AnexSECURE support complaint queue. Open a row to acknowledge / resolve on the request. */
export default function AdminComplaintsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('complaint:read_all'));
  const [filters, setFilters] = useState<ComplaintFilters>({
    status: 'UNRESOLVED',
    overdue: false,
    page: 1,
    pageSize: 25,
  });
  // Deep link from notifications: /complaints?overdue=1
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('overdue') === '1') {
      setFilters((f) => ({ ...f, overdue: true, page: 1 }));
    }
  }, []);
  const complaints = useAdminComplaintsQuery(filters, canRead);

  const columns = useMemo<DataTableColumn<AdminComplaintDto>[]>(
    () => [
      {
        key: 'ticket',
        header: 'Request',
        render: (c) => (
          <Link href={`/requests/${c.ticketId}`} className="group block min-w-0">
            <span className="font-mono text-xs font-bold text-navy-700 group-hover:underline">{c.ticketNo}</span>
            <span className="mt-0.5 block">
              <StatusBadge status={c.ticketStatus} />
            </span>
          </Link>
        ),
      },
      {
        key: 'complaint',
        header: 'Complaint',
        sortValue: (c) => c.category,
        render: (c) => (
          <div className="min-w-0 max-w-[340px]">
            <div className="text-[13px] font-semibold text-ink-950">{c.categoryLabel}</div>
            <div className="line-clamp-2 text-[11px] text-ink-500" title={c.description}>
              {c.description}
            </div>
          </div>
        ),
      },
      {
        key: 'customer',
        header: 'Customer / partner',
        sortValue: (c) => c.customerName,
        render: (c) => (
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink-950">{c.customerName}</div>
            <div className="truncate text-[11px] text-ink-500">
              {[c.partnerName, c.engineerName].filter(Boolean).join(' · ') || 'No partner yet'}
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (c) => c.status,
        render: (c) => (
          <div>
            <ComplaintStatusBadge status={c.status} />
            {c.ownerName && <div className="mt-0.5 text-[11px] text-ink-500">{c.ownerName}</div>}
          </div>
        ),
      },
      {
        key: 'due',
        header: 'Due',
        sortValue: (c) => (c.status === 'OPEN' ? c.ackDueAt : c.resolveDueAt),
        render: (c) => (
          <div className="text-[11px]">
            <ComplaintDue c={c} />
            <div className="text-ink-500">raised {new Date(c.createdAt).toLocaleString('en-IN')}</div>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
            <MessageSquareWarning className="h-6 w-6 text-navy-900" /> Complaints
          </h1>
          <p className="mt-0.5 text-xs text-ink-500">
            Customer complaints. Acknowledge within {COMPLAINT_ACK_HOURS} hours and resolve within {COMPLAINT_RESOLVE_DAYS} days;
            an open complaint holds the request&apos;s auto-close.
          </p>
        </div>

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view complaints (needs complaint:read_all).
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setFilters((f) => ({ ...f, status: t.value, page: 1 }))}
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
            onClick={() => setFilters((f) => ({ ...f, overdue: !f.overdue, page: 1 }))}
            aria-pressed={filters.overdue}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-200 ease-out active:scale-[0.97] ${
              filters.overdue
                ? 'bg-signalRed-600 text-white'
                : 'border border-signalRed-500/30 bg-canvas-card text-signalRed-700 hover:bg-signalRed-50'
            }`}
          >
            Overdue
          </button>
        </div>

        <DataTable
          rows={complaints.data?.items ?? []}
          columns={columns}
          getRowId={(c) => c.id}
          loading={complaints.isPending && canRead}
          minWidthClass="min-w-[860px]"
          emptyTitle={complaints.isError ? 'Could not load complaints' : 'No complaints here'}
          emptyDescription={complaints.isError ? complaints.error.message : 'Customer complaints appear here.'}
          serverPagination={
            complaints.data
              ? {
                  page: filters.page,
                  pageSize: filters.pageSize,
                  total: complaints.data.total,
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
