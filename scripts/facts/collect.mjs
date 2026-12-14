// collect.mjs — pull raw records for the Bath bbox from open sources.
// Saves scripts/facts/raw/*.json with source IDs. Re-runnable (overwrites raw).
//   node scripts/facts/collect.mjs [--only osm|wikidata|nhle|wiki]
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { BBOX, UA } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const rawDir = join(here, 'raw');
mkdirSync(rawDir, { recursive: true });
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const bboxStr = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;

async function fetchJson(url, opts = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...(opts.headers || {}) }, ...opts });
  if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 120)}`);
  return r.json();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- OpenStreetMap via Overpass ----------
async function collectOsm() {
  const q = `[out:json][timeout:120];
(
  node["historic"](${bboxStr});
  way["historic"](${bboxStr});
  relation["historic"](${bboxStr});
  node["memorial"](${bboxStr});
  node["tourism"="artwork"](${bboxStr});
  node["tourism"="attraction"](${bboxStr});
  node["heritage"](${bboxStr});
  way["heritage"](${bboxStr});
  node["building:listed"](${bboxStr});
  way["building:listed"](${bboxStr});
  node["name"]["historic"](${bboxStr});
  way["name"]["addr:street"](${bboxStr});
);
out center tags;`;
  const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.nchc.org.tw/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const r = await fetch(ep, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q)
      });
      if (!r.ok) throw new Error('Overpass ' + r.status);
      const j = await r.json();
      const recs = (j.elements || []).map((e) => {
        const t = e.tags || {};
        const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
        if (lat == null || lng == null) return null;
        const desc = [t.description, t['description:en'], t.note, t.wikipedia ? `Wikipedia: ${t.wikipedia}` : '', t.wikidata ? `Wikidata: ${t.wikidata}` : ''].filter(Boolean).join(' ');
        return {
          source: 'osm', sourceId: `${e.type}/${e.id}`, lat, lng,
          title: t.name || t['name:en'] || t.ref || '(unnamed)',
          text: desc, tags: t, url: `https://www.openstreetmap.org/${e.type}/${e.id}`
        };
      }).filter(Boolean);
      writeFileSync(join(rawDir, 'osm.json'), JSON.stringify(recs, null, 1));
      console.log(`[osm] ${recs.length} records`);
      return;
    } catch (e) { lastErr = e; console.log('[osm] endpoint failed:', e.message); await sleep(2000); }
  }
  throw lastErr || new Error('OSM failed');
}

// ---------- Wikidata SPARQL (geotagged items in Bath) ----------
async function collectWikidata() {
  const sparql = `SELECT ?item ?itemLabel ?coord ?desc ?inception ?creatorLabel WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord.
    bd:serviceParam wikibase:areaBoundaries "LINESTRING(${BBOX.west} ${BBOX.south}, ${BBOX.east} ${BBOX.north})"^^geo:wktLiteral.
  }
  OPTIONAL { ?item wdt:P571 ?inception. }
  OPTIONAL { ?item wdt:P170 ?creator. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  ?item schema:description ?desc.
  FILTER(LANG(?desc) = "en")
} LIMIT 2000`;
  const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql);
  const j = await fetchJson(url, { headers: { Accept: 'application/sparql-results+json' } });
  const recs = (j.results?.bindings || []).map((b) => {
    const m = (b.coord?.value || '').match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    if (!m) return null;
    const qid = (b.item?.value || '').split('/').pop();
    return {
      source: 'wikidata', sourceId: qid, lat: parseFloat(m[2]), lng: parseFloat(m[1]),
      title: b.itemLabel?.value || qid, text: b.desc?.value || '',
      inception: b.inception?.value || '', creator: b.creatorLabel?.value || '',
      url: `https://www.wikidata.org/wiki/${qid}`
    };
  }).filter(Boolean);
  writeFileSync(join(rawDir, 'wikidata.json'), JSON.stringify(recs, null, 1));
  console.log(`[wikidata] ${recs.length} records`);
}

// ---------- Historic England NHLE ----------
// The NHLE bulk download is a large zip; the list API allows search by place.
// We query the public list search endpoint per Bath parish area and keep
// entries with a grid reference / lat-lng. Licence: OGL v3.0 (attribution in CREDITS).
async function collectNhle() {
  const recs = [];
  // NHLE search API (public). Falls back gracefully if shape changes.
  const queries = ['Bath', 'Bath and North East Somerset'];
  for (const q of queries) {
    try {
      const url = `https://historicengland.org.uk/api/listing/search?search=${encodeURIComponent(q)}&pageSize=100`;
      const j = await fetchJson(url);
      const items = j.results || j.items || j.data || [];
      for (const it of items) {
        const lat = it.latitude ?? it.lat, lng = it.longitude ?? it.lng;
        if (lat == null || lng == null) continue;
        if (lat < BBOX.south - 0.02 || lat > BBOX.north + 0.02 || lng < BBOX.west - 0.02 || lng > BBOX.east + 0.02) continue;
        recs.push({
          source: 'nhle', sourceId: String(it.listEntryNumber || it.id || it.uid || ''),
          lat, lng, title: it.name || it.title || '(listed building)',
          text: [it.summary, it.description, it.reasonForDesignation].filter(Boolean).join(' '),
          grade: it.grade || '', url: it.url || `https://historicengland.org.uk/listing/the-list/list-entry/${it.listEntryNumber || it.id}`
        });
      }
      console.log(`[nhle] query "${q}": ${items.length} items, kept so far ${recs.length}`);
    } catch (e) { console.log('[nhle] query failed:', q, e.message); }
    await sleep(500);
  }
  // Dedupe by sourceId
  const seen = new Set(); const deduped = recs.filter((r) => r.sourceId && !seen.has(r.sourceId) && seen.add(r.sourceId));
  writeFileSync(join(rawDir, 'nhle.json'), JSON.stringify(deduped, null, 1));
  console.log(`[nhle] ${deduped.length} records`);
}

// ---------- Wikipedia geotagged (background source text only) ----------
async function collectWiki() {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gsradius=5000&gslimit=500&gscoord=${((BBOX.south + BBOX.north) / 2)}|${((BBOX.west + BBOX.east) / 2)}&format=json`;
  const j = await fetchJson(url);
  const pages = j.query?.geosearch || [];
  const recs = [];
  for (const p of pages) {
    try {
      const u2 = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&exchars=1200&titles=${encodeURIComponent(p.title)}&format=json`;
      const j2 = await fetchJson(u2);
      const page = Object.values(j2.query?.pages || {})[0];
      recs.push({
        source: 'wikipedia', sourceId: String(p.pageid), lat: p.lat, lng: p.lon,
        title: p.title, text: (page?.extract || '').slice(0, 1200),
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`
      });
    } catch (e) { /* skip page */ }
    await sleep(120);
  }
  writeFileSync(join(rawDir, 'wikipedia.json'), JSON.stringify(recs, null, 1));
  console.log(`[wikipedia] ${recs.length} records`);
}

const jobs = { osm: collectOsm, wikidata: collectWikidata, nhle: collectNhle, wiki: collectWiki };
for (const [name, fn] of Object.entries(jobs)) {
  if (only && only !== name) continue;
  try { await fn(); } catch (e) { console.error(`[${name}] FAILED:`, e.message); }
}
console.log('collect done');
