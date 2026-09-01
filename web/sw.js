/* ST Tracker service worker.
 *
 * Live data is never cached — a stale bus position is worse than no bus position.
 * The shell is precached so the app opens instantly and still renders (with its offline
 * copy of the last tracked bus) when the network is gone.
 */

const VERSION = 'v1.59.15';
const SHELL = `st-shell-${VERSION}`;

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
  'js/icons.js',
  'js/insight.js',
  'js/map.js',
  'js/nearby.js',
  'js/routemap.js',
  'js/routes.js',
  'js/settings.js',
  'js/stats.js',
  'js/status.js',
  'js/store.js',
  'js/tour.js',
  'js/track.js',
  'js/trip.js',
  'js/ui.js',
  'icons/icon.svg',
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
    await Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)));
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
  //
  // This used to be network-first — block on a fresh fetch of index.html before painting
  // anything — on the reasoning that a deploy should never be one load behind its own scripts.
  // Measured on a real cold app-icon launch: that network wait, not our own boot code, was the
  // whole visible delay — the OS splash sat on screen for 4+ seconds waiting on this single
  // request while boot() itself (below) runs in under a second once the document exists. The
  // precached shell already sitting in `caches` was correct and unused the entire time.
  // Trade-off accepted: a deploy can now be one extra launch behind on the very shell markup
  // (app code/CSS below are still network-first, so a stale index.html still loads current
  // scripts) — the background revalidation below means the *next* open is already caught up.
  //
  // This applies to the app's own document only. The app routes on the hash (#track, #routes),
  // so every navigation it makes is to '/' or '/index.html'; anything else on this origin is a
  // real separate page and must be left alone. This branch used to answer *every* same-origin
  // navigation with the app shell, which broke both other pages that exist here: the privacy
  // policy linked from Settings rendered as the app, and so did /admin.
  //
  // The revalidation below is the reason this matters rather than merely being wrong. It
  // refetched `request` — the URL actually asked for — and wrote the result over the shell's
  // index.html. Visiting /admin therefore stored the admin login page *as the app*, and since
  // navigations are cache-first, the next cold launch painted a login form instead of the
  // tracker. Verified on the live site before this fix. So the refetch is now pinned to
  // 'index.html' explicitly: even if the test above is ever wrong again, the only thing that
  // can be written into the shell slot is the shell.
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
    // App code is not content-hashed, so a cached script could outlive the markup that
    // matches it. Go to the network first and keep the cache purely as the offline copy.
    const isCode = /\.(js|mjs|css|webmanifest)$/.test(url.pathname);
    event.respondWith(isCode ? networkFirst(request) : cacheFirst(request));
  }

  // Cross-origin map tiles are deliberately left alone: they come back as opaque responses,
  // which browsers charge against the storage quota at a padded size (megabytes each), so
  // caching a pan across Gujarat would blow the origin's quota for the data we actually need.
});

async function networkFirst(request) {
  try {
    // `cache: 'no-cache'` forces a conditional request, so a long-lived HTTP cache entry
    // from an earlier deploy cannot keep serving code that no longer matches the markup.
    const res = await fetch(request, { cache: 'no-cache' });
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  } catch {
    const hit = await caches.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw new Error('offline and not cached');
  }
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
