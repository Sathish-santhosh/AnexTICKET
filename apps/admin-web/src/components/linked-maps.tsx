'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Building2, ChevronDown, Maximize2, RotateCcw, Ticket, Users, X } from 'lucide-react';
import type { AdminGeoOverviewData, TicketMapPin } from '@anexticket/shared';
import { Skeleton } from '@/components/skeleton';
import type { MapHighlight } from '@/components/india-geo-map';
import { useTicketPinsQuery } from '@/lib/ops-hooks';

const IndiaGeoMap = dynamic(() => import('@/components/india-geo-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[380px]" />,
});

type PartnerFilter = 'ALL' | 'PENDING' | 'APPROVED';
type RightView = 'TICKETS' | 'CUSTOMERS';
type Fullscreen = 'partner' | 'right' | null;

const PRIORITY_LEGEND = [
  { key: 'CRITICAL', label: 'Critical', color: 'var(--red)' },
  { key: 'HIGH', label: 'High', color: 'var(--orange)' },
  { key: 'NORMAL', label: 'Normal', color: 'var(--navy-m)' },
  { key: 'LOW', label: 'Low', color: 'var(--teal)' },
] as const;

function MapSelect<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  label: string;
}) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-9 appearance-none rounded-xl border border-line bg-canvas-card pl-3 pr-8 text-[12.5px] font-bold text-ink-950 transition hover:border-navy-200 focus:outline-none focus:ring-2 focus:ring-navy-200"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-ink-500" aria-hidden="true" />
    </label>
  );
}

function IconBtn({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-canvas-card text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
    >
      {children}
    </button>
  );
}

/** The 5 nearest partners of the active ticket; numbers match the blinking rings on the partner map. */
function NearestList({ ticket, pinned, onClear }: { ticket: TicketMapPin; pinned: boolean; onClear: () => void }) {
  return (
    <div className="rounded-xl border border-line bg-canvas-card/95 p-3 shadow-panel backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Nearest partners</div>
          <Link
            href={`/requests/${ticket.id}`}
            className="block truncate font-mono text-[12.5px] font-bold text-royal-700 hover:underline"
          >
            {ticket.ticketNo}
          </Link>
          <div className="truncate text-[11px] text-ink-500">
            {ticket.city} · {ticket.pincode}
          </div>
        </div>
        {pinned && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear pinned ticket"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-navy-50 hover:text-ink-950"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <ol className="mt-2 space-y-1">
        {ticket.nearbyPartners.length === 0 && (
          <li className="text-[11.5px] text-ink-500">No approved partner with coverage yet.</li>
        )}
        {ticket.nearbyPartners.map((p, i) => (
          <li key={p.partnerId} className="flex items-center gap-2 text-[11.5px]">
            <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brandRed text-[10px] font-extrabold text-white">
              {i + 1}
            </span>
            <Link href={`/partners/${p.partnerId}`} className="min-w-0 flex-1 truncate font-semibold text-ink-950 hover:underline">
              {p.name}
            </Link>
            <span className="shrink-0 tabular-nums text-ink-500">{p.distanceKm} km</span>
            {p.withinRadius && (
              <span className="chip-teal shrink-0 rounded-full px-1.5 py-px text-[9px] font-extrabold">IN RANGE</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LinkedMaps({
  geo,
  geoLoading,
  pincodesCached,
  ticketsEnabled,
}: {
  geo: AdminGeoOverviewData | undefined;
  geoLoading: boolean;
  pincodesCached: number;
  ticketsEnabled: boolean;
}) {
  const [partnerFilter, setPartnerFilter] = useState<PartnerFilter>('ALL');
  const [rightView, setRightView] = useState<RightView>(ticketsEnabled ? 'TICKETS' : 'CUSTOMERS');
  const [partnerReset, setPartnerReset] = useState(0);
  const [rightReset, setRightReset] = useState(0);
  const [fullscreen, setFullscreen] = useState<Fullscreen>(null);
  const [hovered, setHovered] = useState<TicketMapPin | null>(null);
  const [pinned, setPinned] = useState<TicketMapPin | null>(null);
  const clearTimer = useRef<number | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const ticketsQuery = useTicketPinsQuery(ticketsEnabled);
  const tickets = ticketsQuery.data?.tickets;
  const ticketsLoading = ticketsEnabled && ticketsQuery.isPending;

  const allPins = useMemo(() => geo?.partners ?? [], [geo?.partners]);
  const counts = useMemo(() => {
    const approved = allPins.filter((p) => p.approvalStatus === 'APPROVED').length;
    return { all: allPins.length, approved, pending: allPins.length - approved };
  }, [allPins]);
  const partnerPins = useMemo(() => {
    if (partnerFilter === 'APPROVED') return allPins.filter((p) => p.approvalStatus === 'APPROVED');
    if (partnerFilter === 'PENDING') return allPins.filter((p) => p.approvalStatus !== 'APPROVED');
    return allPins;
  }, [allPins, partnerFilter]);

  // Drop a pinned ticket that is no longer open after a refetch
  useEffect(() => {
    if (pinned && tickets && !tickets.some((t) => t.id === pinned.id)) setPinned(null);
  }, [tickets, pinned]);

  useEffect(() => () => {
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
  }, []);

  // Modal: Esc closes, page behind does not scroll, focus lands on Close
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(null);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  const onTicketHover = (t: TicketMapPin | null) => {
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
    if (t) setHovered(t);
    // Short grace period so moving between nearby pins does not flicker the partner map
    else clearTimer.current = window.setTimeout(() => setHovered(null), 250);
  };
  const onTicketSelect = (t: TicketMapPin) => setPinned((cur) => (cur?.id === t.id ? null : t));

  const active = rightView === 'TICKETS' ? (hovered ?? pinned) : null;
  const highlight = useMemo<MapHighlight | null>(
    () =>
      active
        ? {
            ticket: { id: active.id, ticketNo: active.ticketNo, latitude: active.latitude, longitude: active.longitude },
            partners: active.nearbyPartners,
          }
        : null,
    [active],
  );

  const partnerOptions = [
    { value: 'ALL' as const, label: `All partners (${counts.all})` },
    { value: 'PENDING' as const, label: `Pending (${counts.pending})` },
    { value: 'APPROVED' as const, label: `Approved (${counts.approved})` },
  ];
  const rightOptions = [
    ...(ticketsEnabled
      ? [{ value: 'TICKETS' as const, label: `Open tickets (${ticketsQuery.data?.totalOpen ?? 0})` }]
      : []),
    { value: 'CUSTOMERS' as const, label: `Customers (${geo?.stats.totalCustomers ?? 0})` },
  ];

  const partnerMap = (heightClass?: string, frameClassName?: string) => (
    <IndiaGeoMap
      variant="partner"
      partnerPins={partnerPins}
      highlight={highlight}
      resetSignal={partnerReset}
      heightClass={heightClass}
      frameClassName={frameClassName}
    />
  );
  const rightMap = (heightClass?: string, frameClassName?: string, selfHighlight = false) =>
    rightView === 'TICKETS' ? (
      <IndiaGeoMap
        variant="ticket"
        ticketPins={tickets}
        activeTicketId={active?.id ?? null}
        highlight={selfHighlight ? highlight : null}
        onTicketHover={onTicketHover}
        onTicketSelect={onTicketSelect}
        resetSignal={rightReset}
        heightClass={heightClass}
        frameClassName={frameClassName}
      />
    ) : (
      <IndiaGeoMap
        variant="customer"
        customerClusters={geo?.customers}
        resetSignal={rightReset}
        heightClass={heightClass}
        frameClassName={frameClassName}
      />
    );

  const partnerLegend = (
    <div className="flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-1.5">
        <i className="inline-block h-2.5 w-2.5 rounded-full bg-royal-700" />
        Approved
      </span>
      <span className="inline-flex items-center gap-1.5">
        <i className="inline-block h-2.5 w-2.5 rounded-full bg-brandRed" />
        Pending KYB
      </span>
      <span className="text-ink-400">· {geoLoading ? '…' : `${partnerPins.length} pins`}</span>
    </div>
  );
  const ticketLegend = (
    <div className="flex flex-wrap items-center gap-3">
      {PRIORITY_LEGEND.map((p) => (
        <span key={p.key} className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
          {p.label}
        </span>
      ))}
      <span className="text-ink-400">· pulsing = SLA missed</span>
    </div>
  );

  return (
    <>
      <section id="maps" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: partner network */}
        <div className="at-card bento-enter stagger-3 flex flex-col p-5">
          <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
                <Building2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">Partner network map</h3>
                <p className="text-[13px] text-ink-500">
                  {active ? `5 nearest partners to ${active.ticketNo} are blinking` : 'Partner HQs and coverage zones'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <MapSelect label="Filter partners" value={partnerFilter} onChange={setPartnerFilter} options={partnerOptions} />
              <IconBtn onClick={() => setPartnerReset((n) => n + 1)} label="Reset India view">
                <RotateCcw className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn onClick={() => setFullscreen('partner')} label="Open partner map in full view">
                <Maximize2 className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
          </div>

          <div className="relative isolate rounded-[14px] bg-canvas-well">
            {geoLoading ? <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[380px]" /> : partnerMap()}
            {active && (
              <div className="pointer-events-auto absolute right-3 top-3 z-[1001] hidden w-[250px] sm:block">
                <NearestList ticket={active} pinned={Boolean(pinned && !hovered)} onClear={() => setPinned(null)} />
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-500">
            {partnerLegend}
            {geo && geo.stats.unmappedPartners > 0 ? (
              <Link href="/partners" className="chip-red rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                +{geo.stats.unmappedPartners} without PIN →
              </Link>
            ) : (
              rightView === 'TICKETS' && <span className="text-ink-400">Hover a ticket on the right to link</span>
            )}
          </div>
        </div>

        {/* Right: open tickets (default) or customers */}
        <div className="at-card bento-enter stagger-4 flex flex-col p-5">
          <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tealBrand-50 text-tealBrand-700">
                {rightView === 'TICKETS' ? <Ticket className="h-4 w-4" /> : <Users className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  {rightView === 'TICKETS' ? 'Open tickets map' : 'Customer presence map'}
                </h3>
                <p className="text-[13px] text-ink-500">
                  {rightView === 'TICKETS'
                    ? 'Hover a ticket to see its 5 nearest partners · click to pin'
                    : 'Customers clustered by PIN code (privacy-safe)'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <MapSelect
                label="Choose map layer"
                value={rightView}
                onChange={(v) => {
                  setRightView(v);
                  setHovered(null);
                  setPinned(null);
                }}
                options={rightOptions}
              />
              <IconBtn onClick={() => setRightReset((n) => n + 1)} label="Reset India view">
                <RotateCcw className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn onClick={() => setFullscreen('right')} label="Open map in full view">
                <Maximize2 className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
          </div>

          <div className="rounded-[14px] bg-canvas-well">
            {geoLoading || (rightView === 'TICKETS' && ticketsLoading) ? (
              <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[380px]" />
            ) : (
              rightMap()
            )}
          </div>

          {/* Phones have no hover: the pinned ticket's list shows under the map */}
          {active && (
            <div className="mt-3 sm:hidden">
              <NearestList ticket={active} pinned={Boolean(pinned && !hovered)} onClear={() => setPinned(null)} />
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-500">
            {rightView === 'TICKETS' ? (
              <>
                {ticketLegend}
                <span className="text-ink-400">
                  {ticketsQuery.isError
                    ? 'Could not load tickets'
                    : `${tickets?.length ?? 0} of ${ticketsQuery.data?.totalOpen ?? 0} open plotted`}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-full bg-tealBrand" />
                  {geoLoading
                    ? '…'
                    : `${geo?.stats.mappedCustomerCount ?? 0} mapped · ${geo?.stats.customerPincodes ?? 0} PINs · ${pincodesCached} cached`}
                </span>
                <span className="flex items-center gap-1.5 font-bold">
                  <span className="chip-navy rounded-full px-2 py-0.5 text-[11px]">
                    {geo?.stats.customerTypeBreakdown.business ?? 0} Business
                  </span>
                  <span className="chip-teal rounded-full px-2 py-0.5 text-[11px]">
                    {geo?.stats.customerTypeBreakdown.individual ?? 0} Individual
                  </span>
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Full view: centred modal at 80% of the viewport (95% on phones) */}
      {fullscreen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-scrim/55 p-2 backdrop-blur-sm sm:p-0"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFullscreen(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="map-modal-title"
            className="at-card flex h-[95vh] w-[95vw] flex-col overflow-hidden p-3 shadow-panel sm:h-[80vh] sm:w-[80vw] sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 id="map-modal-title" className="text-sm font-bold text-ink-950 sm:text-base">
                  {fullscreen === 'partner'
                    ? 'Partner network map'
                    : rightView === 'TICKETS'
                      ? 'Open tickets map'
                      : 'Customer presence map'}
                </h2>
                <p className="text-[11px] text-ink-500">
                  {fullscreen === 'right' && rightView === 'TICKETS'
                    ? 'Hover a ticket: its 5 nearest partners blink here · Scroll or pinch to zoom · Esc to close'
                    : 'Scroll or pinch to zoom · Esc to close'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {fullscreen === 'partner' ? (
                  <MapSelect label="Filter partners" value={partnerFilter} onChange={setPartnerFilter} options={partnerOptions} />
                ) : (
                  <MapSelect
                    label="Choose map layer"
                    value={rightView}
                    onChange={(v) => {
                      setRightView(v);
                      setHovered(null);
                      setPinned(null);
                    }}
                    options={rightOptions}
                  />
                )}
                <IconBtn
                  onClick={() => (fullscreen === 'partner' ? setPartnerReset((n) => n + 1) : setRightReset((n) => n + 1))}
                  label="Reset India view"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </IconBtn>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={() => setFullscreen(null)}
                  className="btn-red h-9 px-3 text-xs font-bold"
                >
                  <X className="h-3.5 w-3.5" /> Close
                </button>
              </div>
            </div>
            <div className="relative isolate min-h-0 flex-1">
              {fullscreen === 'partner' ? partnerMap('h-full', 'h-full') : rightMap('h-full', 'h-full', true)}
              {active && (
                <div className="pointer-events-auto absolute right-3 top-3 z-[1001] hidden w-[260px] sm:block">
                  <NearestList ticket={active} pinned={Boolean(pinned && !hovered)} onClear={() => setPinned(null)} />
                </div>
              )}
            </div>
            <div className="mt-2 text-xs font-semibold text-ink-500">
              {fullscreen === 'partner' ? partnerLegend : rightView === 'TICKETS' ? ticketLegend : null}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
