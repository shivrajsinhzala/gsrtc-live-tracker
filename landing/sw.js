/**
 * Not a real service worker — this domain has never had one. It exists purely to clean up a
 * registration that should never have happened.
 *
 * Before the certificate for this domain existed, Cloudflare's HTTPS traffic briefly landed on
 * the tracker app's catch-all nginx block, so this origin served the tracker app for a short
 * window. Anyone who visited during that window had their browser register *the tracker's*
 * service worker under gsrtc.shivrajsinh.in — which now periodically 404s trying to check for
 * updates, and would serve that visitor a stale cached copy of the tracker app, entirely
 * offline of the network, if they ever returned to this URL.
 *
 * Any browser still holding that registration fetches this file on its next background check,
 * runs it instead of the old cached script, and this unregisters itself and clears every cache
 * it can see — after which the origin has no service worker again, as it should.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach((c) => c.navigate(c.url));
  })());
});
