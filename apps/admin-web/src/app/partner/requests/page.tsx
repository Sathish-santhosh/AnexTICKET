'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight, ClipboardList, Download, Search, UserRoundCheck, UserRoundX, X } from 'lucide-react';
import {
  PARTNER_TICKET_FILTERS,
  PREFERRED_SLOT_LABELS,
  type PartnerTicketFilter,
  type PartnerTicketSummary,
  type Priority,
  type ProductLine,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge, StatusBadge, formatAge } from '@/components/ticket-ui';
import { useProductLines } from '@/lib/product-lines';
import { PartnerComplaintFlag } from '@/components/complaints-ui';
import { usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import {
  fetchAllPartnerTickets,
  useLivePartnerTickets,
  usePartnerTicketsQuery,
  type PartnerTicketExtraFilters,
} from '@/lib/partner-ticket-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const FILTER_LABELS: Record<PartnerTicketFilter, string> = {
  ACTIVE: 'Active',
  ALLOCATED: 'Needs engineer',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  DONE: 'Done',
  ALL: 'All',
};
const PRIORITIES: Priority[] = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'];
const FILTER_KEYS = ['q', 'priority', 'productLine', 'engineerId', 'sla', 'from', 'to'] as const;

function readFilters(sp: URLSearchParams): PartnerTicketExtraFilters {
  const f: Record<string, string> = {};
  for (const k of FILTER_KEYS) {
    const v = sp.get(k);
    if (v) f[k] = v;
  }
  return f as PartnerTicketExtraFilters;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote everything; neutralise spreadsheet formulas
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows: PartnerTicketSummary[]): string {
  const header = ['Ticket no', 'Status', 'Priority', 'Product', 'Issue', 'City', 'Pincode', 'Visit date', 'Slot', 'Allocated at', 'Engineer', 'Engineer ID', 'SLA late', 'Complaint open'];
  const lines = rows.map((t) =>
    [
      t.ticketNo,
      t.statusLabel,
      t.priority,
      PRODUCT_LABEL[t.productLine],
      t.issueName,
      t.city,
      t.pincode,
      t.preferredDate,
      PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0],
      t.allocatedAt ? new Date(t.allocatedAt).toLocaleString('en-IN') : '',
      t.engineer?.fullName ?? '',
      t.engineer?.anexEngineerId ?? '',
      t.sla.breachedStages.length ? t.sla.breachedStages.join(' ') : t.sla.breached ? 'yes' : '',
      t.disputed ? 'yes' : '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.map(csvCell).join(','), ...lines].join('\r\n');
}

function PartnerRequestsInner() {
  const productLines = useProductLines();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('ticket:assign_engineer'));

  const initialStatus = searchParams.get('status');
  const [status, setStatus] = useState<PartnerTicketFilter>(
    PARTNER_TICKET_FILTERS.includes(initialStatus as PartnerTicketFilter) ? (initialStatus as PartnerTicketFilter) : 'ACTIVE',
  );
  const [filters, setFilters] = useState<PartnerTicketExtraFilters>(() => readFilters(new URLSearchParams(searchParams.toString())));
  const [qInput, setQInput] = useState(filters.q ?? '');
  const debouncedQ = useDebouncedValue(qInput.trim(), 300);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const effective = useMemo(() => ({ ...filters, q: debouncedQ || undefined }), [filters, debouncedQ]);
  const activeFilterCount = Object.values(effective).filter(Boolean).length;

  // Keep the URL in step so a filtered view can be bookmarked or shared
  useEffect(() => {
    const params = new URLSearchParams();
    if (status !== 'ACTIVE') params.set('status', status);
    for (const [k, v] of Object.entries(effective)) if (v) params.set(k, String(v));
    const next = params.toString();
    if (next !== searchParams.toString()) router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [status, effective, pathname, router, searchParams]);

  useEffect(() => setPage(1), [status, effective]);

  const list = usePartnerTicketsQuery(status, page, canRead, effective);
  const live = useLivePartnerTickets(canRead);
  const needsEngineer = usePartnerTicketsQuery('ALLOCATED', 1, canRead);
  const dossier = usePartnerSelfDossierQuery(canRead);

  const data = list.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const setFilter = <K extends keyof PartnerTicketExtraFilters>(key: K, value: PartnerTicketExtraFilters[K] | '') =>
    setFilters((prev) => ({ ...prev, [key]: value || undefined }));

  async function downloadCsv() {
    setExporting(true);
    setExportError(null);
    try {
      const rows = await fetchAllPartnerTickets(status, effective);
      const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `service-requests-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <ClipboardList className="h-6 w-6 text-navy-900" /> Service Requests
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Requests AnexSECURE allocated to your company. Assign a verified engineer to each new one.
            </p>
          </div>
          {canRead && (
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button type="button" onClick={downloadCsv} disabled={exporting || !data?.total} className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">
                <Download className="h-3.5 w-3.5" /> {exporting ? 'Preparing…' : 'Download CSV'}
              </button>
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                  live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'animate-pulse bg-tealBrand' : 'bg-ink-400'}`} aria-hidden="true" />
                {live.status === 'live' ? 'Live' : 'Connecting…'}
              </span>
            </div>
          )}
        </div>

        {user && !canRead && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view service requests (needs ticket:assign_engineer).
          </div>
        )}
        {exportError && (
          <div role="alert" className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            {exportError}
          </div>
        )}

        {canRead && (
          <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter requests by status">
              {PARTNER_TICKET_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={status === f}
                  onClick={() => setStatus(f)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
                    status === f ? 'bg-navy-700 text-white' : 'border border-line bg-canvas-card text-ink-700 hover:bg-canvas-muted'
                  }`}
                >
                  {FILTER_LABELS[f]}
                  {f === 'ALLOCATED' && (needsEngineer.data?.total ?? 0) > 0 && (
                    <span className="rounded-full bg-brandRed px-1.5 text-[10px] tabular-nums text-white">{needsEngineer.data?.total}</span>
                  )}
                </button>
              ))}
            </div>

            <section className="at-card grid grid-cols-2 gap-2 rounded-2xl p-3 text-xs md:grid-cols-4 xl:grid-cols-8" aria-label="More filters">
              <div className="relative col-span-2">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-500" />
                <input
                  value={qInput}
                  onChange={(e) => setQInput(e.target.value)}
                  placeholder="Ticket no, city, pincode, customer"
                  aria-label="Search requests"
                  className="input-light pl-9 text-xs"
                />
              </div>
              <select aria-label="Priority" className="input-light text-xs" value={filters.priority ?? ''} onChange={(e) => setFilter('priority', e.target.value as Priority)}>
                <option value="">Any priority</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p.charAt(0) + p.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
              <select aria-label="Product" className="input-light text-xs" value={filters.productLine ?? ''} onChange={(e) => setFilter('productLine', e.target.value as ProductLine)}>
                <option value="">Any product</option>
                {productLines.lines.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
              <select aria-label="Engineer" className="input-light text-xs" value={filters.engineerId ?? ''} onChange={(e) => setFilter('engineerId', e.target.value)}>
                <option value="">Any engineer</option>
                <option value="UNASSIGNED">No engineer yet</option>
                {dossier.data?.engineers.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName}
                  </option>
                ))}
              </select>
              <select aria-label="SLA" className="input-light text-xs" value={filters.sla ?? ''} onChange={(e) => setFilter('sla', e.target.value as 'BREACHED' | 'MISSED')}>
                <option value="">Any SLA</option>
                <option value="BREACHED">Past due now</option>
                <option value="MISSED">Missed any step</option>
              </select>
              <label className="flex items-center gap-1.5">
                <span className="shrink-0 text-ink-500">From</span>
                <input type="date" aria-label="Allocated from" className="input-light text-xs" value={filters.from ?? ''} max={filters.to} onChange={(e) => setFilter('from', e.target.value)} />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="shrink-0 text-ink-500">To</span>
                <input type="date" aria-label="Allocated to" className="input-light text-xs" value={filters.to ?? ''} min={filters.from} onChange={(e) => setFilter('to', e.target.value)} />
              </label>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilters({});
                    setQInput('');
                  }}
                  className="btn-ghost col-span-2 justify-center px-3 py-1.5 text-[11px] md:col-span-1"
                >
                  <X className="h-3.5 w-3.5" /> Clear ({activeFilterCount})
                </button>
              )}
            </section>

            {data && (
              <p className="text-[11px] text-ink-500" aria-live="polite">
                {data.total} request{data.total === 1 ? '' : 's'}
              </p>
            )}

            <section className="at-card overflow-hidden rounded-2xl">
              {list.isPending && (
                <div className="space-y-2 p-4" aria-busy="true">
                  <div className="skeleton h-14 w-full rounded-xl" />
                  <div className="skeleton h-14 w-full rounded-xl" />
                  <div className="skeleton h-14 w-full rounded-xl" />
                </div>
              )}
              {list.isError && (
                <p className="m-4 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">{list.error.message}</p>
              )}
              {data && data.items.length === 0 && (
                <p className="p-8 text-center text-sm text-ink-500">
                  {activeFilterCount > 0
                    ? 'No requests match these filters.'
                    : `No ${status === 'ALL' ? '' : `${FILTER_LABELS[status].toLowerCase()} `}requests right now. New allocations appear here live.`}
                </p>
              )}
              {data && data.items.length > 0 && (
                <ul className="divide-y divide-line">
                  {data.items.map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/partner/requests/${t.id}`}
                        className={`flex items-center gap-3 px-4 py-3.5 transition hover:bg-canvas-muted ${live.recentIds[t.id] ? 'bg-navy-50' : ''}`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-navy-700">{t.ticketNo}</span>
                            <StatusBadge status={t.status} label={t.statusLabel} />
                            <PriorityBadge priority={t.priority} />
                            <SlaBadge sla={t.sla} compact />
                            {t.disputed && <PartnerComplaintFlag />}
                          </div>
                          <div className="mt-1 truncate text-[13px] font-semibold text-ink-950">
                            {PRODUCT_LABEL[t.productLine]} · {t.issueName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-ink-500">
                            <span>
                              {t.city} <span className="font-mono">{t.pincode}</span>
                            </span>
                            <span>
                              Visit{' '}
                              {new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ·{' '}
                              {PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0]}
                            </span>
                            {t.minutesSinceAllocation !== null && <span>Allocated {formatAge(t.minutesSinceAllocation)} ago</span>}
                          </div>
                        </div>
                        <div className="hidden shrink-0 text-right text-[11px] sm:block">
                          {t.engineer ? (
                            <span className="inline-flex items-center gap-1 text-ink-700">
                              <UserRoundCheck className="h-3.5 w-3.5 text-tealBrand-600" aria-hidden="true" />
                              {t.engineer.fullName}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-bold text-signalRed-700">
                              <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" /> No engineer
                            </span>
                          )}
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {pages > 1 && (
              <div className="flex items-center justify-end gap-2 text-xs">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-line px-3 py-1.5 font-bold text-ink-700 disabled:opacity-40">
                  Previous
                </button>
                <span className="tabular-nums text-ink-500">
                  {page} / {pages}
                </span>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-line px-3 py-1.5 font-bold text-ink-700 disabled:opacity-40">
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}

export default function PartnerRequestsPage() {
  return (
    <Suspense fallback={null}>
      <PartnerRequestsInner />
    </Suspense>
  );
}
