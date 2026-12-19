'use client';

import React from 'react';
import { FileSearch, Search, ShieldCheck } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { TableRowsSkeleton } from '@/components/skeleton';
import { useAuditLogsQuery, useVerifyAuditChainMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export default function AuditLogsPage() {
  const { user } = useAuth();
  const { auditActionFilter, setAuditActionFilter } = useAdminUiStore();
  const debouncedFilter = useDebouncedValue(auditActionFilter, 280);
  const auditQuery = useAuditLogsQuery(debouncedFilter, 1, 50, Boolean(user));
  const verifyMutation = useVerifyAuditChainMutation();

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold text-ink-950">
              <FileSearch className="h-6 w-6 text-navy-900" />
              Immutable Audit Log
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Append-only ledger protected by PostgreSQL triggers and SHA-256 hash chaining.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {verifyMutation.data && (
              <span
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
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
              className="btn-royal"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifyMutation.isPending ? 'Verifying…' : 'Verify Integrity'}
            </button>
          </div>
        </div>

        <div className="relative max-w-sm">
          <Search className="absolute left-3.5 top-3 h-4 w-4 text-ink-500" />
          <input
            value={auditActionFilter}
            onChange={(e) => setAuditActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. LOGIN, SETTING)…"
            className="input-light pl-10"
          />
        </div>

        {auditQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-4 text-sm font-medium text-signalRed-700">
            {auditQuery.error.message}
          </div>
        )}

        <div className="glass-panel overflow-x-auto p-4">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-line bg-canvas-well text-[11px] uppercase tracking-wider text-ink-500">
              <tr>
                <th className="p-3">#</th>
                <th className="p-3">Action</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Row Hash</th>
                <th className="p-3">Timestamp (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {auditQuery.data?.map((r) => (
                <tr key={r.id} className="hover:bg-navy-50/40">
                  <td className="p-3 font-mono text-ink-500">{r.id}</td>
                  <td className="p-3 font-mono font-bold text-ink-950">{r.action}</td>
                  <td className="p-3 text-ink-700">{r.actor?.fullName ?? 'System'}</td>
                  <td className="p-3 text-ink-500">{r.entity}</td>
                  <td className="p-3 font-mono text-[11px] font-semibold text-tealBrand-700">
                    {r.rowHash.slice(0, 14)}…
                  </td>
                  <td className="p-3 font-mono text-ink-500">
                    {new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                  </td>
                </tr>
              ))}
              {(!user || auditQuery.isPending) && (
                <TableRowsSkeleton
                  rows={8}
                  cols={6}
                  columnWidths={['w-10', 'w-44', 'w-28', 'w-20', 'w-28', 'w-32']}
                />
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
