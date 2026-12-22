'use client';

import React from 'react';
import { Trophy } from 'lucide-react';
import { SCORE_BAND_LABELS, type PartnerScorecardDto, type ScoreBand } from '@anexticket/shared';

const BAND_CHIP: Record<ScoreBand, string> = {
  TOP: 'chip-teal',
  GOOD: 'chip-navy',
  WATCH: 'chip-org',
  ACTION: 'bg-signalRed-50 text-signalRed-700',
  NEW: 'bg-canvas-muted text-ink-500',
};

export function ScoreBadge({ score, band }: { score: number | null; band: ScoreBand }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${BAND_CHIP[band]}`}>
      {score !== null && <span className="tabular-nums">{score}</span>}
      {SCORE_BAND_LABELS[band]}
    </span>
  );
}

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

/** Partner desk: the company's own latest scorecard. */
export function PartnerScorecardCard({ card, error }: { card?: PartnerScorecardDto; error?: string | null }) {
  return (
    <section className="glass-panel p-5" aria-labelledby="scorecard-title">
      <h2 id="scorecard-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <Trophy className="h-4 w-4 text-navy-700" aria-hidden="true" /> Your performance score
      </h2>
      {!card ? (
        <p className="mt-2 text-xs text-ink-500">{error ?? 'Loading…'}</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="text-3xl font-extrabold tabular-nums text-ink-950">{card.score ?? '—'}</span>
            <ScoreBadge score={null} band={card.band} />
            <span className="text-[11px] text-ink-500">
              last {card.periodDays} days · as of {card.asOf}
            </span>
          </div>
          {card.band === 'NEW' && (
            <p className="mt-2 text-[11px] text-ink-500">Your score appears once you have completed enough requests.</p>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
            <Metric label="Completed" value={String(card.completed)} />
            <Metric label="On-time arrival" value={pct(card.onTimePct)} />
            <Metric label="Customer rating" value={card.ratingAvg === null ? '—' : `${card.ratingAvg} ★ (${card.ratedCount})`} />
            <Metric label="Fixed on the first visit" value={pct(card.firstVisitFixPct)} />
            <Metric label="Complaints" value={`${card.complaints} (${pct(card.complaintRatePct)})`} />
            <Metric label="Returned or moved" value={`${card.moves} (${pct(card.movesRatePct)})`} />
          </dl>
        </>
      )}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] text-ink-500">{label}</dt>
      <dd className="font-bold tabular-nums text-ink-950">{value}</dd>
    </div>
  );
}
