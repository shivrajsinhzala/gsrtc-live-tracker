import { api } from '../api.js';
import { esc, clean } from '../ui.js';
import { icon } from '../icons.js';
import { store } from '../store.js';

const POLL_MS = 15000;
const RECENTS_KEY = 'recentPlates';

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function rememberPlate(plate) {
  const list = store.get(RECENTS_KEY, []).filter((p) => p !== plate);
  list.unshift(plate);
  store.set(RECENTS_KEY, list.slice(0, 6));
}

// A bus-shaped marker rather than Leaflet's default pin — a pin means "place", this bus moves.
const busIcon = L.divIcon({
  className: 'bus-marker',
  html: `<span class="bus-marker-dot"></span>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export function render(root, params = {}) {
  const recents = store.get(RECENTS_KEY, []);
  const initial = (params.plate || recents[0] || '').toUpperCase();

  root.innerHTML = `
    <section class="map-wrap">
      <div id="track-map"></div>
    </section>

    <section class="track-card">
      <div class="hero-top">
        <span class="chip chip-status" id="hero-status">Idle</span>
        <span class="hero-plate" id="hero-plate">—</span>
      </div>
      <div class="hero-eta" style="color: var(--text);">
        <span class="hero-eta-num" id="hero-eta-num" style="color: var(--text);">--</span>
        <span class="hero-eta-unit" id="hero-eta-unit" style="color: var(--text-dim);"></span>
      </div>
      <div class="hero-sub" id="hero-sub" style="color: var(--text-dim); opacity: 1;">Enter a plate to track it live</div>
    </section>

    <section class="searchbar">
      <input id="plate-input" class="plate-input" type="text" autocapitalize="characters"
        placeholder="GJ-18-ZT-1255" value="${esc(initial)}" />
      <button id="track-btn" class="track-btn" type="button">Track</button>
    </section>

    ${recents.length ? `
      <section class="quiet-list">
        <span class="quiet-list-label">Recent</span>
        ${recents.map((p) => `
          <button class="quiet-row" data-plate="${esc(p)}" type="button">
            <span class="quiet-row-icon">${icon('bus', 16)}</span><span>${esc(p)}</span>
          </button>`).join('')}
      </section>` : ''}
  `;

  const el = {
    status: root.querySelector('#hero-status'),
    plate: root.querySelector('#hero-plate'),
    etaNum: root.querySelector('#hero-eta-num'),
    etaUnit: root.querySelector('#hero-eta-unit'),
    sub: root.querySelector('#hero-sub'),
    input: root.querySelector('#plate-input'),
    trackBtn: root.querySelector('#track-btn'),
  };

  const map = L.map('track-map', { zoomControl: false, attributionControl: false }).setView([22.3, 71.2], 7);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    maxZoom: 19, subdomains: 'abcd',
  }).addTo(map);
  let marker = null;
  let followMap = true;
  map.on('dragstart', () => { followMap = false; });

  const fixes = [];
  let timer = null;

  function setChip(tone, text) {
    el.status.dataset.tone = tone;
    el.status.textContent = text;
  }

  function renderFix() {
    if (!fixes.length) return;
    const last = fixes[fixes.length - 1];
    const ageS = Math.round((Date.now() - last.at) / 1000);

    if (!marker) {
      marker = L.marker([last.lat, last.lng], { icon: busIcon }).addTo(map);
      map.setView([last.lat, last.lng], 14);
    } else {
      marker.setLatLng([last.lat, last.lng]);
      if (followMap) map.panTo([last.lat, last.lng]);
    }

    if (fixes.length >= 2) {
      const prev = fixes[fixes.length - 2];
      const km = haversineKm(prev, last);
      const hrs = (last.at - prev.at) / 3600000;
      const kmh = hrs > 0 ? km / hrs : 0;
      el.etaNum.textContent = kmh < 3 ? '0' : String(Math.round(kmh));
      el.etaUnit.textContent = kmh < 3 ? 'km/h · stopped' : 'km/h';
    } else {
      el.etaNum.textContent = '—';
      el.etaUnit.textContent = 'reading speed…';
    }

    setChip(ageS < 40 ? 'good' : 'warn', ageS < 40 ? 'LIVE' : `${ageS}s old`);
    const nextStop = clean(last.nextStop);
    el.sub.textContent = nextStop ? `Towards ${nextStop} · updated ${ageS}s ago` : `Updated ${ageS}s ago`;
  }

  async function poll(plate) {
    const { ok, status, data } = await api.vehicle(plate);
    if (!ok) {
      if (status === 404) {
        setChip('bad', 'NOT RUNNING');
        el.etaNum.textContent = '--'; el.etaUnit.textContent = '';
        el.sub.textContent = 'This plate has no active trip right now';
      } else if (status === 400) {
        setChip('bad', 'INVALID');
        el.sub.textContent = 'That doesn’t look like a plate number';
      } else {
        setChip('warn', 'UNAVAILABLE');
        el.sub.textContent = 'Can’t reach the server right now';
      }
      return;
    }
    if (!isFinite(data.lat) || !isFinite(data.lng)) return;
    fixes.push({ lat: data.lat, lng: data.lng, at: Date.now(), nextStop: data.nextStop });
    if (fixes.length > 6) fixes.shift();
    renderFix();
  }

  function track(rawPlate) {
    const plate = rawPlate.trim().toUpperCase();
    if (!plate) return;
    fixes.length = 0;
    followMap = true;
    if (marker) { map.removeLayer(marker); marker = null; }
    el.plate.textContent = plate;
    setChip('warn', 'LOADING');
    el.etaNum.textContent = '--'; el.etaUnit.textContent = '';
    el.sub.textContent = 'Fetching position…';
    clearInterval(timer);
    poll(plate);
    timer = setInterval(() => poll(plate), POLL_MS);
    rememberPlate(plate);
  }

  el.trackBtn.addEventListener('click', () => track(el.input.value));
  el.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') track(el.input.value); });
  root.querySelectorAll('[data-plate]').forEach((btn) => {
    btn.addEventListener('click', () => { el.input.value = btn.dataset.plate; track(btn.dataset.plate); });
  });

  if (initial) track(initial);

  return () => { clearInterval(timer); map.remove(); };
}
