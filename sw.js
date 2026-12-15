/* Aurum service worker — app shell offline, map tiles network-first */
const CACHE = 'aurum-v109';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/manifest.webmanifest',
  '/js/data.js',
  '/js/telemetry.js',
  '/js/facts.js',
  '/js/facts.json',
  '/js/venues.js',
  '/js/venues.json',
  '/js/app.js',
  '/js/map.js',
  '/js/voice.js',
  '/js/live.js',
  '/js/call.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/img/guide-sm.jpg',
  '/img/logo.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache AI calls
  if (url.pathname.startsWith('/api/')) return;
  // OpenFreeMap sends no CORS headers, so MapLibre (WebGL) cannot upload its
  // tiles/fonts and the Positron basemap renders blank. Proxy those requests
  // through the SW and add CORS headers (same-origin response to the page).
  if (url.hostname === 'tiles.openfreemap.org') {
    e.respondWith(
      fetch(e.request, { mode: 'cors' })
        .then((res) => {
          const headers = new Headers(res.headers);
          headers.set('Access-Control-Allow-Origin', '*');
          return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }
  // Map tiles: network first, fall back to cache
  if (url.hostname.includes('basemaps.cartocdn.com') || url.hostname.includes('tile.openstreetmap.org')) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }
  // App shell: network first (so deploys land immediately), cache fallback offline
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
