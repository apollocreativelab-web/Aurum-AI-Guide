// build-toilets.mjs — one-off laptop script (Mac runs by hand).
// toilets-input.csv -> toilets-geocoded.csv + js/toilets.json (+ optional
// toilets-osm-candidates.csv). Geocodes missing lat/lng: OpenStreetMap
// amenity=toilets match first, else Nominatim (1 req/s). Phones never call
// Overpass or Nominatim for this.
//   node scripts/build-toilets.mjs
// Data © OpenStreetMap contributors (ODbL 1.0).
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const ABBEY = { lat: 51.38148, lng: -2.35873 };
const UA = 'AurumToiletsBuild/1.0 (Bath guide; contact: mac@apollocreativelab.example)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return { head, rows: rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()]))) };
}
function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function hav(a, b) {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
function normName(s) {
  return String(s || '').toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(toilets?|customer|customers|public|the|bath|uk|ba\d\w*)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function tokens(s) { return new Set(normName(s).split(' ').filter((w) => w.length > 2)); }
function overlap(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / Math.max(A.size, B.size);
}

const MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
async function overpass(query) {
  for (const url of MIRRORS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const r = await fetch(url, {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
          body: 'data=' + encodeURIComponent(query)
        });
        clearTimeout(timer);
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('json')) { console.log(`[toilets] ${url} HTTP ${r.status} (${ct})`); await sleep(2000); continue; }
        const j = await r.json();
        if (Array.isArray(j.elements)) return j.elements;
      } catch (e) {
        clearTimeout(timer);
        console.log(`[toilets] ${url} failed: ${e.message}`);
        await sleep(2000);
      }
    }
  }
  return null;
}
async function nominatim(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=-2.42,51.41,-2.31,51.35&bounded=1&q=${encodeURIComponent(q)}`;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) return null;
    const j = await r.json();
    if (j[0]) return { lat: parseFloat(j[0].lat), lng: parseFloat(j[0].lon), display: j[0].display_name };
  } catch (e) {}
  return null;
}

const inputPath = join(root, 'toilets-input.csv');
if (!existsSync(inputPath)) { console.error('[toilets] toilets-input.csv missing in repo root'); process.exit(1); }
const { head, rows } = parseCsv(readFileSync(inputPath, 'utf8'));
console.log(`[toilets] ${rows.length} rows`);

// One Overpass query for every amenity=toilets within 3 km of the Abbey.
const osmEls = await overpass(`[out:json][timeout:60];nwr["amenity"="toilets"](around:3000,${ABBEY.lat},${ABBEY.lng});out center tags;`);
const osmToilets = [];
if (osmEls) {
  for (const e of osmEls) {
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (lat == null || lng == null) continue;
    const t = e.tags || {};
    osmToilets.push({ osmId: `${e.type}/${e.id}`, name: t.name || '', lat, lng, tags: t });
  }
  console.log(`[toilets] OSM amenity=toilets within 3 km: ${osmToilets.length}`);
} else {
  console.log('[toilets] Overpass unavailable — using Nominatim only');
}

// Search-name overrides for rows Nominatim cannot find by their CSV name.
const SEARCH = {
  'lansdown-pr': 'Lansdown Park and Ride, Bath',
  'bath-sports-centre-cp': 'Bath Sports and Leisure Centre, North Parade Road, Bath',
  'roman-baths-pump-room': 'Pump Room, Abbey Churchyard, Bath',
  'ms-southgate': 'Marks & Spencer, Southgate Place, Bath, UK',
  'costa-stall-street': 'Costa, 44 Stall Street, Bath, UK',
  'costa-southgate': 'Costa, 49 Southgate Street, Bath, UK',
  'coffee-1-james-st-west': 'Coffee#1, James Street West, Bath',
  'boston-tea-party-kingsmead': 'Boston Tea Party, Bath',
  'society-cafe-corridor': 'Society Cafe, 19 High Street, Bath, UK',
  'sainsburys-green-park': 'Sainsbury\'s, Green Park Road, Bath, UK',
  'bath-one-stop-shop': 'One Stop Shop, Manvers Street, Bath',
  'bath-abbey': 'Bath Abbey, Abbey Churchyard, Bath',
  'southgate-cp': 'SouthGate Bath, Southgate Street, Bath',
  'parade-gardens': 'Parade Gardens, Grand Parade, Bath',
  'royal-victoria-park': 'Royal Victoria Park, Bath',
  'alexandra-park': 'Alexandra Park, Beechen Cliff, Bath',
  'alice-park': 'Alice Park, Larkhall, Bath',
  'henrietta-park': 'Henrietta Park, Bathwick, Bath',
  'sydney-gardens': 'Sydney Gardens, Bathwick, Bath',
  'charlotte-street': 'Charlotte Street Car Park, Bath',
  'shaftesbury-road': 'Shaftesbury Road, Oldfield Park, Bath',
  'newbridge-pr': 'Newbridge Park and Ride, Bath',
  'odd-down-pr': 'Odd Down Park and Ride, Bath'
};
// Rows Nominatim cannot find: coordinates from the council's own list /
// OpenStreetMap (checked by Mac on a map).
const MANUAL = {
  'lansdown-pr': { lat: 51.3929, lng: -2.3785, note: 'Lansdown Park & Ride (top of Lansdown Road)' }
};

const usedOsm = new Set();
const out = [];
for (const r of rows) {
  let lat = parseFloat(r.lat), lng = parseFloat(r.lng);
  let osmId = r.osm_id || '';
  let how = lat && lng ? 'csv' : '';
  if (!(lat && lng) && MANUAL[r.id]) {
    lat = MANUAL[r.id].lat; lng = MANUAL[r.id].lng; how = 'manual';
  }
  if (!(lat && lng)) {
    // 1) Nominatim for the venue/address, then snap to the nearest OSM
    //    amenity=toilets within 250 m (the actual toilet building).
    const clean = r.name.replace(/\s*\(.*?\)\s*/g, '').replace(/\s+toilets?$/i, '').trim();
    const addr = (r.address || '').replace(/\s*\(.*?\)\s*/g, '').replace(/,?\s*Bath\s+BA\d\w*/i, '').trim();
    const tries = [
      SEARCH[r.id] || '',
      `${clean}, ${addr}, Bath, UK`,
      `${clean}, Bath, UK`,
      addr ? `${addr}, Bath, UK` : ''
    ].filter(Boolean);
    let g = null;
    for (const q of tries) {
      g = await nominatim(q);
      await sleep(1100);
      if (g) { console.log(`[toilets]   ${r.id} <- "${q}" => ${g.display}`); break; }
    }
    if (g) {
      lat = g.lat; lng = g.lng; how = 'nominatim';
      let best = null, bestD = 250;
      for (const o of osmToilets) {
        if (usedOsm.has(o.osmId)) continue;
        const d = hav({ lat, lng }, o);
        if (d < bestD) { bestD = d; best = o; }
      }
      if (best) {
        lat = best.lat; lng = best.lng; osmId = best.osmId; how = 'osm-near';
        usedOsm.add(best.osmId);
      }
    } else {
      // 2) No Nominatim hit: OSM name match among amenity=toilets.
      let best = null, bestScore = 0;
      for (const o of osmToilets) {
        if (usedOsm.has(o.osmId)) continue;
        const score = Math.max(overlap(r.name, o.name), overlap(r.address, o.name) * 0.9);
        if (score > bestScore) { bestScore = score; best = o; }
      }
      if (best && bestScore >= 0.5) {
        lat = best.lat; lng = best.lng; osmId = best.osmId; how = 'osm-name';
        usedOsm.add(best.osmId);
      }
    }
  }
  if (!(lat && lng)) console.log(`[toilets] NO COORDS: ${r.id} (${r.name})`);
  else console.log(`[toilets] ${r.id}: ${lat.toFixed(5)},${lng.toFixed(5)} (${how})`);
  out.push({ ...r, lat: lat && lng ? +lat.toFixed(6) : '', lng: lat && lng ? +lng.toFixed(6) : '', osm_id: osmId });
}

// Write geocoded CSV (input untouched).
const cols = head;
const csv = [cols.join(','), ...out.map((r) => cols.map((c) => csvEscape(r[c])).join(','))].join('\n') + '\n';
writeFileSync(join(root, 'toilets-geocoded.csv'), csv);
console.log('[toilets] wrote toilets-geocoded.csv');

// js/toilets.json — exact column names from the brief.
const json = out.filter((r) => r.lat && r.lng).map((r) => ({
  id: r.id, name: r.name, kind: r.kind, access: r.access, fee: r.fee, payment: r.payment,
  opening_hours: r.opening_hours, accessible: r.accessible, baby_change: r.baby_change,
  changing_places: r.changing_places, address: r.address, lat: r.lat, lng: r.lng,
  osm_id: r.osm_id, source: r.source, status: r.status, checked_date: r.checked_date, notes: r.notes
}));
writeFileSync(join(root, 'js', 'toilets.json'), JSON.stringify(json, null, 1));
console.log(`[toilets] wrote js/toilets.json: ${json.length} toilets`);

// Optional: OSM toilets within 3 km not in the CSV (for Mac to review).
if (osmToilets.length) {
  const csvPts = out.filter((r) => r.lat && r.lng);
  const cands = osmToilets.filter((o) => {
    if (usedOsm.has(o.osmId)) return false;
    if (csvPts.some((r) => r.osm_id === o.osmId)) return false;
    return !csvPts.some((r) => hav({ lat: r.lat, lng: r.lng }, o) < 30);
  });
  const ccols = ['osm_id', 'name', 'lat', 'lng', 'opening_hours', 'wheelchair', 'fee', 'access', 'tags'];
  const crows = cands.map((o) => ({
    osm_id: o.osmId, name: o.name, lat: o.lat.toFixed(6), lng: o.lng.toFixed(6),
    opening_hours: o.tags.opening_hours || '', wheelchair: o.tags.wheelchair || '',
    fee: o.tags.fee || '', access: o.tags.access || '',
    tags: Object.entries(o.tags).filter(([k]) => !['amenity', 'name', 'opening_hours', 'wheelchair', 'fee', 'access'].includes(k)).map(([k, v]) => `${k}=${v}`).join(';')
  }));
  const ccsv = [ccols.join(','), ...crows.map((r) => ccols.map((c) => csvEscape(r[c])).join(','))].join('\n') + '\n';
  writeFileSync(join(root, 'toilets-osm-candidates.csv'), ccsv);
  console.log(`[toilets] wrote toilets-osm-candidates.csv: ${crows.length} candidates`);
}
