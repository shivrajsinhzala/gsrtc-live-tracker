import { esc } from '../ui.js';
import { icon } from '../icons.js';
import { store } from '../store.js';

export function render(root, params = {}, navigate) {
  const commute = store.get('commute', null);
  const recents = store.get('recentPlates', []);

  root.innerHTML = `
    ${commute ? `
      <section class="hero" id="commute-card">
        <div class="hero-top">
          <span class="chip chip-status" data-tone="good">YOUR COMMUTE</span>
        </div>
        <div class="hero-eta" style="font-size: 22px; align-items: center;">
          <span style="font-size: 22px; font-weight: 900;">${esc(commute.from.name)}</span>
        </div>
        <div class="hero-sub">to ${esc(commute.to.name)} · tap to see today's buses</div>
      </section>
    ` : `
      <section class="hero">
        <div class="hero-sub" style="opacity:1; font-size: 16px; font-weight: 700;">
          Set up your commute to see it here every time you open the app.
        </div>
      </section>
    `}

    <section class="grid" aria-label="Quick actions">
      <button class="tile" data-tone="track" data-go="track"><span class="tile-icon">${icon('track', 24)}</span><span class="tile-label">Track a bus</span></button>
      <button class="tile" data-tone="routes" data-go="routes"><span class="tile-icon">${icon('routes', 24)}</span><span class="tile-label">Routes</span></button>
      <button class="tile" data-tone="nearby" data-go="nearby"><span class="tile-icon">${icon('nearby', 24)}</span><span class="tile-label">Nearby</span></button>
      <button class="tile" data-tone="you" data-go="you"><span class="tile-icon">${icon('bell', 24)}</span><span class="tile-label">Settings</span></button>
    </section>

    ${recents.length ? `
      <section class="section-block">
        <h2 class="section-title">Recently tracked</h2>
        <div class="grid" style="grid-template-columns: repeat(3, 1fr);">
          ${recents.slice(0, 3).map((p) => `
            <button class="tile" data-tone="track" data-plate="${esc(p)}">
              <span class="tile-icon">${icon('bus', 22)}</span>
              <span class="tile-label">${esc(p)}</span>
            </button>`).join('')}
        </div>
      </section>` : ''}

    <section class="section-block">
      <h2 class="section-title">What's new in the beta</h2>
      <div class="note-card">
        A from-scratch redesign of ST Tracker, built to try out new ideas without touching the
        live app. Live plate tracking, station search, timetables and nearby stops all pull
        real data from the same operator feed as the main app.
      </div>
    </section>
  `;

  root.querySelector('#commute-card')?.addEventListener('click', () => {
    navigate('routes', { from: commute.from, to: commute.to });
  });
  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.go));
  });
  root.querySelectorAll('[data-plate]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('track', { plate: btn.dataset.plate }));
  });
}
