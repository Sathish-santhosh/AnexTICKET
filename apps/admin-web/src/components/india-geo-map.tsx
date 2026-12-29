'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {
  AdminMapCustomerCluster,
  AdminMapPartnerPin,
  TicketMapNearbyPartner,
  TicketMapPin,
} from '@anexticket/shared';

const INDIA_CENTER: L.LatLngExpression = [22.3511, 79.0882];
const INDIA_BOUNDS = L.latLngBounds([5.5, 65.5], [37.5, 98.5]);
const INDIA_FIT = L.latLngBounds([7.5, 68.0], [34.5, 97.0]);
const CUSTOM_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const PRIORITY_COLOR: Record<string, string> = {
  CRITICAL: 'var(--red)',
  HIGH: 'var(--orange)',
  NORMAL: 'var(--navy-m)',
  LOW: 'var(--teal)',
};

function escapeHtml(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const humanize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Ticket hover / popup body, shared by the tooltip and the click popup. */
export function ticketCardHtml(t: TicketMapPin, withLink: boolean): string {
  const color = PRIORITY_COLOR[t.priority] ?? 'var(--navy-m)';
  const partners = t.nearbyPartners.length
    ? t.nearbyPartners
        .map(
          (p, i) => `
          <li style="display:flex;align-items:center;gap:6px;padding:3px 0;">
            <span style="flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:999px;background:var(--red);color:#fff;font-size:9px;font-weight:800;">${i + 1}</span>
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;color:var(--ink);">${escapeHtml(p.name)}</span>
            <span style="flex:none;font-variant-numeric:tabular-nums;color:var(--mute);">${escapeHtml(p.distanceKm)} km</span>
            ${p.withinRadius ? '<span style="flex:none;background:var(--teal-50);color:var(--teal-ink);padding:1px 5px;border-radius:999px;font-size:9px;font-weight:800;">IN RANGE</span>' : ''}
          </li>`,
        )
        .join('')
    : '<li style="color:var(--mute);padding:3px 0;">No approved partner on the map yet</li>';
  return `
    <div style="min-width:230px;max-width:270px;font-size:11px;line-height:1.4;color:var(--ink);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <strong style="font-family:var(--font-mono),monospace;font-size:12px;">${escapeHtml(t.ticketNo)}</strong>
        <span style="background:${color};color:#fff;padding:1px 7px;border-radius:999px;font-size:9px;font-weight:800;">${escapeHtml(t.priority)}</span>
      </div>
      <div style="margin-top:2px;color:var(--mute);">${escapeHtml(t.categoryName)} · ${escapeHtml(t.issueName)}</div>
      <div style="margin-top:2px;color:var(--mute);">${escapeHtml(t.city)}, ${escapeHtml(t.state)} · ${escapeHtml(t.pincode)}</div>
      <div style="margin-top:4px;display:flex;gap:6px;align-items:center;">
        <span style="font-weight:700;">${escapeHtml(humanize(t.status))}</span>
        ${t.slaBreached ? '<span style="background:var(--red-50);color:var(--red-ink);padding:1px 6px;border-radius:999px;font-size:9px;font-weight:800;">TARGET MISSED</span>' : ''}
      </div>
      <div style="margin-top:7px;padding-top:6px;border-top:1px solid var(--line);">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--mute);margin-bottom:2px;">Nearest ${t.nearbyPartners.length || ''} partners</div>
        <ol style="margin:0;padding:0;list-style:none;">${partners}</ol>
      </div>
      ${
        withLink
          ? `<a href="/requests/${encodeURIComponent(t.id)}" style="display:inline-block;margin-top:7px;background:var(--navy);color:#fff;padding:4px 10px;border-radius:999px;text-decoration:none;font-size:10px;font-weight:700;">Open ticket →</a>`
          : '<div style="margin-top:6px;color:var(--mute);font-size:10px;">Blinking on the partner map · click to pin</div>'
      }
    </div>`;
}

export interface MapHighlight {
  ticket: { id: string; ticketNo: string; latitude: number; longitude: number };
  partners: TicketMapNearbyPartner[];
}

export interface IndiaGeoMapProps {
  variant: 'partner' | 'customer' | 'ticket';
  partnerPins?: AdminMapPartnerPin[];
  customerClusters?: AdminMapCustomerCluster[];
  ticketPins?: TicketMapPin[];
  /** Nearest-partner overlay: blinking numbered rings + dashed lines from the ticket. */
  highlight?: MapHighlight | null;
  activeTicketId?: string | null;
  onTicketHover?: (t: TicketMapPin | null) => void;
  onTicketSelect?: (t: TicketMapPin) => void;
  heightClass?: string;
  /** Extra classes on the outer frame (e.g. h-full inside a flex modal). */
  frameClassName?: string;
  resetSignal?: number;
  /** Fly to the highlight on its own when part of it is off-screen (default true). Turn off on the
   *  map the pointer is hovering: moving the map would slide the pin away from the cursor. */
  autoFit?: boolean;
  /** Bump to fly to the current highlight (ticket + its nearest partners). */
  fitSignal?: number;
  /** Rings take the mouse and show tooltips (default true). Turn off where rings sit over ticket pins. */
  highlightInteractive?: boolean;
  /** Short ticket tooltips and no click popup: the full-view side panel shows the details instead. */
  compact?: boolean;
  /** A click on empty map (not on a pin). */
  onBackgroundClick?: () => void;
}

/** Compact ticket tooltip for the full view (details live in the side panel). */
function ticketTooltipCompactHtml(t: TicketMapPin): string {
  const color = PRIORITY_COLOR[t.priority] ?? 'var(--navy-m)';
  return `
    <div style="font-size:11px;line-height:1.35;color:var(--ink);max-width:220px;">
      <div style="display:flex;align-items:center;gap:6px;">
        <strong style="font-family:var(--font-mono),monospace;font-size:12px;">${escapeHtml(t.ticketNo)}</strong>
        <span style="background:${color};color:#fff;padding:1px 6px;border-radius:999px;font-size:9px;font-weight:800;">${escapeHtml(t.priority)}</span>
        ${t.slaBreached ? '<span style="background:var(--red-50);color:var(--red-ink);padding:1px 5px;border-radius:999px;font-size:9px;font-weight:800;">LATE</span>' : ''}
      </div>
      <div style="margin-top:2px;color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(t.issueName)} · ${escapeHtml(t.city)}</div>
    </div>`;
}

function highlightBounds(h: MapHighlight): L.LatLngBounds {
  return L.latLngBounds([
    L.latLng(h.ticket.latitude, h.ticket.longitude),
    ...h.partners.map((p) => L.latLng(p.latitude, p.longitude)),
  ]);
}

// Stable defaults so parent re-renders (chart hover etc.) do not rebuild every marker.
const EMPTY_PINS: AdminMapPartnerPin[] = [];
const EMPTY_CLUSTERS: AdminMapCustomerCluster[] = [];
const EMPTY_TICKETS: TicketMapPin[] = [];

export default function IndiaGeoMap({
  variant,
  partnerPins = EMPTY_PINS,
  customerClusters = EMPTY_CLUSTERS,
  ticketPins = EMPTY_TICKETS,
  highlight = null,
  activeTicketId = null,
  onTicketHover,
  onTicketSelect,
  heightClass = 'h-[340px] sm:h-[380px]',
  frameClassName = '',
  resetSignal = 0,
  autoFit = true,
  fitSignal = 0,
  highlightInteractive = true,
  compact = false,
  onBackgroundClick,
}: IndiaGeoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const highlightRef = useRef<L.LayerGroup | null>(null);
  const ticketMarkers = useRef(new Map<string, L.Marker>());
  // Latest callbacks / highlight without rebuilding markers when the parent re-renders
  const hoverRef = useRef(onTicketHover);
  const selectRef = useRef(onTicketSelect);
  const bgClickRef = useRef(onBackgroundClick);
  const latestHighlight = useRef(highlight);
  hoverRef.current = onTicketHover;
  selectRef.current = onTicketSelect;
  bgClickRef.current = onBackgroundClick;
  latestHighlight.current = highlight;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t1 = window.setTimeout(() => map.invalidateSize({ animate: false }), 60);
    const t2 = window.setTimeout(() => map.invalidateSize({ animate: false }), 220);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [heightClass]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: INDIA_CENTER,
      zoom: 4.5,
      minZoom: 4,
      maxZoom: 18,
      zoomSnap: 0.5,
      zoomDelta: 0.5,
      maxBounds: INDIA_BOUNDS,
      maxBoundsViscosity: 0.75,
      scrollWheelZoom: false,
      touchZoom: true,
      doubleClickZoom: true,
      zoomControl: true,
    });

    L.tileLayer(CUSTOM_TILE_URL || OSM_TILE_URL, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    map.fitBounds(INDIA_FIT, { padding: [8, 8] });

    // Handle BOTH mouse-wheel zoom and trackpad pinch (ctrlKey=true) strictly
    // inside the map so the browser page itself never zooms or scrolls away.
    let lastWheelZoomAt = 0;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const now = performance.now();
      if (!e.ctrlKey && now - lastWheelZoomAt < 80) return;
      lastWheelZoomAt = now;
      if (Math.abs(e.deltaY) < 1) return;

      const containerPoint = map.mouseEventToContainerPoint(e);
      const targetLatLng = map.containerPointToLatLng(containerPoint);
      const step = e.ctrlKey ? 0.45 : 0.5;
      const delta = e.deltaY < 0 ? step : -step;
      const nextZoom = Math.min(18, Math.max(4, map.getZoom() + delta));
      map.setZoomAround(targetLatLng, nextZoom, { animate: !e.ctrlKey });
    };
    el.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    const layerGroup = L.layerGroup().addTo(map);
    const highlightGroup = L.layerGroup().addTo(map);
    // Marker clicks do not bubble to the map, so this fires only for empty map
    map.on('click', () => bgClickRef.current?.());
    mapRef.current = map;
    layerRef.current = layerGroup;
    highlightRef.current = highlightGroup;

    // Keep tiles perfectly sized when sidebar collapses/expands or dock toggles
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(el);

    return () => {
      el.removeEventListener('wheel', handleWheel, true);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      highlightRef.current = null;
    };
  }, []);

  // Reset zoom to full India when parent bumps resetSignal
  useEffect(() => {
    if (resetSignal > 0 && mapRef.current) {
      mapRef.current.fitBounds(INDIA_FIT, { padding: [8, 8], animate: true });
    }
  }, [resetSignal]);

  // Base markers: partners (blue / red), customer clusters (green) or tickets (priority colour)
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    ticketMarkers.current.clear();

    if (variant === 'partner') {
      // Group overlapping pins slightly by coordinate so multiple partners in 560001 stay clickable
      const coordBuckets = new Map<string, number>();
      for (const pin of partnerPins) {
        const key = `${pin.latitude.toFixed(3)},${pin.longitude.toFixed(3)}`;
        const countSeen = coordBuckets.get(key) ?? 0;
        coordBuckets.set(key, countSeen + 1);

        const angle = (countSeen * 65 * Math.PI) / 180;
        const offset = countSeen === 0 ? 0 : 0.045 * Math.ceil(countSeen / 6);
        const lat = pin.latitude + Math.sin(angle) * offset;
        const lng = pin.longitude + Math.cos(angle) * offset;

        const size = pin.tier === 'A' ? 18 : pin.tier === 'B' ? 15 : 13;
        const isPending = pin.approvalStatus !== 'APPROVED';
        const dotClass = isPending ? 'map-dot map-dot-partner-pending' : 'map-dot map-dot-partner';
        const icon = L.divIcon({
          className: 'map-dot-wrapper',
          html: `<div class="${dotClass}" data-partner-id="${escapeHtml(pin.partnerId)}" style="width:${size}px;height:${size}px;">${escapeHtml(
            pin.tier,
          )}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });

        const categories =
          pin.serviceCategories.length > 0
            ? pin.serviceCategories.map((c) => escapeHtml(c.replace(/_/g, ' '))).join(' · ')
            : 'Multi-Product';

        const statusText = escapeHtml(pin.approvalStatus.replace(/_/g, ' '));
        const statusBadge =
          pin.approvalStatus === 'APPROVED'
            ? '<span style="background:var(--teal-50);color:var(--teal-ink);padding:2px 7px;border-radius:999px;font-weight:700;font-size:9px;">APPROVED</span>'
            : `<span style="background:var(--red-50);color:var(--red-ink);padding:2px 7px;border-radius:999px;font-weight:700;font-size:9px;">${statusText}</span>`;
        const place = escapeHtml([pin.city, pin.state].filter(Boolean).join(', ') || 'India');
        const radiusKm = Number(pin.radiusKm) || 0;
        const teamSize = Number(pin.teamSize) || 0;

        const popupHtml = `
          <div style="min-width:200px;padding:6px 4px;font-size:11px;line-height:1.45;color:var(--ink);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <strong style="color:var(--ink);font-size:12px;">${escapeHtml(pin.legalName)}</strong>
              ${statusBadge}
            </div>
            <div style="color:var(--mute);font-size:10px;margin-bottom:5px;">
              ${place} · <span style="font-family:monospace;">${escapeHtml(pin.pincode)}</span>
            </div>
            <div style="font-size:10px;margin-bottom:4px;color:var(--ink);">
              <strong>Tier ${escapeHtml(pin.tier)}</strong> · Radius ${radiusKm} km · Team ${teamSize}
            </div>
            <div style="font-size:10px;color:var(--navy-m);font-weight:600;margin-bottom:7px;">${categories}</div>
            <a href="/partners/${encodeURIComponent(pin.partnerId)}" style="display:inline-block;background:var(--navy);color:#fff;padding:4px 10px;border-radius:999px;text-decoration:none;font-size:10px;font-weight:700;">View Partner →</a>
          </div>
        `;

        // Hover preview (click still opens the full popup)
        const tooltipHtml = `
          <div style="font-weight:800;font-size:12px;color:var(--ink);">${escapeHtml(pin.legalName)}</div>
          <div style="color:var(--mute);margin-top:1px;">${place} · ${escapeHtml(pin.pincode)}</div>
          <div style="margin-top:5px;display:flex;gap:10px;align-items:center;">
            <span>Tier <b>${escapeHtml(pin.tier)}</b></span>
            <span>Radius <b>${radiusKm} km</b></span>
            <span style="font-weight:800;color:${isPending ? 'var(--red-ink)' : 'var(--teal-ink)'};">${statusText}</span>
          </div>
          <div style="margin-top:5px;padding-top:5px;border-top:1px solid var(--line);color:var(--mute);font-size:10px;">Click for full details</div>
        `;

        L.marker([lat, lng], { icon })
          .bindPopup(popupHtml)
          .bindTooltip(tooltipHtml, {
            direction: 'top',
            offset: [0, -(size / 2) - 2],
            className: 'anex-map-tooltip',
            opacity: 1,
          })
          .addTo(layer);
      }
    } else if (variant === 'ticket') {
      for (const t of ticketPins) {
        const size = t.priority === 'CRITICAL' ? 18 : t.priority === 'HIGH' ? 16 : 14;
        const cls = `map-dot map-dot-ticket map-dot-ticket-${t.priority.toLowerCase()}${t.slaBreached ? ' is-breached' : ''}`;
        const icon = L.divIcon({
          className: 'map-dot-wrapper',
          html: `<div class="${cls}" style="width:${size}px;height:${size}px;"></div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        const marker = L.marker([t.latitude, t.longitude], { icon, riseOnHover: true })
          .bindTooltip(compact ? ticketTooltipCompactHtml(t) : ticketCardHtml(t, false), {
            direction: 'top',
            offset: [0, -(size / 2) - 2],
            className: 'anex-map-tooltip',
            opacity: 1,
          })
          .on('mouseover', () => hoverRef.current?.(t))
          .on('mouseout', () => hoverRef.current?.(null))
          .on('click', () => selectRef.current?.(t))
          .addTo(layer);
        if (!compact) marker.bindPopup(ticketCardHtml(t, true), { maxWidth: 300 });
        ticketMarkers.current.set(t.id, marker);
      }
    } else {
      for (const cluster of customerClusters) {
        const total = Number(cluster.count) || 0;
        const business = Number(cluster.businessCount) || 0;
        const individual = Number(cluster.individualCount) || 0;
        const size = Math.min(28, 15 + total * 2);
        const icon = L.divIcon({
          className: 'map-dot-wrapper',
          html: `<div class="map-dot map-dot-customer" style="width:${size}px;height:${size}px;">${
            total > 1 ? total : ''
          }</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        const place = `${escapeHtml(cluster.city)}, ${escapeHtml(cluster.state)}`;

        const popupHtml = `
          <div style="min-width:175px;padding:6px 4px;font-size:11px;line-height:1.45;color:var(--ink);">
            <div style="font-weight:800;color:var(--teal-ink);font-size:12px;margin-bottom:2px;">
              ${total} Customer${total === 1 ? '' : 's'}
            </div>
            <div style="color:var(--mute);font-size:10px;margin-bottom:6px;">
              ${place} · <span style="font-family:monospace;">${escapeHtml(cluster.pincode)}</span>
            </div>
            <div style="display:flex;gap:6px;font-size:10px;">
              <span style="background:var(--navy-50);color:var(--navy-m);padding:2px 7px;border-radius:999px;font-weight:700;">${business} Business</span>
              <span style="background:var(--teal-50);color:var(--teal-ink);padding:2px 7px;border-radius:999px;font-weight:700;">${individual} Individual</span>
            </div>
          </div>
        `;

        const tooltipHtml = `
          <div style="font-weight:800;font-size:12px;color:var(--ink);">${total} customer${total === 1 ? '' : 's'}</div>
          <div style="color:var(--mute);margin-top:1px;">${place} · ${escapeHtml(cluster.pincode)}</div>
          <div style="margin-top:5px;display:flex;gap:10px;">
            <span>Business <b>${business}</b></span>
            <span>Individual <b>${individual}</b></span>
          </div>
        `;

        L.marker([cluster.latitude, cluster.longitude], { icon })
          .bindPopup(popupHtml)
          .bindTooltip(tooltipHtml, {
            direction: 'top',
            offset: [0, -(size / 2) - 2],
            className: 'anex-map-tooltip',
            opacity: 1,
          })
          .addTo(layer);
      }
    }
  }, [variant, partnerPins, customerClusters, ticketPins, compact]);

  // Mark the hovered / pinned ticket on the ticket map
  useEffect(() => {
    for (const [id, marker] of ticketMarkers.current) {
      const el = marker.getElement()?.querySelector('.map-dot');
      el?.classList.toggle('is-active', id === activeTicketId);
      if (id === activeTicketId) marker.setZIndexOffset(1000);
      else marker.setZIndexOffset(0);
    }
  }, [activeTicketId, ticketPins]);

  // Nearest-partner overlay: blinking numbered rings, dashed links and a gentle pan into view
  useEffect(() => {
    const map = mapRef.current;
    const group = highlightRef.current;
    const el = containerRef.current;
    if (!map || !group || !el) return;
    group.clearLayers();
    el.classList.toggle('has-highlight', Boolean(highlight));
    if (!highlight) return;

    const origin = L.latLng(highlight.ticket.latitude, highlight.ticket.longitude);
    const points: L.LatLng[] = [origin];
    highlight.partners.forEach((p, i) => {
      const at = L.latLng(p.latitude, p.longitude);
      points.push(at);
      L.polyline([origin, at], { className: 'map-hl-line', weight: 2, dashArray: '5 6', interactive: false }).addTo(group);
      // Non-interactive rings let the pointer pass through to ticket pins underneath
      // (a ring sitting on the hovered pin would otherwise end the hover and wipe the panel).
      const ring = L.marker(at, {
        icon: L.divIcon({
          className: 'map-dot-wrapper',
          html: `<div class="map-hl${p.withinRadius ? ' is-in-range' : ''}"><span>${i + 1}</span></div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        zIndexOffset: 2000 - i,
        keyboard: false,
        interactive: highlightInteractive,
      });
      if (highlightInteractive) {
        const contact = [
          p.phone ? `☎ ${escapeHtml(p.phone)}` : '',
          p.email ? `✉ ${escapeHtml(p.email)}` : '',
          p.openJobs !== undefined ? `${escapeHtml(p.openJobs)} open job${p.openJobs === 1 ? '' : 's'} now` : '',
        ].filter(Boolean);
        ring.bindTooltip(
          `<b>${i + 1}. ${escapeHtml(p.name)}</b><br/><span style="color:var(--mute)">Tier ${escapeHtml(p.tier)} · ${escapeHtml(p.distanceKm)} km from ${escapeHtml(highlight.ticket.ticketNo)}</span>` +
            (contact.length ? `<br/><span style="font-weight:700">${contact.join('<br/>')}</span><br/><span style="color:var(--mute);font-size:10px">Click for call / email</span>` : ''),
          { direction: 'top', offset: [0, -14], className: 'anex-map-tooltip', opacity: 1 },
        );
        // Click keeps a card open with real links (tooltips cannot be clicked)
        const tel = p.phone ? p.phone.replace(/[^\d+]/g, '') : '';
        const btn = 'display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:8px;font-weight:800;font-size:11px;text-decoration:none;';
        ring.bindPopup(
          `<div style="min-width:190px;font-size:12px;line-height:1.45">
            <div style="font-weight:800;color:var(--ink)">${i + 1}. ${escapeHtml(p.name)}</div>
            <div style="color:var(--mute);font-size:11px">Tier ${escapeHtml(p.tier)} · ${escapeHtml(p.distanceKm)} km${p.city ? ` · ${escapeHtml(p.city)}` : ''}${p.withinRadius ? ' · in range' : ''}</div>
            ${p.phone ? `<div style="margin-top:6px">☎ <a href="tel:${escapeHtml(tel)}" style="font-weight:700;color:var(--ink)">${escapeHtml(p.phone)}</a></div>` : ''}
            ${p.email ? `<div>✉ <a href="mailto:${escapeHtml(p.email)}" style="font-weight:600;color:var(--ink)">${escapeHtml(p.email)}</a></div>` : ''}
            <div style="margin-top:8px;display:flex;gap:6px">
              ${p.phone ? `<a href="tel:${escapeHtml(tel)}" style="${btn}background:var(--navy-m);color:#fff">Call</a>` : ''}
              ${p.email ? `<a href="mailto:${escapeHtml(p.email)}" style="${btn}border:1px solid var(--line);color:var(--ink)">Email</a>` : ''}
              <a href="/partners/${escapeHtml(p.partnerId)}" style="${btn}border:1px solid var(--line);color:var(--ink)">Profile</a>
            </div>
          </div>`,
          { maxWidth: 280, className: 'anex-map-popup' },
        );
      }
      ring.addTo(group);
    });
    L.marker(origin, {
      icon: L.divIcon({
        className: 'map-dot-wrapper',
        html: '<div class="map-hl-ticket"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      }),
      interactive: false,
      zIndexOffset: 2500,
    }).addTo(group);

    // Only move the map when part of the group is off-screen (avoids jitter while scanning pins)
    if (!autoFit) return;
    const view = map.getBounds();
    if (!points.every((pt) => view.contains(pt))) {
      map.flyToBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 9, duration: 0.6 });
    }
  }, [highlight, autoFit, highlightInteractive]);

  // Parent asks to frame the current ticket + its nearest partners (click / "Zoom to fit")
  useEffect(() => {
    const map = mapRef.current;
    const h = latestHighlight.current;
    if (!fitSignal || !map || !h) return;
    map.flyToBounds(highlightBounds(h), { padding: [48, 48], maxZoom: 10, duration: 0.6 });
  }, [fitSignal]);

  const label =
    variant === 'partner'
      ? 'Interactive India map showing partner locations'
      : variant === 'ticket'
        ? 'Interactive India map showing open tickets coloured by priority'
        : 'Interactive India map showing customer locations';

  return (
    <div data-lenis-prevent className={`relative isolate touch-none overflow-hidden rounded-[14px] border border-line ${frameClassName}`}>
      <div ref={containerRef} className={`anex-leaflet-map w-full ${heightClass}`} aria-label={label} />
    </div>
  );
}
