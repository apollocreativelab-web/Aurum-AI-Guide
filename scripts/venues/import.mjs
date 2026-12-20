// import.mjs — venues-input.csv (repo root, UTF-8 BOM ok) -> js/venues.json.
// Validates rows, geocodes missing lat/lng (OSM by osm_id, else Nominatim
// 1 req/s), computes zone + 3 nearest POI ids, writes venues-geocoded.csv
// back for Mac to check (input never overwritten).
//   node scripts/venues/import.mjs [--all]   (--all includes to_check, marked unverified)
// Rules: no review/rating fields ever (see AGENTS.md venue rules).
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const ABBEY = { lat: 51.38148, lng: -2.35873 };
const UA = 'AurumVenuesImport/1.0 (Bath guide; contact: mac@apollocreativelab.example)';
const KINDS = ['cafe', 'lunch', 'dinner'];
const BANDS = ['£', '££', '£££'];
const includeAll = process.argv.includes('--all');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hav(a, b) {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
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
  return rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// POIs for zone + nearest (from js/data.js S)
let stops = [];
try {
  const raw = readFileSync(join(root, 'js', 'data.js'), 'utf8');
  stops = JSON.parse(raw.trim().replace(/^\/\*[\s\S]*?\*\//, '').trim().replace(/^window\.AURUM_DATA\s*=\s*/, '').replace(/;\s*$/, '')).S || [];
} catch (e) { console.error('[venues] cannot load POIs:', e.message); process.exit(1); }

const inputArg = process.argv.find((a) => a.endsWith('.csv'));
if (!inputArg) {
  console.error('[venues] Usage: node scripts/venues/import.mjs venues-input-checked.csv [--all]');
  console.error('[venues] Refusing to run without an explicit CSV argument (venues-input.csv is an older unchecked file).');
  process.exit(1);
}
const inputPath = join(root, inputArg);
if (!existsSync(inputPath)) { console.error(`[venues] ${inputArg} missing in repo root`); process.exit(1); }
const rows = parseCsv(readFileSync(inputPath, 'utf8'));
console.log(`[venues] ${rows.length} rows, includeAll=${includeAll}`);

const errors = [], warnings = [];
const seenIds = new Set();
const venues = [];
const geocodedRows = [];

async function osmById(osmId) {
  const m = String(osmId).match(/^(node|way|relation)\/(\d+)$/);
  if (!m) return null;
  try {
    const r = await fetch(`https://www.openstreetmap.org/api/0.6/${m[1]}/${m[2]}.json`, { headers: { 'User-Agent': UA } });
    if (!r.ok) return null;
    const j = await r.json();
    const el = j.elements?.[0];
    if (!el) return null;
    if (el.lat != null) return { lat: el.lat, lng: el.lon };
    if (el.center) return { lat: el.center.lat, lng: el.center.lon };
    // way without center: average node coords if present
    if (el.nodes && j.elements.length > 1) {
      const pts = j.elements.filter((e) => e.type === 'node');
      if (pts.length) return { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lon, 0) / pts.length };
    }
  } catch (e) {}
  return null;
}
// Match OSM objects by name within ~50 m of a geocode (fills osm_id, and
// opening_hours where the CSV is blank). One Overpass query for all venues.
async function osmMatchAll(points) {
  const byId = new Map();
  const clauses = points.map((p) => {
    const s = 0.0006; // ~50 m
    return `node["name"~"${p.name.replace(/["\\]/g, '')}",i](${p.lat - s},${p.lng - s},${p.lat + s},${p.lng + s});way["name"~"${p.name.replace(/["\\]/g, '')}",i](${p.lat - s},${p.lng - s},${p.lat + s},${p.lng + s});`;
  }).join('\n');
  const q = `[out:json][timeout:60];(${clauses});out center tags;`;
  const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.nchc.org.tw/api/interpreter'];
  let j = null;
  for (const ep of endpoints) {
    for (let attempt = 0; attempt < 3 && !j; attempt++) {
      try {
        const r = await fetch(ep, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(q)
        });
        if (!r.ok) { console.log(`[venues] Overpass ${ep} HTTP ${r.status}, retrying`); await sleep(3000 * (attempt + 1)); continue; }
        j = await r.json();
      } catch (e) { console.log(`[venues] Overpass ${ep} failed:`, e.message); await sleep(3000 * (attempt + 1)); }
    }
    if (j) break;
  }
  if (!j) { console.log('[venues] OSM match: all Overpass endpoints failed — continuing without osm_id backfill'); return byId; }
  try {
    for (const el of j.elements || []) {
      const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
      if (lat == null) continue;
      let best = null, bestD = 60;
      for (const p of points) {
        const d = hav({ lat, lng }, p);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) byId.set(best.id, { osmId: `${el.type}/${el.id}`, lat, lng, hours: el.tags?.opening_hours || '' });
    }
  } catch (e) { console.log('[venues] OSM match failed:', e.message); }
  return byId;
}
async function nominatim(name, address, postcode) {
  const tries = [
    `${name}, ${address}, Bath, UK`,
    `${name}, Bath, UK`,
    address ? `${address}, Bath, UK` : '',
    postcode ? `${postcode}, Bath, UK` : ''
  ].filter(Boolean);
  for (const q of tries) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&viewbox=-2.42,51.41,-2.31,51.35&bounded=1&q=${encodeURIComponent(q)}`;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) continue;
      const j = await r.json();
      if (j[0]) return { lat: parseFloat(j[0].lat), lng: parseFloat(j[0].lon), display: j[0].display_name };
    } catch (e) {}
    await sleep(1100);
  }
  return null;
}

// Pre-pass: geocode everything first so OSM matching can run in one query.
const preGeo = new Map();
for (const r of rows) {
  let lat = parseFloat(r.lat), lng = parseFloat(r.lng);
  if (isNaN(lat) || isNaN(lng)) {
    const byOsm = r.osm_id ? await osmById(r.osm_id) : null;
    if (byOsm) { lat = byOsm.lat; lng = byOsm.lng; }
    else {
      const g = await nominatim(r.name, (r.address || r.area || '').replace(/\s*\(.*?\)\s*/g, ''), r.postcode || '');
      await sleep(1100);
      if (g) { lat = g.lat; lng = g.lng; }
    }
  }
  if (!isNaN(lat) && !isNaN(lng)) preGeo.set(r.id, { id: r.id, name: r.name, lat, lng });
}
const osmMatches = await osmMatchAll([...preGeo.values()]);
console.log(`[venues] OSM matched ${osmMatches.size}/${preGeo.size} venues`);

for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const line = i + 2;
  const id = r.id || '';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) { errors.push(`line ${line}: id "${id}" not kebab-case`); continue; }
  if (seenIds.has(id)) { errors.push(`line ${line}: duplicate id ${id}`); continue; }
  seenIds.add(id);
  const kinds = String(r.kinds || '').split(';').map((s) => s.trim()).filter(Boolean);
  if (!kinds.length || kinds.some((k) => !KINDS.includes(k))) { errors.push(`line ${line} ${id}: kinds "${r.kinds}" invalid`); continue; }
  if (!BANDS.includes(r.price_band)) { errors.push(`line ${line} ${id}: price_band "${r.price_band}" invalid`); continue; }
  if (!['verified', 'closed', 'to_check'].includes(r.status)) { errors.push(`line ${line} ${id}: status "${r.status}" invalid`); continue; }
  if (r.status === 'closed') { console.log(`[venues] skip closed ${id}`); continue; }
  if (r.status !== 'verified' && !includeAll) { console.log(`[venues] skip ${r.status} ${id} (use --all to include)`); continue; }
  if (!r.name || !r.description) { errors.push(`line ${line} ${id}: missing name/description`); continue; }

  let lat = parseFloat(r.lat), lng = parseFloat(r.lng);
  if (isNaN(lat) || isNaN(lng)) {
    const pre = preGeo.get(id);
    if (pre) { lat = pre.lat; lng = pre.lng; console.log(`[venues] ${id}: geocoded -> ${lat},${lng}`); }
  }
  if (isNaN(lat) || isNaN(lng)) {
    // No address to geocode (Part A incomplete) — skip loudly, never invent coords.
    warnings.push(`line ${line} ${id}: could not geocode (no address/osm_id) — skipped, complete in Part A`);
    console.log(`[venues] SKIP ungeocodable ${id}`);
    continue;
  }
  const dAbbey = hav(ABBEY, { lat, lng });
  if (dAbbey > 3000) { errors.push(`line ${line} ${id}: ${Math.round(dAbbey)}m from Abbey (>3km, rejected)`); continue; }
  if (dAbbey > 5000) { errors.push(`line ${line} ${id}: >5km from Abbey`); continue; }

  // OSM match (name within ~50 m): fill osm_id, backfill hours, prefer OSM pin.
  let osmId = r.osm_id || '';
  let hours = r.opening_hours || '';
  const match = osmMatches.get(id);
  if (match) {
    if (!osmId) osmId = match.osmId;
    if (!hours && match.hours) hours = match.hours;
    if (id === 'bath-priory') { lat = match.lat; lng = match.lng; console.log(`[venues] bath-priory: using OSM hotel pin ${lat},${lng}`); }
  }
  const near = stops.map((s) => ({ id: s.id, d: hav({ lat, lng }, s) })).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => x.id);
  const zone = dAbbey <= 900 ? 'centre' : 'edge';
  const taId = r.tripadvisor_location_id || (r.tripadvisor_url || '').match(/-d(\d+)-/)?.[1] || '';
  const DIET = ['vegan_only', 'vegetarian_only', 'vegan_options', 'veggie_options', 'gluten_free_options', 'halal'];
  const diet = String(r.diet || '').split(';').map((s) => s.trim()).filter((s) => DIET.includes(s));
  const dogs = ['inside', 'outside_only', 'no'].includes(r.dogs) ? r.dogs : '';
  const toilets = ['customers', 'no'].includes(r.toilets) ? r.toilets : '';
  venues.push({
    id, n: r.name, kinds, band: r.price_band, priceNote: r.price_note || '', cuisine: r.cuisine || '',
    area: r.area || '', addr: [r.address, r.postcode].filter(Boolean).join(' ').trim(),
    lat: +lat.toFixed(5), lng: +lng.toFixed(5), d: r.description,
    goodFor: String(r.good_for || '').split(';').map((s) => s.trim()).filter(Boolean),
    diet, dogs, toilets,
    stepFree: r.step_free || 'unknown', booking: r.booking || 'walk_in',
    web: r.website || '', ta: r.tripadvisor_url || '', taId,
    hours, osmId, partner: String(r.partner || 'no').toLowerCase() === 'yes',
    zone, near,
    ...(r.checked_date ? { checked: r.checked_date } : {}),
    ...(r.status !== 'verified' ? { unverified: true } : {})
  });
  geocodedRows.push({ ...r, lat: +lat.toFixed(5), lng: +lng.toFixed(5) });
}

// Duplicate proximity check (<10 m apart): hard fail only for same-address
// duplicates; adjacent different addresses (e.g. 5/6 Chapel Row) warn.
for (let i = 0; i < venues.length; i++) {
  for (let j = i + 1; j < venues.length; j++) {
    const d = hav(venues[i], venues[j]);
    if (d < 10) {
      const sameAddr = venues[i].addr && venues[i].addr === venues[j].addr;
      const sameName = venues[i].n.toLowerCase() === venues[j].n.toLowerCase();
      const msg = `venues ${venues[i].id} and ${venues[j].id} are ${Math.round(d)}m apart (<10m)${sameAddr ? ' SAME ADDRESS' : ''}`;
      // Same building, different venues (e.g. bakery + upstairs restaurant) is legitimate.
      if (sameAddr && sameName) errors.push(msg);
      else warnings.push(msg + ' — adjacent/same-building units, check geocode');
    }
  }
}

if (errors.length) {
  console.error('[venues] ERRORS:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
writeFileSync(join(root, 'js', 'venues.json'), JSON.stringify(venues));
console.log(`[venues] wrote js/venues.json: ${venues.length} venues`);

// Write geocoded CSV back (input untouched)
const cols = Object.keys(rows[0] || {});
const outCsv = [cols.join(','), ...geocodedRows.map((r) => cols.map((c) => csvEscape(r[c])).join(','))].join('\n') + '\n';
writeFileSync(join(root, 'venues-geocoded.csv'), outCsv);
console.log('[venues] wrote venues-geocoded.csv for Mac to check');

// Coverage report: kind x band cells
const cells = {};
for (const v of venues) for (const k of v.kinds) { const key = `${k} ${v.band}`; cells[key] = (cells[key] || 0) + 1; }
console.log('[venues] kind x band:', cells);
for (const w of warnings) console.log('[venues] warn:', w);
