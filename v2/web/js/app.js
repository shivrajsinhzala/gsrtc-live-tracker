// ST Tracker v2 (beta) — home screen only, for now.
//
// Deliberately honest about what the raw upstream gives us: a single position fixes, and
// Status/NextLocation/ETA are almost always "N/A" in practice (v1 learned this the hard way —
// see insight.js). So the hero shows a real, derivable number — speed from two consecutive
// fixes — rather than inventing an ETA the data can't support.

const POLL_MS = 15000;
const fixes = []; // { lat, lng, at }
let timer = null;

const el = {
  status: document.getElementById('hero-status'),
  plate: document.getElementById('hero-plate'),
  etaNum: document.getElementById('hero-eta-num'),
  etaUnit: document.getElementById('hero-eta-unit'),
  sub: document.getElementById('hero-sub'),
  input: document.getElementById('plate-input'),
  trackBtn: document.getElementById('track-btn'),
};

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function setChip(tone, text) {
  el.status.dataset.tone = tone;
  el.status.textContent = text;
}

function render() {
  if (!fixes.length) return;
  const last = fixes[fixes.length - 1];
  const ageS = Math.round((Date.now() - last.at) / 1000);

  if (fixes.length >= 2) {
    const prev = fixes[fixes.length - 2];
    const km = haversineKm(prev, last);
    const hrs = (last.at - prev.at) / 3600000;
    const kmh = hrs > 0 ? km / hrs : 0;
    if (kmh < 3) {
      el.etaNum.textContent = '0';
      el.etaUnit.textContent = 'km/h · stopped';
    } else {
      el.etaNum.textContent = String(Math.round(kmh));
      el.etaUnit.textContent = 'km/h';
    }
  } else {
    el.etaNum.textContent = '—';
    el.etaUnit.textContent = 'reading speed…';
  }

  setChip(ageS < 40 ? 'good' : 'warn', ageS < 40 ? 'LIVE' : `${ageS}s old`);
  el.sub.textContent = `${last.lat.toFixed(4)}, ${last.lng.toFixed(4)} · updated ${ageS}s ago`;
}

async function poll(plate) {
  try {
    const res = await fetch(`/api/vehicle?plate=${encodeURIComponent(plate)}`);
    if (res.status === 404) {
      setChip('bad', 'NOT RUNNING');
      el.etaNum.textContent = '--';
      el.etaUnit.textContent = '';
      el.sub.textContent = 'This plate has no active trip right now';
      return;
    }
    if (!res.ok) {
      setChip('warn', 'UNAVAILABLE');
      el.sub.textContent = 'The operator is not responding right now';
      return;
    }
    const data = await res.json();
    if (!isFinite(data.lat) || !isFinite(data.lng)) return;
    fixes.push({ lat: data.lat, lng: data.lng, at: Date.now() });
    if (fixes.length > 6) fixes.shift();
    render();
  } catch {
    setChip('warn', 'OFFLINE');
    el.sub.textContent = 'Can\'t reach the server';
  }
}

function track(plate) {
  plate = plate.trim().toUpperCase();
  if (!plate) return;
  fixes.length = 0;
  el.plate.textContent = plate;
  setChip('warn', 'LOADING');
  el.etaNum.textContent = '--';
  el.etaUnit.textContent = '';
  el.sub.textContent = 'Fetching position…';
  clearInterval(timer);
  poll(plate);
  timer = setInterval(() => poll(plate), POLL_MS);
}

el.trackBtn.addEventListener('click', () => track(el.input.value));
el.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') track(el.input.value); });

document.querySelectorAll('.tile, .tab').forEach((node) => {
  node.addEventListener('click', () => {
    const name = node.dataset.tile || node.dataset.tab;
    if (name === 'track') return el.input.focus();
    if (name === 'home') return;
    // Everything else is a stub in this first slice — a real placeholder beats a dead button.
    alert(`${name[0].toUpperCase()}${name.slice(1)} is coming soon in the beta.`);
  });
});

track(el.input.value);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
