'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Download,
  FileSearch,
  Globe,
  Hash,
  Laptop,
  Link2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCircle2,
  Users,
  Wrench,
  Building2,
  ShoppingBag,
  Cpu,
} from 'lucide-react';
import {
  AuditLogRow,
  USER_GROUP_LABELS,
  auditEntityLabel,
  describeUserAgent,
  humanizeAction,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  Avatar,
  Banner,
  DetailDrawer,
  DetailSection,
  FilterSelect,
  InfoGrid,
  PageHeader,
  StatTiles,
  ViewButton,
  GROUP_TONE,
  GroupChip,
  formatDateTime,
  timeAgo,
} from '@/components/list-kit';
import { useAuditLogsQuery, useAuditSummaryQuery, useVerifyAuditChainMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';

function DeviceIcon({ device }: { device: string }) {
  if (device === 'Mobile' || device === 'Tablet') return <Smartphone className="h-3.5 w-3.5" />;
  if (device === 'Script') return <Cpu className="h-3.5 w-3.5" />;
  return <Laptop className="h-3.5 w-3.5" />;
}

export default function AuditLogsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [entity, setEntity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [openRow, setOpenRow] = useState<AuditLogRow | null>(null);
  const q = useDebouncedValue(search, 300);

  const filters = useMemo(() => ({ q, group, entity, from, to }), [q, group, entity, from, to]);
  const auditQuery = useAuditLogsQuery(filters, page, pageSize, Boolean(user));
  const summaryQuery = useAuditSummaryQuery(Boolean(user));
  const verifyMutation = useVerifyAuditChainMutation();
  const summary = summaryQuery.data;

  const setFilter = useCallback(
    (fn: (v: string) => void) => (v: string) => {
      fn(v);
      setPage(1);
    },
    [],
  );
  const activeFilterCount = [group, entity, from, to].filter(Boolean).length + (search ? 1 : 0);
  const clearFilters = () => {
    setSearch('');
    setGroup('');
    setEntity('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const rows = auditQuery.data?.items ?? [];

  function exportCsv() {
    const header = ['Event', 'Time (IST)', 'Actor', 'Role', 'Email/Phone', 'Action', 'Entity', 'Record', 'IP', 'Browser', 'OS', 'Reason'];
    const lines = rows.map((r) => {
      const c = describeUserAgent(r.userAgent);
      return [
        r.id,
        formatDateTime(r.createdAt),
        r.actor?.fullName ?? 'System',
        USER_GROUP_LABELS[r.actorGroup],
        r.actor?.email ?? r.actor?.phone ?? '',
        humanizeAction(r.action),
        auditEntityLabel(r.entity),
        r.entityId ?? '',
        r.ipAddress ?? '',
        c.browser,
        c.os,
        r.reason ?? '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',');
    });
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-chain-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<AuditLogRow>[]>(
    () => [
      {
        key: 'createdAt',
        header: 'When',
        sortValue: (r) => r.createdAt,
        render: (r) => (
          <div className="whitespace-nowrap">
            <div className="font-semibold text-ink-950">{timeAgo(r.createdAt)}</div>
            <div className="tabular-nums text-[11px] text-ink-500">{formatDateTime(r.createdAt)}</div>
          </div>
        ),
      },
      {
        key: 'actor',
        header: 'Actor',
        sortValue: (r) => r.actor?.fullName ?? 'System',
        render: (r) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={r.actor?.fullName ?? 'System'} tone={GROUP_TONE[r.actorGroup]} size="sm" />
            <div className="min-w-0">
              <div className="truncate font-bold text-ink-950">{r.actor?.fullName ?? 'System'}</div>
              <div className="truncate text-[11px] text-ink-500">
                {r.actor?.email ?? r.actor?.phone ?? 'Automatic job / seed'}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'role',
        header: 'Role',
        sortValue: (r) => r.actorGroup,
        render: (r) => <GroupChip group={r.actorGroup} />,
      },
      {
        key: 'action',
        header: 'Action',
        sortValue: (r) => r.action,
        render: (r) => (
          <div className="min-w-0">
            <div className="font-semibold text-ink-950">{humanizeAction(r.action)}</div>
            <div className="truncate font-mono text-[10px] text-ink-400">{r.action}</div>
          </div>
        ),
      },
      {
        key: 'entity',
        header: 'Entity',
        sortValue: (r) => r.entity,
        render: (r) => (
          <div className="min-w-0">
            <span className="chip-navy rounded-full px-2.5 py-0.5 text-[10px] font-bold">{auditEntityLabel(r.entity)}</span>
            {r.entityId && (
              <div className="mt-0.5 truncate font-mono text-[10px] text-ink-400" title={r.entityId}>
                {r.entityId.length > 14 ? `${r.entityId.slice(0, 8)}…` : r.entityId}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'client',
        header: 'IP · Browser',
        render: (r) => {
          const c = describeUserAgent(r.userAgent);
          return (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-ink-700">
                <DeviceIcon device={c.device} />
                <span className="truncate">{c.label}</span>
              </div>
              <div className="font-mono text-[10px] text-ink-400">{r.ipAddress ?? '—'}</div>
            </div>
          );
        },
      },
      {
        key: 'view',
        header: '',
        align: 'right',
        render: (r) => <ViewButton onClick={() => setOpenRow(r)} />,
      },
    ],
    [],
  );

  const groupOptions = (['ADMIN', 'PARTNER', 'ENGINEER', 'CUSTOMER', 'SYSTEM'] as const).map((g) => ({
    value: g,
    label: USER_GROUP_LABELS[g],
    count: summary?.byGroup[g],
  }));
  const entityOptions = (summary?.entities ?? []).map((e) => ({
    value: e.entity,
    label: auditEntityLabel(e.entity),
    count: e.count,
  }));

  const chain = verifyMutation.data;

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={FileSearch}
          title="Audit chain"
          subtitle="Every change on the platform: who did it, their role, what changed and from which browser and IP. Entries can't be edited or deleted, and each one is sealed to the one before it."
          badge={
            chain ? (
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  chain.valid ? 'bg-signalGreen-50 text-signalGreen-700' : 'bg-signalRed-50 text-signalRed-700'
                }`}
              >
                {chain.valid ? `Chain intact · ${chain.checked} checked` : 'Chain broken'}
              </span>
            ) : undefined
          }
          primary={
            <button
              type="button"
              onClick={() => verifyMutation.mutate()}
              disabled={verifyMutation.isPending}
              className="btn-royal rounded-full text-xs"
            >
              <ShieldCheck className="h-4 w-4" />
              {verifyMutation.isPending ? 'Checking…' : 'Verify chain'}
            </button>
          }
          actions={[
            {
              label: 'Download this page (CSV)',
              hint: 'The rows you see, with role, browser and IP',
              icon: Download,
              onClick: exportCsv,
              disabled: rows.length === 0,
            },
            {
              label: 'Refresh',
              icon: RefreshCw,
              onClick: () => {
                void auditQuery.refetch();
                void summaryQuery.refetch();
              },
            },
          ]}
        />

        <StatTiles
          loading={summaryQuery.isPending}
          active={group || 'ALL'}
          onSelect={(k) => setFilter(setGroup)(k === 'ALL' ? '' : group === k ? '' : k)}
          items={[
            { key: 'ALL', label: 'All events', value: summary?.total ?? 0, hint: `${summary?.last24h ?? 0} in the last 24 h`, icon: Activity, tone: 'ink' },
            { key: 'ADMIN', label: 'Admin', value: summary?.byGroup.ADMIN ?? 0, hint: 'Platform team', icon: ShieldCheck, tone: 'navy' },
            { key: 'PARTNER', label: 'Partner', value: summary?.byGroup.PARTNER ?? 0, hint: 'Service partner staff', icon: Building2, tone: 'teal' },
            { key: 'ENGINEER', label: 'Engineer', value: summary?.byGroup.ENGINEER ?? 0, hint: 'Field engineers', icon: Wrench, tone: 'orange' },
            { key: 'CUSTOMER', label: 'Customer', value: summary?.byGroup.CUSTOMER ?? 0, hint: 'Customer accounts', icon: ShoppingBag, tone: 'green' },
            { key: 'SYSTEM', label: 'System', value: summary?.byGroup.SYSTEM ?? 0, hint: 'Jobs, seed, webhooks', icon: Cpu, tone: 'ink' },
          ]}
        />

        {auditQuery.isError && <Banner kind="err">{auditQuery.error.message}</Banner>}
        {chain && !chain.valid && (
          <Banner kind="err">
            The chain is broken{chain.brokenAtId ? ` at event #${chain.brokenAtId}` : ''}. An entry was changed outside
            the app. Tell the security team.
          </Banner>
        )}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(r) => r.id}
          onRowClick={setOpenRow}
          loading={!user || auditQuery.isPending}
          skeletonRows={8}
          minWidthClass="min-w-[980px]"
          searchValue={search}
          onSearchChange={setFilter(setSearch)}
          searchPlaceholder="Search person, email, action, record ID or IP"
          filters={
            <>
              <FilterSelect label="Role" value={group} onChange={setFilter(setGroup)} options={groupOptions} />
              <FilterSelect label="Entity" value={entity} onChange={setFilter(setEntity)} options={entityOptions} />
              <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-3 text-[11px] font-semibold text-ink-500">
                From
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFilter(setFrom)(e.target.value)}
                  aria-label="From date"
                  className="bg-transparent text-[11px] font-bold text-ink-950 focus:outline-none"
                />
              </label>
              <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-canvas-card px-3 text-[11px] font-semibold text-ink-500">
                To
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setFilter(setTo)(e.target.value)}
                  aria-label="To date"
                  className="bg-transparent text-[11px] font-bold text-ink-950 focus:outline-none"
                />
              </label>
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={clearFilters}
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
          emptyTitle="No matching events"
          emptyDescription="Try another search, or clear the filters."
        />
      </div>

      <AuditEventDrawer row={openRow} onClose={() => setOpenRow(null)} />
    </AdminShell>
  );
}

/* ───────────────────────── Event detail ───────────────────────── */

function flatten(value: unknown): Record<string, string> {
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value)) return { value: fmt(value) };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = fmt(v);
  return out;
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

function labelKey(k: string): string {
  const s = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function AuditEventDrawer({ row, onClose }: { row: AuditLogRow | null; onClose: () => void }) {
  if (!row) return null;
  const c = describeUserAgent(row.userAgent);
  const before = flatten(row.before);
  const after = flatten(row.after);
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));

  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={humanizeAction(row.action)}
      subtitle={
        <span>
          Event #{row.id} · {formatDateTime(row.createdAt)} ({timeAgo(row.createdAt)})
        </span>
      }
      header={
        <div className="flex flex-wrap items-center gap-2">
          <GroupChip group={row.actorGroup} />
          <span className="chip-navy rounded-full px-2.5 py-0.5 text-[10px] font-bold">{auditEntityLabel(row.entity)}</span>
          <span className="rounded-full bg-canvas-well px-2.5 py-0.5 font-mono text-[10px] font-bold text-ink-500">
            {row.action}
          </span>
        </div>
      }
    >
      <DetailSection title="Who" icon={UserCircle2}>
        <div className="flex items-center gap-3">
          <Avatar name={row.actor?.fullName ?? 'System'} tone={GROUP_TONE[row.actorGroup]} />
          <div className="min-w-0">
            <div className="font-bold text-ink-950">{row.actor?.fullName ?? 'System'}</div>
            <div className="text-xs text-ink-500">
              {row.actor
                ? [USER_GROUP_LABELS[row.actorGroup], row.actor.email, row.actor.phone].filter(Boolean).join(' · ')
                : 'No signed-in person: an automatic job, seed data or a webhook'}
            </div>
          </div>
        </div>
      </DetailSection>

      <DetailSection title="What" icon={FileSearch}>
        <InfoGrid
          items={[
            { label: 'Action', value: humanizeAction(row.action) },
            { label: 'Entity', value: auditEntityLabel(row.entity) },
            { label: 'Record ID', value: row.entityId, mono: true, wide: true },
            { label: 'Reason given', value: row.reason, wide: true },
          ]}
        />
      </DetailSection>

      <DetailSection title="Where from" icon={Globe}>
        <InfoGrid
          items={[
            { label: 'IP address', value: row.ipAddress, mono: true },
            { label: 'Device', value: c.device === 'Unknown' ? null : c.device },
            { label: 'Browser / app', value: c.browser === 'Not recorded' ? null : c.browser },
            { label: 'Operating system', value: c.os === '—' ? null : c.os },
            { label: 'Request ID', value: row.requestId, mono: true, wide: true },
            {
              label: 'Raw user agent',
              value: row.userAgent && row.userAgent !== 'unknown' ? row.userAgent : null,
              mono: true,
              wide: true,
            },
          ]}
        />
      </DetailSection>

      <DetailSection title="Changes" icon={Users}>
        {keys.length === 0 ? (
          <p className="text-xs text-ink-500">No field values were recorded for this event.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-canvas-well text-[11px] font-semibold text-ink-500">
                <tr>
                  <th className="px-3 py-2">Field</th>
                  <th className="px-3 py-2">Before</th>
                  <th className="px-3 py-2">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {keys.map((k) => {
                  const changed = before[k] !== after[k];
                  return (
                    <tr key={k} className={changed ? 'bg-coral-50' : ''}>
                      <td className="px-3 py-2 font-semibold text-ink-700">{labelKey(k)}</td>
                      <td className="max-w-[12rem] break-words px-3 py-2 font-mono text-[11px] text-ink-500">
                        {before[k] ?? '—'}
                      </td>
                      <td
                        className={`max-w-[12rem] break-words px-3 py-2 font-mono text-[11px] ${
                          changed ? 'font-bold text-ink-950' : 'text-ink-500'
                        }`}
                      >
                        {after[k] ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DetailSection>

      <DetailSection title="Chain seal" icon={Link2}>
        <p className="mb-3 text-xs text-ink-500">
          Each entry stores a SHA-256 fingerprint of itself plus the entry before it. Changing any old entry
          breaks every fingerprint after it, which &ldquo;Verify chain&rdquo; detects.
        </p>
        <InfoGrid
          items={[
            { label: 'Previous fingerprint', value: row.prevHash, mono: true, wide: true },
            { label: 'This fingerprint', value: row.rowHash, mono: true, wide: true },
          ]}
        />
        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-500">
          <Hash className="h-3 w-3" />
          <Clock className="h-3 w-3" /> Recorded {formatDateTime(row.createdAt)} IST
        </div>
      </DetailSection>
    </DetailDrawer>
  );
}
