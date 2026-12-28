'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, PauseCircle, Wrench, XCircle } from 'lucide-react';
import { EngineerRow } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import { useAdminEngineersQuery, useVerifyEngineerMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

type EngTab = 'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';

const ENG_BADGE: Record<string, string> = {
  VERIFIED: 'bg-signalGreen-50 text-signalGreen-700 border-signalGreen-600/25',
  PENDING: 'bg-coral-50 text-coral-600 border-coral-500/30',
  REJECTED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
  SUSPENDED: 'bg-signalRed-50 text-signalRed-700 border-signalRed-500/25',
};

export default function AdminEngineersPage() {
  const { user, hasPermission } = useAuth();
  const canVerify = hasPermission('engineer:verify');

  const [tab, setTab] = useState<EngTab>('PENDING');
  // Deep link from notifications: /engineers?tab=PENDING
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && ['ALL', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'].includes(t)) setTab(t as EngTab);
  }, []);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const engineersQuery = useAdminEngineersQuery(tab, Boolean(user && canVerify));
  const verifyMutation = useVerifyEngineerMutation();

  async function decide(
    engineerId: string,
    decision: 'VERIFIED' | 'REJECTED' | 'SUSPENDED',
    reason?: string,
  ) {
    setBanner(null);
    try {
      await verifyMutation.mutateAsync({ engineerId, decision, rejectionReason: reason });
      setBanner({ kind: 'ok', text: `Engineer status updated to ${decision}.` });
      setRejectId(null);
      setRejectReason('');
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  const columns = useMemo<DataTableColumn<EngineerRow>[]>(
    () => [
      {
        key: 'engineer',
        header: 'Engineer / AXE ID',
        sortValue: (e) => e.fullName,
        render: (eng) => (
          <div>
            <div className="font-bold text-ink-950">{eng.fullName}</div>
            <div className="font-mono text-[11px] text-navy-900">
              {eng.anexEngineerId} · {eng.phone}
            </div>
          </div>
        ),
      },
      {
        key: 'partner',
        header: 'Partner',
        sortValue: (e) => e.partnerName ?? '',
        render: (eng) => <span className="text-ink-900">{eng.partnerName || '—'}</span>,
      },
      {
        key: 'skills',
        header: 'Skills',
        render: (eng) => (
          <div className="flex flex-wrap gap-1">
            {eng.skills.map((s) => (
              <span
                key={s}
                className="rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-navy-900"
              >
                {s}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'kyc',
        header: 'KYC Hint',
        render: (eng) => (
          <span className="font-mono text-[11px] text-ink-700">
            {eng.aadhaarLast4 ? `XXXX-XXXX-${eng.aadhaarLast4}` : '—'} · Docs: {eng.documentsCount}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (e) => e.verificationStatus,
        render: (eng) => (
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
              ENG_BADGE[eng.verificationStatus] ?? ENG_BADGE.PENDING
            }`}
          >
            {eng.verificationStatus}
          </span>
        ),
      },
      {
        key: 'action',
        header: 'Action',
        align: 'right',
        render: (eng) =>
          canVerify ? (
            <div className="inline-flex items-center gap-1.5">
              {eng.verificationStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  disabled={verifyMutation.isPending}
                  onClick={() => void decide(eng.id, 'VERIFIED')}
                  className="inline-flex items-center gap-1 rounded-lg bg-signalGreen-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-signalGreen-700"
                >
                  <CheckCircle2 className="h-3 w-3" /> Verify
                </button>
              )}
              {eng.verificationStatus !== 'REJECTED' && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectId(eng.id);
                    setRejectReason('');
                  }}
                  className="btn-ghost px-2 py-1 text-[11px] text-signalRed-700"
                >
                  <XCircle className="h-3 w-3" /> Reject
                </button>
              )}
              {eng.verificationStatus === 'VERIFIED' && (
                <button
                  type="button"
                  disabled={verifyMutation.isPending}
                  onClick={() => void decide(eng.id, 'SUSPENDED', 'Suspended by Admin')}
                  className="btn-ghost px-2 py-1 text-[11px] text-coral-600"
                >
                  <PauseCircle className="h-3 w-3" /> Suspend
                </button>
              )}
            </div>
          ) : null,
      },
    ],
    [canVerify, verifyMutation.isPending],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
            <Wrench className="h-6 w-6 text-navy-900" /> Field Engineer Verification
          </h1>
          <p className="mt-0.5 text-xs text-ink-500">
            Verify partner-added technicians before dispatch. Only masked Aadhaar last 4 digits are
            stored.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED', 'ALL'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-200 ease-out active:scale-[0.97] ${
                tab === t
                  ? 'bg-navy-900 text-white shadow-royal'
                  : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50 hover:text-ink-950'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {banner && (
          <div
            className={`rounded-xl border p-3 text-xs font-medium ${
              banner.kind === 'ok'
                ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
            }`}
          >
            {banner.text}
          </div>
        )}

        <DataTable
          rows={engineersQuery.data ?? []}
          columns={columns}
          getRowId={(e) => e.id}
          // a disabled query (no engineer:verify) stays "pending" forever, so only show the skeleton while it can load
          loading={!user || (canVerify && engineersQuery.isPending)}
          skeletonRows={5}
          minWidthClass="min-w-[820px]"
          defaultPageSize={10}
          pageSizeOptions={[5, 10, 20, 50]}
          searchPlaceholder="Search engineer, AXE ID, phone, partner…"
          searchFilter={(e, q) =>
            e.fullName.toLowerCase().includes(q) ||
            e.anexEngineerId.toLowerCase().includes(q) ||
            e.phone.toLowerCase().includes(q) ||
            (e.partnerName ?? '').toLowerCase().includes(q)
          }
          emptyTitle={!canVerify ? "You do not have permission to verify engineers" : engineersQuery.isError ? "Could not load engineers. Please retry." : "No field engineers in this queue"}
          emptyDescription="Try switching the verification status tab above."
        />
      </div>

      {rejectId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/50 p-4 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-md rounded-2xl p-5">
            <h3 className="text-base font-bold text-ink-950">Reject Engineer Profile</h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Provide reason…"
              className="input-light mt-3 text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRejectId(null)} className="btn-ghost text-xs">
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3 || verifyMutation.isPending}
                onClick={() => void decide(rejectId, 'REJECTED', rejectReason.trim())}
                className="rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
