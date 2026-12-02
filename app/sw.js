/* Service worker de ITSTBRegistro: guarda la app para abrirla sin internet.
 * Al cambiar cualquier archivo de la app, sube el número de VERSION. */
const VERSION = 'itstb-v4';
const ARCHIVOS = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/config.js', 'js/iconos.js',
  'js/cripto.js', 'js/qr.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const nombres = await caches.keys();
    await Promise.all(nombres.filter((n) => n !== VERSION).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    const deRed = fetch(e.request).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => null);
    if (guardado) { e.waitUntil(deRed); return guardado; }
    const r = await deRed;
    if (r) return r;
    if (e.request.mode === 'navigate') return cache.match('./');
    return new Response('', { status: 504 });
  })());
});
