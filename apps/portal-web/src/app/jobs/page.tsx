'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronRight, MapPin, Wrench } from 'lucide-react';
import { ENGINEER_STATUS_LABELS, PREFERRED_SLOT_LABELS } from '@anexticket/shared';
import { PortalShell } from '@/components/portal-shell';
import { EmptyState, ErrorNote, formatDate, PriorityChip, ProductIcon, SlaChip, StatusChip, timeAgo } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { useAuth } from '@/lib/auth-context';
import { type JobListFilter, useMyJobs } from '@/lib/engineer-api';

const TABS: Array<{ id: JobListFilter; label: string }> = [
  { id: 'ACTIVE', label: 'Active' },
  { id: 'DONE', label: 'Done' },
  { id: 'ALL', label: 'All' },
];

export default function JobsPage() {
  return (
    <PortalShell customerOnly={false} engineerOnly>
      <JobList />
    </PortalShell>
  );
}

function JobList() {
  const { user } = useAuth();
  const [tab, setTab] = useState<JobListFilter>('ACTIVE');
  const jobs = useMyJobs(tab, 1, Boolean(user && user.userType === 'ENGINEER'));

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
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] rounded-lg px-4 text-sm font-semibold transition ${
                tab === t.id ? 'bg-canvas-card text-navy-900 shadow-sm' : 'text-ink-500 hover:text-ink-950'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {jobs.isPending ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : jobs.isError ? (
        <ErrorNote message={jobs.error.message} />
      ) : jobs.data.items.length === 0 ? (
        <section className="glass-panel">
          <EmptyState
            icon={Wrench}
            title={tab === 'ACTIVE' ? 'No active jobs' : 'No jobs here yet'}
            body={
              tab === 'ACTIVE'
                ? 'When your service desk assigns you a visit, it appears here and you get an SMS.'
                : 'Completed and cancelled jobs are listed here.'
            }
          />
        </section>
      ) : (
        <ul className="space-y-3">
          {jobs.data.items.map((j) => (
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
    </div>
  );
}
