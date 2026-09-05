/* Microsoft Clarity — session replay and heatmaps, added at the owner's direction.
 *
 * The snippet Microsoft gives you is an inline <script>. It is a module here instead, because
 * this origin's `script-src` has no 'unsafe-inline' and should not gain one: the app writes
 * upstream strings into innerHTML in a lot of places, `esc()` is the first line of defence
 * against that and the CSP is the second. An external module needs neither an exception nor a
 * nonce — and a nonce is not available anyway, since the service worker caches index.html and
 * a per-response nonce would go stale inside the cached shell.
 *
 * What this is, stated plainly because it is more than analytics: Clarity records a replayable
 * session — pointer movement, taps, scrolling and the DOM as it changed — not just a count of
 * screen views. `web/privacy.html` says so. The two must not drift apart.
 */

const CLARITY_ID = 'ydmb4inhoz';

let started = false;

export function init() {
  // The id is a fixed literal, but the test keeps a mistyped or emptied constant from
  // injecting a broken path into a script src.
  if (started || !/^[a-z0-9]+$/i.test(CLARITY_ID)) return;
  started = true;

  // Clarity's own bootstrap, unpacked from the minified snippet rather than eval'd.
  window.clarity = window.clarity || function clarity(...args) {
    (window.clarity.q = window.clarity.q || []).push(args);
  };

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.clarity.ms/tag/${CLARITY_ID}`;
  // Never block boot on a third-party tag: a blocked or failed load must be a no-op, not an
  // unhandled error on the console of every rider running a tracker blocker.
  s.onerror = () => { /* blocked or offline — the app does not depend on it */ };
  document.head.appendChild(s);
}
