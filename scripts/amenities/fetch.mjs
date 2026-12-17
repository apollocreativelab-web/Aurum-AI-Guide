// fetch.mjs — OpenStreetMap (Overpass API) -> data/amenities.json.
// Practical help for visitors: toilets, drinking water, benches, pharmacies,
// taxi ranks and step-free entrances in central Bath.
//   node scripts/amenities/fetch.mjs
// Data © OpenStreetMap contributors (ODbL 1.0). Re-run to refresh.
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const OUT = join(root, 'data', 'amenities.json');

// Bath centre bbox (south, west, north, east)
const BBOX = '51.3740,-2.3780,51.3920,-2.3420';
const MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
const UA = 'AurumAmenitiesFetch/1.0 (Bath guide; contact: mac@apollocreativelab.example)';

const QUERY = `[out:json][timeout:60];
(
  nwr["amenity"="toilets"](${BBOX});
  nwr["amenity"="drinking_water"](${BBOX});
  nwr["amenity"="bench"](${BBOX});
  nwr["amenity"="pharmacy"](${BBOX});
  nwr["amenity"="taxi"](${BBOX});
  nwr["entrance"="main"]["wheelchair"="yes"](${BBOX});
  nwr["entrance"="yes"]["wheelchair"="yes"]["name"](${BBOX});
);
out center tags;`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass() {
  let lastErr = null;
  for (const url of MIRRORS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
          body: 'data=' + encodeURIComponent(QUERY)
        });
        if (r.status === 429 || r.status === 504) { lastErr = new Error(`${url} ${r.status}`); await sleep(5000); continue; }
        if (!r.ok) throw new Error(`${url} ${r.status}`);
        const j = await r.json();
        if (!Array.isArray(j.elements)) throw new Error('no elements');
        return j.elements;
      } catch (e) {
        lastErr = e;
        await sleep(2000);
      }
    }
  }
  throw lastErr || new Error('Overpass unavailable');
}

function kindOf(t) {
  if (t.amenity === 'toilets') return 'toilets';
  if (t.amenity === 'drinking_water') return 'drinking_water';
  if (t.amenity === 'bench') return 'benches';
  if (t.amenity === 'pharmacy') return 'pharmacy';
  if (t.amenity === 'taxi') return 'taxi';
  if (t.entrance && t.wheelchair === 'yes') return 'step_free_entrance';
  return null;
}

const els = await overpass();
const items = [];
const seen = new Set();
for (const e of els) {
  const t = e.tags || {};
  const kind = kindOf(t);
  if (!kind) continue;
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (lat == null || lng == null) continue;
  const id = `${kind[0]}${e.type[0]}${e.id}`;
  if (seen.has(id)) continue;
  seen.add(id);
  const it = { id, kind, lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
  if (t.name) it.n = t.name;
  if (t.wheelchair) it.wheelchair = t.wheelchair;
  if (t.opening_hours) it.opening = t.opening_hours;
  if (t.fee) it.fee = t.fee;
  if (t.access && t.access !== 'yes') it.access = t.access;
  if (kind === 'step_free_entrance' && t.entrance) it.entrance = t.entrance;
  items.push(it);
}
items.sort((a, b) => a.kind.localeCompare(b.kind) || a.lat - b.lat || a.lng - b.lng);
const counts = {};
for (const it of items) counts[it.kind] = (counts[it.kind] || 0) + 1;
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  bbox: BBOX.split(',').map(Number),
  source: 'OpenStreetMap contributors (ODbL 1.0), via Overpass API',
  counts,
  items
}, null, 1));
console.log(`[amenities] ${items.length} items -> data/amenities.json`, counts);
