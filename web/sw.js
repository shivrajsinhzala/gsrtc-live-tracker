/* ST Tracker service worker.
 *
 * Live data is never cached — a stale bus position is worse than no bus position.
 * The shell is precached so the app opens instantly and still renders (with its offline
 * copy of the last tracked bus) when the network is gone.
 */

const VERSION = 'v2.2.2';
const SHELL = `st-shell-${VERSION}`;
const TILES_CACHE = 'st-tiles-v2';
const MAX_TILE_BYTES = 100 * 1024 * 1024;   // 100 MB max map tile storage cap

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
  'js/app.js',
  'js/ads.js',
  'js/api.js',
  'js/alerts.js',
  'js/chime.js',
  'js/events.js',
  'js/helpline.js',
  'js/home.js',
  'js/i18n.js',
  'js/permissions.js',
  'js/push.js',
  'js/install.js',
  'js/ga.js',
  'js/clarity.js',
  'js/icons.js',
  'js/insight.js',
  'js/map.js',
  'js/nearby.js',
  'js/routemap.js',
  'js/routes.js',
  'js/settings.js',
  'js/stats.js',
  'js/status.js',
  'js/haptics.js',
  'js/services.js',
  'js/feedback.js',
  'js/store.js',
  'js/tour.js',
  'js/track.js',
  'js/trip.js',
  'js/ui.js',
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
        const revalidate = fetch('index.html', { cache: 'no-cache' })
          .then((net) => { if (net.ok) cache.put('index.html', net.clone()); return net; })
          .catch(() => null);
        return cached || (await revalidate) || (await caches.match('./')) || Response.error();
      })());
    }
    // Any other navigation (e.g. /privacy.html) is left directly to the network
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

/** Map tiles: serve from cache instantly, fetch and store on miss, bounded to 100MB. */
async function tileCacheFirst(request) {
  const cache = await caches.open(TILES_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (res.ok) {
      const copy = res.clone();
      cache.put(request, copy).then(() => scheduleTileCacheTrim(cache, MAX_TILE_BYTES)).catch(() => {});
    }
    return res;
  } catch {
    return hit || Response.error();
  }
}

let trimScheduled = false;
function scheduleTileCacheTrim(cache, maxBytes) {
  if (trimScheduled) return;
  trimScheduled = true;
  setTimeout(async () => {
    trimScheduled = false;
    try {
      await trimTileCache(cache, maxBytes);
    } catch {}
  }, 4000);
}

/** Keep map tile cache bounded to 100MB to prevent storage bloat. */
async function trimTileCache(cache, maxBytes) {
  try {
    const keys = await cache.keys();
    // Quick escape: under 1,000 tiles is well below 100MB
    if (keys.length < 1000) return;

    let totalBytes = 0;
    const items = [];
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const cl = Number(res.headers.get('content-length'));
      const size = cl && !isNaN(cl) ? cl : 20480;
      totalBytes += size;
      items.push({ req, size });
    }

    if (totalBytes > maxBytes) {
      // Trim oldest tiles down to 85MB to avoid continuous trimming on subsequent requests
      let target = totalBytes - (maxBytes * 0.85);
      for (const item of items) {
        if (target <= 0) break;
        await cache.delete(item.req);
        target -= item.size;
      }
    }
  } catch { /* ignored */ }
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
  const options = {
    body: data.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    tag: data.plate ? `st-${data.plate}` : 'st-alert',
    renotify: false,
    requireInteraction: false,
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
