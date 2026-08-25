import { store } from '../store.js';

const THEME_KEY = 'theme'; // 'auto' | 'light' | 'dark'

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light') root.setAttribute('data-theme', 'light');
  else if (theme === 'dark') root.setAttribute('data-theme', 'dark');
  else root.removeAttribute('data-theme');
}

export function render(root) {
  const theme = store.get(THEME_KEY, 'auto');

  root.innerHTML = `
    <section class="section-block">
      <h2 class="section-title">Appearance</h2>
      <div class="settings-row">
        <span class="settings-label">Theme</span>
        <div class="seg" id="theme-seg">
          <button data-v="auto" class="${theme === 'auto' ? 'is-active' : ''}">Auto</button>
          <button data-v="light" class="${theme === 'light' ? 'is-active' : ''}">Light</button>
          <button data-v="dark" class="${theme === 'dark' ? 'is-active' : ''}">Dark</button>
        </div>
      </div>
    </section>

    <section class="section-block">
      <h2 class="section-title">Your data</h2>
      <div class="settings-row">
        <div>
          <div class="settings-label">Saved commute &amp; recents</div>
          <div class="settings-sub">Stored only on this device, nothing sent anywhere.</div>
        </div>
        <button class="track-btn" id="clear-btn" style="padding: 8px 16px; font-size: 13px;">Clear</button>
      </div>
    </section>

    <section class="section-block">
      <h2 class="section-title">About</h2>
      <div class="note-card">
        ST Tracker Beta is an experimental redesign, built and torn down freely. The main app
        stays at <a class="link-row" href="https://tracker.shivrajsinh.in" target="_blank" rel="noopener">tracker.shivrajsinh.in</a>
        and is unaffected by anything here. Same live GSRTC data underneath both.
      </div>
    </section>
  `;

  root.querySelector('#theme-seg').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-v]');
    if (!btn) return;
    store.set(THEME_KEY, btn.dataset.v);
    applyTheme(btn.dataset.v);
    root.querySelectorAll('#theme-seg button').forEach((b) => b.classList.toggle('is-active', b === btn));
  });

  root.querySelector('#clear-btn').addEventListener('click', () => {
    store.remove('commute');
    store.remove('recentPlates');
    render(root);
  });
}
