'use client';

/**
 * Shared hover / focus / tap tooltip for every dashboard visual.
 *
 * - One tooltip layer for the whole app (portal into <body>, so card
 *   `overflow:hidden` and transformed ancestors never clip or offset it).
 * - Mouse: follows the pointer. Keyboard: anchors above the focused mark.
 *   Touch: a tap pins it above the mark; tapping elsewhere or scrolling closes it.
 * - Content is rendered as React text nodes (never HTML strings), so API data
 *   such as partner names is always escaped.
 */

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

export interface ChartTipRow {
  label: string;
  value: string | number;
  /** Series colour, drawn as a short line key before the label */
  color?: string;
}

export interface ChartTipContent {
  title: string;
  rows?: ChartTipRow[];
  hint?: string;
}

interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface TipState {
  content: ChartTipContent | null;
  ownerId: string | null;
  point: { x: number; y: number } | null;
  rect: AnchorRect | null;
  show: (
    ownerId: string,
    content: ChartTipContent,
    at: { point?: { x: number; y: number }; rect?: AnchorRect },
  ) => void;
  move: (x: number, y: number) => void;
  hide: (ownerId?: string) => void;
}

const useTipStore = create<TipState>((set, get) => ({
  content: null,
  ownerId: null,
  point: null,
  rect: null,
  show: (ownerId, content, at) =>
    set({ ownerId, content, point: at.point ?? null, rect: at.rect ?? null }),
  move: (x, y) => {
    if (get().content) set({ point: { x, y }, rect: null });
  },
  hide: (ownerId) => {
    if (!ownerId || get().ownerId === ownerId) {
      set({ content: null, ownerId: null, point: null, rect: null });
    }
  },
}));

function toRect(el: Element): AnchorRect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Plain-text version of a tooltip, used for aria-labels. */
export function tipToText(content: ChartTipContent): string {
  const rows = (content.rows ?? []).map((r) => `${r.label}: ${r.value}`).join(', ');
  return [content.title, rows, content.hint].filter(Boolean).join('. ');
}

export interface ChartTipBindOptions {
  /** Make the mark keyboard-focusable (tabIndex 0 + aria-label with the same details). */
  focusable?: boolean;
  /**
   * Only react to keyboard focus (for a wrapper whose children carry their own
   * hover tooltips, e.g. "focus the mini chart to read the whole breakdown").
   */
  focusOnly?: boolean;
}

/**
 * Returns `bind(key, content, options)` — spread the result onto any mark
 * (div, i, svg circle, Link…) — and `activeKey`, the key currently shown, so
 * the chart can lift the hovered mark and dim the rest.
 */
export function useChartTooltip() {
  const baseId = useId();
  const prefix = `${baseId}::`;
  const show = useTipStore((s) => s.show);
  const move = useTipStore((s) => s.move);
  const hide = useTipStore((s) => s.hide);
  const ownerId = useTipStore((s) => s.ownerId);
  const activeKey = ownerId && ownerId.startsWith(prefix) ? ownerId.slice(prefix.length) : null;

  // If the chart unmounts while its tooltip is open, close it.
  useEffect(
    () => () => {
      const current = useTipStore.getState().ownerId;
      if (current && current.startsWith(prefix)) useTipStore.getState().hide();
    },
    [prefix],
  );

  const bind = useCallback(
    (key: string, content: ChartTipContent, options: ChartTipBindOptions = {}) => {
      const id = prefix + key;
      const a11y = options.focusable || options.focusOnly
        ? { tabIndex: 0, 'aria-label': tipToText(content) }
        : {};
      const focusHandlers = {
        onFocus: (e: React.FocusEvent<Element>) => {
          if (e.target !== e.currentTarget) return;
          show(id, content, { rect: toRect(e.currentTarget) });
        },
        onBlur: () => hide(id),
      };
      if (options.focusOnly) {
        return { 'data-chart-tip': '', ...a11y, ...focusHandlers };
      }
      return {
        'data-chart-tip': '',
        ...a11y,
        ...focusHandlers,
        onPointerEnter: (e: React.PointerEvent<Element>) => {
          if (e.pointerType === 'touch') return;
          show(id, content, { point: { x: e.clientX, y: e.clientY } });
        },
        onPointerMove: (e: React.PointerEvent<Element>) => {
          if (e.pointerType === 'touch') return;
          if (useTipStore.getState().ownerId !== id) {
            show(id, content, { point: { x: e.clientX, y: e.clientY } });
          } else {
            move(e.clientX, e.clientY);
          }
        },
        onPointerLeave: (e: React.PointerEvent<Element>) => {
          if (e.pointerType === 'touch') return;
          hide(id);
        },
        onPointerDown: (e: React.PointerEvent<Element>) => {
          if (e.pointerType !== 'touch') return;
          show(id, content, { rect: toRect(e.currentTarget) });
        },
      };
    },
    [prefix, show, move, hide],
  );

  return { bind, activeKey };
}

/** Mount once (root layout). Renders the single floating tooltip. */
export function ChartTooltipLayer() {
  const content = useTipStore((s) => s.content);
  const point = useTipStore((s) => s.point);
  const rect = useTipStore((s) => s.rect);
  const hide = useTipStore((s) => s.hide);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Marks move under a fixed tooltip when anything scrolls/resizes — close it.
  // A tap/click outside any tooltip-bound mark also closes a pinned (touch) tooltip.
  useEffect(() => {
    if (!content) return;
    const close = () => hide();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || !target.closest('[data-chart-tip]')) hide();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [content, hide]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !content) {
      setPos(null);
      return;
    }
    const { width: w, height: h } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;
    const gap = 14;
    let left: number;
    let top: number;
    if (point) {
      left = point.x + gap;
      top = point.y + gap;
      if (left + w > vw - pad) left = point.x - gap - w;
      if (top + h > vh - pad) top = point.y - gap - h;
    } else if (rect) {
      left = (rect.left + rect.right) / 2 - w / 2;
      top = rect.top - h - 10;
      if (top < pad) top = rect.bottom + 10;
    } else {
      return;
    }
    left = Math.min(Math.max(pad, left), Math.max(pad, vw - w - pad));
    top = Math.min(Math.max(pad, top), Math.max(pad, vh - h - pad));
    setPos({ left, top });
  }, [content, point, rect]);

  if (!mounted || !content) return null;

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="chart-tooltip"
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      <div className="chart-tooltip-title">{content.title}</div>
      {content.rows?.map((row) => (
        <div key={row.label} className="chart-tooltip-row">
          <span className="inline-flex min-w-0 items-center">
            {row.color && (
              <i className="chart-tooltip-key" style={{ background: row.color }} aria-hidden="true" />
            )}
            <span className="truncate">{row.label}</span>
          </span>
          <strong>{row.value}</strong>
        </div>
      ))}
      {content.hint && <div className="chart-tooltip-hint">{content.hint}</div>}
    </div>,
    document.body,
  );
}
