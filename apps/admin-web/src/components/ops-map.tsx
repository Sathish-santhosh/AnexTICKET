'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CoverageGapDto, OpsMapDto } from '@anexticket/shared';

const CUSTOM_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const INDIA_BOUNDS = L.latLngBounds([5.5, 65.5], [37.5, 98.5]);

function esc(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** SVG attributes cannot read CSS variables, so theme colours are resolved once. */
function themeColour(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export interface OpsMapProps {
  data?: OpsMapDto;
  gaps?: CoverageGapDto[];
  showCoverage?: boolean;
  heightClass?: string;
}

/**
 * Phase 5 India map: open requests by pincode (red where an SLA is running late),
 * partner coverage rings, and coverage-gap pins.
 */
// Stable default: a fresh [] each render would re-run the layer effect and rebuild every marker.
const EMPTY_GAPS: CoverageGapDto[] = [];

export default function OpsMap({ data, gaps = EMPTY_GAPS, showCoverage = true, heightClass = 'h-[380px]' }: OpsMapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current, {
      minZoom: 4,
      maxZoom: 16,
      zoomSnap: 0.5,
      maxBounds: INDIA_BOUNDS,
      maxBoundsViscosity: 0.75,
      scrollWheelZoom: false,
    });
    L.tileLayer(CUSTOM_TILE_URL || OSM_TILE_URL, { attribution: '&copy; OpenStreetMap contributors', maxZoom: 19 }).addTo(map);
    map.fitBounds(L.latLngBounds([7.5, 68.0], [34.5, 97.0]), { padding: [8, 8] });
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const t = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);
    return () => {
      window.clearTimeout(t);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const navy = themeColour('--navy', '#1f2a6b');
    const red = themeColour('--red', '#d4322c');
    const teal = themeColour('--teal', '#0f9488');
    const orange = themeColour('--orange', '#f08a24');

    if (showCoverage) {
      for (const c of data?.partners ?? []) {
        L.circle([c.latitude, c.longitude], {
          radius: c.radiusKm * 1000,
          color: teal,
          weight: 1,
          opacity: 0.5,
          fillOpacity: 0.06,
        })
          .bindTooltip(`${esc(c.name)} · Tier ${esc(c.tier)} · ${esc(c.radiusKm)} km`)
          .addTo(layer);
      }
    }
    for (const g of gaps) {
      L.circleMarker([g.latitude, g.longitude], {
        radius: 6 + Math.min(10, g.requests),
        color: orange,
        weight: 2,
        dashArray: '3 3',
        fillOpacity: 0.15,
      })
        .bindPopup(
          `<div style="font-size:11px;line-height:1.45"><b>No partner: ${esc(g.city)} ${esc(g.pincode)}</b><br/>${esc(g.requests)} requests, ${esc(g.waiting)} waiting<br/>Nearest partner: ${g.nearestPartnerKm === null ? 'over 100 km' : `${esc(g.nearestPartnerKm)} km`}</div>`,
        )
        .addTo(layer);
    }
    for (const p of data?.points ?? []) {
      const late = p.breached > 0;
      L.circleMarker([p.latitude, p.longitude], {
        radius: 5 + Math.min(12, Math.sqrt(p.open) * 3),
        color: late ? red : navy,
        weight: 1.5,
        fillColor: late ? red : navy,
        fillOpacity: 0.55,
      })
        .bindPopup(
          `<div style="font-size:11px;line-height:1.45"><b>${esc(p.city)} ${esc(p.pincode)}</b><br/>${esc(p.open)} open${late ? `, <b style="color:${red}">${esc(p.breached)} target missed</b>` : ''}</div>`,
        )
        .addTo(layer);
    }
  }, [data, gaps, showCoverage]);

  return (
    <div
      ref={ref}
      className={`${heightClass} w-full overflow-hidden rounded-[14px] border border-line`}
      role="img"
      aria-label="India map of open service requests and partner coverage"
    />
  );
}
