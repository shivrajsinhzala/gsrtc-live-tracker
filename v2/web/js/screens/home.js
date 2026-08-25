import { esc } from '../ui.js';
import { icon } from '../icons.js';
import { store } from '../store.js';

// One primary action, not four equal tiles — Zepto's own critiqued mistake is opening to
// several same-weight modes at once. Everything else here stays quiet on purpose.
export function render(root, params = {}, navigate) {
  const commute = store.get('commute', null);
  const recents = store.get('recentPlates', []);

  root.innerHTML = `
    <section class="hero" id="primary-action">
      ${commute ? `
        <div class="hero-top"><span class="chip chip-status" data-tone="good">YOUR COMMUTE</span></div>
        <div class="hero-eta" style="font-size: 26px;">
          <span style="font-size: 26px; font-weight: 800;">${esc(commute.from.name)} → ${esc(commute.to.name)}</span>
        </div>
        <div class="hero-sub">Tap to see today's buses</div>
      ` : `
        <div class="hero-top"><span class="chip chip-status">GET STARTED</span></div>
        <div class="hero-eta" style="font-size: 22px;">
          <span style="font-size: 22px; font-weight: 800;">Where are you headed?</span>
        </div>
        <div class="hero-sub">Search two stations to save it as your commute</div>
      `}
    </section>

    ${recents.length ? `
      <section class="quiet-list">
        <span class="quiet-list-label">Recently tracked</span>
        ${recents.slice(0, 3).map((p) => `
          <button class="quiet-row" data-plate="${esc(p)}" type="button">
            <span class="quiet-row-icon">${icon('bus', 16)}</span>
            <span>${esc(p)}</span>
          </button>`).join('')}
      </section>` : ''}

    <section class="quiet-list">
      <button class="quiet-row" data-go="track" type="button"><span class="quiet-row-icon">${icon('track', 16)}</span><span>Track a specific bus</span></button>
      <button class="quiet-row" data-go="nearby" type="button"><span class="quiet-row-icon">${icon('nearby', 16)}</span><span>Find stops near me</span></button>
      <button class="quiet-row" data-go="you" type="button"><span class="quiet-row-icon">${icon('bell', 16)}</span><span>Settings</span></button>
    </section>

    <section class="section-block">
      <div class="note-card">
        A from-scratch redesign of ST Tracker, built to try out new ideas without touching the
        live app. Same live GSRTC data underneath both.
      </div>
    </section>
  `;

  root.querySelector('#primary-action').addEventListener('click', () => {
    if (commute) navigate('routes', { from: commute.from, to: commute.to });
    else navigate('routes');
  });
  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); navigate(btn.dataset.go); });
  });
  root.querySelectorAll('[data-plate]').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); navigate('track', { plate: btn.dataset.plate }); });
  });
}
