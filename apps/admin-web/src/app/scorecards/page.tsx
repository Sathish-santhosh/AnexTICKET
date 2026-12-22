'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw, Search, Trophy } from 'lucide-react';
import { SCORE_BANDS, SCORE_BAND_LABELS, type PartnerScorecardDto, type ScoreBand } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import { ScoreBadge } from '@/components/scorecard-ui';
import { useAuth } from '@/lib/auth-context';
import { useRecomputeScorecards, useScorecardsQuery } from '@/lib/ops-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

export default function ScorecardsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('reports:read'));
  const canRecompute = canRead && hasPermission('reports:export');
  const [band, setBand] = useState<ScoreBand | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const cards = useScorecardsQuery(band, q, canRead);
  const recompute = useRecomputeScorecards();
  const rules = cards.data?.rules;

  const columns = useMemo<DataTableColumn<PartnerScorecardDto>[]>(
    () => [
      {
        key: 'partner',
        header: 'Partner',
        sortValue: (s) => s.partnerName,
        render: (s) => (
          <Link href={`/partners/${s.partnerId}`} className="group block min-w-0">
            <span className="block truncate text-[13px] font-semibold text-ink-950 group-hover:underline">{s.partnerName}</span>
            <span className="text-[11px] text-ink-500">Tier {s.tier}{s.city ? ` · ${s.city}` : ''}</span>
          </Link>
        ),
      },
      {
        key: 'score',
        header: 'Score',
        sortValue: (s) => s.score ?? -1,
        render: (s) => <ScoreBadge score={s.score} band={s.band} />,
      },
      { key: 'completed', header: 'Completed', align: 'right', sortValue: (s) => s.completed, render: (s) => <span className="tabular-nums">{s.completed}</span> },
      { key: 'onTime', header: 'On time', align: 'right', sortValue: (s) => s.onTimePct ?? -1, render: (s) => <span className="tabular-nums">{pct(s.onTimePct)}</span> },
      {
        key: 'rating',
        header: 'Rating',
        align: 'right',
        sortValue: (s) => s.ratingAvg ?? -1,
        render: (s) => <span className="tabular-nums">{s.ratingAvg === null ? '—' : `${s.ratingAvg} ★`}<span className="ml-1 text-[11px] text-ink-500">({s.ratedCount})</span></span>,
      },
      { key: 'fix', header: 'First-visit fix', align: 'right', sortValue: (s) => s.firstVisitFixPct ?? -1, render: (s) => <span className="tabular-nums">{pct(s.firstVisitFixPct)}</span> },
      {
        key: 'complaints',
        header: 'Complaints',
        align: 'right',
        sortValue: (s) => s.complaintRatePct ?? -1,
        render: (s) => <span className={`tabular-nums ${s.complaints ? 'font-bold text-signalRed-700' : ''}`}>{s.complaints}<span className="ml-1 text-[11px] font-normal text-ink-500">{pct(s.complaintRatePct)}</span></span>,
      },
      {
        key: 'moves',
        header: 'Returned / moved',
        align: 'right',
        sortValue: (s) => s.moves,
        render: (s) => <span className="tabular-nums">{s.moves}<span className="ml-1 text-[11px] text-ink-500">{pct(s.movesRatePct)}</span></span>,
      },
    ],
    [],
  );

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-ink-950 sm:text-2xl">
              <Trophy className="h-6 w-6 text-navy-900" /> Partner Scorecards
            </h1>
            <p className="mt-0.5 text-xs text-ink-500">
              Calculated every night over the last {rules?.periodDays ?? 90} days
              {cards.data?.asOf ? `; latest ${cards.data.asOf}` : ''}. Partners with fewer than {rules?.minCompleted ?? 10} completed
              requests show as New.
            </p>
          </div>
          {canRecompute && (
            <button
              type="button"
              onClick={() => recompute.mutate()}
              disabled={recompute.isPending}
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-line bg-canvas-card px-3.5 py-2 text-xs font-bold text-ink-700 hover:bg-canvas-muted sm:self-auto"
            >
              {recompute.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recalculate now
            </button>
          )}
        </div>

        {!canRead && user && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Your role cannot view scorecards (needs reports:read).
          </div>
        )}
        {recompute.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">{recompute.error.message}</div>
        )}

        {rules && (
          <section className="at-card rounded-2xl p-4 text-[11px] text-ink-700">
            <b className="text-ink-950">How the score works:</b> {rules.weights.onTime}% on-time arrival + {rules.weights.rating}% customer rating +{' '}
            {rules.weights.firstVisitFix}% first-visit fix + {rules.weights.complaints}% (1 − complaint rate) + {rules.weights.moves}% (1 − returned or
            moved rate). Bands: Top ≥ {rules.bands.top}, Good ≥ {rules.bands.good}, Watch ≥ {rules.bands.watch}, otherwise Needs action. A measure with no data
            is left out and its weight shared by the others.
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          {(['ALL', ...SCORE_BANDS] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBand(b)}
              aria-pressed={band === b}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${
                band === b ? 'bg-navy-900 text-white shadow-royal' : 'border border-line bg-canvas-card text-ink-500 hover:bg-navy-50'
              }`}
            >
              {b === 'ALL' ? 'All' : SCORE_BAND_LABELS[b]}
            </button>
          ))}
        </div>

        <DataTable
          rows={cards.data?.items ?? []}
          columns={columns}
          getRowId={(s) => s.partnerId}
          loading={cards.isPending && canRead}
          minWidthClass="min-w-[900px]"
          emptyTitle={cards.isError ? 'Could not load scorecards' : cards.data?.asOf ? 'No partners here' : 'Not calculated yet'}
          emptyDescription={
            cards.isError ? cards.error.message : cards.data?.asOf ? 'Try another band or search.' : 'Scorecards are calculated overnight, or use Recalculate now.'
          }
          title={
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-400" aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Partner or city…"
                aria-label="Search partners"
                className="w-full rounded-xl border border-line bg-canvas-muted py-2 pl-9 pr-3 text-xs text-ink-950 placeholder:text-ink-400 focus:border-navy-500 focus:outline-none"
              />
            </div>
          }
        />
      </div>
    </AdminShell>
  );
}
