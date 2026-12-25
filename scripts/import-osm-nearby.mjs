// import-osm-nearby.mjs — one-off laptop script (Mac runs by hand).
// OpenStreetMap (Overpass API) -> js/nearby-places.json for everyday needs
// within 3 km of Bath Abbey: cash machines, pharmacies, drinking water /
// refill points, taxi ranks and police stations. Phones never query Overpass.
//   node scripts/import-osm-nearby.mjs
// Data © OpenStreetMap contributors (ODbL 1.0).
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const ABBEY = { lat: 51.38148, lng: -2.35873 };
const UA = 'AurumNearbyImport/1.0 (Bath guide; contact: mac@apollocreativelab.example)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIRRORS = [
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
const QUERY = `[out:json][timeout:60];
(
  nwr["amenity"="atm"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["amenity"="bank"]["atm"="yes"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["amenity"="pharmacy"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["amenity"="drinking_water"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["drinking_water:refill"="yes"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["amenity"="taxi"](around:3000,${ABBEY.lat},${ABBEY.lng});
  nwr["amenity"="police"](around:3000,${ABBEY.lat},${ABBEY.lng});
);
out center tags;`;

async function overpass() {
  for (const url of MIRRORS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45000);
      try {
        const r = await fetch(url, {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
          body: 'data=' + encodeURIComponent(QUERY)
        });
        clearTimeout(timer);
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('json')) { console.log(`[nearby] ${url} HTTP ${r.status} (${ct})`); await sleep(3000); continue; }
        const j = await r.json();
        if (Array.isArray(j.elements)) return j.elements;
      } catch (e) {
        clearTimeout(timer);
        console.log(`[nearby] ${url} failed: ${e.message}`);
        await sleep(3000);
      }
    }
  }
  return null;
}

function kindOf(t) {
  if (t.amenity === 'atm' || (t.amenity === 'bank' && t.atm === 'yes')) return 'cash';
  if (t.amenity === 'pharmacy') return 'pharmacy';
  if (t.amenity === 'drinking_water' || t['drinking_water:refill'] === 'yes') return 'water';
  if (t.amenity === 'taxi') return 'taxi';
  if (t.amenity === 'police') return 'police';
  return null;
}

const els = await overpass();
const items = [];
const seen = new Set();
if (els && els.length) {
  for (const e of els) {
    const t = e.tags || {};
    const kind = kindOf(t);
    if (!kind) continue;
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (lat == null || lng == null) continue;
    const id = `${kind}-${e.type[0]}${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const it = { id, kind, name: t.name || t.operator || t.brand || '', lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
    if (t.opening_hours) it.opening_hours = t.opening_hours;
    if (t.fee) it.fee = t.fee;
    if (t.wheelchair) it.wheelchair = t.wheelchair;
    if (t['drinking_water:refill'] === 'yes') it.refill = true;
    if (t.operator && !it.name) it.name = t.operator;
    if (t.brand && !it.name) it.name = t.brand;
    if (t['addr:street']) it.address = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
    items.push(it);
  }
  console.log(`[nearby] Overpass returned ${els.length} elements -> ${items.length} items`);
} else {
  console.log('[nearby] Overpass unavailable — falling back to data/amenities.json + Nominatim');
  const p = join(root, 'data', 'amenities.json');
  if (existsSync(p)) {
    const j = JSON.parse(readFileSync(p, 'utf8'));
    for (const x of j.items || []) {
      const kind = x.kind === 'drinking_water' ? 'water' : x.kind === 'pharmacy' ? 'pharmacy' : x.kind === 'taxi' ? 'taxi' : null;
      if (!kind) continue;
      const it = { id: `${kind}-${x.id}`, kind, name: x.n || '', lat: x.lat, lng: x.lng };
      if (x.opening) it.opening_hours = x.opening;
      if (x.fee) it.fee = x.fee;
      if (x.wheelchair) it.wheelchair = x.wheelchair;
      items.push(it);
    }
  }
  // Cash machines and banks via Nominatim (OSM data, 1 req/s).
  const nom = async (q) => {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=20&viewbox=-2.42,51.41,-2.31,51.35&bounded=1&q=${encodeURIComponent(q)}`;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      const j = await r.json();
      await sleep(1100);
      return Array.isArray(j) ? j : [];
    } catch (e) { await sleep(1100); return []; }
  };
  const seenCash = new Set();
  for (const q of ['NatWest, Bath', 'Barclays, Bath', 'HSBC, Bath', 'Lloyds, Bath', 'Santander, Bath', 'Halifax, Bath', 'Nationwide, Bath', 'Metro Bank, Bath', 'Tesco, Bath', 'Sainsbury\'s, Bath']) {
    for (const x of await nom(q)) {
      if (!['atm', 'bank'].includes(x.type)) continue;
      const lat = +parseFloat(x.lat).toFixed(6), lng = +parseFloat(x.lon).toFixed(6);
      const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      if (seenCash.has(key)) continue;
      seenCash.add(key);
      const name = String(x.display_name || '').split(',')[0].trim();
      items.push({ id: `cash-n${items.length}`, kind: 'cash', name, lat, lng, note: x.type === 'bank' ? 'bank (ATM)' : 'cash machine' });
    }
  }
  for (const x of await nom('Bath Police Station')) {
    if (x.type !== 'police') continue;
    items.push({ id: 'police-nom', kind: 'police', name: 'Bath Police Station', lat: +parseFloat(x.lat).toFixed(6), lng: +parseFloat(x.lon).toFixed(6), address: 'Monmouth Street, Bath' });
  }
}

// Fixed places that are not OSM amenities: stations, A&E, police station.
const STATIC = [
  { id: 'station-bathspa', kind: 'station', name: 'Bath Spa station', lat: 51.377647, lng: -2.356986, address: 'Dorchester Street, Bath BA1 1SU' },
  { id: 'bus-bath', kind: 'bus_station', name: 'Bath Bus Station', lat: 51.377731, lng: -2.359122, address: '1 Dorchester Street, Bath BA1 1SS' },
  { id: 'ae-ruh', kind: 'hospital', name: 'Royal United Hospital (A&E)', lat: 51.3917, lng: -2.3915, address: 'Combe Park, Bath BA1 3NG', note: 'A&E open 24 hours' },
  { id: 'police-bath', kind: 'police', name: 'Bath Police Station', lat: 51.3788, lng: -2.3585, address: 'Lewis House, Manvers Street, Bath BA1 1JG' }
];
for (const s of STATIC) if (!items.some((x) => x.id === s.id)) items.push(s);

items.sort((a, b) => a.kind.localeCompare(b.kind) || a.lat - b.lat || a.lng - b.lng);
const counts = {};
for (const it of items) counts[it.kind] = (counts[it.kind] || 0) + 1;
// Refuse to overwrite good data with a failed run (review C4): if Overpass and
// Nominatim were down, most kinds come back empty. Any kind that drops to less
// than half of what the current file has stops the write. --force overrides.
const outPath = join(root, 'js', 'nearby-places.json');
const drops = shrunkKinds(outPath, counts);
if (drops.length && !process.argv.includes('--force')) {
  console.error('[nearby] NOT written: these kinds dropped by more than half against the current file:');
  for (const d of drops) console.error(`  ${d.kind}: ${d.before} -> ${d.after}`);
  console.error('[nearby] Overpass or Nominatim probably failed. Try again later, or pass --force if the drop is real.');
  process.exit(1);
}
writeFileSync(outPath, JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  source: 'OpenStreetMap contributors (ODbL 1.0), via Overpass API; fixed places from Bath guide',
  counts,
  items
}, null, 1));
console.log(`[nearby] wrote js/nearby-places.json: ${items.length} items`, counts);

export function shrunkKinds(path, counts) {
  if (!existsSync(path)) return [];
  let old;
  try { old = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { return []; }
  const before = old.counts || {};
  if (!old.counts) for (const it of old.items || []) before[it.kind] = (before[it.kind] || 0) + 1;
  return Object.entries(before).filter(([k, n]) => n >= 2 && (counts[k] || 0) < n / 2).map(([kind, n]) => ({ kind, before: n, after: counts[kind] || 0 }));
}
