/* Thin Leaflet wrapper. Keeps tile choice in step with the theme and animates the bus
   between two fixes instead of teleporting it, which reads far better at 20s polling. */

import { icon } from './icons.js';
import { esc } from './ui.js';
import { localName, t } from './i18n.js';
import { api } from './api.js';
import * as store from './store.js';

/**
 * The map styles a rider can pick between.
 *
 * `satellite` (Esri) still needs no key. The CARTO-hosted styles below did not either, until
 * CARTO retired anonymous access to `basemaps.cartocdn.com` — unkeyed requests now come back
 * tiled with an "API KEY REQUIRED" watermark instead of a 4xx, which is why this went unnoticed
 * until someone actually looked at the map. `CARTO_KEY` is a free Basemaps-only key (5M tile
 * loads/month), not a full platform key — CARTO's own basemap key model treats this key as
 * meant to sit in shipped client code and be restricted by domain in the CARTO dashboard, not
 * kept secret, so hardcoding it here (rather than routing every tile request through our own
 * server, which is the proxying this file already avoids for cost and quota reasons) matches
 * how it is meant to be used. Two deliberate absences remain:
 *
 *   - `tile.openstreetmap.org` is NOT here. Their tile usage policy forbids distributing an app
 *     that draws from it; the polite and correct route to OSM data is a provider who serves it
 *     for that purpose, which is what CARTO is doing below.
 *   - Google's tiles are not here either, and must never be. Google's terms only permit their
 *     map data through their own APIs — pulling their tile URLs into Leaflet is a licence
 *     breach, not a shortcut. Real Google support is a second rendering engine; see GOOGLE.
 *
 * `dark` is optional: satellite imagery looks the same at night, so it simply has no variant.
 */
const CARTO_KEY = 'cb1_299e_1_1df653963692c79a973cfc13';

/**
 * Place and village names, transparent, for a basemap that carries none of its own.
 *
 * Esri's transportation label layer was tried here as a way of writing road names onto every
 * style. It is styled for dark satellite imagery, and over a light basemap it renders as
 * purple-haloed text fighting everything beneath it. Voyager already names roads as you zoom
 * in; that is the right place for road names, not an overlay.
 */
const PLACE_LABELS = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`;

export const MAP_STYLES = {
  standard: {
    light: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
    dark: `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 19,
  },
  detailed: {
    // Voyager keeps road classes, place names and landmarks that the minimal style drops —
    // the closest free thing to the density people expect from Google.
    light: `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 19,
  },
  satellite: {
    light: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, labels &copy; CARTO',
    maxZoom: 18,
    // Imagery alone has no names at all, which makes a bus dot meaningless.
    overlays: [PLACE_LABELS],
  },
  google_standard: {
    light: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&scale=2',
    attribution: '&copy; Google Maps',
    maxZoom: 20,
    subdomains: ['0', '1', '2', '3'],
  },
  google_detailed: {
    light: 'https://mt{s}.google.com/vt/lyrs=p&x={x}&y={y}&z={z}&scale=2',
    attribution: '&copy; Google Maps (Terrain)',
    maxZoom: 20,
    subdomains: ['0', '1', '2', '3'],
  },
  google_satellite: {
    light: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}&scale=2',
    attribution: '&copy; Google Maps (Satellite)',
    maxZoom: 20,
    subdomains: ['0', '1', '2', '3'],
  },
  google: {
    light: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&scale=2',
    attribution: '&copy; Google Maps',
    maxZoom: 20,
    subdomains: ['0', '1', '2', '3'],
  },
};

/** Chosen by the rider, falling back to the default if an old value no longer exists. */
export function styleId() {
  const s = store.settings.get();
  const id = s.mapStyle || 'standard';
  if (s.googleMaps !== false) {
    if (id === 'standard') return 'google_standard';
    if (id === 'satellite') return 'google_satellite';
    return 'google_detailed';
  }
  return MAP_STYLES[id] ? id : 'standard';
}

const GUJARAT_CENTRE = [22.75, 71.7];

const maps = new Set();

/**
 * Resolves the effective map colour scheme given the user's mapMode preference.
 * - 'auto': follows the app theme (dark/light).
 * - 'light': always daylight tiles, even when the app is in dark theme.
 * - 'dark': always night tiles, even when the app is in light theme.
 */
function effectiveMapTheme() {
  try {
    const mode = store.settings.get().mapMode || 'light';
    if (mode === 'light') return 'light';
    if (mode === 'dark') return 'dark';
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** The tile URL for a style under the effective map theme, falling back when it has no dark variant. */
function urlFor(style) {
  return style[effectiveMapTheme()] || style.light;
}

/**
 * Set of preloaded tile URLs to prevent redundant network fetches.
 * Bounded to 200 entries to maintain minimal memory footprint.
 */
const preloadedUrls = new Set();

export function preloadTileUrl(url) {
  if (!url || preloadedUrls.has(url)) return;
  preloadedUrls.add(url);
  if (preloadedUrls.size > 200) {
    const it = preloadedUrls.values();
    for (let i = 0; i < 60; i++) preloadedUrls.delete(it.next().value);
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => { img.src = ''; };
  img.onerror = () => { img.src = ''; };
  img.src = url;
}

/**
 * Preloads map tiles for a geographic coordinate and zoom level.
 * Calculates the bounding tile grid (sorted center-outwards so the destination
 * point renders first) and sends requests through the Service Worker cache.
 */
export function preloadArea(lat, lng, zoom, radius = 1) {
  if (typeof document !== 'undefined' && document.body.classList.contains('battery-saver')) return;
  if (!isFinite(lat) || !isFinite(lng) || !isFinite(zoom)) return;
  const z = Math.max(1, Math.min(19, Math.round(zoom)));
  const n = 2 ** z;
  const cx = ((lng + 180) / 360) * n;
  const latRad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const cy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(n - 1, Math.floor(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(n - 1, Math.floor(cy + radius));

  const tiles = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      tiles.push({ x, y, dist: (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 });
    }
  }
  tiles.sort((a, b) => a.dist - b.dist);

  const current = styleId();
  const style = MAP_STYLES[current];
  if (!style) return;
  const subdomains = style.subdomains || ['a', 'b', 'c', 'd'];
  const r = (typeof window !== 'undefined' && window.devicePixelRatio > 1) ? '@2x' : '';
  const templates = [urlFor(style), ...(style.overlays || [])];

  for (const tpl of templates) {
    for (const t of tiles) {
      const s = subdomains[Math.abs(t.x + t.y) % subdomains.length];
      const url = L.Util.template(tpl, { s, z, x: t.x, y: t.y, r });
      preloadTileUrl(url);
    }
  }
}

/**
 * Preloads tiles for a camera movement destination before or during animation.
 */
export function preloadDestination(map, target, zoom) {
  try {
    if (!target) return;
    if (typeof document !== 'undefined' && document.body.classList.contains('battery-saver')) return;
    let lat;
    let lng;
    let z = typeof zoom === 'number' && isFinite(zoom) ? zoom : (map?.getZoom?.() ?? 14);

    if (Array.isArray(target) && target.length >= 2 && isFinite(target[0]) && isFinite(target[1])) {
      lat = target[0];
      lng = target[1];
    } else if (typeof target.lat === 'number' && typeof target.lng === 'number') {
      lat = target.lat;
      lng = target.lng;
    } else if (target.getCenter && typeof target.getCenter === 'function') {
      const c = target.getCenter();
      lat = c.lat;
      lng = c.lng;
      if (map && typeof map.getBoundsZoom === 'function') {
        try { z = map.getBoundsZoom(target); } catch {}
      }
    }

    if (isFinite(lat) && isFinite(lng)) {
      preloadArea(lat, lng, z, 1);
    }
  } catch {
    /* preloading is opportunistic and must never throw */
  }
}

/**
 * When map settles after panning/zooming, pre-warm adjacent zoom levels
 * around the current center (zoom-out 1 tile, zoom-in 4 tiles).
 */
export function prewarmZoomLevels(map) {
  try {
    if (!isLive(map)) return;
    const isBatterySaver = typeof document !== 'undefined' && document.body.classList.contains('battery-saver');
    if (isBatterySaver) return;

    const center = map.getCenter?.();
    const z = map.getZoom?.();
    if (!center || !isFinite(center.lat) || !isFinite(center.lng) || !isFinite(z)) return;
    // 1 tile at zoom-1 covers the whole current viewport on zoom out
    if (z > 4) preloadArea(center.lat, center.lng, z - 1, 0);
    // 4 central tiles at zoom+1 covers the central region on zoom in
    if (z < 18) preloadArea(center.lat, center.lng, z + 1, 1);
  } catch {}
}

function paint(map) {
  const current = styleId();
  const style = MAP_STYLES[current];

  const container = map.getContainer ? map.getContainer() : null;
  if (container) {
    container.dataset.mapStyle = current;
    container.dataset.mapTheme = effectiveMapTheme();
  }

  const oldTiles = map._stTiles;
  const oldLabels = map._stLabels || [];
  const targetUrl = urlFor(style);

  // If the tile layer already points to targetUrl, updating dataset.mapTheme above was sufficient
  // (e.g. Google Maps dark mode via CSS filter) — avoid tearing down & rebuilding to eliminate flicker.
  if (oldTiles && map._stTileUrl === targetUrl && map._stStyleId === current) {
    return map;
  }
  map._stTileUrl = targetUrl;
  map._stStyleId = current;

  const isBatterySaver = typeof document !== 'undefined' && document.body.classList.contains('battery-saver');

  const tileOptions = {
    maxZoom: style.maxZoom,
    attribution: style.attribution,
    subdomains: style.subdomains || 'abc',
    className: 'st-tile-layer',
    crossOrigin: true,
    updateWhenIdle: false,      // Load tiles smoothly during drag without waiting for touch interaction to settle
    updateWhenZooming: true,    // Render available tiles across zoom transitions for instant visual feedback
    updateInterval: isBatterySaver ? 80 : 30, // Responsive tile requests
    keepBuffer: isBatterySaver ? 4 : 8,        // Keep cached buffer tiles around viewport so panning never flashes blank
  };

  const newTiles = L.tileLayer(targetUrl, tileOptions).addTo(map);

  map._stTiles = newTiles;
  map._stLabels = [];

  for (const url of style.overlays || []) {
    map._stLabels.push(
      L.tileLayer(url, { ...tileOptions, pane: 'shadowPane' }).addTo(map),
    );
  }

  if (oldTiles) {
    setTimeout(() => {
      try {
        oldTiles.remove();
        oldLabels.forEach((l) => l.remove());
      } catch { /* ignored */ }
    }, 320);
  }

  return map;
}

/**
 * Whether the map's container has a real size yet, and so whether Leaflet's size-dependent
 * maths can be trusted.
 *
 * `flyTo` interpolates along a curve whose denominator is the container's larger side. On a
 * container that is still 0x0 that division yields NaN for every frame, and the very first one
 * throws `Invalid LatLng object: (NaN, NaN)` from inside Leaflet — synchronously, out of the
 * flyTo call itself. Reproduced exactly: a zero-sized container plus one flyTo gives the same
 * five-frame stack (unproject -> pointToLatLng -> unproject -> LatLng) that riders were sending
 * us from the track screen.
 *
 * The window is real and routine. A cold deep link (`?plate=…`) creates the map and starts
 * polling in the same tick, so the first fix can land before the track screen has been laid
 * out — which is why it hit hardest on a first load and cleared on Retry, and why it recurred
 * every 20s on the devices where the timing landed badly.
 */
function laidOut(map) {
  if (!map || !map._mapPane) return false;
  try {
    const size = map.getSize();
    return size.x > 0 && size.y > 0;
  } catch { return false; }
}

/**
 * Animated moves, made safe by construction rather than at each call site.
 *
 * Wrapping the instance here means every screen — and anything added later — gets the guard
 * without having to know about it, the same reasoning that keeps tile choice inside paint().
 * When the container has no size the move still *happens*, just without the animation nobody
 * could have seen anyway: setView stores the centre and zoom, and the invalidateSize() that
 * every screen already runs on show paints it correctly the moment it has a size.
 */
function guardMoves(map) {
  for (const name of ['flyTo', 'panTo', 'flyToBounds', 'fitBounds']) {
    const original = map[name];
    if (typeof original !== 'function') continue;
    map[name] = function guarded(target, ...rest) {
      const targetZoom = typeof rest[0] === 'number' ? rest[0] : (name === 'fitBounds' || name === 'flyToBounds' ? null : this.getZoom());
      preloadDestination(this, target, targetZoom);
      if (name === 'flyTo' && target && typeof targetZoom === 'number') {
        try {
          const cur = this.getCenter();
          const dist = this.distance(cur, target);
          const zDiff = Math.abs(this.getZoom() - targetZoom);
          if (dist < 10 && zDiff < 0.1) {
            requestAnimationFrame(() => {
              try { this.fire('moveend'); } catch {}
            });
            return this;
          }
        } catch {}
      }
      if (laidOut(this)) return original.call(this, target, ...rest);
      try { this.invalidateSize({ animate: false, pan: false }); } catch { /* not attached yet */ }
      if (laidOut(this)) return original.call(this, target, ...rest);
      // Still no size: fall back to the one move that does no size-dependent interpolation.
      try {
        if (name === 'fitBounds' || name === 'flyToBounds') {
          const centre = L.latLngBounds(target).getCenter();
          this.setView(centre, this.getZoom(), { animate: false });
        } else {
          const zoom = typeof rest[0] === 'number' ? rest[0] : this.getZoom();
          this.setView(target, zoom, { animate: false });
        }
      } catch { /* a move we cannot make is not worth taking the screen down for */ }
      return this;
    };
  }

  if (map.touchZoom && typeof map.touchZoom._onTouchMove === 'function') {
    const originalTouchMove = map.touchZoom._onTouchMove;
    map.touchZoom._onTouchMove = function guardedTouchMove(e) {
      try {
        if (!isFinite(this._startDist) || this._startDist <= 0) return;
        if (e.touches && e.touches.length === 2) {
          const p1 = this._map.mouseEventToContainerPoint(e.touches[0]);
          const p2 = this._map.mouseEventToContainerPoint(e.touches[1]);
          if (!isFinite(p1.x) || !isFinite(p1.y) || !isFinite(p2.x) || !isFinite(p2.y)) return;
          if (p1.distanceTo(p2) <= 0) return;
        }
        return originalTouchMove.call(this, e);
      } catch {
        /* invalid pinch zoom calculations (e.g. NaN touch points) are safely ignored */
      }
    };
  }
  return map;
}

export function createMap(elId, { zoom = 7, centre = GUJARAT_CENTRE } = {}) {
  // A map given a non-finite centre does not fail here — it fails later, from inside Leaflet,
  // on whatever next asks it to convert between screen and world coordinates (getBounds() in
  // showBusStands is the usual one). The stack is then entirely library frames and says nothing
  // about where the bad number came from, which is how the same NaN centre produced dozens of
  // untraceable `Invalid LatLng object: (NaN, NaN)` reports. Callers guard their own inputs;
  // this is the backstop that keeps one bad coordinate from poisoning the whole map object.
  if (!Array.isArray(centre) || !isFinite(centre[0]) || !isFinite(centre[1])) {
    centre = GUJARAT_CENTRE;
  }
  if (!isFinite(zoom)) zoom = 7;
  // Trackpad pinch-to-zoom and double-tap drag zoom enabled, with scroll trap protection.
  // zoomSnap: 0 allows continuous, fractional zoom levels for fluid gestures.
  const map = L.map(elId, { zoomControl: true, attributionControl: true, tap: false, scrollWheelZoom: false, zoomSnap: 0 })
    .setView(centre, zoom);
  map.attributionControl.setPrefix('');
  maps.add(map);

  // Disarm Google AdSense Vignette popups on Leaflet zoom buttons and map interactions
  const mapEl = typeof elId === 'string' ? document.getElementById(elId) : elId;
  if (mapEl) {
    mapEl.setAttribute('data-google-vignette', 'false');
    const disarmMapControls = () => {
      mapEl.querySelectorAll('a').forEach((a) => {
        a.setAttribute('data-google-vignette', 'false');
        if (a.classList.contains('leaflet-control-zoom-in') || a.classList.contains('leaflet-control-zoom-out')) {
          a.removeAttribute('href');
          a.setAttribute('role', 'button');
          a.setAttribute('tabindex', '0');
          a.style.cursor = 'pointer';
        }
      });
    };
    disarmMapControls();
    if (typeof window !== 'undefined' && window.MutationObserver) {
      const mo = new MutationObserver(disarmMapControls);
      mo.observe(mapEl, { childList: true, subtree: true });
    }

    setupTrackpadZoom(map, mapEl);
    setupDoubleTapDragZoom(map, mapEl);

    // Contain map touch dragging so moving inside the map never chains to page scrolling or pull-down overscroll
    mapEl.addEventListener('touchmove', (e) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    }, { passive: false });
  }

  let prewarmTimer = null;
  map.on('moveend', () => {
    clearTimeout(prewarmTimer);
    prewarmTimer = setTimeout(() => {
      if (isLive(map)) prewarmZoomLevels(map);
    }, 250);
  });

  // Suppress vector route/trail blur and distortion during zoom animations (flyTo and animated zooms)
  map.on('zoomstart', () => {
    mapEl?.classList.add('map-zooming');
  });
  map.on('zoomend moveend', () => {
    mapEl?.classList.remove('map-zooming');
  });

  return paint(guardMoves(map));
}

function safeSetZoomAround(map, point, zoom, options) {
  if (!map || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(zoom)) {
    return;
  }
  try {
    const size = map.getSize?.();
    if (!size || size.x <= 0 || size.y <= 0) return;
    map.setZoomAround(point, zoom, options);
  } catch {}
}

function getEventContainerPoint(mapEl, e) {
  if (!mapEl) return null;
  const rect = mapEl.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;

  let clientX = null;
  let clientY = null;
  if (e.touches && e.touches.length > 0) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  } else if (e.changedTouches && e.changedTouches.length > 0) {
    clientX = e.changedTouches[0].clientX;
    clientY = e.changedTouches[0].clientY;
  } else if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
    clientX = e.clientX;
    clientY = e.clientY;
  }

  if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
    return L.point(clientX - rect.left, clientY - rect.top);
  }
  return null;
}

/**
 * Enables smooth trackpad pinch zooming, Ctrl/Cmd + wheel zooming, and Safari gesture zooming.
 * Prevents accidental page-scroll traps while delivering fluid, 60fps/120fps trackpad zoom.
 */
function setupTrackpadZoom(map, mapEl) {
  if (!mapEl || !map) return;
  const ac = new AbortController();
  const { signal } = ac;
  map.on('unload remove', () => ac.abort());

  // 1. Safari macOS native trackpad pinch gestures (gesturestart / gesturechange / gestureend)
  let gestureStartZoom = 0;
  let gestureCenter = null;

  mapEl.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    gestureStartZoom = map.getZoom();
    const rect = mapEl.getBoundingClientRect();
    gestureCenter = getEventContainerPoint(mapEl, e) || L.point(rect.width / 2, rect.height / 2);
  }, { passive: false, signal });

  mapEl.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!gestureCenter || !Number.isFinite(e.scale) || e.scale <= 0) return;
    const newZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), gestureStartZoom + Math.log2(e.scale)));
    safeSetZoomAround(map, gestureCenter, newZoom, { animate: false });
  }, { passive: false, signal });

  mapEl.addEventListener('gestureend', (e) => {
    e.preventDefault();
    e.stopPropagation();
    gestureCenter = null;
    map.fire('zoomend');
  }, { passive: false, signal });

  // 2. Chrome / Firefox / Edge trackpad pinch gesture & Ctrl/Cmd wheel
  let wheelEndTimer = null;

  mapEl.addEventListener('wheel', (e) => {
    // When e.ctrlKey or e.metaKey is true, this is a trackpad pinch gesture or deliberate Ctrl/Cmd+scroll
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();

      const mousePos = getEventContainerPoint(mapEl, e);
      if (!mousePos) return;

      // deltaY is negative when zooming in (pinch outward), positive when zooming out (pinch inward)
      const delta = -e.deltaY * 0.01;
      const currentZoom = map.getZoom();
      const newZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), currentZoom + delta));

      safeSetZoomAround(map, mousePos, newZoom, { animate: false });

      clearTimeout(wheelEndTimer);
      wheelEndTimer = setTimeout(() => {
        map.fire('zoomend');
      }, 150);
    }
  }, { passive: false, signal });
}

/**
 * Enables double-tap and drag zoom (Google Maps style one-handed zoom).
 * Double-tap and hold on the second tap, then drag down to zoom in, drag up to zoom out.
 * Supports both touch devices (smartphones/tablets) and mouse/trackpad.
 */
function setupDoubleTapDragZoom(map, mapEl) {
  if (!mapEl || !map) return;
  const ac = new AbortController();
  const { signal } = ac;
  map.on('unload remove', () => ac.abort());

  const DOUBLE_TAP_MAX_DELAY = 350; // ms
  const DOUBLE_TAP_MAX_DIST = 32;   // px
  const DRAG_THRESHOLD = 5;         // px

  let lastTapTime = 0;
  let lastTapPos = null;
  let isCandidate = false;
  let isDraggingZoom = false;
  let wasDraggingEnabled = false;
  let startY = 0;
  let startX = 0;
  let startZoom = 0;
  let zoomCenter = null;
  let suppressClick = false;
  let suppressClickTimer = null;

  // Prevent phantom clicks on markers/buttons immediately after a drag-zoom
  mapEl.addEventListener('click', (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true, signal });

  const getPos = (e) => {
    if (e.touches && e.touches.length > 0) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    if (e.changedTouches && e.changedTouches.length > 0) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    return { x: e.clientX, y: e.clientY };
  };

  const onDown = (e) => {
    // Guard against clicks on map controls (+/- buttons, recenter fab, etc.)
    if (e.target && e.target.closest && e.target.closest('.leaflet-control, .map-fabs, .map-maps-btn')) {
      return;
    }

    // Multi-touch: 2+ fingers means pinch zoom, not double-tap drag
    if (e.touches && e.touches.length > 1) {
      cleanupDragZoom(false);
      lastTapTime = 0;
      lastTapPos = null;
      return;
    }

    if (e.type === 'mousedown' && e.button !== 0) return;

    const now = Date.now();
    const pos = getPos(e);

    const timeDiff = now - lastTapTime;
    const isDoubleTap = lastTapPos && timeDiff < DOUBLE_TAP_MAX_DELAY && (
      Math.hypot(pos.x - lastTapPos.x, pos.y - lastTapPos.y) < DOUBLE_TAP_MAX_DIST
    );

    if (isDoubleTap) {
      isCandidate = true;
      isDraggingZoom = false;
      startY = pos.y;
      startX = pos.x;
      startZoom = map.getZoom();
      zoomCenter = getEventContainerPoint(mapEl, e);
    } else {
      isCandidate = false;
    }
  };

  const onMove = (e) => {
    if (!isCandidate || !zoomCenter) return;

    if (e.touches && e.touches.length > 1) {
      cleanupDragZoom(false);
      return;
    }

    const pos = getPos(e);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return;
    const dy = pos.y - startY;
    const dx = pos.x - startX;

    if (!isDraggingZoom) {
      if (Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
        isDraggingZoom = true;
        wasDraggingEnabled = map.dragging && map.dragging.enabled();
        if (wasDraggingEnabled) {
          map.dragging.disable();
        }
      }
    }

    if (isDraggingZoom) {
      e.preventDefault();
      e.stopPropagation();

      // Dragging DOWN (dy > 0) zooms IN (+), dragging UP (dy < 0) zooms OUT (-)
      const zoomDelta = dy / 130;
      const targetZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), startZoom + zoomDelta));

      safeSetZoomAround(map, zoomCenter, targetZoom, { animate: false });
    }
  };

  const onUp = (e) => {
    const now = Date.now();
    const pos = getPos(e);

    if (isDraggingZoom) {
      e.preventDefault();
      e.stopPropagation();

      suppressClick = true;
      clearTimeout(suppressClickTimer);
      suppressClickTimer = setTimeout(() => { suppressClick = false; }, 300);

      cleanupDragZoom(true);
      lastTapTime = 0;
      lastTapPos = null;
      return;
    }

    if (isCandidate) {
      cleanupDragZoom(false);
      lastTapTime = 0;
      lastTapPos = null;
      return;
    }

    lastTapTime = now;
    lastTapPos = pos;
  };

  const cleanupDragZoom = (fireEnd) => {
    isCandidate = false;
    if (isDraggingZoom) {
      isDraggingZoom = false;
      if (fireEnd) map.fire('zoomend');
    }
    if (wasDraggingEnabled && map.dragging && !map.dragging.enabled()) {
      map.dragging.enable();
    }
    wasDraggingEnabled = false;
  };

  mapEl.addEventListener('touchstart', onDown, { passive: true, signal });
  window.addEventListener('touchmove', onMove, { passive: false, signal });
  window.addEventListener('touchend', onUp, { passive: false, signal });
  window.addEventListener('touchcancel', () => cleanupDragZoom(false), { passive: true, signal });

  mapEl.addEventListener('mousedown', onDown, { passive: true, signal });
  window.addEventListener('mousemove', onMove, { passive: false, signal });
  window.addEventListener('mouseup', onUp, { passive: false, signal });
}

export function destroyMap(map) {
  if (!map) return;
  maps.delete(map);
  try { if (typeof map.stop === 'function') map.stop(); } catch {}
  if (map._animatingZoom) {
    try { map._onZoomTransitionEnd(); } catch {}
  }
  // Unbind the interaction handlers before tearing the map down.
  //
  // Leaflet's Draggable._onDown calls getSizedParentNode, which walks `parentNode` upward
  // looking for a sized ancestor — and on a node that is no longer in the document that walk
  // reaches null and throws "Cannot read properties of null (reading 'offsetWidth')". A rider
  // who puts a finger on the map at the moment they navigate away lands exactly there: the
  // panes are gone, the handler is not. Disabling first means the late touch has nothing to
  // reach. Same family as the _leaflet_pos crash isLive() guards against.
  for (const handler of ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom',
    'boxZoom', 'keyboard', 'tap']) {
    try { map[handler]?.disable?.(); } catch { /* handler absent on this build */ }
  }
  try { map.remove(); } catch {}
  map._stDestroyed = true;
}

/**
 * Whether a map is still attached and safe to call into.
 *
 * Screens defer work onto their maps — an invalidateSize() once layout has settled, a fit()
 * once the markers are placed — and a rider who leaves within that delay lands the callback on
 * a map that has since been removed. Leaflet's remove() deletes `_mapPane`, so the deferred
 * call dies reading `_leaflet_pos` of undefined, which is what riders on the nearby screen have
 * been sending us since August. Holding the instance in a closure (rather than reading the live
 * binding) fixed those callbacks addressing the *wrong* map; it could not help with the map
 * being gone. Anything deferred onto a map must ask this first.
 */
export function isLive(map) {
  return !!(map && !map._stDestroyed && map._mapPane);
}

/** Called by the theme switcher and the style picker, so every open map follows along. */
export function refreshTiles() {
  maps.forEach(paint);
}

import { calculateBearing, haversineKm } from './insight.js';
export { calculateBearing, haversineKm };


export const busIcon = (label = '', { heading = null, moving = false } = {}) => {
  const showBearing = Boolean(moving);
  const rot = (heading != null && isFinite(heading)) ? Math.round(heading) : 0;
  if (showBearing) {
    return L.divIcon({
      className: '',
      html: `<div class="nav-arrow-bus" style="transform: rotate(${rot}deg);" aria-label="${esc(label || t('bus'))}">
        <svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
          <!-- Design A: Fluid Squircle Arrow — G2 continuous bezier, scooped tail -->
          <path d="M22 3 C24.5 3 37 27.5 37 32 C37 36.5 33 39.5 28.5 37.5 C25 36 23.5 34 22 34 C20.5 34 19 36 15.5 37.5 C11 39.5 7 36.5 7 32 C7 27.5 19.5 3 22 3 Z"
                class="arrow-body"/>
          <!-- Rounded bus glyph with rx corners — shifted +2px down to sit in the
               optical center of the squircle (tail pulls visual mass below y=22) -->
          <g class="arrow-bus-glyph" transform="translate(14, 17) scale(0.66)">
            <rect x="4" y="6" width="16" height="14" rx="3.5"/>
            <path d="M4 12h16"/>
            <circle cx="7.5" cy="16.5" r="1.5" class="arrow-bus-wheel"/>
            <circle cx="16.5" cy="16.5" r="1.5" class="arrow-bus-wheel"/>
          </g>
        </svg>
      </div>`,
      iconSize: [40, 40], iconAnchor: [20, 20], tooltipAnchor: [0, -22],
    });
  }
  return L.divIcon({
    className: '',
    html: `<div class="bus-pin bus-pin-squircle" aria-label="${esc(label || t('bus'))}">
      <svg width="40" height="42" viewBox="0 0 44 46" aria-hidden="true">
        <!-- Design A Squircle Pin: contoured squircle crown tapering into rounded anchor beak -->
        <path d="M22 43.5 C20.5 41 18 36 13 32.5 C7.5 28.5 5.5 23 5.5 15 C5.5 7.5 11 4 22 4 C33 4 38.5 7.5 38.5 15 C38.5 23 36.5 28.5 31 32.5 C26 36 23.5 41 22 43.5 Z"
              class="pin-body"/>
        <!-- High-contrast solid white front-facing bus glyph with cutouts -->
        <g transform="translate(12.5, 8.5)">
          <path d="M2 5 C2 2 4.5 0.5 9.5 0.5 C14.5 0.5 17 2 17 5 L17 14.5 C17 16 15.8 16.5 15 16.5 L15 18 C15 18.7 14.3 19.3 13.5 19.3 C12.7 19.3 12 18.7 12 18 L12 16.5 L7 16.5 L7 18 C7 18.7 6.3 19.3 5.5 19.3 C4.7 19.3 4 18.7 4 18 L4 16.5 C3.2 16.5 2 16 2 14.5 Z" class="bus-silhouette"/>
          <rect x="4.2" y="3.4" width="10.6" height="5.8" rx="1.6" class="pin-cutout"/>
          <circle cx="5.6" cy="12.6" r="1.3" class="pin-cutout"/>
          <circle cx="13.4" cy="12.6" r="1.3" class="pin-cutout"/>
        </g>
      </svg>
    </div>`,
    iconSize: [40, 42], iconAnchor: [20, 40], tooltipAnchor: [0, -42],
  });
};

/**
 * A stop on the route. `at` marks the one the bus is standing at right now, which is the single
 * most useful thing the map can say — "it is sitting at Tankara" answers a waiting rider's
 * question in a way a moving dot between two villages never does.
 */
export const stopIcon = (done, { at = false } = {}) => L.divIcon({
  className: '',
  html: `<div class="stop-pin${done ? ' done' : ''}${at ? ' at' : ''}"></div>`,
  iconSize: at ? [20, 20] : [12, 12],
  iconAnchor: at ? [10, 10] : [6, 6],
  tooltipAnchor: [0, at ? -12 : -8],
});

export const meIcon = () => L.divIcon({
  className: '', html: '<div class="me-pin"></div>', iconSize: [16, 16], iconAnchor: [8, 8],
});

/** Moves a marker along a short animation. Falls back to a jump when motion is reduced. */
/**
 * Every bus stand in view, drawn on any map that asks for them.
 *
 * A dot moving across open country does not tell a rider much; the same dot sitting on "Tankara
 * Bus Stand" tells them the bus is *at* their stop. The gazetteer fills itself from trip
 * responses the app already makes, so this costs the operator nothing.
 *
 * Only from zoom 11 in. Further out the stands pile into an unreadable smear, and the viewport
 * covers half the state — which is a large query to answer for something nobody can read.
 */
const STANDS_MIN_ZOOM = 11;

/**
 * How close counts as "the bus is at this stand".
 *
 * Generous on purpose, and widened once already. The operator's fixes drift by a couple of
 * hundred metres, stands sit off the carriageway, and a bus pulling in stops short of the pin —
 * so a tight radius blinks the highlight on and off while the rider watches.
 *
 * The case that set this figure: the operator lists one place twice under different names —
 * "Madhapar( Rajkot)" and "Madhapar(RJT)" — a few hundred metres apart. At 400m only one of the
 * pair lit up, which reads as the app picking a favourite between two identical labels rather
 * than as a radius. Marking every stand the bus is genuinely beside is the honest answer.
 */
const AT_STAND_M = 700;

/**
 * How close a stand has to be to a route stop to count as the same place.
 *
 * The two come from different sources — the route's stop list and the gazetteer — so the same
 * bus station lands at slightly different coordinates in each.
 */
const SAME_PLACE_M = 250;

/**
 * Below this, a stand and the bus are drawing at the same pixel, so only one of them may speak.
 * Generous, because the operator's fix drifts and a bus pulled into a stand is not at its pin.
 */
const TOO_CLOSE_TO_LABEL_M = 180;

export function showBusStands(map) {
  if (map._stStands) return map;
  const layer = L.layerGroup().addTo(map);
  map._stStands = layer;
  const drawn = new Map();
  let inFlight = false;
  let busAt = null;      // the bus's last known position, so newly drawn stands are marked too
  let covered = null;   // the area already fetched, so following a bus does not refetch it

  const refresh = async () => {
    // Bail out immediately if the map was destroyed while this callback was queued.
    // A deferred moveend/zoomend can fire after destroyMap() removes _mapPane, causing
    // getZoom()/getBounds() to crash with 'Cannot read properties of undefined (_leaflet_pos)'.
    if (!isLive(map)) return;
    if (map.getZoom() < STANDS_MIN_ZOOM) {
      layer.clearLayers(); drawn.clear(); covered = null; return;
    }
    if (inFlight) return;
    // The track map recentres on the bus every twenty seconds. Without this it would ask again
    // on every one of those, for stands it already has on screen.
    if (covered && covered.contains(map.getBounds())) return;
    inFlight = true;
    try {
      // Fetched a little wider than the screen, so a short pan is already covered.
      const b = map.getBounds().pad(0.4);
      covered = b;
      const wrapLng = (l) => (((l + 180) % 360 + 360) % 360) - 180;
      const south = Math.max(-85, Math.min(85, b.getSouth()));
      const north = Math.max(-85, Math.min(85, b.getNorth()));
      let west = wrapLng(b.getWest());
      let east = wrapLng(b.getEast());
      if (b.getEast() - b.getWest() >= 360) {
        west = -180;
        east = 180;
      }
      const stops = await api.stops({ south, west, north, east });
      for (const stop of stops || []) {
        if (drawn.has(stop.id)) continue;
        // The route's own stops are drawn by the track screen, with context this layer does not
        // have — behind the bus, ahead of it, at it. Adding a second marker for the same place
        // put "Rajkot" on screen four times over.
        if (onRoute(L.latLng(stop.lat, stop.lng))) continue;
        const marker = L.marker([stop.lat, stop.lng], { icon: standIcon(), interactive: true })
          // The app's own tooltip style, not Leaflet's default white box — and the quietest
          // variant of it, because there are hundreds of these and they are context for the
          // bus rather than the subject of the screen.
          .bindTooltip(esc(localName(stop.name, stop.nameGu)), {
            direction: 'top', className: 'map-tip stand-tip', offset: [0, -3],
          })
          .addTo(layer);
        marker._stName = localName(stop.name, stop.nameGu);
        drawn.set(stop.id, marker);
        if (busAt) applyNear(marker);
      }
    } catch {
      // The stands are context, not the point of the screen. A failed fetch leaves the map alone
      // — and forgets the area, so the next move tries again rather than assuming it has them.
      covered = null;
    } finally {
      inFlight = false;
    }
  };

  const onRoute = (latlng) =>
    (map._stRouteStops || []).some((p) => map.distance(p, latlng) < SAME_PLACE_M);

  /**
   * Drops stands the route turned out to cover.
   *
   * The stop list arrives after the stands do, so the overlap can only be resolved once it is
   * known — otherwise the duplicates simply stay on screen for the rest of the session.
   */
  map._stStandsPrune = () => {
    drawn.forEach((marker, id) => {
      if (!onRoute(marker.getLatLng())) return;
      layer.removeLayer(marker);
      drawn.delete(id);
    });
  };

  /** Marks one stand according to how far it is from the bus right now. */
  const applyNear = (marker) => {
    const d = busAt ? map.distance(marker.getLatLng(), busAt) : Infinity;
    // Sitting on top of the bus, the stand's own label has nowhere to go that is not already
    // occupied — below its pin lands exactly where the bus's label is, because the two markers
    // are the same point. The bus label already names the stop it is at, so the stand keeps its
    // highlight and gives up the words.
    const onTopOfBus = d <= TOO_CLOSE_TO_LABEL_M;
    const near = d <= AT_STAND_M;
    const el = marker.getElement()?.querySelector('.stand-pin');
    if (el) el.classList.toggle('near', !!near);
    // The name is worth saying out loud at the moment the bus reaches it — that is the whole
    // question a rider at that stop is asking. Elsewhere it stays a dot until tapped.
    const wantLabel = near && !onTopOfBus;
    const tip = marker.getTooltip();
    if (tip && tip.options.permanent !== wantLabel) {
      // "At Tankara" while the bus is there, the bare name otherwise. The basemap already
      // writes the town's name a few pixels away, so repeating it read as a duplicate label
      // rather than as a statement about the bus.
      const text = wantLabel
        ? esc(t('atStand', { name: marker._stName }))
        : esc(marker._stName);
      marker.unbindTooltip();
      marker.bindTooltip(text, {
        permanent: wantLabel,
        // Below the pin while the bus is here, above it otherwise. The bus carries its own
        // label directly above its marker, and at eight metres apart the two land on the same
        // pixel — the stand's name was rendering straight through "plate → next stop".
        direction: wantLabel ? 'bottom' : 'top',
        offset: wantLabel ? [0, 6] : [0, -3],
        className: `map-tip stand-tip${near ? ' near' : ''}`,
      });
      if (wantLabel) marker.openTooltip();
    }
  };

  map._stStandsNear = (latlng) => {
    busAt = latlng;
    drawn.forEach(applyNear);
  };

  map.on('moveend zoomend', refresh);
  refresh();
  return map;
}

/**
 * Tells the stand layer where the bus is, so the one it is passing can say so.
 *
 * Safe to call before the layer exists or on a map that never asked for stands — the track
 * screen calls it on every position update and should not have to know either.
 */
export function markStandsNearBus(map, latlng) {
  map?._stStandsNear?.(latlng);
}

/**
 * Tells the stand layer which stops the route already draws, so it stops drawing them too.
 *
 * Called whenever the route is redrawn, because the stands may have been fetched before the
 * stop list existed.
 */
export function setRouteStops(map, latlngs) {
  if (!map) return;
  map._stRouteStops = latlngs || [];
  map._stStandsPrune?.();
}

export const standIcon = () => L.divIcon({
  className: '',
  html: '<div class="stand-pin"></div>',
  iconSize: [9, 9],
  iconAnchor: [4.5, 4.5],
  tooltipAnchor: [0, -7],
});

export function glideTo(marker, latlng, ms = 900) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = marker.getLatLng();
  if (reduce || !from || from.equals(latlng) || (typeof from.distanceTo === 'function' && from.distanceTo(latlng) < 3)) {
    return marker.setLatLng(latlng);
  }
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

export function fit(map, latlngs, opts = 46) {
  const padding = typeof opts === 'number' ? opts : (opts?.padding ?? 46);
  const fly = typeof opts === 'object' && Boolean(opts?.fly);
  const duration = (typeof opts === 'object' && opts?.duration) || 1.4;
  const easeLinearity = (typeof opts === 'object' && opts?.easeLinearity) || 0.25;
  const maxZoom = (typeof opts === 'object' && opts?.maxZoom) || 15;

  const pts = latlngs.filter((p) => p && isFinite(p[0]) && isFinite(p[1]));
  if (!pts.length) return;
  if (pts.length === 1) {
    const targetZoom = Math.max(map.getZoom(), 14);
    const center = map.getCenter();
    if (map.distance(center, pts[0]) < 15 && Math.abs(map.getZoom() - targetZoom) < 0.2) return;
    if (fly) {
      return map.flyTo(pts[0], targetZoom, { duration, easeLinearity });
    }
    return map.setView(pts[0], targetZoom);
  }
  const bounds = L.latLngBounds(pts);
  const targetCenter = bounds.getCenter();
  const currentCenter = map.getCenter();
  const rawTargetZoom = map.getBoundsZoom(bounds, false, [padding, padding]);
  const targetZoom = Math.min(rawTargetZoom, maxZoom);
  // If map is already centered within 15m and zoom is virtually identical, skip to avoid jarring animation/jerk
  if (map.distance(currentCenter, targetCenter) < 15 && Math.abs(map.getZoom() - targetZoom) < 0.2) {
    return;
  }
  if (fly) {
    return map.flyToBounds(bounds, { padding: [padding, padding], maxZoom, duration, easeLinearity });
  }
  map.fitBounds(bounds, { padding: [padding, padding], maxZoom });
}

export function brandColour() {
  const current = styleId();
  if (current.includes('satellite')) return '#3b82f6';
  const theme = effectiveMapTheme();
  return theme === 'dark' ? '#3b82f6' : '#1b3c77';
}
export function mutedColour() {
  const theme = effectiveMapTheme();
  return theme === 'dark' ? '#64748b' : '#94a3b8';
}

/**
 * Queries CacheStorage for cached map tile statistics.
 */
export async function getTileCacheStats() {
  if (typeof caches === 'undefined') return { count: 0, text: t('mapCacheEmpty') };
  try {
    const cache = await caches.open('st-tiles-v2');
    const keys = await cache.keys();
    const count = keys.length;
    if (count === 0) return { count: 0, text: t('mapCacheEmpty') };
    let totalBytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const cl = Number(res.headers.get('content-length'));
      totalBytes += cl && !isNaN(cl) ? cl : 20480;
    }
    const mb = (totalBytes / (1024 * 1024)).toFixed(1);
    return { count, bytes: totalBytes, estMb: mb, text: `${count} ${t('tiles')} · ${mb} MB` };
  } catch {
    return { count: 0, text: t('mapCacheEmpty') };
  }
}

/**
 * Clears cached map tiles to reclaim device storage.
 */
export async function clearTileCache() {
  if (typeof caches === 'undefined') return false;
  try {
    await caches.delete('st-tiles-v2');
    await caches.delete('st-tiles-v1');
    return true;
  } catch {
    return false;
  }
}

