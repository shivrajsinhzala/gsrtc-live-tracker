/* Thin Leaflet wrapper. Keeps tile choice in step with the theme and animates the bus
   between two fixes instead of teleporting it, which reads far better at 20s polling. */

import { icon } from './icons.js';
import { esc } from './ui.js';

const TILES = {
  light: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
  dark: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
};
const ATTRIB = '&copy; OpenStreetMap &copy; CARTO';
const GUJARAT_CENTRE = [22.75, 71.7];

const maps = new Set();

export function createMap(elId, { zoom = 7, centre = GUJARAT_CENTRE } = {}) {
  const map = L.map(elId, { zoomControl: true, attributionControl: true, tap: false })
    .setView(centre, zoom);
  map.attributionControl.setPrefix('');
  const layer = L.tileLayer(TILES[currentScheme()], { maxZoom: 19, attribution: ATTRIB }).addTo(map);
  map._stTiles = layer;
  maps.add(map);
  return map;
}

export function destroyMap(map) {
  if (!map) return;
  maps.delete(map);
  map.remove();
}

function currentScheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Called by the theme switcher so every open map follows along. */
export function refreshTiles() {
  const url = TILES[currentScheme()];
  maps.forEach((m) => m._stTiles?.setUrl(url));
}

export const busIcon = (label = '') => L.divIcon({
  className: '',
  html: `<div class="bus-pin">${icon('bus', 'i i-sm')}</div>`,
  iconSize: [34, 34], iconAnchor: [17, 17], tooltipAnchor: [0, -18],
  ...(label ? {} : {}),
});

export const stopIcon = (done) => L.divIcon({
  className: '', html: `<div class="stop-pin${done ? ' done' : ''}"></div>`,
  iconSize: [12, 12], iconAnchor: [6, 6], tooltipAnchor: [0, -8],
});

export const meIcon = () => L.divIcon({
  className: '', html: '<div class="me-pin"></div>', iconSize: [16, 16], iconAnchor: [8, 8],
});

/** Moves a marker along a short animation. Falls back to a jump when motion is reduced. */
export function glideTo(marker, latlng, ms = 900) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = marker.getLatLng();
  if (reduce || !from || from.equals(latlng)) return marker.setLatLng(latlng);
  const start = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - start) / ms);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;   // easeInOutQuad
    marker.setLatLng([from.lat + (latlng.lat - from.lat) * e, from.lng + (latlng.lng - from.lng) * e]);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function tooltip(marker, text, { permanent = true } = {}) {
  marker.bindTooltip(esc(text), { permanent, direction: 'top', className: 'map-tip', offset: [0, -4] });
  return marker;
}

/** A tap target for a map full of buses, where permanent labels would just collide. */
export function busPopup(marker, html) {
  marker.bindPopup(html, { className: 'bus-popup', closeButton: false, offset: [0, -12], maxWidth: 260 });
  return marker;
}

export function fit(map, latlngs, padding = 46) {
  const pts = latlngs.filter((p) => p && isFinite(p[0]) && isFinite(p[1]));
  if (!pts.length) return;
  if (pts.length === 1) return map.setView(pts[0], Math.max(map.getZoom(), 14));
  map.fitBounds(L.latLngBounds(pts), { padding: [padding, padding], maxZoom: 15 });
}

export function brandColour() {
  return getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#1b3c77';
}
export function mutedColour() {
  return getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim() || '#78839a';
}
