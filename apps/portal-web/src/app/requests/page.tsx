'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, MapPin, Plus, Search } from 'lucide-react';
import { PREFERRED_SLOT_LABELS, type ProductLine } from '@anexticket/shared';
import { PortalShell } from '@/components/portal-shell';
import { EmptyState, ErrorNote, formatDate, PriorityChip, ProductIcon, StatusChip, timeAgo } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useCustomerSites, useMyTickets, type TicketListFilter } from '@/lib/customer-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useProductLines } from '@/lib/product-lines';

const FILTERS: Array<{ value: TicketListFilter; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'ALL', label: 'All' },
];

const PAGE_SIZE = 10;

export default function RequestsPage() {
  const productLines = useProductLines();
  const [filter, setFilter] = useState<TicketListFilter>('OPEN');
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [productLine, setProductLine] = useState<ProductLine | ''>('');
  const [siteId, setSiteId] = useState('');
  const q = useDebouncedValue(qInput.trim(), 300);
  useEffect(() => setPage(1), [q, productLine, siteId]);
  const filtered = Boolean(q || productLine || siteId);
  const sites = useCustomerSites();
  const tickets = useMyTickets(filter, page, PAGE_SIZE, true, {
    q: q || undefined,
    productLine: productLine || undefined,
    siteId: siteId || undefined,
  });
  const totalPages = Math.max(1, Math.ceil((tickets.data?.total ?? 0) / PAGE_SIZE));

  return (
    <PortalShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink-950">My requests</h1>
            <p className="mt-1 text-sm text-ink-500">Every update appears here live — no need to refresh.</p>
          </div>
          <Link href="/requests/new" className="btn-royal self-start sm:self-auto">
            <Plus className="h-4 w-4" /> New request
          </Link>
        </div>

        <div role="tablist" aria-label="Filter requests" className="inline-flex rounded-xl border border-line bg-canvas-card p-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => {
                setFilter(f.value);
                setPage(1);
              }}
              className={`min-h-[36px] rounded-lg px-4 text-sm font-semibold transition ${
                filter === f.value ? 'bg-navy-900 text-white shadow-soft' : 'text-ink-500 hover:text-ink-950'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_190px_190px]">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Search ticket no or problem"
              aria-label="Search requests"
              className="input-light min-h-[44px] pl-10 text-sm"
            />
          </div>
          <select aria-label="Product" value={productLine} onChange={(e) => setProductLine(e.target.value as ProductLine | '')} className="input-light min-h-[44px] text-sm">
            <option value="">All products</option>
            {productLines.codes.map((p) => (
              <option key={p} value={p}>
                {productLines.label(p)}
              </option>
            ))}
          </select>
          <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)} className="input-light min-h-[44px] text-sm">
            <option value="">All sites</option>
            {sites.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <section className="glass-panel overflow-hidden" aria-live="polite">
          {tickets.isError && (
            <div className="p-4">
              <ErrorNote message={tickets.error.message} />
            </div>
          )}
          {tickets.isPending && (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-20 w-full rounded-2xl" />
              ))}
            </div>
          )}
          {tickets.data && tickets.data.items.length === 0 && (
            <EmptyState
              icon={ClipboardList}
              title={filtered ? 'No requests match' : filter === 'OPEN' ? 'No open requests' : filter === 'CLOSED' ? 'No closed requests yet' : 'No requests yet'}
              body={
                filtered
                  ? 'Try another search, product or site.'
                  : filter === 'OPEN'
                  ? 'All clear. If something needs attention, raise a request and an AnexSECURE engineer will be on it.'
                  : 'Requests you raise will be listed here.'
              }
              action={
                <Link href="/requests/new" className="btn-royal">
                  <Plus className="h-4 w-4" /> Raise a request
                </Link>
              }
            />
          )}
          {tickets.data && tickets.data.items.length > 0 && (
            <ul className="divide-y divide-line">
              {tickets.data.items.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/requests/${t.id}`}
                    className="grid grid-cols-[auto_1fr_auto] items-start gap-3 px-4 py-4 transition hover:bg-canvas-muted sm:px-5"
                  >
                    <ProductIcon line={t.productLine} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-bold text-ink-950">{t.issueName}</span>
                        <span className="font-mono text-[11px] text-ink-500">{t.ticketNo}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-500">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" aria-hidden="true" /> {t.siteLabel}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" aria-hidden="true" /> {formatDate(t.preferredDate)} ·{' '}
                          {PREFERRED_SLOT_LABELS[t.preferredSlot]}
                        </span>
                        <span>Updated {timeAgo(t.updatedAt)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5 sm:hidden">
                        <StatusChip status={t.status} />
                        <PriorityChip priority={t.priority} />
                      </div>
                    </div>
                    <div className="hidden flex-col items-end gap-1.5 sm:flex">
                      <StatusChip status={t.status} />
                      <PriorityChip priority={t.priority} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {tickets.data && tickets.data.total > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-ink-500 sm:px-5">
              <span className="tabular-nums">
                Page <b className="text-ink-950">{page}</b> of {totalPages} · {tickets.data.total} requests
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="chrome-btn h-9 w-9 px-0 disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="chrome-btn h-9 w-9 px-0 disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
