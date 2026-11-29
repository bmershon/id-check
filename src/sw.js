// Offline support. Keeps a copy of the app page (index.html, which contains everything) so it
// opens with no signal. Only the app itself is cached: scans and trip sheets never touch the
// network or this cache, and are still erased when the tab closes.
//
// Network first: with a connection you get the latest version (and the saved copy is refreshed);
// with none, or one too slow to answer within a few seconds, you get the last saved copy.
const CACHE = 'id-check-app';
const PAGE = new URL('./', self.registration.scope).href;
const TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return; // the page is the only thing ever requested
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(PAGE, { cache: 'no-cache' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('slow network')), TIMEOUT_MS)),
      ]);
      if (res.ok) event.waitUntil(cache.put(PAGE, res.clone()));
      return res;
    } catch {
      return (await cache.match(PAGE)) || Response.error();
    }
  })());
});
