'use client';

import React from 'react';
import { Trophy } from 'lucide-react';
import { SCORE_BAND_LABELS, type PartnerScorecardDto, type ScoreBand, type ScorecardRules } from '@anexticket/shared';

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
export const scorePct = pct;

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

/* ── Shared by the admin scorecards page and the partner performance page ── */

export const BAND_TEXT: Record<ScoreBand, string> = {
  TOP: 'text-tealBrand-700',
  GOOD: 'text-navy-900',
  WATCH: 'text-coral-600',
  ACTION: 'text-signalRed-700',
  NEW: 'text-ink-400',
};

export interface Measure {
  key: keyof ScorecardRules['weights'];
  label: string;
  /** 0–100, higher is better; null when there is no data */
  score: number | null;
  display: string;
  tip: string;
}

export function measuresOf(s: PartnerScorecardDto): Measure[] {
  return [
    {
      key: 'onTime',
      label: 'On-time arrival',
      score: s.onTimePct,
      display: pct(s.onTimePct),
      tip: 'Reach sites within the arrival target time: confirm travel early and keep engineers near busy pincodes.',
    },
    {
      key: 'rating',
      label: 'Customer rating',
      score: s.ratingAvg === null ? null : Math.round((s.ratingAvg / 5) * 100),
      display: s.ratingAvg === null ? '—' : `${s.ratingAvg} ★ (${s.ratedCount})`,
      tip: 'Explain the fix to the customer before leaving and ask them to rate the visit.',
    },
    {
      key: 'firstVisitFix',
      label: 'Fixed on the first visit',
      score: s.firstVisitFixPct,
      display: pct(s.firstVisitFixPct),
      tip: 'Carry common spares (connectors, adapters, PoE switches) so jobs do not go on hold.',
    },
    {
      key: 'complaints',
      label: 'Complaint-free',
      score: s.complaintRatePct === null ? null : Math.max(0, 100 - s.complaintRatePct),
      display: `${s.complaints} complaint${s.complaints === 1 ? '' : 's'} (${pct(s.complaintRatePct)})`,
      tip: 'Look at recent complaints with the team; most come from missed visits or unclear charges.',
    },
    {
      key: 'moves',
      label: 'Kept, not returned or moved',
      score: s.movesRatePct === null ? null : Math.max(0, 100 - s.movesRatePct),
      display: `${s.moves} moved (${pct(s.movesRatePct)})`,
      tip: 'Accept only requests the team can cover; returned jobs count against the score.',
    },
  ];
}

/** Ring gauge for a 0–100 score; colour follows the band. */
export function ScoreRing({ score, band, size = 64, stroke = 7 }: { score: number | null; band: ScoreBand; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const len = score === null ? 0 : (Math.max(0, Math.min(100, score)) / 100) * C;
  return (
    <div className={`relative shrink-0 ${BAND_TEXT[band]}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${len} ${C}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="arc-draw"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-extrabold tabular-nums text-ink-950" style={{ fontSize: size / 3.6 }}>
        {score ?? '—'}
      </span>
    </div>
  );
}

export function MeasureBar({ m, compact = false }: { m: Measure; compact?: boolean }) {
  const v = m.score;
  const tone = v === null ? 'bg-ink-400' : v >= 80 ? 'bg-tealBrand-600' : v >= 60 ? 'bg-navy-700' : v >= 40 ? 'bg-coral-500' : 'bg-signalRed-600';
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate text-ink-500">{m.label}</span>
        <span className="font-semibold tabular-nums text-ink-950">{compact ? (v === null ? '—' : `${v}%`) : m.display}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas-well">
        <div className={`bar-grow-x h-full rounded-full ${tone}`} style={{ width: `${v ?? 0}%` }} />
      </div>
    </div>
  );
}
