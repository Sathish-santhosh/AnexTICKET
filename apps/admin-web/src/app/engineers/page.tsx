'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  Ban,
  Briefcase,
  CheckCircle2,
  Download,
  Hourglass,
  Phone,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react';
import { EngineerRow } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  Avatar,
  Banner,
  DetailDrawer,
  FilterSelect,
  PageHeader,
  StatTiles,
  ViewButton,
  formatDate,
} from '@/components/list-kit';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { useAdminEngineerDetailQuery, useAdminEngineersQuery, useVerifyEngineerMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useProductLines } from '@/lib/product-lines';
import { EngStatus, EngineerBody, STATUS_META } from '@/components/engineer-detail';

type Status = EngineerRow['verificationStatus'];

export default function AdminEngineersPage() {
  const { user, hasPermission } = useAuth();
  const canView = hasPermission('partner:read_all');
  const productLines = useProductLines();

  const [status, setStatus] = useState<string>('');
  const [partner, setPartner] = useState('');
  const [skill, setSkill] = useState('');
  const [city, setCity] = useState('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  // Deep links: /engineers?tab=PENDING, /engineers?view=<engineerId>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    if (t && t in STATUS_META) setStatus(t);
    const v = sp.get('view');
    if (v) setOpenId(v);
  }, []);

  const engineersQuery = useAdminEngineersQuery('ALL', Boolean(user && canView));
  const all = useMemo(() => engineersQuery.data ?? [], [engineersQuery.data]);

  const counts = useMemo(() => {
    const c = { ALL: all.length, VERIFIED: 0, PENDING: 0, REJECTED: 0, SUSPENDED: 0, BUSY: 0 };
    for (const e of all) {
      c[e.verificationStatus] += 1;
      if ((e.openJobs ?? 0) > 0) c.BUSY += 1;
    }
    return c;
  }, [all]);

  const partnerOptions = useMemo(() => {
    const m = new Map<string, { label: string; count: number }>();
    for (const e of all) {
      const cur = m.get(e.partnerId) ?? { label: e.partnerName ?? 'Partner', count: 0 };
      cur.count += 1;
      m.set(e.partnerId, cur);
    }
    return [...m.entries()].map(([value, v]) => ({ value, label: v.label, count: v.count })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const cityOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) if (e.city) m.set(e.city, (m.get(e.city) ?? 0) + 1);
    return [...m.entries()].map(([value, count]) => ({ value, label: value, count })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const skillOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) for (const s of e.skills) m.set(s, (m.get(s) ?? 0) + 1);
    return [...m.entries()].map(([value, count]) => ({ value, label: productLines.shortLabel(value), count }));
  }, [all, productLines]);

  const rows = useMemo(
    () =>
      all.filter(
        (e) =>
          (!status || (status === 'BUSY' ? (e.openJobs ?? 0) > 0 : e.verificationStatus === status)) &&
          (!partner || e.partnerId === partner) &&
          (!skill || e.skills.includes(skill)) &&
          (!city || e.city === city),
      ),
    [all, status, partner, skill, city],
  );

  const activeFilterCount = [status, partner, skill, city].filter(Boolean).length + (search ? 1 : 0);

  function exportCsv() {
    const header = ['AXE ID', 'Name', 'Phone', 'Email', 'Partner', 'City', 'Skills', 'Experience (yrs)', 'Status', 'Open jobs', 'Added'];
    const lines = rows.map((e) =>
      [
        e.anexEngineerId,
        e.fullName,
        e.phone,
        e.email ?? '',
        e.partnerName ?? '',
        e.city ?? '',
        e.skills.join(' '),
        e.experienceYears ?? '',
        STATUS_META[e.verificationStatus]?.label ?? e.verificationStatus,
        e.openJobs ?? 0,
        formatDate(e.createdAt),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'engineers.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<EngineerRow>[]>(
    () => [
      {
        key: 'engineer',
        header: 'Engineer',
        sortValue: (e) => e.fullName,
        render: (e) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={e.fullName} tone="orange" size="sm" />
            <div className="min-w-0">
              <div className="truncate font-bold text-ink-950">{e.fullName}</div>
              <div className="truncate font-mono text-[11px] text-navy-900">
                {e.anexEngineerId} · {e.phone}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'partner',
        header: 'Partner',
        sortValue: (e) => e.partnerName ?? '',
        render: (e) => <span className="text-ink-900">{e.partnerName || '—'}</span>,
      },
      {
        key: 'skills',
        header: 'Skills',
        render: (e) => (
          <div className="flex flex-wrap gap-1">
            {e.skills.length === 0 && <span className="text-ink-400">—</span>}
            {e.skills.map((s) => (
              <span key={s} className="rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-navy-900">
                {productLines.shortLabel(s)}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'city',
        header: 'Based in',
        sortValue: (e) => e.city ?? '',
        render: (e) => (
          <div>
            <div className="text-ink-900">{e.city ?? '—'}</div>
            {e.experienceYears !== null && e.experienceYears !== undefined && (
              <div className="text-[11px] text-ink-500">{e.experienceYears} yrs experience</div>
            )}
          </div>
        ),
      },
      {
        key: 'jobs',
        header: 'Open jobs',
        align: 'center',
        sortValue: (e) => e.openJobs ?? 0,
        render: (e) =>
          (e.openJobs ?? 0) > 0 ? (
            <span className="rounded-full bg-tealBrand-50 px-2 py-0.5 text-[11px] font-bold text-tealBrand-700">{e.openJobs}</span>
          ) : (
            <span className="text-ink-400">0</span>
          ),
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (e) => e.verificationStatus,
        render: (e) => <EngStatus status={e.verificationStatus} />,
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (e) => <ViewButton onClick={() => setOpenId(e.id)} />,
      },
    ],
    [productLines],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Wrench}
          title="Field engineers"
          subtitle="Every engineer partners have added. Partners verify or reject their own engineers; here you can see each engineer's full profile, KYC, documents and job history."
          actions={[
            { label: 'Download list (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            { label: 'Refresh', icon: RefreshCw, onClick: () => void engineersQuery.refetch() },
          ]}
        />

        <StatTiles
          loading={Boolean(user && canView) && engineersQuery.isPending}
          active={status || 'ALL'}
          onSelect={(k) => setStatus(k === 'ALL' || status === k ? '' : k)}
          items={[
            { key: 'ALL', label: 'All engineers', value: counts.ALL, hint: `${partnerOptions.length} partners`, icon: Wrench, tone: 'ink' },
            { key: 'VERIFIED', label: 'Verified', value: counts.VERIFIED, hint: 'Can take jobs', icon: BadgeCheck, tone: 'green' },
            { key: 'PENDING', label: 'Waiting', value: counts.PENDING, hint: 'Partner to verify', icon: Hourglass, tone: 'orange' },
            { key: 'REJECTED', label: 'Rejected', value: counts.REJECTED, hint: 'By their partner', icon: XCircle, tone: 'red' },
            { key: 'SUSPENDED', label: 'Suspended', value: counts.SUSPENDED, hint: 'Blocked from jobs', icon: Ban, tone: 'red' },
            { key: 'BUSY', label: 'On a job', value: counts.BUSY, hint: 'Has open jobs now', icon: Briefcase, tone: 'teal' },
          ]}
        />

        {!canView && user && <Banner kind="info">You don&apos;t have access to engineer profiles.</Banner>}
        {engineersQuery.isError && <Banner kind="err">Couldn&apos;t load engineers. Please retry.</Banner>}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(e) => e.id}
          onRowClick={(e) => setOpenId(e.id)}
          loading={!user || (canView && engineersQuery.isPending)}
          skeletonRows={6}
          minWidthClass="min-w-[960px]"
          defaultPageSize={20}
          pageSizeOptions={[10, 20, 50, 100]}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, AXE ID, phone or partner"
          searchFilter={(e, q) =>
            e.fullName.toLowerCase().includes(q) ||
            e.anexEngineerId.toLowerCase().includes(q) ||
            e.phone.toLowerCase().includes(q) ||
            (e.email ?? '').toLowerCase().includes(q) ||
            (e.partnerName ?? '').toLowerCase().includes(q)
          }
          filters={
            <>
              <FilterSelect label="Partner" value={partner} onChange={setPartner} options={partnerOptions} />
              <FilterSelect label="Skill" value={skill} onChange={setSkill} options={skillOptions} />
              <FilterSelect label="City" value={city} onChange={setCity} options={cityOptions} />
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setStatus('');
            setPartner('');
            setSkill('');
            setCity('');
            setSearch('');
          }}
          emptyTitle="No engineers match"
          emptyDescription="Try another search, or clear the filters."
        />
      </div>

      <EngineerDrawer engineerId={openId} onClose={() => setOpenId(null)} />
    </AdminShell>
  );
}

/* ───────────────────────── Engineer detail ───────────────────────── */

function EngineerDrawer({ engineerId, onClose }: { engineerId: string | null; onClose: () => void }) {
  const { hasPermission } = useAuth();
  const canAct = hasPermission('engineer:verify');
  const detail = useAdminEngineerDetailQuery(engineerId);
  const verify = useVerifyEngineerMutation();
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  if (!engineerId) return null;
  const e = detail.data;

  const decide = async (decision: 'SUSPENDED' | 'VERIFIED', why?: string) => {
    if (!e) return;
    setMsg(null);
    try {
      await verify.mutateAsync({ engineerId: e.id, decision, rejectionReason: why });
      setMsg({ kind: 'ok', text: decision === 'SUSPENDED' ? `${e.fullName} is suspended from jobs.` : `${e.fullName} can take jobs again.` });
      setSuspending(false);
      setReason('');
      void detail.refetch();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const close = () => {
    setSuspending(false);
    setReason('');
    setMsg(null);
    onClose();
  };

  const footer =
    e && canAct && (e.verificationStatus === 'VERIFIED' || e.verificationStatus === 'SUSPENDED') ? (
      suspending ? (
        <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3">
          <label htmlFor="eng-suspend" className="text-xs font-bold text-signalRed-700">
            Why suspend {e.fullName}?
          </label>
          <p className="mt-0.5 text-[11px] text-signalRed-700">
            Use this for safety or compliance only. Day-to-day verification stays with the partner.
          </p>
          <textarea
            id="eng-suspend"
            rows={2}
            value={reason}
            onChange={(ev) => setReason(ev.target.value)}
            placeholder="e.g. Customer safety complaint under review"
            className="input-light mt-2 text-xs"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setSuspending(false)} className="btn-ghost py-1.5 text-xs">
              Cancel
            </button>
            <button
              type="button"
              disabled={reason.trim().length < 3 || verify.isPending}
              onClick={() => void decide('SUSPENDED', reason.trim())}
              className="rounded-xl bg-signalRed-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Suspend from jobs
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-ink-500">Verify and reject are done by the partner.</p>
          {e.verificationStatus === 'VERIFIED' ? (
            <button
              type="button"
              onClick={() => setSuspending(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-signalRed-600 px-3.5 py-2 text-xs font-bold text-white"
            >
              <Ban className="h-3.5 w-3.5" /> Suspend
            </button>
          ) : (
            <button type="button" disabled={verify.isPending} onClick={() => void decide('VERIFIED')} className="btn-royal rounded-xl py-2 text-xs">
              <CheckCircle2 className="h-3.5 w-3.5" /> Lift suspension
            </button>
          )}
        </div>
      )
    ) : undefined;

  return (
    <DetailDrawer
      open
      onClose={close}
      title={e?.fullName ?? 'Loading…'}
      subtitle={e ? `${e.anexEngineerId}${e.employeeCode ? ` · Employee code ${e.employeeCode}` : ''}` : undefined}
      header={
        e && (
          <div className="flex flex-wrap items-center gap-2">
            <EngStatus status={e.verificationStatus} />
            {!e.isActive && (
              <span className="rounded-full bg-canvas-well px-2.5 py-0.5 text-[10px] font-bold text-ink-500">Inactive</span>
            )}
            {e.skills.map((s) => (
              <span key={s} className="chip-navy rounded-full px-2.5 py-0.5 text-[10px] font-bold">
                {PRODUCT_LABEL[s] ?? s}
              </span>
            ))}
          </div>
        )
      }
      footer={footer}
    >
      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}
      {detail.isPending && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-28 rounded-2xl" />
          ))}
        </div>
      )}
      {detail.isError && <Banner kind="err">{detail.error.message}</Banner>}
      {e && <EngineerBody e={e} />}
    </DetailDrawer>
  );
}

