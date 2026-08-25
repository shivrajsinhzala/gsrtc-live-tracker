import { icon } from './icons.js';
import { render as renderHome } from './screens/home.js';
import { render as renderTrack } from './screens/track.js';
import { render as renderRoutes } from './screens/routes.js';
import { render as renderNearby } from './screens/nearby.js';
import { render as renderSettings, applyTheme } from './screens/settings.js';
import { store } from './store.js';

const SCREENS = {
  home: renderHome,
  track: renderTrack,
  routes: renderRoutes,
  nearby: renderNearby,
  you: renderSettings,
};

const screenEl = document.getElementById('screen');
const tabs = [...document.querySelectorAll('.tab')];
let unmount = null;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, qs] = raw.split('?');
  const params = {};
  if (qs) new URLSearchParams(qs).forEach((v, k) => { params[k] = v; });
  return { name: SCREENS[name] ? name : 'home', params };
}

function navigate(name, params = {}) {
  const qs = new URLSearchParams(params).toString();
  location.hash = `/${name}${qs ? `?${qs}` : ''}`;
}

function mount() {
  const { name, params } = parseHash();
  if (typeof unmount === 'function') unmount();
  screenEl.innerHTML = '';
  const result = SCREENS[name](screenEl, params, navigate);
  unmount = typeof result === 'function' ? result : null;
  tabs.forEach((t) => t.classList.toggle('is-active', t.dataset.tab === name));
  window.scrollTo(0, 0);
}

tabs.forEach((btn) => {
  const iconSlot = btn.querySelector('.tab-icon');
  iconSlot.innerHTML = icon(btn.dataset.tab === 'you' ? 'you' : btn.dataset.tab, 22);
  btn.addEventListener('click', () => navigate(btn.dataset.tab));
});

window.addEventListener('hashchange', mount);
applyTheme(store.get('theme', 'auto'));
mount();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
