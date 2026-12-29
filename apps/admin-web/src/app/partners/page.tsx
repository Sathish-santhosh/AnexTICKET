'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  Clock,
  Download,
  FileWarning,
  Hourglass,
  MessageSquareWarning,
  PauseCircle,
  Plus,
  RefreshCw,

} from 'lucide-react';
import { AdminPartnerRow } from '@anexticket/shared';
import dynamic from 'next/dynamic';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, DataTableColumn } from '@/components/data-table';
import {
  Avatar,
  Banner,
  FilterSelect,
  PageHeader,
  StatTiles,
  ViewButton,
  formatDate,
} from '@/components/list-kit';
import { useAdminPartnersQuery, usePartnerTiersQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useProductLines } from '@/lib/product-lines';

// The 6-step wizard (forms, uploads, pincode lookup) loads only when "Add Partner" is opened.
const AddPartnerWizard = dynamic(
  () => import('@/components/add-partner-wizard').then((m) => m.AddPartnerWizard),
  { ssr: false },
);

type StatusKey = 'PENDING_REVIEW' | 'INFO_REQUESTED' | 'APPROVED' | 'SUSPENDED' | 'REJECTED' | 'DRAFT';

const STATUS_META: Record<StatusKey, { label: string; cls: string }> = {
  APPROVED: { label: 'Active', cls: 'bg-signalGreen-50 text-signalGreen-700' },
  PENDING_REVIEW: { label: 'Waiting for review', cls: 'bg-coral-50 text-coral-600' },
  INFO_REQUESTED: { label: 'Info requested', cls: 'bg-navy-50 text-navy-900' },
  REJECTED: { label: 'Rejected', cls: 'bg-signalRed-50 text-signalRed-700' },
  SUSPENDED: { label: 'Suspended', cls: 'bg-signalRed-50 text-signalRed-700' },
  DRAFT: { label: 'Draft', cls: 'bg-canvas-well text-ink-500' },
};

/** Suspension overrides the approval state in every view. */
function statusOf(p: AdminPartnerRow): StatusKey {
  if (p.status === 'SUSPENDED') return 'SUSPENDED';
  return (p.approvalStatus in STATUS_META ? p.approvalStatus : 'DRAFT') as StatusKey;
}

function PartnerStatus({ p }: { p: AdminPartnerRow }) {
  const m = STATUS_META[statusOf(p)];
  return (
    <div className="space-y-1">
      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${m.cls}`}>{m.label}</span>
      {p.approvalStatus === 'APPROVED' && !p.documentsValid && (
        <div className="flex items-center gap-1 text-[10px] font-semibold text-signalRed-700">
          <FileWarning className="h-3 w-3" /> Documents need renewal
        </div>
      )}
    </div>
  );
}

export default function AdminPartnersPage() {
  const { user, hasPermission } = useAuth();
  const canApprove = hasPermission('partner:approve');
  const productLines = useProductLines();

  const [status, setStatus] = useState('');
  const [tier, setTier] = useState('');
  const [product, setProduct] = useState('');
  const [state, setState] = useState('');
  const [docs, setDocs] = useState('');
  const [search, setSearch] = useState('');
  // Deep link from notifications: /partners?status=PENDING_REVIEW
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('status');
    if (s && s in STATUS_META) setStatus(s);
  }, []);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  // Deep link from the dashboard: /partners?add=1 opens the Add Partner wizard
  useEffect(() => {
    if (canApprove && new URLSearchParams(window.location.search).get('add') === '1') setShowCreateModal(true);
  }, [canApprove]);

  const partnersQuery = useAdminPartnersQuery('ALL', Boolean(user));
  const tiersQuery = usePartnerTiersQuery(Boolean(user));
  const all = useMemo(() => partnersQuery.data?.items ?? [], [partnersQuery.data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: all.length, DOCS: 0 };
    for (const p of all) {
      const k = statusOf(p);
      c[k] = (c[k] ?? 0) + 1;
      if (p.approvalStatus === 'APPROVED' && !p.documentsValid) c.DOCS += 1;
    }
    return c;
  }, [all]);

  const stateOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) if (p.state) m.set(p.state, (m.get(p.state) ?? 0) + 1);
    return [...m.entries()].map(([value, count]) => ({ value, label: value, count })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const productOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) for (const c of p.serviceCategories) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m.entries()]
      .map(([value, count]) => ({ value, label: productLines.label(value), count }))
      .sort((a, b) => b.count - a.count);
  }, [all, productLines]);

  const tierOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) m.set(p.tier, (m.get(p.tier) ?? 0) + 1);
    const known = tiersQuery.data?.map((t) => t.code) ?? [];
    const codes = Array.from(new Set([...known, ...m.keys()])).sort();
    return codes.map((code) => ({ value: code, label: `Tier ${code}`, count: m.get(code) ?? 0 }));
  }, [all, tiersQuery.data]);

  const rows = useMemo(
    () =>
      all.filter(
        (p) =>
          (!status || (status === 'DOCS' ? p.approvalStatus === 'APPROVED' && !p.documentsValid : statusOf(p) === status)) &&
          (!tier || p.tier === tier) &&
          (!product || p.serviceCategories.includes(product)) &&
          (!state || p.state === state) &&
          (!docs || (docs === 'valid' ? p.documentsValid : !p.documentsValid)),
      ),
    [all, status, tier, product, state, docs],
  );
  const activeFilterCount = [status, tier, product, state, docs].filter(Boolean).length + (search ? 1 : 0);

  function exportCsv() {
    const header = ['Partner', 'Entity', 'GSTIN', 'Owner', 'Email', 'Phone', 'City', 'State', 'Pincode', 'Products', 'Tier', 'Open/Max', 'Radius km', 'Status', 'Docs valid', 'Joined'];
    const lines = rows.map((p) =>
      [
        p.legalName,
        p.entityType,
        p.gstin ?? '',
        p.owner?.fullName ?? '',
        p.owner?.email ?? p.contactEmail ?? '',
        p.owner?.phone ?? p.contactPhone ?? '',
        p.city ?? '',
        p.state ?? '',
        p.pincode ?? '',
        p.serviceCategories.join(' '),
        p.tier,
        `${p.openTicketCount}/${p.maxOpenTickets}`,
        p.maxRadiusKm,
        STATUS_META[statusOf(p)].label,
        p.documentsValid ? 'Yes' : 'No',
        formatDate(p.createdAt),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'partners.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const partnerColumns = useMemo<DataTableColumn<AdminPartnerRow>[]>(
    () => [
      {
        key: 'org',
        header: 'Partner',
        sortValue: (p) => p.legalName,
        render: (p) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={p.legalName} tone="teal" size="sm" />
            <div className="min-w-0">
              <div className="truncate font-bold text-ink-950">{p.legalName}</div>
              <div className="truncate text-[11px] text-ink-500">
                {p.entityType.replace(/_/g, ' ').toLowerCase()}
                {p.gstin ? ` · GST ${p.gstin}` : ''}
              </div>
            </div>
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Owner',
        sortValue: (p) => p.owner?.fullName ?? p.contactEmail ?? '',
        render: (p) => (
          <div className="min-w-0">
            <div className="truncate font-semibold text-ink-900">{p.owner?.fullName ?? '—'}</div>
            <div className="truncate text-[11px] text-ink-500">{p.owner?.phone ?? p.contactPhone ?? p.owner?.email ?? p.contactEmail ?? '—'}</div>
          </div>
        ),
      },
      {
        key: 'location',
        header: 'Location',
        sortValue: (p) => p.city ?? p.pincode ?? '',
        render: (p) => (
          <div>
            <div className="text-ink-900">{[p.city, p.state].filter(Boolean).join(', ') || '—'}</div>
            <div className="text-[11px] text-ink-500">
              {p.pincode ?? '—'} · up to {p.maxRadiusKm} km
            </div>
          </div>
        ),
      },
      {
        key: 'products',
        header: 'Products',
        render: (p) => (
          <div className="flex max-w-[200px] flex-wrap gap-1">
            {p.serviceCategories.length === 0 && <span className="text-ink-400">—</span>}
            {p.serviceCategories.map((cat) => (
              <span key={cat} title={productLines.label(cat)} className="rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-navy-900">
                {productLines.shortLabel(cat)}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'tier',
        header: 'Tier · Load',
        sortValue: (p) => p.openTicketCount / Math.max(1, p.maxOpenTickets),
        render: (p) => {
          const pct = Math.min(100, Math.round((p.openTicketCount / Math.max(1, p.maxOpenTickets)) * 100));
          return (
            <div className="w-28">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-ink-950">Tier {p.tier}</span>
                <span className="tabular-nums text-ink-500">
                  {p.openTicketCount}/{p.maxOpenTickets}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas-well">
                <div
                  className={`bar-grow-x h-full rounded-full ${pct >= 90 ? 'bg-signalRed-600' : pct >= 60 ? 'bg-coral-500' : 'bg-tealBrand-600'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-0.5 text-[10px] text-ink-500">Team of {p.teamSize}</div>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortValue: (p) => statusOf(p),
        render: (p) => <PartnerStatus p={p} />,
      },
      {
        key: 'action',
        header: '',
        align: 'right',
        render: (p) => <ViewButton href={`/partners/${p.id}`} label={p.approvalStatus === 'PENDING_REVIEW' || p.approvalStatus === 'INFO_REQUESTED' ? 'Review' : 'View'} />,
      },
    ],
    [productLines],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Building2}
          title="Partners"
          subtitle="Every service partner on the platform. Open a partner to see their documents, coverage and engineers, and to approve, reject or suspend them. Partners you add here are approved straight away."
          primary={
            canApprove ? (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setShowCreateModal(true);
                }}
                className="btn-royal rounded-full text-xs"
              >
                <Plus className="h-4 w-4" /> Add partner
              </button>
            ) : undefined
          }
          actions={[
            {
              label: 'Show applications to review',
              hint: 'Waiting for review or info requested',
              icon: Hourglass,
              onClick: () => setStatus('PENDING_REVIEW'),
            },
            { label: 'Download list (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
            { label: 'Refresh', icon: RefreshCw, onClick: () => void partnersQuery.refetch() },
          ]}
        />

        <StatTiles
          loading={partnersQuery.isPending}
          active={status || 'ALL'}
          onSelect={(k) => setStatus(k === 'ALL' || status === k ? '' : k)}
          items={[
            { key: 'ALL', label: 'All partners', value: counts.ALL, icon: Building2, tone: 'ink' },
            { key: 'PENDING_REVIEW', label: 'To review', value: counts.PENDING_REVIEW ?? 0, hint: 'Need your decision', icon: Clock, tone: 'orange' },
            { key: 'INFO_REQUESTED', label: 'Info requested', value: counts.INFO_REQUESTED ?? 0, hint: 'Waiting on partner', icon: MessageSquareWarning, tone: 'navy' },
            { key: 'APPROVED', label: 'Active', value: counts.APPROVED ?? 0, hint: 'Taking jobs', icon: BadgeCheck, tone: 'green' },
            { key: 'SUSPENDED', label: 'Suspended', value: counts.SUSPENDED ?? 0, icon: PauseCircle, tone: 'red' },
            { key: 'DOCS', label: 'Docs to renew', value: counts.DOCS, hint: 'Expired documents', icon: FileWarning, tone: 'red' },
          ]}
        />

        {banner && <Banner kind={banner.kind} onClose={() => setBanner(null)}>{banner.text}</Banner>}
        {partnersQuery.isError && <Banner kind="err">Couldn&apos;t load partners: {partnersQuery.error.message}</Banner>}

        <DataTable
          rows={rows}
          columns={partnerColumns}
          getRowId={(p) => p.id}
          loading={!user || partnersQuery.isPending}
          skeletonRows={6}
          minWidthClass="min-w-[1000px]"
          defaultPageSize={20}
          pageSizeOptions={[10, 20, 50, 100]}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search company, owner, GST, city or pincode"
          searchFilter={(p, q) =>
            p.legalName.toLowerCase().includes(q) ||
            (p.tradeName ?? '').toLowerCase().includes(q) ||
            (p.gstin ?? '').toLowerCase().includes(q) ||
            (p.city ?? '').toLowerCase().includes(q) ||
            (p.pincode ?? '').toLowerCase().includes(q) ||
            (p.owner?.fullName ?? '').toLowerCase().includes(q) ||
            (p.owner?.phone ?? p.contactPhone ?? '').toLowerCase().includes(q) ||
            (p.owner?.email ?? p.contactEmail ?? '').toLowerCase().includes(q)
          }
          filters={
            <>
              <FilterSelect label="Status" value={status} onChange={setStatus} options={(Object.keys(STATUS_META) as StatusKey[]).map((k) => ({ value: k, label: STATUS_META[k].label, count: counts[k] ?? 0 }))} />
              <FilterSelect label="Tier" value={tier} onChange={setTier} options={tierOptions} />
              <FilterSelect label="Product" value={product} onChange={setProduct} options={productOptions} />
              <FilterSelect label="State" value={state} onChange={setState} options={stateOptions} />
              <FilterSelect
                label="Documents"
                value={docs}
                onChange={setDocs}
                options={[
                  { value: 'valid', label: 'All valid' },
                  { value: 'expired', label: 'Need renewal' },
                ]}
              />
            </>
          }
          activeFilterCount={activeFilterCount}
          onClearFilters={() => {
            setStatus('');
            setTier('');
            setProduct('');
            setState('');
            setDocs('');
            setSearch('');
          }}
          emptyTitle="No partners match"
          emptyDescription="Try another search, or clear the filters."
        />
      </div>

      {/* Admin Add Partner wizard (auto-approved) */}
      {showCreateModal && (
        <AddPartnerWizard
          onClose={() => setShowCreateModal(false)}
          onCreated={(text) => setBanner({ kind: 'ok', text })}
        />
      )}
    </AdminShell>
  );
}
