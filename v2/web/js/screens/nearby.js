import { api } from '../api.js';
import { esc } from '../ui.js';
import { icon } from '../icons.js';

export function render(root, params = {}, navigate) {
  root.innerHTML = `
    <section class="hero" style="min-height: auto; padding: var(--space-3);">
      <div class="hero-top" style="justify-content:flex-start; gap: var(--space-2);">
        ${icon('nearby', 22)}
        <span class="hero-sub" style="opacity:1; font-size:15px;">Find stops around you</span>
      </div>
    </section>
    <section class="section-block">
      <button class="btn-primary" id="locate-btn" type="button">Use my location</button>
    </section>
    <section class="section-block" id="results">
      <div class="placeholder-panel">
        <span class="tile-icon">${icon('nearby', 28)}</span>
        We'll use your location once — never stored, never sent anywhere else.
      </div>
    </section>
  `;

  const results = root.querySelector('#results');

  async function load(lat, lng) {
    results.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
      </div>`;
    const { ok, data } = await api.nearby(lat, lng);
    if (!ok || !Array.isArray(data) || !data.length) {
      results.innerHTML = `<div class="empty-state">No stops found nearby.</div>`;
      return;
    }
    results.innerHTML = `
      <h2 class="section-title">Nearest stops</h2>
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${data.slice(0, 20).map((s) => `
          <button class="station-row" data-id="${esc(s.id)}" data-name="${esc(s.name)}" type="button" style="width:100%; border:none;">
            <span class="station-name">${esc(s.name)}</span>
            <span class="station-dist">${isFinite(s.distanceKm) ? s.distanceKm.toFixed(1) + ' km' : ''}</span>
          </button>`).join('')}
      </div>`;
    results.querySelectorAll('[data-id]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('routes', {
        from: { id: btn.dataset.id, name: btn.dataset.name },
      }));
    });
  }

  root.querySelector('#locate-btn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      results.innerHTML = `<div class="empty-state">Location isn't available on this device.</div>`;
      return;
    }
    results.innerHTML = `<div class="empty-state">Locating…</div>`;
    navigator.geolocation.getCurrentPosition(
      (pos) => load(pos.coords.latitude, pos.coords.longitude),
      () => { results.innerHTML = `<div class="empty-state">Couldn't get your location. Check permissions.</div>`; },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  });
}
