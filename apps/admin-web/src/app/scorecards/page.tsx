'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Download,
  Eye as EyeIcon,
  Info,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Medal,
  RefreshCw,
  Rows3,
  Sparkles,
  Star,
  ThumbsUp,
  Trophy,
  Search,
} from 'lucide-react';
import {
  SCORE_BANDS,
  SCORE_BAND_LABELS,
  type PartnerScorecardDto,
  type ScoreBand,
  type ScorecardRules,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { DataTable, type DataTableColumn } from '@/components/data-table';
import {
  Banner,
  DetailDrawer,
  DetailSection,
  FilterSelect,
  PageHeader,
  StatTiles,
  ViewButton,
} from '@/components/list-kit';
import { BAND_TEXT, MeasureBar, ScoreBadge, ScoreRing, measuresOf, scorePct as pct, type Measure } from '@/components/scorecard-ui';
import { useAuth } from '@/lib/auth-context';
import { useRecomputeScorecards, useScorecardsQuery } from '@/lib/ops-hooks';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export default function ScorecardsPage() {
  const { user, hasPermission } = useAuth();
  const canRead = Boolean(user && user.userType === 'ADMIN' && hasPermission('reports:read'));
  const canRecompute = canRead && hasPermission('reports:export');
  const [band, setBand] = useState<ScoreBand | ''>('');
  const [tier, setTier] = useState('');
  const [city, setCity] = useState('');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(false);
  const q = useDebouncedValue(search.trim(), 300);
  const cards = useScorecardsQuery('ALL', q, canRead);
  const recompute = useRecomputeScorecards();
  const rules = cards.data?.rules;
  const all = useMemo(() => cards.data?.items ?? [], [cards.data]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: all.length };
    for (const s of all) c[s.band] = (c[s.band] ?? 0) + 1;
    return c;
  }, [all]);
  const tierOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of all) m.set(s.tier, (m.get(s.tier) ?? 0) + 1);
    return [...m.entries()].sort().map(([value, count]) => ({ value, label: `Tier ${value}`, count }));
  }, [all]);
  const cityOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of all) if (s.city) m.set(s.city, (m.get(s.city) ?? 0) + 1);
    return [...m.entries()].sort().map(([value, count]) => ({ value, label: value, count }));
  }, [all]);

  const rows = useMemo(
    () => all.filter((s) => (!band || s.band === band) && (!tier || s.tier === tier) && (!city || s.city === city)),
    [all, band, tier, city],
  );
  const podium = useMemo(
    () => [...all].filter((s) => s.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 3),
    [all],
  );
  const scored = all.filter((s) => s.score !== null);
  const avgScore = scored.length ? Math.round(scored.reduce((t, s) => t + (s.score ?? 0), 0) / scored.length) : null;
  const open = all.find((s) => s.partnerId === openId) ?? null;
  const activeFilterCount = [band, tier, city].filter(Boolean).length + (search ? 1 : 0);

  function exportCsv() {
    const header = ['Partner', 'Tier', 'City', 'Score', 'Band', 'Completed', 'On time %', 'Rating', 'Ratings', 'First-visit fix %', 'Complaints', 'Complaint %', 'Moved', 'Moved %', 'As of'];
    const lines = rows.map((s) =>
      [s.partnerName, s.tier, s.city ?? '', s.score ?? '', s.bandLabel, s.completed, s.onTimePct ?? '', s.ratingAvg ?? '', s.ratedCount, s.firstVisitFixPct ?? '', s.complaints, s.complaintRatePct ?? '', s.moves, s.movesRatePct ?? '', s.asOf]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'partner-scorecards.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const columns = useMemo<DataTableColumn<PartnerScorecardDto>[]>(
    () => [
      {
        key: 'partner',
        header: 'Partner',
        sortValue: (s) => s.partnerName,
        render: (s) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <ScoreRing score={s.score} band={s.band} size={38} stroke={4} />
            <div className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink-950">{s.partnerName}</span>
              <span className="text-[11px] text-ink-500">
                Tier {s.tier}
                {s.city ? ` · ${s.city}` : ''}
              </span>
            </div>
          </div>
        ),
      },
      { key: 'score', header: 'Band', sortValue: (s) => s.score ?? -1, render: (s) => <ScoreBadge score={null} band={s.band} /> },
      { key: 'completed', header: 'Completed', align: 'right', sortValue: (s) => s.completed, render: (s) => <span className="tabular-nums">{s.completed}</span> },
      { key: 'onTime', header: 'On time', align: 'right', sortValue: (s) => s.onTimePct ?? -1, render: (s) => <span className="tabular-nums">{pct(s.onTimePct)}</span> },
      {
        key: 'rating',
        header: 'Rating',
        align: 'right',
        sortValue: (s) => s.ratingAvg ?? -1,
        render: (s) => (
          <span className="tabular-nums">
            {s.ratingAvg === null ? '—' : `${s.ratingAvg} ★`}
            <span className="ml-1 text-[11px] text-ink-500">({s.ratedCount})</span>
          </span>
        ),
      },
      { key: 'fix', header: 'First-visit fix', align: 'right', sortValue: (s) => s.firstVisitFixPct ?? -1, render: (s) => <span className="tabular-nums">{pct(s.firstVisitFixPct)}</span> },
      {
        key: 'complaints',
        header: 'Complaints',
        align: 'right',
        sortValue: (s) => s.complaintRatePct ?? -1,
        render: (s) => (
          <span className={`tabular-nums ${s.complaints ? 'font-bold text-signalRed-700' : ''}`}>
            {s.complaints}
            <span className="ml-1 text-[11px] font-normal text-ink-500">{pct(s.complaintRatePct)}</span>
          </span>
        ),
      },
      {
        key: 'moves',
        header: 'Returned / moved',
        align: 'right',
        sortValue: (s) => s.moves,
        render: (s) => (
          <span className="tabular-nums">
            {s.moves}
            <span className="ml-1 text-[11px] text-ink-500">{pct(s.movesRatePct)}</span>
          </span>
        ),
      },
      { key: 'view', header: '', align: 'right', render: (s) => <ViewButton onClick={() => setOpenId(s.partnerId)} /> },
    ],
    [],
  );

  const filters = (
    <>
      <FilterSelect
        label="Band"
        value={band}
        onChange={(v) => setBand(v as ScoreBand | '')}
        options={SCORE_BANDS.map((b) => ({ value: b, label: SCORE_BAND_LABELS[b], count: counts[b] ?? 0 }))}
      />
      <FilterSelect label="Tier" value={tier} onChange={setTier} options={tierOptions} />
      <FilterSelect label="City" value={city} onChange={setCity} options={cityOptions} />
    </>
  );
  const clear = () => {
    setBand('');
    setTier('');
    setCity('');
    setSearch('');
  };

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageHeader
          icon={Trophy}
          title="Partner scorecards"
          subtitle={`How each partner performed over the last ${rules?.periodDays ?? 90} days${
            cards.data?.asOf ? ` (as of ${cards.data.asOf})` : ''
          }. Recalculated every night; partners with fewer than ${rules?.minCompleted ?? 10} completed requests show as New.`}
          primary={
            canRecompute ? (
              <button type="button" onClick={() => recompute.mutate()} disabled={recompute.isPending} className="btn-royal rounded-full text-xs">
                {recompute.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recalculate now
              </button>
            ) : undefined
          }
          actions={[
            { label: 'How the score works', icon: Info, onClick: () => setShowRules((v) => !v) },
            { label: 'Download list (CSV)', icon: Download, onClick: exportCsv, disabled: rows.length === 0 },
          ]}
        />

        {!canRead && user && <Banner kind="err">Your role can&apos;t view scorecards (needs report access).</Banner>}
        {recompute.isError && <Banner kind="err">{recompute.error.message}</Banner>}
        {recompute.isSuccess && <Banner kind="ok">Scorecards recalculated.</Banner>}

        <StatTiles
          loading={canRead && cards.isPending}
          active={band || 'ALL'}
          onSelect={(k) => setBand(k === 'ALL' || band === k ? '' : (k as ScoreBand))}
          items={[
            { key: 'ALL', label: 'All partners', value: counts.ALL ?? 0, hint: avgScore === null ? 'No scores yet' : `Average score ${avgScore}`, icon: Trophy, tone: 'ink' },
            { key: 'TOP', label: 'Top performer', value: counts.TOP ?? 0, hint: rules ? `Score ${rules.bands.top}+` : undefined, icon: Award, tone: 'teal' },
            { key: 'GOOD', label: 'Good', value: counts.GOOD ?? 0, hint: rules ? `${rules.bands.good}–${rules.bands.top - 1}` : undefined, icon: ThumbsUp, tone: 'navy' },
            { key: 'WATCH', label: 'Watch', value: counts.WATCH ?? 0, hint: rules ? `${rules.bands.watch}–${rules.bands.good - 1}` : undefined, icon: EyeIcon, tone: 'orange' },
            { key: 'ACTION', label: 'Needs action', value: counts.ACTION ?? 0, hint: rules ? `Below ${rules.bands.watch}` : undefined, icon: AlertTriangle, tone: 'red' },
            { key: 'NEW', label: 'New', value: counts.NEW ?? 0, hint: 'Not enough jobs yet', icon: Sparkles, tone: 'ink' },
          ]}
        />

        {(showRules || !cards.data?.asOf) && rules && <RulesCard rules={rules} />}

        {podium.length > 0 && !band && !tier && !city && !search && (
          <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Top partners">
            {podium.map((s, i) => (
              <button
                key={s.partnerId}
                type="button"
                onClick={() => setOpenId(s.partnerId)}
                className={`bento-enter stagger-${i + 1} relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-canvas-card p-4 text-left shadow-soft transition hover:-translate-y-0.5 hover:border-navy-900/25`}
              >
                <span className="absolute right-3 top-3 flex items-center gap-1 text-[11px] font-bold text-ink-500">
                  <Medal className={`h-4 w-4 ${i === 0 ? 'text-coral-600' : i === 1 ? 'text-ink-400' : 'text-brandOrange'}`} /> #{i + 1}
                </span>
                <ScoreRing score={s.score} band={s.band} size={72} />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-ink-950">{s.partnerName}</div>
                  <div className="text-[11px] text-ink-500">
                    Tier {s.tier}
                    {s.city ? ` · ${s.city}` : ''} · {s.completed} jobs
                  </div>
                  <div className="mt-1.5">
                    <ScoreBadge score={null} band={s.band} />
                  </div>
                </div>
              </button>
            ))}
          </section>
        )}

        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-canvas-card p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search partner or city"
                aria-label="Search partner or city"
                className="search-pill w-full py-1.5 text-xs"
              />
            </div>
            {filters}
            {activeFilterCount > 0 && (
              <button type="button" onClick={clear} className="rounded-full px-2.5 py-1 text-[11px] font-bold text-signalRed-700 hover:bg-signalRed-50">
                Clear filters ({activeFilterCount})
              </button>
            )}
          </div>
          <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label="Layout">
            <button
              type="button"
              aria-pressed={view === 'cards'}
              onClick={() => setView('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${view === 'cards' ? 'bg-navy-50 text-navy-900' : 'text-ink-500'}`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Cards
            </button>
            <button
              type="button"
              aria-pressed={view === 'table'}
              onClick={() => setView('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${view === 'table' ? 'bg-navy-50 text-navy-900' : 'text-ink-500'}`}
            >
              <Rows3 className="h-3.5 w-3.5" /> Table
            </button>
          </div>
        </div>

        {view === 'cards' ? (
          cards.isPending && canRead ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="skeleton h-56 rounded-2xl" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="at-card rounded-2xl p-10 text-center">
              <div className="text-sm font-bold text-ink-950">{cards.data?.asOf ? 'No partners match' : 'Not calculated yet'}</div>
              <div className="mt-1 text-xs text-ink-500">
                {cards.data?.asOf ? 'Try another search, or clear the filters.' : 'Scorecards are calculated overnight, or use Recalculate now.'}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {rows.map((s, i) => (
                <article key={s.partnerId} className={`bento-enter stagger-${Math.min(6, (i % 6) + 1)} at-card flex flex-col rounded-2xl p-4`}>
                  <div className="flex items-start gap-3">
                    <ScoreRing score={s.score} band={s.band} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-ink-950">{s.partnerName}</div>
                      <div className="text-[11px] text-ink-500">
                        Tier {s.tier}
                        {s.city ? ` · ${s.city}` : ''}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <ScoreBadge score={null} band={s.band} />
                        <span className="text-[11px] text-ink-500">{s.completed} completed</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {measuresOf(s).map((m) => (
                      <MeasureBar key={m.key} m={m} compact />
                    ))}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                    <span className="inline-flex items-center gap-1 text-[11px] text-ink-500">
                      <Star className="h-3 w-3" /> {s.ratingAvg === null ? 'No ratings' : `${s.ratingAvg} from ${s.ratedCount}`}
                    </span>
                    <ViewButton onClick={() => setOpenId(s.partnerId)} />
                  </div>
                </article>
              ))}
            </div>
          )
        ) : (
          <DataTable
            rows={rows}
            columns={columns}
            getRowId={(s) => s.partnerId}
            onRowClick={(s) => setOpenId(s.partnerId)}
            loading={cards.isPending && canRead}
            minWidthClass="min-w-[980px]"
            defaultPageSize={20}
            pageSizeOptions={[10, 20, 50, 100]}
            emptyTitle={cards.isError ? 'Could not load scorecards' : cards.data?.asOf ? 'No partners match' : 'Not calculated yet'}
            emptyDescription={
              cards.isError ? cards.error.message : cards.data?.asOf ? 'Try another search, or clear the filters.' : 'Scorecards are calculated overnight, or use Recalculate now.'
            }
          />
        )}
      </div>

      {open && rules && <ScorecardDrawer s={open} rules={rules} onClose={() => setOpenId(null)} />}
    </AdminShell>
  );
}

function RulesCard({ rules }: { rules: ScorecardRules }) {
  const items: Array<[string, number]> = [
    ['On-time arrival', rules.weights.onTime],
    ['Customer rating', rules.weights.rating],
    ['Fixed on the first visit', rules.weights.firstVisitFix],
    ['Complaint-free', rules.weights.complaints],
    ['Not returned or moved', rules.weights.moves],
  ];
  return (
    <section className="at-card rounded-2xl p-4">
      <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
        <Info className="h-4 w-4 text-navy-900" /> How the score works
      </h2>
      <p className="mt-1 text-[11px] text-ink-500">
        Five measures, each scored 0–100 and weighted. A measure with no data is left out and its weight shared by the
        others. Bands: Top {rules.bands.top}+, Good {rules.bands.good}+, Watch {rules.bands.watch}+, otherwise Needs action.
      </p>
      <div className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-full">
        {items.map(([label, w], i) => (
          <span
            key={label}
            title={`${label}: ${w}%`}
            className="bar-grow-x h-full"
            style={{ flex: w, background: ['var(--navy)', 'var(--teal)', 'var(--orange)', 'var(--navy-m)', 'var(--mute)'][i] }}
          />
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-5">
        {items.map(([label, w]) => (
          <div key={label} className="flex justify-between gap-2">
            <span className="text-ink-500">{label}</span>
            <b className="tabular-nums text-ink-950">{w}%</b>
          </div>
        ))}
      </div>
    </section>
  );
}

function ScorecardDrawer({ s, rules, onClose }: { s: PartnerScorecardDto; rules: ScorecardRules; onClose: () => void }) {
  const measures = measuresOf(s);
  const withData = measures.filter((m) => m.score !== null);
  const weightTotal = withData.reduce((t, m) => t + rules.weights[m.key], 0) || 1;
  const weakest = [...withData].sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, 2);

  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={s.partnerName}
      subtitle={`Tier ${s.tier}${s.city ? ` · ${s.city}` : ''} · last ${s.periodDays} days · as of ${s.asOf}`}
      header={
        <div className="flex flex-wrap items-center gap-2">
          <ScoreBadge score={s.score} band={s.band} />
          <Link href={`/partners/${s.partnerId}`} className="text-[11px] font-bold text-navy-900 hover:underline">
            Open partner
          </Link>
        </div>
      }
    >
      <div className="flex items-center gap-5 rounded-2xl border border-line bg-canvas-card p-4">
        <ScoreRing score={s.score} band={s.band} size={104} stroke={10} />
        <div className="grid flex-1 grid-cols-2 gap-2 text-center">
          <Mini label="Completed jobs" value={s.completed} />
          <Mini label="Ratings" value={s.ratedCount} />
          <Mini label="Complaints" value={s.complaints} />
          <Mini label="Returned / moved" value={s.moves} />
        </div>
      </div>

      {s.band === 'NEW' && (
        <Banner kind="info">
          Needs at least {rules.minCompleted} completed requests in {rules.periodDays} days for a score. The measures below are
          shown for reference.
        </Banner>
      )}

      <DetailSection title="Score breakdown" icon={Trophy}>
        <ul className="space-y-3.5">
          {measures.map((m) => {
            const w = rules.weights[m.key];
            const points = m.score === null ? null : Math.round(((m.score * w) / weightTotal) * 10) / 10;
            return (
              <li key={m.key}>
                <MeasureBar m={m} />
                <div className="mt-1 flex justify-between text-[10px] text-ink-500">
                  <span>Weight {w}%</span>
                  <span>{points === null ? 'No data: weight shared by the others' : `Adds ${points} points`}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </DetailSection>

      {weakest.length > 0 && s.band !== 'TOP' && (
        <DetailSection title="Where to improve" icon={Lightbulb}>
          <ul className="space-y-2.5">
            {weakest.map((m) => (
              <li key={m.key} className="rounded-xl bg-canvas-well p-3">
                <div className="text-xs font-bold text-ink-950">
                  {m.label}: {m.display}
                </div>
                <p className="mt-0.5 text-[11px] text-ink-700">{m.tip}</p>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}

      <p className={`px-1 text-[11px] ${BAND_TEXT[s.band]}`}>
        <span className="text-ink-500">Calculated {new Date(s.computedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.</span>
      </p>
    </DetailDrawer>
  );
}

function Mini({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-canvas-well px-2 py-2">
      <div className="text-base font-bold tabular-nums text-ink-950">{value}</div>
      <div className="text-[10px] font-semibold text-ink-500">{label}</div>
    </div>
  );
}

