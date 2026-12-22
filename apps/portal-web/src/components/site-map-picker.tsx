'use client';

import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const CUSTOM_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const PIN_ICON = L.divIcon({
  className: '',
  html: `<span style="display:block;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--red);border:3px solid #fff;box-shadow:0 6px 14px -4px rgba(11,13,58,.55)"></span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 30],
});

/**
 * Site location picker. Drag the pin or tap the map to move it.
 * `focusKey` changes (e.g. a new pincode) recenter the map on the given point.
 * Load with next/dynamic and ssr:false (Leaflet needs `window`).
 */
export default function SiteMapPicker({
  latitude,
  longitude,
  focusKey,
  zoom,
  onChange,
}: {
  latitude: number;
  longitude: number;
  focusKey: string;
  /** Zoom used when (re)centering; defaults to street level. */
  zoom?: number;
  onChange: (lat: number, lng: number) => void;
}) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = elRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, { zoomControl: true, attributionControl: true }).setView([latitude, longitude], zoom ?? 15);
    L.tileLayer(CUSTOM_TILE_URL || OSM_TILE_URL, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([latitude, longitude], { draggable: true, icon: PIN_ICON, keyboard: true, title: 'Site location' })
      .addTo(map);
    const emit = (ll: L.LatLng) => onChangeRef.current(Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6)));
    marker.on('dragend', () => emit(marker.getLatLng()));
    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      emit(e.latlng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    // The picker usually opens inside a modal that is still animating in
    const t = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);
    return () => {
      window.clearTimeout(t);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Created once; later position changes are applied below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the pin in sync with outside changes (pincode lookup, "use my location")
  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;
    const current = marker.getLatLng();
    if (Math.abs(current.lat - latitude) > 1e-7 || Math.abs(current.lng - longitude) > 1e-7) {
      marker.setLatLng([latitude, longitude]);
    }
  }, [latitude, longitude]);

  useEffect(() => {
    mapRef.current?.setView([latitude, longitude], zoom ?? Math.max(mapRef.current.getZoom(), 14), { animate: true });
    // Only recenter when the focus source changes, not on every drag
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  return (
    <div
      ref={elRef}
      role="application"
      aria-label="Map: drag the red pin or tap to set the exact site location"
      className="h-56 w-full overflow-hidden rounded-2xl border border-line sm:h-64"
    />
  );
}
