import { api } from '../api.js';
import { esc, attachAutocomplete } from '../ui.js';
import { icon } from '../icons.js';
import { store } from '../store.js';

const COMMUTE_KEY = 'commute';

function render12h(ampm) {
  return ampm || '—';
}

export function render(root, params = {}, navigate) {
  const saved = store.get(COMMUTE_KEY, null);
  const from = params.from || saved?.from || null;
  const to = params.to || saved?.to || null;

  root.innerHTML = `
    <section class="section-block">
      <div class="route-pair">
        <div class="field">
          <span class="field-label">From</span>
          <input id="from-input" class="field-input" type="text" placeholder="Search a station" value="${esc(from?.name || '')}" />
          <div class="suggest" id="from-suggest" hidden></div>
        </div>
        <button class="swap-btn" id="swap-btn" type="button" aria-label="Swap">${icon('routes', 18)}</button>
        <div class="field">
          <span class="field-label">To</span>
          <input id="to-input" class="field-input" type="text" placeholder="Search a station" value="${esc(to?.name || '')}" />
          <div class="suggest" id="to-suggest" hidden></div>
        </div>
      </div>
    </section>

    <section class="section-block">
      <button class="btn-primary" id="search-btn" type="button">Search buses</button>
    </section>

    <section class="section-block" id="results">
      <div class="placeholder-panel">
        <span class="tile-icon">${icon('routes', 28)}</span>
        Pick where you're starting and where you're headed to see today's buses.
      </div>
    </section>
  `;

  const state = { from, to };
  const fromInput = root.querySelector('#from-input');
  const toInput = root.querySelector('#to-input');
  const results = root.querySelector('#results');

  const fromAuto = attachAutocomplete(
    fromInput, root.querySelector('#from-suggest'),
    async (q) => (await api.stations(q)).data || [],
    (s) => { state.from = s; },
  );
  const toAuto = attachAutocomplete(
    toInput, root.querySelector('#to-suggest'),
    async (q) => (await api.stations(q)).data || [],
    (s) => { state.to = s; },
  );

  root.querySelector('#swap-btn').addEventListener('click', () => {
    [state.from, state.to] = [state.to, state.from];
    fromAuto.setValue(state.from?.name, state.from?.id);
    toAuto.setValue(state.to?.name, state.to?.id);
  });

  async function search() {
    if (!state.from?.id || !state.to?.id) {
      results.innerHTML = `<div class="empty-state">Pick a station on both sides first.</div>`;
      return;
    }
    results.innerHTML = `
      <div class="flow" style="display:flex; flex-direction:column; gap:10px;">
        <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
      </div>`;

    store.set(COMMUTE_KEY, { from: state.from, to: state.to });

    const { ok, data } = await api.timetable(state.from.id, state.to.id);
    if (!ok || !Array.isArray(data)) {
      results.innerHTML = `<div class="empty-state">Couldn't reach the operator. Try again.</div>`;
      return;
    }
    if (!data.length) {
      results.innerHTML = `<div class="empty-state">No buses found on this route today.</div>`;
      return;
    }

    results.innerHTML = `
      <h2 class="section-title">${data.length} buses today</h2>
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${data.slice(0, 40).map((r) => `
          <button class="result-card" data-plate="${esc(r.plate)}" type="button" style="text-align:left; width:100%;">
            <span class="result-time">${esc(render12h(r.departure))}</span>
            <span class="result-main">
              <span class="result-route">${esc(r.route || 'GSRTC service')}</span>
              <span class="result-plate">${esc(r.plate)}</span>
            </span>
            ${r.running ? '<span class="chip" data-tone="good" style="flex-shrink:0;">LIVE</span>' : ''}
          </button>`).join('')}
      </div>`;

    results.querySelectorAll('[data-plate]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('track', { plate: btn.dataset.plate }));
    });
  }

  root.querySelector('#search-btn').addEventListener('click', search);
  if (state.from?.id && state.to?.id) search();
}
