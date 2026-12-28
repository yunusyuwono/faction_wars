const CACHE_NAME = 'pocket-legions-v4';
const STATIC_ASSETS = [
  '/manifest.json',
  '/assets/brand/logo.webp',
  '/assets/brand/logo-sm.webp',
  '/assets/brand/splash-bg.webp',
  '/assets/brand/favicon.png',
  '/assets/brand/icon-192.png',
  '/assets/brand/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(STATIC_ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache Socket.io or API calls
  if (url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/api/')) return;
  // Network-first for HTML/JS/CSS; always return a valid Response to avoid TypeError
  e.respondWith(
    fetch(e.request).catch(async () => {
      const cached = await caches.match(e.request);
      return cached || new Response('', { status: 504, statusText: 'Offline' });
    })
  );
});
