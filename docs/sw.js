// SOFT TNC by OK1CDJ, https://github.com/ok1cdj/UV-5R-Mini-TNC (licence and credits: LICENSE.md)
// The page from the phone's own copy, so it opens without a network. VERSION is a hash of the files (tests/setversion.py --check checks
// it and says the new one): a changed page is a new copy, taken whole.
const VERSION = 'df40baf8e9ff';
const FILES = ['./', 'index.html', 'style.css', 'ui.js', 'packet.js', 'aprs.js', 'messages.js', 'symbols.js', 'map.js', 'mapkey.js', 'link.js', 'ble.js', 'texts.js', 'build.js',
  'leaflet.js', 'leaflet.css', 'leaflet-license.txt', 'aprs-symbols-64-0.png', 'aprs-symbols-64-1.png',
  'aprs-symbols-64-2.png', 'aprs-symbols-license.txt', 'manifest.webmanifest', 'icon-32.png', 'icon-192.png', 'icon-512.png'];
const CACHE = 'tnc-' + VERSION;

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();              // the next load is the new page; one that is open has all its modules already
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('tnc-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => await (await caches.open(CACHE)).match(e.request, { ignoreSearch: true }) || fetch(e.request))());
});
