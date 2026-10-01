/* ST Tracker service worker.
 *
 * Live data is never cached — a stale bus position is worse than no bus position.
 * The shell is precached so the app opens instantly and still renders (with its offline
 * copy of the last tracked bus) when the network is gone.
 */

const VERSION = 'v3.2.35';
const SHELL = `st-shell-${VERSION}`;
const TILES_CACHE = 'st-tiles-v2';
// No storage cap — let the browser/OS manage quota. Users can clear via Settings > Map Cache.

const SHELL_FILES = [
  './',
  'index.html',
  'privacy.html',
  'styles.css',
  'manifest.webmanifest',
  'vendor/leaflet.js',
  'vendor/leaflet.css',
  'vendor/pwa-install/pwa-install.bundle.js',
  'vendor/morphicons/dom.js',
  'vendor/morphicons/spring.js',
  'vendor/morphicons/normalize.js',
  'bundle.js',
  'icons/icon.svg',
  'icons/gsrtc-logo.png',
  'icons/icon-192.png',
  'icons/badge-96.png',
  'icons/apple-touch-icon.png',
  'icons/map-standard.png',
  'icons/map-detailed.png',
  'icons/map-satellite.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // addAll is all-or-nothing; add individually so one 404 cannot break the install.
    await Promise.all(SHELL_FILES.map((f) => cache.add(f).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k !== TILES_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Live API and Admin Dashboard: network only. Never serve cached data or intercept.
  if (url.origin === self.location.origin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin'))) return;

  // Navigations: cached shell first, revalidated in the background.
  const isAppDocument = url.origin === self.location.origin
    && (url.pathname === '/' || url.pathname === '/index.html');

  if (request.mode === 'navigate') {
    if (isAppDocument) {
      event.respondWith((async () => {
        const cache = await caches.open(SHELL);
        const cached = await cache.match('index.html');
        // Clone up front: the original `cached` is handed to the page below, and once the page
        // has read its body it can no longer be cloned for the comparison.
        const cachedCopy = cached ? cached.clone() : null;
        const revalidate = fetch('index.html', { cache: 'no-cache' })
          .then(async (net) => {
            if (net.ok) {
              // This compared ETags, which sounds right and was dead in production: Cloudflare
              // rewrites HTML responses (it injects its own speculation-rules tag) and drops the
              // ETag when it does, so both sides read null, `changed` was always false, and
              // SHELL_UPDATED never fired once. Compare the build stamp the shell points at
              // instead — that is the thing that actually decides whether the app code changed,
              // and it survives any amount of edge rewriting.
              const forCache = net.clone();
              const after = await net.clone().text().catch(() => '');
              const before = cachedCopy ? await cachedCopy.text().catch(() => '') : '';
              const stamp = (html) => (html.match(/bundle\.js\?v=([\d.]+)/) || [])[1] || '';
              const changed = Boolean(before && after && stamp(before) && stamp(after)
                && stamp(before) !== stamp(after));
              await cache.put('index.html', forCache);
              if (changed) {
                const clients = await self.clients.matchAll({ type: 'window' });
                for (const client of clients) {
                  client.postMessage({ type: 'SHELL_UPDATED' });
                }
              }
            }
            return net;
          })
          .catch(() => null);
        return cached || (await revalidate) || (await caches.match('./')) || Response.error();
      })());
      return;
    }
    // Other same-origin navigations (e.g. /privacy.html, precached in SHELL_FILES):
    // Try network first, falling back to precached shell file if offline.
    if (url.origin === self.location.origin) {
      event.respondWith(
        fetch(request).catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const shellCache = await caches.open(SHELL);
          const fallback = await shellCache.match(url.pathname.replace(/^\//, ''));
          return fallback || (await shellCache.match('index.html')) || Response.error();
        })
      );
      return;
    }
    return;
  }

  if (url.origin === self.location.origin) {
    // Vendor libraries (/vendor/*) are immutable and should always be cache-first
    if (url.pathname.startsWith('/vendor/')) {
      event.respondWith(cacheFirst(request));
      return;
    }
    // App code (JS/CSS/manifest): Stale-While-Revalidate so app opens instantly without cellular network stall
    const isCode = /\.(js|mjs|css|webmanifest)$/.test(url.pathname);
    event.respondWith(isCode ? staleWhileRevalidate(request) : cacheFirst(request));
    return;
  }

  // Cross-origin map tiles (CARTO, Esri & Google): cache-first with bounded LRU size.
  // All providers return Access-Control-Allow-Origin: * so responses are NOT opaque when requested with CORS.
  const isMapTile = url.hostname.includes('basemaps.cartocdn.com')
    || url.hostname.includes('arcgisonline.com')
    || /^mt[0-3]?\.google\.com$/.test(url.hostname);

  if (isMapTile) {
    event.respondWith(tileCacheFirst(request));
  }
});

/** App code: serve from cache instantly, revalidate and refresh cache in background. */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);

  return cached || (await fetchPromise) || Response.error();
}

/** Images and vendor bundles: serve instantly, refresh quietly in the background. */
async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  } catch {
    return hit || Response.error();
  }
}

/** Map tiles: serve from cache instantly, fetch and store on miss. No storage cap applied. */
async function tileCacheFirst(request) {
  const cache = await caches.open(TILES_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok) {
      const copy = res.clone();
      cache.put(request, copy).catch(() => {});
    }
    return res;
  } catch {
    return hit || Response.error();
  }
}

/* ------------------------------------------------------------------ push */
/**
 * Vibration patterns, in ms.
 *
 * A copy of VIBRATE in web/js/chime.js — a classic service worker cannot import a module, and
 * making this one a module worker to share two arrays would cost more than it saves. Change
 * both together; chime.js is the one that explains why the shapes are what they are.
 *
 * This is the only part of how a push notification announces itself that a site may choose.
 * The Notification API has no `sound`: an early draft had one, it never shipped anywhere, and
 * a background notification therefore plays whatever sound the OS has for the browser.
 */
const VIBRATE = {
  approaching: [90, 50, 90, 50, 200],
  departed: [200, 90, 90, 50, 90],
  // Deliberately unlike either rider pattern: three long pulses, so the owner can tell an
  // operational alert from a bus alert without taking the phone out.
  ops: [300, 120, 300, 120, 300],
};

/**
 * An arrival alert, delivered whether or not the app is open. `userVisibleOnly` was promised
 * at subscribe time, so every push must show something — a silent one would have the
 * subscription revoked by the browser.
 */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* fall through to defaults */ }

  const title = data.title || 'Your bus is approaching';
  /*
   * An operational alert is not a rider alert. It is addressed to the owner, it stays on screen
   * until it is looked at, and a repeat replaces the one before it rather than stacking — being
   * told six times that the API is still down is how a pager gets muted. `renotify` is on so a
   * genuinely new state still buzzes despite reusing the tag.
   */
  const options = {
    body: data.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    tag: data.tag || (data.plate ? `st-${data.plate}` : 'st-alert'),
    renotify: Boolean(data.ops),
    requireInteraction: Boolean(data.requireInteraction),
    data: { url: data.url || './' },
  };
  if (!data.silent) {
    options.vibrate = VIBRATE[data.kind] || VIBRATE.approaching;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

/** Focus an already-open tab rather than piling up new ones. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || './';
  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientList) {
      if ('focus' in client) {
        if ('navigate' in client) await client.navigate(target).catch(() => {});
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
