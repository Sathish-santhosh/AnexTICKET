'use client';

import React, { useMemo, useState } from 'react';
import { FileSearch, ShieldCheck } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import { AuditRow, useAuditLogsQuery, useVerifyAuditChainMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export default function AuditLogsPage() {
  const { user } = useAuth();
  const { auditActionFilter, setAuditActionFilter } = useAdminUiStore();
  const debouncedFilter = useDebouncedValue(auditActionFilter, 280);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const auditQuery = useAuditLogsQuery(debouncedFilter, page, pageSize, Boolean(user));
  const verifyMutation = useVerifyAuditChainMutation();

  const columns = useMemo<DataTableColumn<AuditRow>[]>(
    () => [
      {
        key: 'id',
        header: '#',
        sortValue: (r) => Number(r.id) || r.id,
        render: (r) => (
          <span className="rounded-md bg-navy-50 px-2 py-0.5 font-mono text-[10px] font-bold text-navy-900">
            #{r.id}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        sortValue: (r) => r.action,
        render: (r) => <span className="font-mono font-bold text-ink-950">{r.action}</span>,
      },
      {
        key: 'actor',
        header: 'Actor',
        sortValue: (r) => r.actor?.fullName ?? 'System',
        render: (r) => <span className="text-ink-700">{r.actor?.fullName ?? 'System'}</span>,
      },
      {
        key: 'entity',
        header: 'Entity',
        sortValue: (r) => r.entity,
        render: (r) => (
          <span className="chip-navy rounded-full px-2.5 py-0.5 text-[10px] font-bold">
            {r.entity}
          </span>
        ),
      },
      {
        key: 'hash',
        header: 'Row Hash',
        render: (r) => (
          <span className="font-mono text-[11px] font-semibold text-tealBrand-700">
            {r.rowHash.slice(0, 14)}…
          </span>
        ),
      },
      {
        key: 'createdAt',
        header: 'Timestamp (IST)',
        align: 'right',
        sortValue: (r) => r.createdAt,
        render: (r) => (
          <span className="tabular-nums whitespace-nowrap font-mono text-[11px] text-ink-500">
            {new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <FileSearch className="h-6 w-6 text-navy-900" />
              Immutable Audit Log
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Append-only ledger protected by PostgreSQL triggers and SHA-256 hash chaining.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {verifyMutation.data && (
              <span
                className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                  verifyMutation.data.valid
                    ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                    : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
                }`}
              >
                {verifyMutation.data.valid
                  ? `Chain Valid (${verifyMutation.data.checked})`
                  : 'Chain Broken'}
              </span>
            )}
            <button
              onClick={() => verifyMutation.mutate()}
              disabled={verifyMutation.isPending}
              className="btn-royal rounded-full text-xs"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifyMutation.isPending ? 'Verifying…' : 'Verify Integrity'}
            </button>
          </div>
        </div>

        {auditQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-4 text-xs font-medium text-signalRed-700">
            {auditQuery.error.message}
          </div>
        )}

        <DataTable
          rows={auditQuery.data?.items ?? []}
          columns={columns}
          getRowId={(r) => r.id}
          loading={!user || auditQuery.isPending}
          skeletonRows={8}
          minWidthClass="min-w-[820px]"
          searchValue={auditActionFilter}
          onSearchChange={(val) => {
            setAuditActionFilter(val);
            setPage(1);
          }}
          searchPlaceholder="Filter by action (e.g. LOGIN, PARTNER)…"
          pageSizeOptions={[10, 20, 50, 100]}
          serverPagination={{
            page,
            pageSize,
            total: auditQuery.data?.total ?? 0,
            onPageChange: setPage,
            onPageSizeChange: (nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            },
          }}
          emptyTitle="No matching audit events"
          emptyDescription="Try clearing the action filter."
        />
      </div>
    </AdminShell>
  );
}
