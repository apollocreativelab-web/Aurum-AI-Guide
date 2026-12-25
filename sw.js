/* Aurum service worker ? offline-first shell, tiles cache-first, /api/* never cached.
   Weak-signal design (15 Dec): navigation is network-first with a 3s timeout then
   cache; static assets are stale-while-revalidate; tiles/photos cache-first.
   The versioned CACHE name still guarantees fresh code after each deploy. */
const CACHE = 'aurum-v198';
// Persistent caches: NOT deleted on deploy (only rename if the tile format changes).
const TILE_CACHE = 'aurum-tiles-v1';
const PHOTO_CACHE = 'aurum-photos-v1';
const TILE_CAP = 3000;
const SHELL = [
  '/',
  '/index.html',
  '/styles.css?v=198',
  '/manifest.webmanifest',
  '/vendor/genai.js?v=198',
  '/vendor/p-retry.js?v=198',
  '/vendor/retry.js?v=198',
  '/vendor/leaflet/leaflet.js?v=198',
  '/vendor/leaflet/leaflet.css?v=198',
  '/vendor/leaflet/images/layers.png',
  '/vendor/leaflet/images/layers-2x.png',
  '/vendor/leaflet/images/marker-icon.png',
  '/vendor/leaflet/images/marker-icon-2x.png',
  '/vendor/leaflet/images/marker-shadow.png',
  '/vendor/maplibre-gl.js?v=198',
  '/vendor/maplibre-gl.css?v=198',
  '/vendor/leaflet-maplibre-gl.js?v=198',
  '/js/data.js?v=198',
  '/js/telemetry.js?v=198',
  '/js/facts.js?v=198',
  '/js/facts.json',
  '/js/venues.js?v=198',
  '/js/venues.json',
  '/js/amenities.js?v=198',
  '/js/saved.js?v=198',
  '/data/amenities.json',
  '/data/hannah-tools.json',
  '/data/hannah-rules.json',
  '/js/toilets.json',
  '/js/nearby-places.json',
  '/data/events.json',
  '/data/stories-i18n.de.json',
  '/data/stories-i18n.fr.json',
  '/data/stories-i18n.es.json',
  '/data/stories-i18n.it.json',
  '/data/stories-i18n.nl.json',
  '/data/stories-i18n.pl.json',
  '/data/stories-i18n.zh.json',
  '/data/stories-i18n.ja.json',
  '/data/stories-i18n.ko.json',
  '/js/app.js?v=198',
  '/js/map.js?v=198',
  '/js/nav.js?v=198',
'/js/pocket.js?v=198',
  '/js/voice.js?v=198',
  '/js/live.js?v=198',
  '/js/call.js?v=198',
  '/vendor/cupertino-pane.min.js?v=198',
  '/js/dialogs.js?v=198',
  '/js/sheet.js?v=198',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/img/guide-sm.jpg',
  '/img/guide.jpg',
  '/img/logo.png',
  '/img/logo-256.webp'
];
// The 18 Wikimedia POI photos (from js/data.js) ? precached best-effort so
// story cards work offline; a failed photo never blocks install.
const PHOTOS = [
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/08/Roman_Baths_in_Bath_Spa%2C_England_-_July_2006.jpg/960px-Roman_Baths_in_Bath_Spa%2C_England_-_July_2006.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6e/Bath_Abbey_Nave_Fan_Vaulting%2C_Somerset%2C_UK_-_Diliff.jpg/960px-Bath_Abbey_Nave_Fan_Vaulting%2C_Somerset%2C_UK_-_Diliff.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2a/Pulteney_Bridge%2C_Bath_2.jpg/960px-Pulteney_Bridge%2C_Bath_2.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/31/Royal.crescent.aerial.bath.arp.jpg/960px-Royal.crescent.aerial.bath.arp.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/04/The_Circus%2C_Bath_-_geograph.org.uk_-_2220588.jpg/960px-The_Circus%2C_Bath_-_geograph.org.uk_-_2220588.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0c/Jane_Austen_Centre.jpg/960px-Jane_Austen_Centre.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7e/Fashion_Museum_and_Assembly_Rooms_Bath.jpg/960px-Fashion_Museum_and_Assembly_Rooms_Bath.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/be/Thermae_Bath_Spa_rooftop_pool.jpg/960px-Thermae_Bath_Spa_rooftop_pool.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/Jardines_Parade%2C_Bath%2C_Inglaterra%2C_2014-08-12%2C_DD_50.JPG/960px-Jardines_Parade%2C_Bath%2C_Inglaterra%2C_2014-08-12%2C_DD_50.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/15/Guildhall_Market%2C_Bath_04.jpg/960px-Guildhall_Market%2C_Bath_04.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/50/Queen_Square%2C_Bath_-_geograph.org.uk_-_3382760.jpg/960px-Queen_Square%2C_Bath_-_geograph.org.uk_-_3382760.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bd/Theatre_Royal%2C_Bath.jpg/960px-Theatre_Royal%2C_Bath.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/Footbridge%2C_Royal_Victoria_Park%2C_Bath_-_geograph.org.uk_-_3382792.jpg/960px-Footbridge%2C_Royal_Victoria_Park%2C_Bath_-_geograph.org.uk_-_3382792.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4b/William_Herschel_Museum_-_rear_of_building.jpg/960px-William_Herschel_Museum_-_rear_of_building.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://upload.wikimedia.org/wikipedia/commons/9/94/Great_Pulteney_Street%2C_Bath_-_geograph.org.uk_-_3465329.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/The_Holburne_Museum%2C_July_2016.jpg/960px-The_Holburne_Museum%2C_July_2016.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c0/Farrow_and_Ball%2C_Walcot_Street%2C_Bath_-_geograph.org.uk_-_2171017.jpg/960px-Farrow_and_Ball%2C_Walcot_Street%2C_Bath_-_geograph.org.uk_-_2171017.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/Calle_Milsom%2C_Bath%2C_Inglaterra%2C_2014-08-12%2C_DD_57.JPG/960px-Calle_Milsom%2C_Bath%2C_Inglaterra%2C_2014-08-12%2C_DD_57.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail'
];
// CDN libraries the shell depends on — best-effort precache, runtime SWR after.
// (Leaflet, MapLibre and the bridge are now vendored under /vendor.)
const CDN = [];

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(CACHE);
      await c.addAll(SHELL);
      await Promise.allSettled(CDN.map((u) => c.add(u)));
      const pc = await caches.open(PHOTO_CACHE);
      await Promise.allSettled(PHOTOS.map((u) => pc.add(u)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== TILE_CACHE && k !== PHOTO_CACHE && !k.startsWith('aurum-saved-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function put(req, res, cacheName) {
  if (res && res.ok) {
    const copy = res.clone();
    const name = cacheName || CACHE;
    caches.open(name).then(async (c) => {
      await c.put(req, copy);
      if (name === TILE_CACHE) {
        const keys = await c.keys();
        if (keys.length > TILE_CAP) {
          const drop = Math.ceil(keys.length * 0.1);
          await Promise.all(keys.slice(0, drop).map((k) => c.delete(k)));
        }
      }
    }).catch(() => {});
  }
}

// Network-first with a timeout: on weak signal serve the cache after ms
// instead of waiting for the network to fail (which can take 30s+).
// Cache lookup ignores the query string so /?debug=1 etc. still hit /index.html.
async function matchShell(req) {
  return (await caches.match(req)) || (await caches.match('/index.html')) || (await caches.match('/'));
}
function networkFirst(req, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    fetch(req).then((res) => { put(req, res); finish(res); })
      .catch(async () => finish(await matchShell(req)));
    setTimeout(async () => {
      if (!done) {
        const hit = await matchShell(req);
        if (hit) finish(hit);
      }
    }, ms);
  });
}

// Stale-while-revalidate: cache instantly, refresh in the background.
async function swr(req) {
  const hit = await caches.match(req);
  const net = fetch(req).then((res) => { put(req, res); return res; })
    .catch(() => hit);
  return hit || net;
}

// Cache-first for tiles/photos in their persistent caches.
async function cacheFirst(req, cacheName) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  put(req, res, cacheName);
  return res;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache AI calls
  if (url.pathname.startsWith('/api/')) return;
  if (e.request.method !== 'GET') return;
  // App shell navigation: network-first, 3s timeout, then cache.
  if (e.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    e.respondWith(networkFirst(e.request, 3000));
    return;
  }
  // OpenFreeMap sends no CORS headers, so MapLibre (WebGL) cannot upload its
  // tiles/fonts and the Positron basemap renders blank. Proxy those requests
  // through the SW and add CORS headers (same-origin response to the page).
  if (url.hostname === 'tiles.openfreemap.org') {
    e.respondWith((async () => {
      const tc = await caches.open(TILE_CACHE);
      const hit = await tc.match(e.request);
      if (hit) return hit;
      try {
        const res = await fetch(e.request, { mode: 'cors' });
        const headers = new Headers(res.headers);
        headers.set('Access-Control-Allow-Origin', '*');
        const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers });
        put(e.request, out, TILE_CACHE);
        return out;
      } catch (err) {
        return hit;
      }
    })());
    return;
  }
  // Map tiles + style/glyphs/sprites: cache-first so pan/zoom works offline.
  // Session 13: a saved walk's own cache (aurum-saved-<id>) is checked first,
  // so its tiles, photos and direction clips survive even if the general
  // tile cache is trimmed.
  if (url.hostname.includes('basemaps.cartocdn.com') || url.hostname.includes('tile.openstreetmap.org')) {
    e.respondWith((async () => {
      try {
        const keys = await caches.keys();
        for (const k of keys) {
          if (!k.startsWith('aurum-saved-')) continue;
          const c = await caches.open(k);
          const hit = await c.match(e.request);
          if (hit) return hit;
        }
      } catch (err) {}
      return cacheFirst(e.request, TILE_CACHE).catch(() => caches.match(e.request));
    })());
    return;
  }
  // POI photos: cache-first in their own persistent cache (saved-walk caches first).
  if (url.hostname.includes('wikimedia.org')) {
    e.respondWith((async () => {
      try {
        const keys = await caches.keys();
        for (const k of keys) {
          if (!k.startsWith('aurum-saved-')) continue;
          const c = await caches.open(k);
          const hit = await c.match(e.request);
          if (hit) return hit;
        }
      } catch (err) {}
      return cacheFirst(e.request, PHOTO_CACHE).catch(() => caches.match(e.request));
    })());
    return;
  }
  // Everything else (same-origin JS/CSS/data/icons/img/vendor, CDN libs,
  // fonts): stale-while-revalidate ? instant from cache, updated behind.
  e.respondWith(swr(e.request));
});
