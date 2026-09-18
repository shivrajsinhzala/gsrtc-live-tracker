/*
 * Direct-sold sponsor banner.
 *
 * Not AdSense and deliberately separate from js/ads.js: this is an image and a link the owner
 * sold to a local business, served from our own server, counted by our own server. One banner
 * at the top of the screens, clearly tagged "Sponsored" so it is never mistaken for content or
 * for a Google unit, with a house "advertise here" state when no slot is sold so the empty
 * inventory sells itself.
 */

import { $, esc } from './ui.js';
import { t } from './i18n.js';

const EL = 'sponsor-banner';

/** One impression per banner per app load — enough to prove a slot, honest about what a view is. */
const seen = new Set();

const isFounders = () => typeof document !== 'undefined'
  && document.documentElement.dataset.edition === 'founders';

function beacon(id) {
  if (seen.has(id)) return;
  seen.add(id);
  const body = JSON.stringify({ id });
  try {
    if (navigator.sendBeacon?.('/api/sponsor/impression', new Blob([body], { type: 'application/json' }))) return;
  } catch { /* fall through to fetch */ }
  fetch('/api/sponsor/impression', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true,
  }).catch(() => {});
}

function paintSponsor(el, s) {
  el.innerHTML = `
    <a class="sponsor-link" href="${esc(s.click)}" target="_blank" rel="noopener nofollow sponsored"
       aria-label="${esc(t('sponsorAria', { name: s.name }))}">
      <img class="sponsor-img" src="${esc(s.image)}" alt="${esc(s.name)}" loading="lazy" decoding="async">
      <span class="sponsor-tag">${esc(t('sponsorTag'))}</span>
    </a>`;
  el.hidden = false;
  // An image that fails to load must not leave a broken box on every screen.
  const img = el.querySelector('.sponsor-img');
  if (img) {
    img.addEventListener('error', () => { el.hidden = true; el.innerHTML = ''; }, { once: true });
    img.addEventListener('load', () => beacon(s.id), { once: true });
    if (img.complete && img.naturalWidth) beacon(s.id);
  }
}

function paintHouse(el, h) {
  el.innerHTML = `
    <a class="sponsor-link sponsor-house" href="${esc(h.url)}" target="_blank" rel="noopener">
      <span class="sponsor-house-text">${esc(h.label || t('sponsorAdvertise'))}</span>
      <span class="sponsor-house-cta">${esc(t('sponsorAdvertiseCta'))}</span>
    </a>`;
  el.hidden = false;
}

/**
 * Fetch and show the banner for a screen.
 *
 * Failures are silent and end in a hidden banner: a sponsor slot is the last thing that should
 * ever be able to break a rider's screen, so anything unexpected just means no banner.
 */
export async function show(screen = 'all') {
  const el = $(`#${EL}`);
  if (!el) return;
  if (isFounders()) { el.hidden = true; return; }
  try {
    const res = await fetch(`/api/sponsor?screen=${encodeURIComponent(screen)}`);
    if (!res.ok) { el.hidden = true; return; }
    const d = await res.json();
    if (d && d.image && d.click) return paintSponsor(el, d);
    if (d && d.house && d.url) return paintHouse(el, d);
    el.hidden = true; el.innerHTML = '';
  } catch { el.hidden = true; }
}

/** Repaint the dictionary-driven text (the house CTA) after a language switch. */
export function relabel() {
  const el = $(`#${EL}`);
  if (el && !el.hidden) { /* re-fetch keeps it correct with no state to track */ show(document.documentElement.dataset.screen || 'all'); }
}
