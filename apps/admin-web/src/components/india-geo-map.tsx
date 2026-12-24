'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AdminMapCustomerCluster, AdminMapPartnerPin } from '@anexticket/shared';

const INDIA_CENTER: L.LatLngExpression = [22.3511, 79.0882];
const INDIA_BOUNDS = L.latLngBounds([5.5, 65.5], [37.5, 98.5]);
const CUSTOM_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface IndiaGeoMapProps {
  variant: 'partner' | 'customer';
  partnerPins?: AdminMapPartnerPin[];
  customerClusters?: AdminMapCustomerCluster[];
  heightClass?: string;
  resetSignal?: number;
}

// Stable defaults so parent re-renders (chart hover etc.) do not rebuild every marker.
const EMPTY_PINS: AdminMapPartnerPin[] = [];
const EMPTY_CLUSTERS: AdminMapCustomerCluster[] = [];

export default function IndiaGeoMap({
  variant,
  partnerPins = EMPTY_PINS,
  customerClusters = EMPTY_CLUSTERS,
  heightClass = 'h-[340px] sm:h-[380px]',
  resetSignal = 0,
}: IndiaGeoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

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

    map.fitBounds(L.latLngBounds([7.5, 68.0], [34.5, 97.0]), { padding: [8, 8] });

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
    mapRef.current = map;
    layerRef.current = layerGroup;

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
    };
  }, []);

  // Reset zoom to full India when parent bumps resetSignal
  useEffect(() => {
    if (resetSignal > 0 && mapRef.current) {
      mapRef.current.fitBounds(L.latLngBounds([7.5, 68.0], [34.5, 97.0]), {
        padding: [8, 8],
        animate: true,
      });
    }
  }, [resetSignal]);

  // Render pulsing blue (partners) or green (customers) dots
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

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
          html: `<div class="${dotClass}" style="width:${size}px;height:${size}px;">${escapeHtml(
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
  }, [variant, partnerPins, customerClusters]);

  return (
    <div
      data-lenis-prevent
      className="relative touch-none overflow-hidden rounded-[14px] border border-line"
    >
      <div
        ref={containerRef}
        className={`anex-leaflet-map w-full ${heightClass}`}
        aria-label={
          variant === 'partner'
            ? 'Interactive India map showing partner locations with blue dots'
            : 'Interactive India map showing customer locations with green dots'
        }
      />
    </div>
  );
}
