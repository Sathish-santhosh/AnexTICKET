'use client';

import React, { useMemo, useState } from 'react';
import { Ban, CheckCircle, Users } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  useAdminUsersQuery,
  useReactivateUserMutation,
  useSuspendUserMutation,
  UserRow,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState('');
  const usersQuery = useAdminUsersQuery(page, pageSize, Boolean(currentUser));
  const suspendMutation = useSuspendUserMutation();
  const reactivateMutation = useReactivateUserMutation();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmSuspendId, setConfirmSuspendId] = useState<string | null>(null);

  async function toggleStatus(row: UserRow) {
    setMsg(null);
    setConfirmSuspendId(null);
    try {
      if (row.status === 'ACTIVE') {
        await suspendMutation.mutateAsync({
          userId: row.id,
          reason: 'Administrative suspension from Admin Console',
        });
        setMsg(`Suspended ${row.fullName}; all active sessions revoked atomically.`);
      } else {
        await reactivateMutation.mutateAsync(row.id);
        setMsg(`Reactivated ${row.fullName}.`);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Action failed');
    }
  }

  const filteredRows = useMemo(() => {
    const items = usersQuery.data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q) ||
        (r.phone ?? '').toLowerCase().includes(q) ||
        r.roles.some((role) => role.toLowerCase().includes(q)),
    );
  }, [usersQuery.data?.items, search]);

  const columns = useMemo<DataTableColumn<UserRow>[]>(
    () => [
      {
        key: 'user',
        header: 'User',
        sortValue: (r) => r.fullName,
        render: (row) => (
          <div>
            <div className="font-bold text-ink-950">{row.fullName}</div>
            <div className="text-[11px] text-ink-500">{row.email || row.phone}</div>
          </div>
        ),
      },
      {
        key: 'roles',
        header: 'Type / Role',
        sortValue: (r) => r.roles[0] ?? r.userType,
        render: (row) => (
          <div className="flex flex-wrap gap-1">
            {row.roles.map((r) => (
              <span
                key={r}
                className="rounded-md bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-900"
              >
                {r}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'mfa',
        header: 'MFA',
        sortValue: (r) => (r.mfaEnabled ? 1 : 0),
        render: (row) => (
          <span
            className={
              row.mfaEnabled ? 'font-semibold text-tealBrand-700' : 'text-ink-500'
            }
          >
            {row.mfaEnabled ? 'TOTP On' : 'Off'}
          </span>
        ),
      },
      {
        key: 'epoch',
        header: 'Epoch',
        sortValue: (r) => r.sessionEpoch,
        render: (row) => <span className="tabular-nums font-mono text-ink-700">#{row.sessionEpoch}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (r) => r.status,
        render: (row) => (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              row.status === 'ACTIVE'
                ? 'bg-signalGreen-50 text-signalGreen-700'
                : 'bg-signalRed-50 text-signalRed-700'
            }`}
          >
            {row.status}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        align: 'right',
        render: (row) =>
          row.id !== currentUser?.id ? (
            row.status === 'ACTIVE' && confirmSuspendId === row.id ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  onClick={() => void toggleStatus(row)}
                  disabled={suspendMutation.isPending}
                  className="rounded-lg bg-signalRed-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-signalRed-700 disabled:opacity-50"
                >
                  Confirm Suspend
                </button>
                <button
                  onClick={() => setConfirmSuspendId(null)}
                  className="btn-ghost px-2.5 py-1.5 text-[11px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() =>
                  row.status === 'ACTIVE'
                    ? setConfirmSuspendId(row.id)
                    : void toggleStatus(row)
                }
                disabled={suspendMutation.isPending || reactivateMutation.isPending}
                className="btn-ghost py-1.5 text-xs"
              >
                {row.status === 'ACTIVE' ? (
                  <>
                    <Ban className="h-3.5 w-3.5 text-coral-600" /> Suspend
                  </>
                ) : (
                  <>
                    <CheckCircle className="h-3.5 w-3.5 text-signalGreen-700" /> Reactivate
                  </>
                )}
              </button>
            )
          ) : (
            <span className="text-[11px] font-semibold text-ink-500">Current session</span>
          ),
      },
    ],
    [currentUser?.id, confirmSuspendId, suspendMutation.isPending, reactivateMutation.isPending],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <Users className="h-6 w-6 text-navy-900" />
              Users &amp; Session Governance
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Suspending a user atomically increments session epoch and revokes refresh families.
            </p>
          </div>
        </div>

        {msg && (
          <div className="rounded-xl border border-tealBrand-500/30 bg-tealBrand-50/90 p-3 text-xs font-medium text-tealBrand-700">
            {msg}
          </div>
        )}

        {usersQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50/90 p-3 text-xs font-medium text-signalRed-700">
            Unable to load users: {usersQuery.error.message}
          </div>
        )}

        <DataTable
          rows={filteredRows}
          columns={columns}
          getRowId={(r) => r.id}
          loading={!currentUser || usersQuery.isPending}
          skeletonRows={6}
          minWidthClass="min-w-[760px]"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Filter current page by name, email, role…"
          pageSizeOptions={[5, 10, 20, 50]}
          serverPagination={{
            page,
            pageSize,
            total: usersQuery.data?.total ?? 0,
            onPageChange: setPage,
            onPageSizeChange: (nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            },
          }}
          emptyTitle="No users found"
          emptyDescription="Adjust your search filter or change page."
        />
      </div>
    </AdminShell>
  );
}
