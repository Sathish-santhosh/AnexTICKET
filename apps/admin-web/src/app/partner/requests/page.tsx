'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, ClipboardList, UserRoundCheck, UserRoundX } from 'lucide-react';
import {
  PARTNER_TICKET_FILTERS,
  PREFERRED_SLOT_LABELS,
  type PartnerTicketFilter,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PriorityBadge, PRODUCT_LABEL, SlaBadge, StatusBadge, formatAge } from '@/components/ticket-ui';
import { PartnerComplaintFlag } from '@/components/complaints-ui';
import { useAuth } from '@/lib/auth-context';
import { useLivePartnerTickets, usePartnerTicketsQuery } from '@/lib/partner-ticket-hooks';

const FILTER_LABELS: Record<PartnerTicketFilter, string> = {
  ACTIVE: 'Active',
  ALLOCATED: 'Needs engineer',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  DONE: 'Done',
  ALL: 'All',
};

export default function PartnerRequestsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(
    user && user.userType === 'PARTNER_USER' && hasPermission('ticket:assign_engineer'),
  );
  const [status, setStatus] = useState<PartnerTicketFilter>('ACTIVE');
  const [page, setPage] = useState(1);
  const list = usePartnerTicketsQuery(status, page, canRead);
  const live = useLivePartnerTickets(canRead);
  const needsEngineer = usePartnerTicketsQuery('ALLOCATED', 1, canRead);

  const data = list.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <ClipboardList className="h-6 w-6 text-navy-900" /> Service Requests
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Requests AnexSECURE allocated to your company. Assign a verified engineer to each new
              one.
            </p>
          </div>
          {canRead && (
            <span
              role="status"
              className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-[11px] font-bold sm:self-auto ${
                live.status === 'live' ? 'chip-teal' : 'bg-canvas-muted text-ink-500'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${live.status === 'live' ? 'animate-pulse bg-tealBrand' : 'bg-ink-400'}`}
                aria-hidden="true"
              />
              {live.status === 'live' ? 'Live' : 'Connecting…'}
            </span>
          )}
        </div>

        {user && !canRead && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view service requests (needs ticket:assign_engineer).
          </div>
        )}

        {canRead && (
          <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter requests">
              {PARTNER_TICKET_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={status === f}
                  onClick={() => {
                    setStatus(f);
                    setPage(1);
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
                    status === f
                      ? 'bg-navy-700 text-white'
                      : 'border border-line bg-canvas-card text-ink-700 hover:bg-canvas-muted'
                  }`}
                >
                  {FILTER_LABELS[f]}
                  {f === 'ALLOCATED' && (needsEngineer.data?.total ?? 0) > 0 && (
                    <span className="rounded-full bg-brandRed px-1.5 text-[10px] tabular-nums text-white">
                      {needsEngineer.data?.total}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <section className="at-card overflow-hidden rounded-2xl">
              {list.isPending && (
                <div className="space-y-2 p-4" aria-busy="true">
                  <div className="skeleton h-14 w-full rounded-xl" />
                  <div className="skeleton h-14 w-full rounded-xl" />
                  <div className="skeleton h-14 w-full rounded-xl" />
                </div>
              )}
              {list.isError && (
                <p className="m-4 rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
                  {list.error.message}
                </p>
              )}
              {data && data.items.length === 0 && (
                <p className="p-8 text-center text-sm text-ink-500">
                  No {status === 'ALL' ? '' : `${FILTER_LABELS[status].toLowerCase()} `}requests
                  right now. New allocations appear here live.
                </p>
              )}
              {data && data.items.length > 0 && (
                <ul className="divide-y divide-line">
                  {data.items.map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/partner/requests/${t.id}`}
                        className={`flex items-center gap-3 px-4 py-3.5 transition hover:bg-canvas-muted ${
                          live.recentIds[t.id] ? 'bg-navy-50' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-navy-700">
                              {t.ticketNo}
                            </span>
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
                              {new Date(`${t.preferredDate}T00:00:00`).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                              })}{' '}
                              · {PREFERRED_SLOT_LABELS[t.preferredSlot].split(' (')[0]}
                            </span>
                            {t.minutesSinceAllocation !== null && (
                              <span>Allocated {formatAge(t.minutesSinceAllocation)} ago</span>
                            )}
                          </div>
                        </div>
                        <div className="hidden shrink-0 text-right text-[11px] sm:block">
                          {t.engineer ? (
                            <span className="inline-flex items-center gap-1 text-ink-700">
                              <UserRoundCheck
                                className="h-3.5 w-3.5 text-tealBrand-600"
                                aria-hidden="true"
                              />
                              {t.engineer.fullName}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-bold text-signalRed-700">
                              <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" /> No engineer
                            </span>
                          )}
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-ink-400"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {pages > 1 && (
              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-lg border border-line px-3 py-1.5 font-bold text-ink-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="tabular-nums text-ink-500">
                  {page} / {pages}
                </span>
                <button
                  type="button"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-line px-3 py-1.5 font-bold text-ink-700 disabled:opacity-40"
                >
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
