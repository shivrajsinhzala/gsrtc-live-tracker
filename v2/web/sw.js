// Beta: no precaching, no offline shell — the app is changing too fast for a cache to help
// rather than confuse. This just satisfies the installability requirement.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {}); // network-only: no fetch handling
