'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Search, WifiOff, Wrench } from 'lucide-react';
import {
  ENGINEER_ACTIVE_STATUSES,
  ENGINEER_DONE_STATUSES,
  ENGINEER_STATUS_LABELS,
  PREFERRED_SLOT_LABELS,
  type ProductLine,
  type EngineerJobSummary,
} from '@anexticket/shared';
import { PortalShell } from '@/components/portal-shell';
import { EmptyState, ErrorNote, formatDate, PriorityChip, ProductIcon, SlaChip, StatusChip, timeAgo } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { isRetryable, type JobListFilter, useMyJobs } from '@/lib/engineer-api';
import { listCachedJobs } from '@/lib/offline-outbox';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useProductLines } from '@/lib/product-lines';

/** Phase 4f: without signal, the jobs opened on this phone before (newest first). */
function useSavedJobs(enabled: boolean, tab: JobListFilter): EngineerJobSummary[] | null {
  const [jobs, setJobs] = useState<EngineerJobSummary[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void listCachedJobs()
      .then((rows) => {
        if (!alive) return;
        const want = tab === 'ACTIVE' ? ENGINEER_ACTIVE_STATUSES : tab === 'DONE' ? ENGINEER_DONE_STATUSES : null;
        setJobs(
          rows
            .map((r) => r.job)
            .filter((j) => !want || want.includes(j.status))
            .sort((a, b) => b.lastActionAt.localeCompare(a.lastActionAt)),
        );
      })
      .catch(() => alive && setJobs([]));
    return () => {
      alive = false;
    };
  }, [enabled, tab]);
  return enabled ? jobs : null;
}

const TABS: Array<{ id: JobListFilter; label: string }> = [
  { id: 'ACTIVE', label: 'Active' },
  { id: 'DONE', label: 'Done' },
  { id: 'ALL', label: 'All' },
];

/** Must match the pageSize useMyJobs requests. */
const JOBS_PAGE_SIZE = 25;

export default function JobsPage() {
  return (
    <PortalShell customerOnly={false} engineerOnly>
      <JobList />
    </PortalShell>
  );
}

function JobList() {
  const productLines = useProductLines();
  const { user } = useAuth();
  const [tab, setTab] = useState<JobListFilter>('ACTIVE');
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [productLine, setProductLine] = useState<ProductLine | ''>('');
  const q = useDebouncedValue(qInput.trim(), 300);
  useEffect(() => setPage(1), [q, productLine]);
  const filtered = Boolean(q || productLine);
  const jobs = useMyJobs(tab, page, Boolean(user && user.userType === 'ENGINEER'), {
    q: q || undefined,
    productLine: productLine || undefined,
  });
  const totalPages = jobs.data ? Math.max(1, Math.ceil(jobs.data.total / JOBS_PAGE_SIZE)) : 1;
  const noSignal = !jobs.data && (jobs.fetchStatus === 'paused' || (jobs.isError && isRetryable(jobs.error)));
  const saved = useSavedJobs(noSignal, tab);
  const items = jobs.data?.items ?? saved;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-950">My jobs</h1>
          <p className="mt-0.5 text-sm text-ink-500">Visits assigned to you, most urgent first.</p>
        </div>
        <div role="tablist" aria-label="Job filter" className="inline-flex rounded-xl bg-canvas-muted p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold transition ${
                tab === t.id ? 'bg-canvas-card text-navy-900 shadow-sm' : 'text-ink-500 hover:text-ink-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
          <input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="Search ticket no, site, city or pincode"
            aria-label="Search jobs"
            className="input-light min-h-[44px] pl-10 text-sm"
          />
        </div>
        <select
          aria-label="Product"
          value={productLine}
          onChange={(e) => setProductLine(e.target.value as ProductLine | '')}
          className="input-light min-h-[44px] text-sm"
        >
          <option value="">All products</option>
          {productLines.codes.map((p) => (
            <option key={p} value={p}>
              {productLines.label(p)}
            </option>
          ))}
        </select>
      </div>

      {noSignal && saved && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-brandOrange-50 p-3.5 text-sm text-ink-700 ring-1 ring-brandOrange/20" role="status">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-brandOrange" aria-hidden="true" />
          <span>
            <b className="text-ink-950">No signal.</b> Showing the jobs you opened on this phone. New assignments appear when you are
            back online.
          </span>
        </div>
      )}

      {!items && !(jobs.isError && !noSignal) ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : !items ? (
        <ErrorNote message={jobs.error?.message ?? 'Could not load your jobs'} />
      ) : items.length === 0 ? (
        <section className="glass-panel">
          <EmptyState
            icon={Wrench}
            title={filtered ? 'No jobs match' : tab === 'ACTIVE' ? 'No active jobs' : 'No jobs here yet'}
            body={
              filtered
                ? 'Try another search or product.'
                : tab === 'ACTIVE'
                  ? 'When your service desk assigns you a visit, it appears here and you get an SMS.'
                  : 'Completed and cancelled jobs are listed here.'
            }
          />
        </section>
      ) : (
        <ul className="space-y-3">
          {items.map((j) => (
            <li key={j.id}>
              <Link
                href={`/jobs/${j.id}`}
                className="glass-panel flex items-start gap-3 p-4 transition hover:ring-1 hover:ring-navy-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-500 sm:p-5"
              >
                <ProductIcon line={j.productLine} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-xs font-semibold text-ink-500">{j.ticketNo}</span>
                    <StatusChip status={j.status} label={ENGINEER_STATUS_LABELS[j.status]} />
                    <PriorityChip priority={j.priority} />
                    <SlaChip sla={j.sla} />
                  </div>
                  <div className="mt-1 truncate text-base font-bold text-ink-950">{j.issueName}</div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {j.siteLabel}, {j.city} {j.pincode}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatDate(j.preferredDate)} · {PREFERRED_SLOT_LABELS[j.preferredSlot]}
                    </span>
                    <span>Updated {timeAgo(j.lastActionAt)}</span>
                  </div>
                </div>
                <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* Older Done/All jobs beyond the first page were unreachable before */}
      {jobs.data && jobs.data.total > JOBS_PAGE_SIZE && (
        <div className="flex items-center justify-between gap-2 text-xs text-ink-500">
          <span className="tabular-nums">
            Page <b className="text-ink-950">{page}</b> of {totalPages} · {jobs.data.total} jobs
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="chrome-btn h-10 w-10 px-0 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="chrome-btn h-10 w-10 px-0 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
