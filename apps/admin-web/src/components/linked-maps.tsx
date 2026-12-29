'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowUpRight,
  Check,
  Building2,
  ChevronDown,
  Clock3,
  Copy,
  Crosshair,
  Mail,
  MapPin,
  Maximize2,
  MousePointerClick,
  Phone,
  RotateCcw,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import type { AdminGeoOverviewData, AdminMapPartnerPin, TicketMapPin } from '@anexticket/shared';
import { ModalPortal } from '@/components/modal-portal';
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
const PRIORITY_COLOR: Record<string, string> = Object.fromEntries(PRIORITY_LEGEND.map((p) => [p.key, p.color]));

const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function since(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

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

/** Copies text and briefly confirms; silent when the clipboard is blocked. */
function CopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).then(
          () => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1400);
          },
          () => undefined,
        );
      }}
      aria-label={done ? 'Copied' : label}
      title={done ? 'Copied' : label}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 transition hover:bg-navy-50 hover:text-ink-950"
    >
      {done ? <Check className="h-3.5 w-3.5 text-tealBrand-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/**
 * One nearest partner. Hover (or focus / tap) opens its contact card: call and email straight
 * from the dashboard, copy either, see its current load, or jump to the profile.
 */
function PartnerContactRow({
  p,
  index,
  open,
  onOpen,
  onToggle,
  compact = false,
}: {
  p: TicketMapPin['nearbyPartners'][number];
  index: number;
  open: boolean;
  onOpen: (id: string | null) => void;
  onToggle: (id: string) => void;
  compact?: boolean;
}) {
  const cardId = `partner-contact-${p.partnerId}`;
  return (
    <li onMouseEnter={() => onOpen(p.partnerId)} onMouseLeave={() => onOpen(null)} className={`rounded-xl transition-colors ${open ? 'bg-navy-50/70' : ''}`}>
      <button
        type="button"
        onClick={() => onToggle(p.partnerId)}
        aria-expanded={open}
        aria-controls={cardId}
        className={`flex w-full items-center gap-2 rounded-xl text-left ${compact ? 'px-1.5 py-1 text-[11.5px]' : 'border border-line bg-canvas-card px-2.5 py-2 text-[12.5px] hover:border-navy-200'}`}
      >
        <span
          className={`flex shrink-0 items-center justify-center rounded-full bg-brandRed font-extrabold text-white ${compact ? 'h-[18px] w-[18px] text-[10px]' : 'h-6 w-6 text-[11px]'}`}
        >
          {index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink-950">{p.name}</span>
          {!compact && (
            <span className="block text-[11px] text-ink-500">
              Tier {p.tier} · <span className="tabular-nums">{p.distanceKm} km</span>
            </span>
          )}
        </span>
        {compact && <span className="shrink-0 tabular-nums text-ink-500">{p.distanceKm} km</span>}
        {p.withinRadius ? (
          <span className="chip-teal shrink-0 rounded-full px-1.5 py-px text-[9px] font-extrabold">IN RANGE</span>
        ) : (
          !compact && <span className="shrink-0 text-[10.5px] font-semibold text-ink-400">Outside</span>
        )}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      <div id={cardId} className={`contact-reveal ${open ? 'is-open' : ''}`} aria-hidden={!open}>
        <div className="overflow-hidden">
          <div className="mx-1.5 mb-1.5 mt-1 space-y-1.5 rounded-lg border border-line bg-canvas-card p-2.5 text-[11.5px] shadow-sm">
            <div className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 shrink-0 text-tealBrand-700" aria-hidden="true" />
              {p.phone ? (
                <>
                  <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`} tabIndex={open ? 0 : -1} className="min-w-0 flex-1 truncate font-bold text-ink-950 hover:underline">
                    {p.phone}
                  </a>
                  <CopyBtn text={p.phone} label={`Copy ${p.name} phone`} />
                </>
              ) : (
                <span className="text-ink-400">No phone on file</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Mail className="h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
              {p.email ? (
                <>
                  <a href={`mailto:${p.email}`} tabIndex={open ? 0 : -1} className="min-w-0 flex-1 truncate font-semibold text-ink-950 hover:underline">
                    {p.email}
                  </a>
                  <CopyBtn text={p.email} label={`Copy ${p.name} email`} />
                </>
              ) : (
                <span className="text-ink-400">No email on file</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-500">
              {p.city && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3" aria-hidden="true" /> {p.city}
                </span>
              )}
              {p.openJobs !== undefined && (
                <span>
                  <b className="tabular-nums text-ink-950">{p.openJobs}</b> open job{p.openJobs === 1 ? '' : 's'} now
                </span>
              )}
            </div>
            <div className="flex gap-1.5 pt-0.5">
              {p.phone && (
                <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`} tabIndex={open ? 0 : -1} className="btn-royal h-7 flex-1 justify-center px-2 text-[11px]">
                  <Phone className="h-3 w-3" /> Call
                </a>
              )}
              <Link href={`/partners/${p.partnerId}`} tabIndex={open ? 0 : -1} className="btn-ghost h-7 flex-1 justify-center px-2 text-[11px]">
                Profile <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Hover opens a row; a click keeps it open (touch screens and keyboards use the click). */
function useContactOpen(ticketId: string) {
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [stickyId, setStickyId] = useState<string | null>(null);
  useEffect(() => {
    setHoverId(null);
    setStickyId(null);
  }, [ticketId]);
  return {
    openId: hoverId ?? stickyId,
    onOpen: setHoverId,
    onToggle: (id: string) => setStickyId((cur) => (cur === id ? null : id)),
  };
}

/** The 5 nearest partners of the active ticket; numbers match the blinking rings on the partner map. */
function NearestList({ ticket, pinned, onClear }: { ticket: TicketMapPin; pinned: boolean; onClear: () => void }) {
  const { openId, onOpen, onToggle } = useContactOpen(ticket.id);
  return (
    <div className="map-panel-in custom-scrollbar max-h-[318px] overflow-y-auto rounded-xl border border-line bg-canvas-card/95 p-3 shadow-panel backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-ink-500">{pinned ? 'Selected ticket' : 'Nearest partners'}</div>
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
      <p className="mt-1.5 rounded-lg bg-canvas-well px-2 py-1 text-[10.5px] text-ink-500">
        {pinned ? 'Point at a partner for phone & email' : 'Click the ticket to keep this list, then point at a partner'}
      </p>
      <ol className="mt-2 space-y-0.5">
        {ticket.nearbyPartners.length === 0 && (
          <li className="text-[11.5px] text-ink-500">No approved partner with coverage yet.</li>
        )}
        {ticket.nearbyPartners.map((p, i) => (
          <PartnerContactRow key={p.partnerId} p={p} index={i} open={openId === p.partnerId} onOpen={onOpen} onToggle={onToggle} compact />
        ))}
      </ol>
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-900">
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <dt className="text-[10.5px] font-semibold text-ink-400">{label}</dt>
        <dd className="break-words text-[12.5px] font-semibold text-ink-950">{children}</dd>
      </div>
    </div>
  );
}

/** Full-view side panel: the active ticket and its 5 nearest partners (numbers match the rings). */
function TicketInsight({
  ticket,
  pinned,
  assignedName,
  onClear,
  onFit,
}: {
  ticket: TicketMapPin;
  pinned: boolean;
  assignedName: string | null;
  onClear: () => void;
  onFit: () => void;
}) {
  const inRange = ticket.nearbyPartners.filter((p) => p.withinRadius).length;
  const { openId, onOpen, onToggle } = useContactOpen(ticket.id);
  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
            {pinned ? 'Selected ticket' : 'Preview'}
          </div>
          <Link
            href={`/requests/${ticket.id}`}
            className="block truncate font-mono text-[15px] font-extrabold text-royal-700 hover:underline"
          >
            {ticket.ticketNo}
          </Link>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear ticket"
          title="Clear"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-navy-50 hover:text-ink-950"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <span
          className="rounded-full px-2 py-0.5 text-[10.5px] font-extrabold text-white"
          style={{ background: PRIORITY_COLOR[ticket.priority] ?? 'var(--navy-m)' }}
        >
          {humanize(ticket.priority)}
        </span>
        <span className="chip-navy rounded-full px-2 py-0.5 text-[10.5px] font-bold">{humanize(ticket.status)}</span>
        {ticket.slaBreached && (
          <span className="chip-red rounded-full px-2 py-0.5 text-[10.5px] font-extrabold">Target missed</span>
        )}
      </div>

      <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
        <InfoRow icon={Ticket} label="Issue">
          {ticket.categoryName} · {ticket.issueName}
        </InfoRow>
        <InfoRow icon={MapPin} label="Site">
          {ticket.city}, {ticket.state} · {ticket.pincode}
        </InfoRow>
        <InfoRow icon={Clock3} label="Opened">
          {since(ticket.createdAt)}
        </InfoRow>
        <InfoRow icon={Building2} label="Partner">
          {assignedName ?? (ticket.partnerId ? 'Assigned' : 'Not assigned yet')}
        </InfoRow>
      </dl>

      <div className="grid grid-cols-2 gap-2">
        <Link href={`/requests/${ticket.id}`} className="btn-royal h-9 justify-center px-3 text-xs">
          Open ticket <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
        <button type="button" onClick={onFit} className="btn-ghost h-9 justify-center px-3 text-xs">
          <Crosshair className="h-3.5 w-3.5" /> Zoom to fit
        </button>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h4 className="text-[12.5px] font-bold text-ink-950">Nearest partners</h4>
          <span className="text-[11px] font-semibold text-ink-500">{inRange} in range</span>
        </div>
        <ol className="space-y-1.5">
          {ticket.nearbyPartners.length === 0 && (
            <li className="rounded-xl border border-dashed border-line p-3 text-[12px] text-ink-500">
              No approved partner with coverage yet.
            </li>
          )}
          {ticket.nearbyPartners.map((p, i) => (
            <PartnerContactRow key={p.partnerId} p={p} index={i} open={openId === p.partnerId} onOpen={onOpen} onToggle={onToggle} />
          ))}
        </ol>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  dot,
  dotClass,
  tone,
}: {
  label: string;
  value: number;
  /** CSS colour for the dot */
  dot?: string;
  /** Or a Tailwind background class for the dot */
  dotClass?: string;
  tone?: 'red' | 'orange';
}) {
  const toneCls =
    tone === 'red'
      ? 'border-transparent bg-signalRed-50 text-signalRed-700'
      : tone === 'orange'
        ? 'border-transparent bg-coral-50 text-coral-600'
        : 'border-line bg-canvas-card text-ink-950';
  return (
    <div className={`rounded-xl border px-3 py-2 ${toneCls}`}>
      <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${tone ? '' : 'text-ink-500'}`}>
        {(dot || dotClass) && (
          <i className={`inline-block h-2 w-2 rounded-full ${dotClass ?? ''}`} style={dot ? { background: dot } : undefined} />
        )}
        {label}
      </div>
      <div className="text-lg font-extrabold tabular-nums">{value.toLocaleString('en-IN')}</div>
    </div>
  );
}

function PanelHint({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-navy-200 bg-canvas-card p-3.5">
      <div className="flex items-center gap-2 text-[13px] font-bold text-ink-950">
        <MousePointerClick className="h-4 w-4 text-royal-700" /> {title}
      </div>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-500">{children}</p>
    </div>
  );
}

/** Full-view side panel before any ticket is pointed at. */
function TicketsOverview({ tickets, totalOpen }: { tickets: TicketMapPin[] | undefined; totalOpen: number }) {
  const stats = useMemo(() => {
    const by: Record<string, number> = { CRITICAL: 0, HIGH: 0, NORMAL: 0, LOW: 0 };
    let breached = 0;
    let unassigned = 0;
    for (const t of tickets ?? []) {
      by[t.priority] = (by[t.priority] ?? 0) + 1;
      if (t.slaBreached) breached += 1;
      if (!t.partnerId) unassigned += 1;
    }
    return { by, breached, unassigned };
  }, [tickets]);
  return (
    <div className="space-y-3.5">
      <PanelHint title="Point at a ticket">
        Its 5 nearest approved partners light up on the map with dashed links and are listed here. Click a pin to keep it
        and zoom to fit.
      </PanelHint>
      <div>
        <h4 className="mb-1.5 text-[12.5px] font-bold text-ink-950">Open tickets on this map</h4>
        <div className="grid grid-cols-2 gap-2">
          {PRIORITY_LEGEND.map((p) => (
            <StatTile key={p.key} label={p.label} value={stats.by[p.key] ?? 0} dot={p.color} />
          ))}
          <StatTile label="Target missed" value={stats.breached} tone="red" />
          <StatTile label="Not assigned" value={stats.unassigned} tone="orange" />
        </div>
      </div>
      <p className="text-[11px] text-ink-400">
        {tickets?.length ?? 0} of {totalOpen} open tickets plotted, newest first.
      </p>
    </div>
  );
}

function PartnersOverview({
  pins,
  counts,
  unmapped,
}: {
  pins: AdminMapPartnerPin[];
  counts: { all: number; approved: number; pending: number };
  unmapped: number;
}) {
  const tiers = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of pins) m.set(p.tier, (m.get(p.tier) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [pins]);
  const max = Math.max(1, ...tiers.map(([, n]) => n));
  return (
    <div className="space-y-3.5">
      <PanelHint title="Link a ticket">
        Click a ticket on the Open tickets map: its 5 nearest partners blink here with their distance.
      </PanelHint>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Approved" value={counts.approved} dotClass="bg-royal-700" />
        <StatTile label="Pending KYB" value={counts.pending} dotClass="bg-brandRed" />
      </div>
      {tiers.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-[12.5px] font-bold text-ink-950">Pins by tier (current filter)</h4>
          <ul className="space-y-1.5">
            {tiers.map(([tier, n]) => (
              <li key={tier} className="flex items-center gap-2 text-[12px]">
                <span className="w-14 shrink-0 font-semibold text-ink-700">Tier {tier}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-canvas-card">
                  <span className="block h-full rounded-full bg-royal-700" style={{ width: `${(n / max) * 100}%` }} />
                </span>
                <span className="w-8 shrink-0 text-right font-bold tabular-nums text-ink-950">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {unmapped > 0 && (
        <Link href="/partners" className="chip-red inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold">
          +{unmapped} partners without a PIN →
        </Link>
      )}
    </div>
  );
}

function CustomersOverview({ geo, pincodesCached }: { geo: AdminGeoOverviewData | undefined; pincodesCached: number }) {
  return (
    <div className="space-y-3.5">
      <PanelHint title="Customer clusters">
        Customers are grouped by PIN code (privacy-safe). Hover a cluster for its city and the business / individual split.
      </PanelHint>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Customers" value={geo?.stats.totalCustomers ?? 0} dot="var(--teal)" />
        <StatTile label="Mapped" value={geo?.stats.mappedCustomerCount ?? 0} />
        <StatTile label="Business" value={geo?.stats.customerTypeBreakdown.business ?? 0} dot="var(--navy-m)" />
        <StatTile label="Individual" value={geo?.stats.customerTypeBreakdown.individual ?? 0} dot="var(--teal)" />
      </div>
      <p className="text-[11px] text-ink-400">
        {geo?.stats.customerPincodes ?? 0} PIN codes · {pincodesCached} cached
      </p>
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
  const [modalFit, setModalFit] = useState(0);
  const clearTimer = useRef<number | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const fullscreenRef = useRef<Fullscreen>(null);
  fullscreenRef.current = fullscreen;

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
  const partnerNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of allPins) m.set(p.partnerId, p.legalName);
    return m;
  }, [allPins]);

  // Drop a pinned ticket that is no longer open after a refetch
  useEffect(() => {
    if (pinned && tickets && !tickets.some((t) => t.id === pinned.id)) setPinned(null);
  }, [tickets, pinned]);

  useEffect(() => () => {
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
  }, []);

  const closeModal = () => {
    setFullscreen(null);
    // Full view keeps the last preview; do not carry it back to the dashboard
    setHovered(null);
  };

  // Modal: Esc closes, page behind does not scroll, focus lands on Close
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(null);
        setHovered(null);
      }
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
    // Full view keeps the last ticket pointed at, so the pointer can travel to the side panel.
    // Dashboard: short grace period so moving between nearby pins does not flicker the partner map.
    else if (!fullscreenRef.current) clearTimer.current = window.setTimeout(() => setHovered(null), 250);
  };
  const onTicketSelect = (t: TicketMapPin) => {
    if (fullscreenRef.current) {
      setPinned(t);
      setHovered(null);
      setModalFit((n) => n + 1);
      return;
    }
    setPinned((cur) => (cur?.id === t.id ? null : t));
  };
  const clearActive = () => {
    if (clearTimer.current) window.clearTimeout(clearTimer.current);
    setHovered(null);
    setPinned(null);
  };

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
  const changeRightView = (v: RightView) => {
    setRightView(v);
    setHovered(null);
    setPinned(null);
  };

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
      <span className="text-ink-400">· pulsing = target missed</span>
    </div>
  );
  const customerLegend = (
    <div className="flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-1.5">
        <i className="inline-block h-2.5 w-2.5 rounded-full bg-tealBrand" />
        Customer cluster (number = customers at that PIN)
      </span>
    </div>
  );

  const modalTitle =
    fullscreen === 'partner' ? 'Partner network map' : rightView === 'TICKETS' ? 'Open tickets map' : 'Customer presence map';
  const modalSubtitle =
    fullscreen === 'partner'
      ? active
        ? `${active.ticketNo}: its 5 nearest partners are blinking`
        : 'Partner HQs and coverage zones · scroll to zoom · Esc to close'
      : rightView === 'TICKETS'
        ? 'Point at a ticket to see its 5 nearest partners · click to keep it · Esc to close'
        : 'Customers clustered by PIN code · scroll to zoom · Esc to close';

  const modalPanel = active ? (
    <TicketInsight
      ticket={active}
      pinned={Boolean(pinned && !hovered)}
      assignedName={active.partnerId ? (partnerNameById.get(active.partnerId) ?? null) : null}
      onClear={clearActive}
      onFit={() => setModalFit((n) => n + 1)}
    />
  ) : fullscreen === 'partner' ? (
    <PartnersOverview pins={partnerPins} counts={counts} unmapped={geo?.stats.unmappedPartners ?? 0} />
  ) : rightView === 'TICKETS' ? (
    <TicketsOverview tickets={tickets} totalOpen={ticketsQuery.data?.totalOpen ?? 0} />
  ) : (
    <CustomersOverview geo={geo} pincodesCached={pincodesCached} />
  );

  return (
    <>
      <section id="maps" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: partner network */}
        <div className="at-card bento-enter stagger-3 flex flex-col p-5">
          <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
            <div className="flex min-w-[200px] flex-1 items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
                <Building2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">Partner network map</h3>
                <p className="truncate text-[13px] text-ink-500">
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
            {geoLoading ? (
              <Skeleton className="h-[340px] w-full rounded-[14px] sm:h-[380px]" />
            ) : (
              <IndiaGeoMap variant="partner" partnerPins={partnerPins} highlight={highlight} resetSignal={partnerReset} />
            )}
            {active && (
              <div className="pointer-events-auto absolute right-3 top-3 z-[1001] hidden w-[250px] sm:block">
                <NearestList ticket={active} pinned={Boolean(pinned && !hovered)} onClear={clearActive} />
              </div>
            )}
          </div>

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-xs font-semibold text-ink-500">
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
            <div className="flex min-w-[200px] flex-1 items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tealBrand-50 text-tealBrand-700">
                {rightView === 'TICKETS' ? <Ticket className="h-4 w-4" /> : <Users className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold tracking-[-0.01em] text-ink-950">
                  {rightView === 'TICKETS' ? 'Open tickets map' : 'Customer presence map'}
                </h3>
                <p
                  className="truncate text-[13px] text-ink-500"
                  title={
                    rightView === 'TICKETS'
                      ? 'Hover a ticket to see its 5 nearest partners · click to pin'
                      : 'Customers clustered by PIN code (privacy-safe)'
                  }
                >
                  {rightView === 'TICKETS'
                    ? 'Hover a ticket to see its 5 nearest partners · click to pin'
                    : 'Customers clustered by PIN code (privacy-safe)'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <MapSelect label="Choose map layer" value={rightView} onChange={changeRightView} options={rightOptions} />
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
            ) : rightView === 'TICKETS' ? (
              <IndiaGeoMap
                variant="ticket"
                ticketPins={tickets}
                activeTicketId={active?.id ?? null}
                onTicketHover={onTicketHover}
                onTicketSelect={onTicketSelect}
                onBackgroundClick={clearActive}
                resetSignal={rightReset}
              />
            ) : (
              <IndiaGeoMap variant="customer" customerClusters={geo?.customers} resetSignal={rightReset} />
            )}
          </div>

          {/* Phones have no hover: the pinned ticket's list shows under the map */}
          {active && (
            <div className="mt-3 sm:hidden">
              <NearestList ticket={active} pinned={Boolean(pinned && !hovered)} onClear={clearActive} />
            </div>
          )}

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-xs font-semibold text-ink-500">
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

      {/* Full view: portalled to <body>, centred on the whole screen at 80% (95% on phones).
          Map on the left, details panel on the right (below the map on phones). */}
      {fullscreen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-scrim/55 p-2 backdrop-blur-sm sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="map-modal-title"
              className="flex h-[95vh] w-[95vw] flex-col overflow-hidden rounded-2xl border border-line bg-canvas-card shadow-panel sm:h-[80vh] sm:w-[80vw]"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-3 py-2.5 sm:px-5 sm:py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:flex ${
                      fullscreen === 'partner' ? 'bg-navy-50 text-navy-900' : 'bg-tealBrand-50 text-tealBrand-700'
                    }`}
                  >
                    {fullscreen === 'partner' ? (
                      <Building2 className="h-4 w-4" />
                    ) : rightView === 'TICKETS' ? (
                      <Ticket className="h-4 w-4" />
                    ) : (
                      <Users className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h2 id="map-modal-title" className="truncate text-sm font-bold text-ink-950 sm:text-base">
                      {modalTitle}
                    </h2>
                    <p className="truncate text-[11.5px] text-ink-500">{modalSubtitle}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {fullscreen === 'partner' ? (
                    <MapSelect label="Filter partners" value={partnerFilter} onChange={setPartnerFilter} options={partnerOptions} />
                  ) : (
                    <MapSelect label="Choose map layer" value={rightView} onChange={changeRightView} options={rightOptions} />
                  )}
                  <IconBtn
                    onClick={() => (fullscreen === 'partner' ? setPartnerReset((n) => n + 1) : setRightReset((n) => n + 1))}
                    label="Reset India view"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </IconBtn>
                  <button ref={closeBtnRef} type="button" onClick={closeModal} className="btn-red h-9 px-3 text-xs font-bold">
                    <X className="h-3.5 w-3.5" /> Close
                  </button>
                </div>
              </header>

              <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 sm:p-4 lg:flex-row">
                <div className="relative isolate min-h-[240px] flex-1 lg:min-h-0">
                  {fullscreen === 'partner' ? (
                    <IndiaGeoMap
                      variant="partner"
                      partnerPins={partnerPins}
                      highlight={highlight}
                      fitSignal={modalFit}
                      onBackgroundClick={clearActive}
                      resetSignal={partnerReset}
                      heightClass="h-full"
                      frameClassName="h-full"
                    />
                  ) : rightView === 'TICKETS' ? (
                    // The ticket map draws the rings itself here. It never moves on hover and its rings
                    // ignore the pointer, so the hovered pin stays under the cursor and the panel stays filled.
                    <IndiaGeoMap
                      variant="ticket"
                      ticketPins={tickets}
                      activeTicketId={active?.id ?? null}
                      highlight={highlight}
                      autoFit={false}
                      fitSignal={modalFit}
                      highlightInteractive={false}
                      compact
                      onTicketHover={onTicketHover}
                      onTicketSelect={onTicketSelect}
                      onBackgroundClick={clearActive}
                      resetSignal={rightReset}
                      heightClass="h-full"
                      frameClassName="h-full"
                    />
                  ) : (
                    <IndiaGeoMap
                      variant="customer"
                      customerClusters={geo?.customers}
                      resetSignal={rightReset}
                      heightClass="h-full"
                      frameClassName="h-full"
                    />
                  )}
                </div>
                <aside
                  aria-label="Map details"
                  className="flex max-h-[45%] min-h-0 shrink-0 flex-col overflow-hidden rounded-[14px] border border-line bg-canvas-well/60 lg:max-h-none lg:w-[320px] xl:w-[340px]"
                >
                  <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3.5">{modalPanel}</div>
                </aside>
              </div>

              <footer className="border-t border-line-soft px-3 py-2 text-xs font-semibold text-ink-500 sm:px-5">
                {fullscreen === 'partner' ? partnerLegend : rightView === 'TICKETS' ? ticketLegend : customerLegend}
              </footer>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
