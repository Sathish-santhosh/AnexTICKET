'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlarmClock,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Hourglass,
  Inbox,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  Timer,
  UserCircle2,
} from 'lucide-react';
import {
  COMPLAINT_ACK_HOURS,
  COMPLAINT_CATEGORIES,
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_RESOLVE_DAYS,
  type AdminComplaintDto,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { ComplaintDue, ComplaintItem, ComplaintStatusBadge } from '@/components/complaints-ui';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import {
  Banner,
  DetailDrawer,
  DetailSection,
  FilterSelect,
  InfoGrid,
  PageHeader,
  StatTiles,
  TabPills,
  ViewButton,
  formatDateTime,
  timeAgo,
} from '@/components/list-kit';
import { StatusBadge } from '@/components/ticket-ui';
import { useAuth } from '@/lib/auth-context';
import {
  type ComplaintFilters,
  type ComplaintStatusFilter,
  useAdminComplaintSummaryQuery,
  useAdminComplaintsQuery,
} from '@/lib/complaint-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const STATUS_TABS: Array<{ value: ComplaintStatusFilter; label: string }> = [
  { value: 'UNRESOLVED', label: 'Unresolved' },
  { value: 'OPEN', label: 'New' },
  { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'ALL', label: 'All' },
];

/** AnexSECURE support complaint queue: search, filter, open a complaint to read it in full and act on it. */
export default function AdminComplaintsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('complaint:read_all'));
  const canManage = canRead && hasPermission('complaint:resolve');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const [filters, setFilters] = useState<ComplaintFilters>({
    status: 'UNRESOLVED',
    overdue: false,
    category: '',
    page: 1,
    pageSize: 25,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  // Deep link from notifications: /complaints?overdue=1
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('overdue') === '1') {
      setFilters((f) => ({ ...f, overdue: true, page: 1 }));
    }
  }, []);
  useEffect(() => setFilters((f) => (f.q === q || (!f.q && !q) ? f : { ...f, q, page: 1 })), [q]);

  const complaints = useAdminComplaintsQuery(filters, canRead);
  const summary = useAdminComplaintSummaryQuery(canRead);
  const s = summary.data;
  const rows = complaints.data?.items ?? [];
  const open = rows.find((c) => c.id === openId) ?? null;
  const set = (patch: Partial<ComplaintFilters>) => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const activeFilterCount =
    (filters.category ? 1 : 0) + (filters.overdue ? 1 : 0) + (search ? 1 : 0) + (filters.status !== 'UNRESOLVED' ? 1 : 0);

  const catCount = new Map((s?.byCategory ?? []).map((c) => [c.category, c]));

  function exportCsv() {
    const header = ['Request', 'Category', 'Status', 'Customer', 'Partner', 'Engineer', 'Raised', 'Resolve by', 'Overdue', 'Description', 'Resolution'];
    const lines = rows.map((c) =>
      [
        c.ticketNo,
        c.categoryLabel,
        c.statusLabel,
        c.customerName,
        c.partnerName ?? '',
        c.engineerName ?? '',
        formatDateTime(c.createdAt),
        formatDateTime(c.resolveDueAt),
        c.overdue ? 'Yes' : 'No',
        c.description,
        c.resolution ?? '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'complaints.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<AdminComplaintDto>[]>(
    () => [
      {
        key: 'complaint',
        header: 'Complaint',
        sortValue: (c) => c.category,
        render: (c) => (
          <div className="min-w-0 max-w-[340px]">
            <div className="flex items-center gap-2">
              {c.overdue && <AlarmClock className="h-3.5 w-3.5 shrink-0 text-signalRed-700" aria-label="Overdue" />}
              <span className="text-[13px] font-semibold text-ink-950">{c.categoryLabel}</span>
            </div>
            <div className="line-clamp-2 text-[11px] text-ink-500" title={c.description}>
              {c.description}
            </div>
          </div>
        ),
      },
      {
        key: 'ticket',
        header: 'Request',
        sortValue: (c) => c.ticketNo,
        render: (c) => (
          <div className="min-w-0">
            <Link href={`/requests/${c.ticketId}`} className="whitespace-nowrap font-mono text-xs font-bold text-navy-900 hover:underline">
              {c.ticketNo}
            </Link>
            <div className="mt-0.5">
              <StatusBadge status={c.ticketStatus} />
            </div>
          </div>
        ),
      },
      {
        key: 'customer',
        header: 'Customer · partner',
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
            <div className="text-ink-500">raised {timeAgo(c.createdAt)}</div>
          </div>
        ),
      },
      { key: 'view', header: '', align: 'right', render: (c) => <ViewButton onClick={() => setOpenId(c.id)} /> },
    ],
    [],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={MessageSquareWarning}
          title="Complaints"
          subtitle={`Customer complaints about a service request. Acknowledge within ${COMPLAINT_ACK_HOURS} hours and resolve within ${COMPLAINT_RESOLVE_DAYS} days; while a complaint is open the request does not auto-close.`}
          actions={[
            { label: 'Show overdue only', icon: AlarmClock, onClick: () => set({ overdue: true }) },
            { label: 'Download this page (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            {
              label: 'Refresh',
              icon: RefreshCw,
              onClick: () => {
                void complaints.refetch();
                void summary.refetch();
              },
            },
          ]}
        />

        {!canRead && user && <Banner kind="err">Your role can&apos;t view complaints (needs complaint access).</Banner>}

        <StatTiles
          loading={canRead && summary.isPending}
          active={filters.overdue ? 'OVERDUE' : filters.status}
          onSelect={(k) =>
            k === 'OVERDUE'
              ? set({ overdue: !filters.overdue, status: 'UNRESOLVED' })
              : set({ status: k as ComplaintStatusFilter, overdue: false })
          }
          items={[
            { key: 'UNRESOLVED', label: 'Unresolved', value: (s?.open ?? 0) + (s?.acknowledged ?? 0), hint: `${s?.last30d ?? 0} raised in 30 days`, icon: Inbox, tone: 'ink' },
            { key: 'OPEN', label: 'New', value: s?.open ?? 0, hint: `Acknowledge in ${COMPLAINT_ACK_HOURS} h`, icon: Circle, tone: 'orange' },
            { key: 'ACKNOWLEDGED', label: 'Acknowledged', value: s?.acknowledged ?? 0, hint: 'Being worked on', icon: Hourglass, tone: 'navy' },
            { key: 'OVERDUE', label: 'Overdue', value: s?.overdue ?? 0, hint: 'Past a due time', icon: AlarmClock, tone: 'red' },
            {
              key: 'RESOLVED',
              label: 'Resolved',
              value: s?.resolved ?? 0,
              hint:
                s?.avgResolveHours === null || s?.avgResolveHours === undefined ? 'No recent resolutions' : `Avg ${s.avgResolveHours} h to resolve`,
              icon: CheckCircle2,
              tone: 'green',
            },
          ]}
        />

        {s && s.byCategory.length > 0 && (
          <section className="at-card rounded-2xl p-4" aria-label="Complaints by category">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-bold text-ink-950">What customers complain about</h2>
              <span className="text-[11px] text-ink-500">Click a category to filter</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {COMPLAINT_CATEGORIES.map((cat) => {
                const c = catCount.get(cat);
                const total = Math.max(1, ...s.byCategory.map((x) => x.count));
                const on = filters.category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ category: on ? '' : cat })}
                    className={`rounded-xl border p-2.5 text-left transition ${on ? 'border-navy-900/40 bg-navy-50' : 'border-line hover:bg-canvas-well'}`}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="truncate font-semibold text-ink-700">{COMPLAINT_CATEGORY_LABELS[cat]}</span>
                      <b className="tabular-nums text-ink-950">{c?.count ?? 0}</b>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas-well">
                      <div className="bar-grow-x h-full rounded-full bg-navy-700" style={{ width: `${((c?.count ?? 0) / total) * 100}%` }} />
                    </div>
                    <div className="mt-1 text-[10px] text-ink-500">{c?.unresolved ?? 0} unresolved</div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <DataTable
          rows={rows}
          columns={columns}
          getRowId={(c) => c.id}
          onRowClick={(c) => setOpenId(c.id)}
          loading={complaints.isPending && canRead}
          minWidthClass="min-w-[960px]"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search request, customer, partner"
          filters={
            <>
              <TabPills
                value={filters.status}
                onChange={(v) => set({ status: v as ComplaintStatusFilter })}
                options={STATUS_TABS.map((t) => ({ value: t.value, label: t.label }))}
                label="Complaint status"
              />
              <FilterSelect
                label="Category"
                value={filters.category ?? ''}
                onChange={(v) => set({ category: v })}
                options={COMPLAINT_CATEGORIES.map((c) => ({ value: c, label: COMPLAINT_CATEGORY_LABELS[c], count: catCount.get(c)?.count ?? 0 }))}
              />
              <button
                type="button"
                onClick={() => set({ overdue: !filters.overdue })}
                aria-pressed={filters.overdue}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition ${
                  filters.overdue
                    ? 'bg-signalRed-600 text-white'
                    : 'border border-signalRed-500/30 bg-canvas-card text-signalRed-700 hover:bg-signalRed-50'
                }`}
              >
                <AlarmClock className="h-3.5 w-3.5" /> Overdue
              </button>
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setSearch('');
            setFilters((f) => ({ ...f, status: 'UNRESOLVED', overdue: false, category: '', q: '', page: 1 }));
          }}
          emptyTitle={complaints.isError ? 'Could not load complaints' : 'No complaints match'}
          emptyDescription={complaints.isError ? complaints.error.message : 'Try another search, or clear the filters.'}
          serverPagination={
            complaints.data
              ? {
                  page: filters.page,
                  pageSize: filters.pageSize,
                  total: complaints.data.total,
                  onPageChange: (p) => setFilters((f) => ({ ...f, page: p })),
                  onPageSizeChange: (size) => setFilters((f) => ({ ...f, pageSize: size, page: 1 })),
                }
              : undefined
          }
        />
      </div>

      {open && <ComplaintDrawer c={open} canManage={canManage} onClose={() => setOpenId(null)} />}
    </AdminShell>
  );
}

/* ───────────────────────── Complaint detail ───────────────────────── */

function ComplaintDrawer({ c, canManage, onClose }: { c: AdminComplaintDto; canManage: boolean; onClose: () => void }) {
  const steps = [
    { label: 'Raised', at: c.createdAt, done: true, late: false, note: c.raisedByName ? `by ${c.raisedByName}` : undefined },
    {
      label: 'Acknowledged',
      at: c.acknowledgedAt,
      done: Boolean(c.acknowledgedAt),
      late: Boolean(c.ackBreachedAt),
      note: c.acknowledgedAt ? (c.ownerName ? `by ${c.ownerName}` : undefined) : `due ${formatDateTime(c.ackDueAt)}`,
    },
    {
      label: 'Resolved',
      at: c.resolvedAt,
      done: Boolean(c.resolvedAt),
      late: Boolean(c.resolveBreachedAt),
      note: c.resolvedAt ? undefined : `due ${formatDateTime(c.resolveDueAt)}`,
    },
  ];
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={c.categoryLabel}
      subtitle={
        <span>
          On request{' '}
          <Link href={`/requests/${c.ticketId}`} className="font-mono font-bold text-navy-900 hover:underline">
            {c.ticketNo}
          </Link>{' '}
          · raised {formatDateTime(c.createdAt)}
        </span>
      }
      header={
        <div className="flex flex-wrap items-center gap-2">
          <ComplaintStatusBadge status={c.status} />
          {c.overdue && (
            <span className="inline-flex items-center gap-1 rounded-full bg-signalRed-50 px-2.5 py-0.5 text-[10px] font-bold text-signalRed-700">
              <AlarmClock className="h-3 w-3" /> Overdue
            </span>
          )}
          <StatusBadge status={c.ticketStatus} />
        </div>
      }
    >
      <DetailSection title="What the customer said" icon={FileText}>
        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-ink-950">{c.description}</p>
      </DetailSection>

      <DetailSection title="Progress" icon={Timer}>
        <ol className="relative space-y-4 border-l border-line pl-5">
          {steps.map((st) => (
            <li key={st.label} className="relative">
              <span
                className={`absolute -left-[27px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-canvas-card ${
                  st.done ? 'bg-tealBrand-600' : st.late ? 'bg-signalRed-600' : 'bg-line'
                }`}
              >
                {st.done && <CheckCircle2 className="h-3 w-3 text-white" />}
              </span>
              <div className="text-xs font-bold text-ink-950">
                {st.label}
                {st.late && <span className="ml-2 text-[10px] font-bold text-signalRed-700">Target missed</span>}
              </div>
              <div className="text-[11px] text-ink-500">
                {st.at ? formatDateTime(st.at) : 'Not yet'}
                {st.note ? ` · ${st.note}` : ''}
              </div>
            </li>
          ))}
        </ol>
      </DetailSection>

      <DetailSection title="People" icon={UserCircle2}>
        <InfoGrid
          items={[
            { label: 'Customer', value: c.customerName },
            { label: 'Raised by', value: c.raisedByName },
            { label: 'Partner', value: c.partnerName ?? 'No partner yet' },
            { label: 'Engineer', value: c.engineerName },
            { label: 'Support owner', value: c.ownerName ?? 'Not picked up yet' },
          ]}
        />
      </DetailSection>

      <DetailSection title={c.status === 'RESOLVED' ? 'Outcome' : 'Act on it'} icon={ShieldAlert}>
        {!canManage && c.status !== 'RESOLVED' && (
          <p className="mb-2 text-[11px] text-ink-500">Only support staff with complaint access can acknowledge or resolve.</p>
        )}
        <ul>
          <ComplaintItem ticketId={c.ticketId} c={c} canManage={canManage} />
        </ul>
      </DetailSection>
    </DetailDrawer>
  );
}
