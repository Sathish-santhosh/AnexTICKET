'use client';

import React, { useEffect, useState } from 'react';
import { ChartTipContent, ChartTipRow, useChartTooltip } from '@/components/chart-tooltip';

/**
 * Smooth eased integer count-up inspired by modern SaaS command centers.
 * Respects prefers-reduced-motion automatically.
 */
export function useCountUp(target: number | null | undefined, durationMs = 680): number {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (typeof target !== 'number' || !Number.isFinite(target)) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || durationMs <= 0) {
      setDisplay(target);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const from = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return typeof target === 'number' ? display : 0;
}

/** "45 min", "4 h", "1 h 30 min" */
export function formatMinutesLong(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} h` : `${h} h ${rem} min`;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/**
 * Circular radial gauge (for dark Navy spotlight card or light panel).
 * Pass `tooltip` to show exact figures on hover / tap.
 */
export function ReadinessArcGauge({
  value,
  label,
  sublabel,
  dark = true,
  size = 128,
  tooltip,
}: {
  value: number;
  label: string;
  sublabel?: string;
  dark?: boolean;
  size?: number;
  tooltip?: ChartTipContent;
}) {
  const { bind, activeKey } = useChartTooltip();
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const stroke = 10;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);
  const animated = useCountUp(clamped, 850);
  const tipProps = tooltip ? bind('gauge', tooltip) : {};

  return (
    <div
      {...tipProps}
      role="img"
      aria-label={`${label}: ${clamped}%${sublabel ? ` (${sublabel})` : ''}`}
      className={`relative flex shrink-0 items-center justify-center rounded-full ${
        tooltip ? 'chart-mark' : ''
      } ${activeKey ? 'is-active' : ''}`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={dark ? 'rgba(255,255,255,0.14)' : 'var(--navy-100)'}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={dark ? 'var(--red)' : 'var(--navy-m)'}
          strokeWidth={activeKey ? stroke + 2 : stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 1.3s cubic-bezier(0.2, 0.7, 0.2, 1), stroke-width 0.15s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={`tabular-nums text-[28px] font-extrabold leading-none tracking-tight ${dark ? 'text-white' : 'text-ink-950'}`}>
          {animated}%
        </span>
        <span className={`mt-1 text-[11px] font-semibold ${dark ? 'text-white/75' : 'text-ink-500'}`}>
          {label}
        </span>
        {sublabel && (
          <span className={`mt-0.5 text-[10px] ${dark ? 'text-white/65' : 'text-ink-400'}`}>
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Smooth pipeline funnel strip using real partner onboarding counts.
 */
export function PartnerPipelineWave({
  stages,
}: {
  stages: Array<{ label: string; count: number; color: string; bg: string; dot: string }>;
}) {
  const { bind, activeKey } = useChartTooltip();
  const total = Math.max(1, stages.reduce((acc, s) => acc + s.count, 0));

  return (
    <div className="space-y-2.5">
      <div className={`flex h-6 w-full items-center ${activeKey ? 'chart-dim' : ''}`}>
        <div className="flex h-2.5 w-full overflow-visible rounded-full bg-canvas-muted p-0.5">
          {stages.map((stage) => {
            const pct = stage.count > 0 ? Math.max(6, (stage.count / total) * 100) : 0;
            if (pct === 0) return null;
            return (
              <div
                key={stage.label}
                {...bind(stage.label, {
                  title: stage.label,
                  rows: [
                    { label: 'Partners', value: stage.count },
                    { label: 'Share', value: `${Math.round((stage.count / total) * 100)}%` },
                  ],
                })}
                className={`chart-mark bar-grow-x h-full first:rounded-l-full last:rounded-r-full ${stage.color} ${
                  activeKey === stage.label ? 'is-active' : ''
                }`}
                style={{ width: `${pct}%` }}
              />
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stages.map((stage) => (
          <div
            key={stage.label}
            className={`flex items-center justify-between rounded-xl border border-line-soft px-3 py-2 ${stage.bg}`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-700">
              <span className={`h-2 w-2 rounded-full ${stage.dot}`} />
              <span className="truncate">{stage.label}</span>
            </div>
            <span className="tabular-nums font-mono text-xs font-bold text-ink-950">
              {stage.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Rounded vertical bar chart for SLA policy assign / on-site windows.
 * Each priority column is one hover target showing both targets.
 */
export function SlaWindowBars({
  items,
}: {
  items: Array<{ priority: string; assignMinutes: number; reachMinutes: number; calendar?: string }>;
}) {
  const { bind, activeKey } = useChartTooltip();
  const maxReach = Math.max(60, ...items.map((i) => i.reachMinutes));

  const barColors: Record<string, string> = {
    CRITICAL: 'var(--red)',
    HIGH: 'var(--orange)',
    NORMAL: 'var(--navy-m)',
    LOW: 'var(--teal)',
  };

  const formatShort = (m: number) => (m < 60 ? `${m}m` : `${(m / 60).toFixed(m % 60 === 0 ? 0 : 1)}h`);
  const summary = items
    .map((i) => `${titleCase(i.priority)}: assign ${formatMinutesLong(i.assignMinutes)}, on-site ${formatMinutesLong(i.reachMinutes)}`)
    .join('; ');

  return (
    <div>
      <div
        role="img"
        aria-label={`Target time windows by priority. ${summary}`}
        className={`grid h-[170px] grid-cols-4 items-end gap-1.5 border-b border-dashed border-line px-0.5 pt-2 sm:gap-2.5 sm:px-1.5 ${
          activeKey ? 'chart-dim' : ''
        }`}
      >
        {items.map((item, idx) => {
          const reachPct = Math.max(10, Math.round((item.reachMinutes / maxReach) * 100));
          const assignPct = Math.max(6, Math.round((item.assignMinutes / maxReach) * 100));
          const color = barColors[item.priority] ?? 'var(--navy-m)';
          const rows: ChartTipRow[] = [
            { label: 'Assign within', value: formatMinutesLong(item.assignMinutes), color: 'var(--navy-100)' },
            { label: 'On-site within', value: formatMinutesLong(item.reachMinutes), color },
          ];
          if (item.calendar) {
            rows.push({
              label: 'Calendar',
              value: item.calendar === 'ALWAYS_24X7' ? '24×7' : 'Business hours',
            });
          }
          return (
            <div
              key={item.priority}
              {...bind(item.priority, { title: `${titleCase(item.priority)} priority`, rows })}
              className={`chart-mark flex h-full flex-col items-center justify-end gap-1.5 rounded-lg ${
                activeKey === item.priority ? 'is-active' : ''
              }`}
            >
              <span className="tabular-nums text-xs font-bold text-ink-500">
                {formatShort(item.reachMinutes)}
              </span>
              <div className="flex w-full flex-1 items-end justify-center gap-1">
                <i
                  className="bar-rise block w-full max-w-[22px] rounded-b-[3px] rounded-t-[7px] bg-navy-100"
                  style={{ height: `${assignPct}%`, animationDelay: `${0.35 + idx * 0.08}s` }}
                />
                <i
                  className="bar-rise block w-full max-w-[22px] rounded-b-[3px] rounded-t-[7px]"
                  style={{
                    height: `${reachPct}%`,
                    background: color,
                    animationDelay: `${0.4 + idx * 0.08}s`,
                  }}
                />
              </div>
              <span className="pb-1.5 text-[11px] font-bold capitalize text-ink-500">
                {item.priority.toLowerCase()}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] font-semibold text-ink-500">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px] bg-navy-100" aria-hidden="true" />
          Assign
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i
            className="inline-block h-2.5 w-2.5 rounded-[3px]"
            style={{ background: 'linear-gradient(135deg, var(--red), var(--orange) 40%, var(--navy-m) 70%, var(--teal))' }}
            aria-hidden="true"
          />
          On-site (by priority)
        </span>
      </div>
    </div>
  );
}

type HoneyCategory = 'hub' | 'cached' | 'live';

/**
 * Honeycomb density matrix reflecting live cached PostGIS pincode volume.
 * Hovering a cell highlights every cell of the same category.
 */
export function CoverageHoneycomb({
  pincodesLoaded,
  activePartners,
}: {
  pincodesLoaded: number;
  activePartners: number;
}) {
  const { bind, activeKey } = useChartTooltip();
  // 5 staggered rows forming a clean hex-like cluster (19 cells)
  const rows = [3, 4, 5, 4, 3];
  const fillRatio = Math.min(1, Math.max(0.22, pincodesLoaded / 120));
  const filledCount = Math.max(3, Math.round(fillRatio * 19));

  const tips: Record<HoneyCategory, ChartTipContent> = {
    hub: {
      title: 'Partner hub cluster',
      rows: [{ label: 'Active partners', value: activePartners.toLocaleString('en-IN'), color: 'var(--navy)' }],
      hint: 'Verified partners with live coverage',
    },
    cached: {
      title: 'Cached Smart Coverage PIN zone',
      rows: [{ label: 'PIN codes cached', value: pincodesLoaded.toLocaleString('en-IN'), color: 'var(--teal)' }],
      hint: 'Resolved instantly from the local cache',
    },
    live: {
      title: 'Live India Post zone',
      rows: [{ label: 'Lookup', value: 'On demand', color: 'var(--navy-100)' }],
      hint: 'Fetched from the India Post API when first used',
    },
  };

  let cellIndex = 0;
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-line-soft bg-canvas-well/70 px-3 py-4">
      <div
        role="img"
        aria-label={`PIN coverage density: ${activePartners} active partner hubs, ${pincodesLoaded} cached PIN codes, remaining zones resolved live`}
        className={`flex flex-col items-center gap-1.5 ${activeKey ? 'chart-dim' : ''}`}
      >
        {rows.map((count, rowIdx) => (
          <div key={rowIdx} className="flex items-center gap-1.5">
            {Array.from({ length: count }).map((_, colIdx) => {
              const idx = cellIndex++;
              const isHigh = idx < Math.max(2, Math.floor(filledCount * 0.45));
              const isMid = !isHigh && idx < filledCount;
              const category: HoneyCategory = isHigh ? 'hub' : isMid ? 'cached' : 'live';
              const cls = isHigh
                ? 'bg-navy-900 shadow-soft'
                : isMid
                  ? 'bg-tealBrand-500/85'
                  : 'bg-navy-100';
              return (
                <div
                  key={`${rowIdx}-${colIdx}`}
                  {...bind(category, tips[category])}
                  className={`chart-mark h-7 w-7 rounded-[7px] sm:h-6 sm:w-6 ${cls} ${
                    activeKey === category ? 'is-active' : ''
                  }`}
                  style={{
                    clipPath: 'polygon(50% 0%, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%)',
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-[11px] font-medium text-ink-700">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-navy-900" /> Hubs ({activePartners})
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-tealBrand-500" /> Cached ({pincodesLoaded})
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-navy-100" /> Live API
        </span>
      </div>
    </div>
  );
}

/**
 * Concentric dispatch search rings. Each ring (and the centre) is a hover target.
 */
export function DispatchRingsClock({
  rings,
}: {
  rings: Array<{ waveNo: number; minRadiusKm: number; maxRadiusKm: number; windowMinutes: number }>;
}) {
  const { bind, activeKey } = useChartTooltip();
  const sorted = [...rings].sort((a, b) => a.waveNo - b.waveNo).slice(0, 3);
  const count = sorted.length;

  // Inner -> outer visual rings
  const geometry = [
    { r: 30, fill: 'var(--navy-100)', stroke: 'var(--teal)', dash: '3 4', key: 'var(--teal)' },
    { r: 58, fill: 'var(--navy-50)', stroke: 'var(--navy-m)', dash: '4 5', key: 'var(--navy-m)' },
    { r: 88, fill: 'none', stroke: 'var(--red)', dash: '4 5', key: 'var(--red)' },
  ];

  const ringTip = (i: number): ChartTipContent | null => {
    const ring = sorted[i];
    if (!ring) return null;
    return {
      title: `Ring ${ring.waveNo}`,
      rows: [
        { label: 'Search radius', value: `${ring.minRadiusKm}–${ring.maxRadiusKm} km`, color: geometry[i].key },
        { label: 'Response window', value: formatMinutesLong(ring.windowMinutes) },
      ],
      hint:
        i < count - 1
          ? `Search widens to ring ${sorted[i + 1].waveNo} after this window`
          : 'Widest search ring',
    };
  };

  const summary = sorted
    .map((r) => `Ring ${r.waveNo}: ${r.minRadiusKm} to ${r.maxRadiusKm} km, ${r.windowMinutes} minutes`)
    .join('; ');

  return (
    <div className="grid place-items-center rounded-[14px] border border-line bg-canvas-well p-3">
      <svg
        viewBox="0 0 260 200"
        width="100%"
        className="max-w-[340px]"
        role="img"
        aria-label={`Dispatch search rings. ${summary}`}
      >
        {/* Visible rings (outer first) */}
        {[2, 1, 0].map((i) => {
          const g = geometry[i];
          const active = activeKey === `ring-${i}`;
          return (
            <circle
              key={`vis-${i}`}
              cx="130"
              cy="100"
              r={g.r}
              fill={g.fill}
              stroke={g.stroke}
              strokeOpacity={active ? 1 : i === 0 ? 1 : 0.42}
              strokeWidth={active ? 2.5 : 1}
              strokeDasharray={g.dash}
              style={{ transition: 'stroke-width 0.15s ease, stroke-opacity 0.15s ease' }}
            />
          );
        })}
        <circle cx="130" cy="100" r="18" fill="var(--navy-m)" opacity="0.22">
          <animate attributeName="r" values="16;28;16" dur="2.6s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.38;0;0.38" dur="2.6s" repeatCount="indefinite" />
        </circle>
        <circle cx="130" cy="100" r="16" fill="var(--navy)" />
        <text x="130" y="104" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="800">
          HQ
        </text>
        {count >= 1 && <circle cx="158" cy="78" r="5" fill="var(--teal)" />}
        {count >= 2 && <circle cx="84" cy="128" r="5" fill="var(--navy-m)" />}
        {count >= 3 && <circle cx="205" cy="140" r="5" fill="var(--orange)" />}
        <circle cx="60" cy="60" r="4" fill="var(--red)" opacity="0.65" />

        {/* Invisible hit areas: outer first so inner rings sit on top */}
        {[2, 1, 0].map((i) => {
          const tip = ringTip(i);
          if (!tip) return null;
          return (
            <circle
              key={`hit-${i}`}
              {...bind(`ring-${i}`, tip)}
              cx="130"
              cy="100"
              r={geometry[i].r + 4}
              fill="transparent"
              pointerEvents="all"
            />
          );
        })}
        <circle
          {...bind('origin', {
            title: 'Search origin',
            hint: 'Rings expand outward from here, nearest first',
          })}
          cx="130"
          cy="100"
          r="18"
          fill="transparent"
          pointerEvents="all"
        />
      </svg>
    </div>
  );
}
