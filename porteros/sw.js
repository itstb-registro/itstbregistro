/* Service worker: guarda la app en el teléfono para abrirla sin internet.
 * Al cambiar cualquier archivo de la app, sube el número de VERSION. */
const VERSION = 'porteros-v6';
const ARCHIVOS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/config.js',
  'js/iconos.js',
  'js/escaner.js',
  'js/db.js',
  'js/sync.js',
  'js/app.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(ARCHIVOS);
    try { await cache.add('js/vendor/jsQR.js'); } catch (err) { /* opcional */ }
    await self.skipWaiting();
  })());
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
  // La API siempre va a la red (la app maneja la falta de conexión)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Primero la copia guardada (rápido y sin red); se actualiza en segundo plano
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const guardado = await cache.match(e.request, { ignoreSearch: true });
    const deRed = fetch(e.request).then((r) => {
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    }).catch(() => null);
    if (guardado) {
      e.waitUntil(deRed);
      return guardado;
    }
    const r = await deRed;
    if (r) return r;
    if (e.request.mode === 'navigate') return cache.match('./');
    return new Response('', { status: 504 });
  })());
});
