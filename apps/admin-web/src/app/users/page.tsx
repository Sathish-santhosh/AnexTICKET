'use client';

import React, { useState } from 'react';
import { Ban, CheckCircle, Users } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import {
  useAdminUsersQuery,
  useReactivateUserMutation,
  useSuspendUserMutation,
  UserRow,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const usersQuery = useAdminUsersQuery();
  const suspendMutation = useSuspendUserMutation();
  const reactivateMutation = useReactivateUserMutation();
  const [msg, setMsg] = useState<string | null>(null);

  async function toggleStatus(row: UserRow) {
    setMsg(null);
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

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-ink-950">
            <Users className="h-6 w-6 text-navy-900" />
            Users &amp; Session Governance
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Suspending a user atomically increments session epoch, revokes all refresh families, and
            invalidates caches.
          </p>
        </div>

        {msg && (
          <div className="rounded-xl border border-tealBrand-500/30 bg-tealBrand-50 p-3 text-xs font-medium text-tealBrand-700">
            {msg}
          </div>
        )}

        <div className="glass-panel overflow-x-auto p-4">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-navy-50/50 text-[11px] uppercase tracking-wider text-ink-500">
              <tr>
                <th className="p-3">User</th>
                <th className="p-3">Type / Role</th>
                <th className="p-3">MFA</th>
                <th className="p-3">Epoch</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersQuery.data?.map((row) => (
                <tr key={row.id} className="hover:bg-navy-50/40">
                  <td className="p-3">
                    <div className="font-bold text-ink-950">{row.fullName}</div>
                    <div className="text-[11px] text-ink-500">{row.email || row.phone}</div>
                  </td>
                  <td className="p-3">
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
                  </td>
                  <td className="p-3">
                    <span
                      className={
                        row.mfaEnabled
                          ? 'font-semibold text-tealBrand-700'
                          : 'text-ink-500'
                      }
                    >
                      {row.mfaEnabled ? 'TOTP On' : 'Off'}
                    </span>
                  </td>
                  <td className="p-3 font-mono text-ink-700">#{row.sessionEpoch}</td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        row.status === 'ACTIVE'
                          ? 'bg-signalGreen-50 text-signalGreen-700'
                          : 'bg-signalRed-50 text-signalRed-700'
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    {row.id !== currentUser?.id && (
                      <button
                        onClick={() => void toggleStatus(row)}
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
                    )}
                  </td>
                </tr>
              ))}
              {usersQuery.isPending && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-ink-500">
                    Loading users…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
