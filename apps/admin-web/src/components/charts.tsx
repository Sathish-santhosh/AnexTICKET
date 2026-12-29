'use client';

/**
 * Small SVG / HTML chart kit for the Reports page (no chart library).
 * Colours come from the validated `--viz-*` tokens in globals.css (fixed slot order),
 * every mark has a hover / focus tooltip (shared ChartTooltipLayer) and every card
 * can flip to a plain table.
 */

import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, Table2, type LucideIcon } from 'lucide-react';
import { useChartTooltip } from '@/components/chart-tooltip';

export const VIZ = ['var(--viz-1)', 'var(--viz-2)', 'var(--viz-3)', 'var(--viz-4)', 'var(--viz-5)', 'var(--viz-6)'] as const;
export const VIZ_CRITICAL = 'var(--viz-critical)';

const fmt = (n: number) => n.toLocaleString('en-IN');

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** 0 → max rounded up to 1 / 2 / 5 × 10ⁿ, with 4 even ticks. */
function niceTicks(max: number): number[] {
  if (max <= 4) return [0, 1, 2, 3, 4].slice(0, Math.max(2, Math.ceil(max) + 1));
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  return [0, 1, 2, 3, 4].map((i) => i * step);
}

/* ───────────────────────── Card ───────────────────────── */

export function ChartCard({
  title,
  subtitle,
  icon: Icon,
  table,
  aside,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  /** Same data as a table: shown when the reader flips the toggle */
  table?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`viz-root bento-enter at-card rounded-2xl p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
            {Icon && <Icon className="h-4 w-4 text-navy-900" aria-hidden="true" />}
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-[11px] text-ink-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          {aside}
          {table && (
            <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label={`${title}: view as`}>
              <button
                type="button"
                aria-pressed={!asTable}
                onClick={() => setAsTable(false)}
                className={`rounded-md p-1 ${!asTable ? 'bg-navy-50 text-navy-900' : 'text-ink-400 hover:text-ink-950'}`}
                title="Chart"
              >
                <BarChart3 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={asTable}
                onClick={() => setAsTable(true)}
                className={`rounded-md p-1 ${asTable ? 'bg-navy-50 text-navy-900' : 'text-ink-400 hover:text-ink-950'}`}
                title="Table"
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
      {asTable && table ? <div className="max-h-[340px] overflow-auto">{table}</div> : children}
    </section>
  );
}

export function SimpleTable({ head, rows }: { head: string[]; rows: Array<Array<React.ReactNode>> }) {
  return (
    <table className="w-full text-xs">
      <thead className="sticky top-0 bg-canvas-card text-left text-[11px] text-ink-500">
        <tr>
          {head.map((h, i) => (
            <th key={h} className={`py-1.5 font-semibold ${i > 0 ? 'text-right' : ''}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((r, ri) => (
          <tr key={ri}>
            {r.map((c, ci) => (
              <td key={ci} className={`py-2 ${ci > 0 ? 'text-right tabular-nums text-ink-700' : 'font-semibold text-ink-950'}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string; value?: string }> }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-500">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
          {i.value && <b className="font-semibold text-ink-950">{i.value}</b>}
        </span>
      ))}
    </div>
  );
}

/* ───────────────────────── Line / area trend ───────────────────────── */

export interface TrendPoint {
  key: string;
  label: string;
  values: number[];
}

/** Top-rounded bar path (4px data end, square at the baseline). */
function barPath(x: number, w: number, yTop: number, yBase: number) {
  const r = Math.min(4, w / 2, Math.max(0, yBase - yTop));
  return `M${x},${yBase}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yBase}Z`;
}

export type TrendVariant = 'area' | 'line' | 'bar';

export function AreaTrend({
  data,
  series,
  height = 230,
  variant = 'area',
  unit = 'days',
}: {
  data: TrendPoint[];
  series: Array<{ name: string; color: string }>;
  height?: number;
  /** area (default), line (no fill, dots) or grouped bars */
  variant?: TrendVariant;
  /** What one point is, for the screen-reader label: days, weeks, months, years */
  unit?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { bind, activeKey } = useChartTooltip();
  const pad = { l: 34, r: 84, t: 12, b: 26 };
  const W = Math.max(width, 280);
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const n = data.length;
  const isBar = variant === 'bar';
  const band = n > 0 ? iw / n : iw;
  const x = (i: number) => (isBar ? pad.l + band * (i + 0.5) : pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw));
  const groupW = Math.min(band * 0.72, 18 * series.length + 4);
  const barW = Math.max(2, (groupW - 2 * (series.length - 1)) / series.length);
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  const activeIdx = activeKey === null ? -1 : data.findIndex((d) => d.key === activeKey);

  // End labels: nudge apart when the last values sit close together.
  const ends = series.map((s, si) => ({ si, y: y(data[n - 1]?.values[si] ?? 0) }));
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  // never let the stack run below the baseline into the date labels: lift it back up
  const overflow = ends.length ? ends[ends.length - 1].y - y(0) : 0;
  if (overflow > 0) for (const e of ends) e.y -= overflow;
  const endY = new Map(ends.map((e) => [e.si, e.y]));

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && n > 0 && (
        <svg key={`${variant}-${n}`} width={W} height={height} role="img" aria-label={`Trend of ${series.map((s) => s.name).join(' and ')} over ${n} ${unit}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" strokeWidth={1} />
              <text x={pad.l - 8} y={y(t) + 3} textAnchor="end" className="fill-ink-500 text-[10px] tabular-nums">
                {fmt(t)}
              </text>
            </g>
          ))}
          <line x1={pad.l} x2={pad.l + iw} y1={y(0)} y2={y(0)} stroke="var(--viz-axis)" strokeWidth={1} />
          {series.map((s, si) => {
            const pts = data.map((d, i) => `${x(i)},${y(d.values[si] ?? 0)}`);
            const line = `M${pts.join('L')}`;
            const area = `${line}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`;
            return (
              <g key={s.name}>
                {isBar &&
                  data.map((d, i) => {
                    const v = d.values[si] ?? 0;
                    if (!v) return null;
                    const bx = x(i) - groupW / 2 + si * (barW + 2);
                    return (
                      <path
                        key={d.key}
                        d={barPath(bx, barW, y(v), y(0))}
                        fill={s.color}
                        className="svg-bar-rise"
                        style={{ animationDelay: `${Math.min(i * 18, 500) + si * 60}ms` }}
                        opacity={activeIdx >= 0 && activeIdx !== i ? 0.45 : 1}
                      />
                    );
                  })}
                {variant === 'area' && <path d={area} fill={s.color} opacity={0.1} className="fade-in-slow" />}
                {variant === 'line' &&
                  n <= 40 &&
                  data.map((d, i) => (
                    <circle key={d.key} cx={x(i)} cy={y(d.values[si] ?? 0)} r={3} fill={s.color} stroke="var(--card)" strokeWidth={1.5} className="fade-in-slow" />
                  ))}
                {!isBar && (
                <path
                  d={line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pathLength={1000}
                  className="line-draw"
                  style={{ animationDelay: `${si * 150}ms` }}
                />
                )}
                <text x={pad.l + iw + 8} y={(endY.get(si) ?? 0) + 3} className="fade-in-slow text-[11px] font-semibold" fill="currentColor">
                  <tspan className="fill-ink-950">{fmt(data[n - 1]?.values[si] ?? 0)}</tspan>
                  <tspan className="fill-ink-500" dx={4}>
                    {s.name}
                  </tspan>
                </text>
              </g>
            );
          })}
          {data.map((d, i) =>
            (i % labelEvery === 0 && n - 1 - i >= labelEvery * 0.6) || i === n - 1 ? (
              <text key={d.key} x={x(i)} y={height - 8} textAnchor="middle" className="fill-ink-500 text-[10px]">
                {d.label}
              </text>
            ) : null,
          )}
          {activeIdx >= 0 && (
            <g pointerEvents="none">
              {!isBar && <line x1={x(activeIdx)} x2={x(activeIdx)} y1={pad.t} y2={y(0)} stroke="var(--viz-axis)" strokeDasharray="3 3" />}
              {!isBar && series.map((s, si) => (
                <circle
                  key={s.name}
                  cx={x(activeIdx)}
                  cy={y(data[activeIdx].values[si] ?? 0)}
                  r={4.5}
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
          {/* hit targets: one full-height column per day */}
          {data.map((d, i) => {
            const half = isBar ? band / 2 : n <= 1 ? iw / 2 : iw / (n - 1) / 2;
            return (
              <rect
                key={d.key}
                x={x(i) - half}
                y={pad.t}
                width={half * 2}
                height={ih}
                fill="transparent"
                {...bind(d.key, {
                  title: d.label,
                  rows: series.map((s, si) => ({ label: s.name, value: fmt(d.values[si] ?? 0), color: s.color })),
                })}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
}

/* ───────────────────────── Donut ───────────────────────── */

export interface Part {
  key: string;
  label: string;
  value: number;
  color: string;
}

export function Donut({ parts, centerLabel, size = 176 }: { parts: Part[]; centerLabel: string; size?: number }) {
  const { bind, activeKey } = useChartTooltip();
  // Side-by-side only when the legend gets enough room for full labels; otherwise stack it below
  const [boxRef, boxWidth] = useWidth<HTMLDivElement>();
  const stacked = boxWidth > 0 && boxWidth < size + 250;
  const total = parts.reduce((s, p) => s + p.value, 0);
  const stroke = 22;
  const r = (size - stroke - 8) / 2;
  const C = 2 * Math.PI * r;
  const shown = parts.filter((p) => p.value > 0);
  let offset = 0;
  return (
    <div ref={boxRef} className={`flex items-center gap-5 ${stacked ? 'flex-col' : 'flex-col sm:flex-row'}`}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${centerLabel}: ${total}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--viz-grid)" strokeWidth={stroke} />
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {total > 0 &&
              shown.map((p, i) => {
                const len = (p.value / total) * C;
                const gap = shown.length > 1 ? Math.min(2, len / 2) : 0;
                const seg = (
                  <circle
                    key={p.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={p.color}
                    strokeWidth={activeKey === p.key ? stroke + 6 : stroke}
                    strokeDasharray={`${Math.max(0.1, len - gap)} ${C}`}
                    strokeDashoffset={-offset}
                    className="arc-draw cursor-pointer transition-[stroke-width] duration-150"
                    style={{ animationDelay: `${i * 90}ms`, opacity: activeKey && activeKey !== p.key ? 0.45 : 1 }}
                    {...bind(
                      p.key,
                      {
                        title: p.label,
                        rows: [
                          { label: 'Requests', value: fmt(p.value), color: p.color },
                          { label: 'Share', value: `${Math.round((p.value / total) * 100)}%` },
                        ],
                      },
                      { focusable: true },
                    )}
                  />
                );
                offset += len;
                return seg;
              })}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-extrabold tabular-nums text-ink-950">{fmt(total)}</span>
          <span className="max-w-[6rem] text-center text-[10px] font-semibold leading-tight text-ink-500">{centerLabel}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-1.5">
        {parts.map((p) => (
          <li
            key={p.key}
            className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs transition ${activeKey === p.key ? 'bg-canvas-well' : ''}`}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
            <span className="min-w-0 flex-1 truncate text-ink-700" title={p.label}>
              {p.label}
            </span>
            <span className="font-bold tabular-nums text-ink-950">{fmt(p.value)}</span>
            <span className="w-9 text-right tabular-nums text-ink-500">{total ? `${Math.round((p.value / total) * 100)}%` : '0%'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────────────────── Ranked horizontal bars ───────────────────────── */

export function RankedBars({
  rows,
  color = VIZ[0],
  unit = 'requests',
  emptyText = 'Nothing in this period.',
}: {
  rows: Array<{ key: string; label: string; value: number; hint?: string }>;
  color?: string;
  unit?: string;
  emptyText?: string;
}) {
  const { bind, activeKey } = useChartTooltip();
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-xs text-ink-500">{emptyText}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li
          key={r.key}
          className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3"
          {...bind(r.key, {
            title: r.label,
            rows: [{ label: unit.charAt(0).toUpperCase() + unit.slice(1), value: fmt(r.value), color }],
            hint: r.hint,
          })}
        >
          <span className="truncate text-xs text-ink-700" title={r.label}>
            {r.label}
          </span>
          <span className="h-3 overflow-hidden rounded-r bg-transparent">
            <span
              className="bar-grow-x block h-full rounded-r-[4px] transition-opacity"
              style={{
                width: `${Math.max(1.5, (r.value / max) * 100)}%`,
                background: color,
                animationDelay: `${i * 60}ms`,
                opacity: activeKey && activeKey !== r.key ? 0.5 : 1,
              }}
            />
          </span>
          <span className="min-w-[2.5rem] text-right text-xs font-bold tabular-nums text-ink-950">{fmt(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────────────────── Vertical columns ───────────────────────── */

export function ColumnBars({
  rows,
  color = VIZ[0],
  height = 150,
  unit = 'ratings',
}: {
  rows: Array<{ key: string; label: string; value: number }>;
  color?: string;
  height?: number;
  unit?: string;
}) {
  const { bind, activeKey } = useChartTooltip();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex items-end gap-3" style={{ height: height + 36 }}>
      {rows.map((r, i) => (
        <div key={r.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
          <span className="text-[11px] font-bold tabular-nums text-ink-950">{fmt(r.value)}</span>
          <div
            className="bar-rise w-full max-w-[44px] rounded-t-[4px] transition-opacity"
            style={{
              height: `${Math.max(2, (r.value / max) * height)}px`,
              background: color,
              animationDelay: `${i * 70}ms`,
              opacity: activeKey && activeKey !== r.key ? 0.5 : 1,
            }}
            {...bind(r.key, { title: r.label, rows: [{ label: unit.charAt(0).toUpperCase() + unit.slice(1), value: fmt(r.value), color }] }, { focusable: true })}
          />
          <span className="text-[11px] font-semibold text-ink-500">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── Two-part stacked rows ───────────────────────── */

export function SplitRows({
  rows,
  parts,
}: {
  rows: Array<{ key: string; label: React.ReactNode; tipLabel: string; values: [number, number] }>;
  parts: [{ name: string; color: string }, { name: string; color: string }];
}) {
  const { bind } = useChartTooltip();
  const max = Math.max(1, ...rows.map((r) => r.values[0] + r.values[1]));
  return (
    <div className="space-y-3">
      <Legend items={parts.map((p) => ({ label: p.name, color: p.color }))} />
      <ul className="space-y-2.5">
        {rows.map((r, i) => {
          const total = r.values[0] + r.values[1];
          return (
            <li
              key={r.key}
              className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3"
              {...bind(r.key, {
                title: r.tipLabel,
                rows: [
                  { label: parts[0].name, value: fmt(r.values[0]), color: parts[0].color },
                  { label: parts[1].name, value: fmt(r.values[1]), color: parts[1].color },
                ],
                hint: total ? `${Math.round((r.values[1] / total) * 100)}% ${parts[1].name.toLowerCase()}` : undefined,
              })}
            >
              <span className="text-xs">{r.label}</span>
              <span className="flex h-3 gap-[2px]" style={{ width: `${Math.max(2, (total / max) * 100)}%` }}>
                {r.values.map((v, vi) =>
                  v > 0 ? (
                    <span
                      key={vi}
                      className={`bar-grow-x block h-full ${vi === 1 || r.values[1] === 0 ? 'rounded-r-[4px]' : ''}`}
                      style={{ flex: v, background: parts[vi].color, animationDelay: `${i * 60}ms` }}
                    />
                  ) : null,
                )}
              </span>
              <span className="min-w-[4.5rem] text-right text-xs tabular-nums">
                <b className="text-ink-950">{fmt(total)}</b>
                {r.values[1] > 0 && <span className="ml-1 text-signalRed-700">· {fmt(r.values[1])} late</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
