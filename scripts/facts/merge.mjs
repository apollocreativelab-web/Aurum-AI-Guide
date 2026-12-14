// merge.mjs — dedupe raw records (same building from several sources -> one
// record with all sources) and snap each to a street-side "stand here" point.
// Output: scripts/facts/out/merged.json. Re-runnable.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { BBOX } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const rawDir = join(here, 'raw'), outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

function hav(a, b) {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const normTitle = (t) => String(t || '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const all = [];
for (const f of ['provided.json', 'osm.json', 'wikidata.json', 'nhle.json', 'wikipedia.json']) {
  const p = join(rawDir, f);
  if (!existsSync(p)) { console.log(`[merge] missing ${f} (run collect first)`); continue; }
  const recs = JSON.parse(readFileSync(p, 'utf8'));
  console.log(`[merge] ${f}: ${recs.length}`);
  all.push(...recs);
}

// Provided facts are curated 1:1 nuggets (several facts can share one spot) —
// never cluster them together. Open-data records cluster by proximity/title
// and attach to a provided fact at the same spot when one exists.
const clusters = [];
const providedRecs = all.filter((r) => r.source === 'provided');
const openRecs = all.filter((r) => r.source !== 'provided');
for (const r of providedRecs) {
  if (r.lat < BBOX.south - 0.01 || r.lat > BBOX.north + 0.01 || r.lng < BBOX.west - 0.01 || r.lng > BBOX.east + 0.01) continue;
  clusters.push({ lat: r.lat, lng: r.lng, title: r.title, sources: [r] });
}
for (const r of openRecs) {
  if (r.lat < BBOX.south - 0.01 || r.lat > BBOX.north + 0.01 || r.lng < BBOX.west - 0.01 || r.lng > BBOX.east + 0.01) continue;
  let placed = null;
  for (const c of clusters) {
    const d = hav(c, r);
    const cHasProvided = c.sources.some((s) => s.source === 'provided');
    if (cHasProvided && d <= 25) { placed = c; break; }
    if (!cHasProvided && (d <= 25 || (d <= 60 && normTitle(c.title) && normTitle(c.title) === normTitle(r.title)))) { placed = c; break; }
  }
  if (!placed) { clusters.push({ lat: r.lat, lng: r.lng, title: r.title, sources: [r] }); continue; }
  placed.sources.push(r);
}

const merged = clusters.map((c, i) => {
  const srcs = c.sources.map((s) => ({ source: s.source, sourceId: s.sourceId, url: s.url, title: s.title, text: (s.text || '').slice(0, 2000) }));
  const texts = srcs.map((s) => s.text).filter((t) => t && t.length > 20);
  const title = c.title && c.title !== '(unnamed)' ? c.title : (srcs.find((s) => s.title && s.title !== '(unnamed)')?.title || 'Bath detail');
  const provided = c.sources.find((s) => s.source === 'provided');
  return {
    key: `m${String(i).padStart(4, '0')}`,
    lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5),
    title,
    sourceText: texts.join('\n---\n').slice(0, 4000),
    sources: srcs,
    // Provided facts keep their own wording/themes (no Gemini rewrite needed);
    // write.mjs passes them through. Stand point = record point.
    ...(provided ? { provided: { fact: provided.providedFact || provided.text, themes: provided.themes, kind: provided.kind, era: provided.era, confidence: provided.confidence, visible: provided.visible, stop: provided.stop } } : {}),
    standLat: +c.lat.toFixed(5), standLng: +c.lng.toFixed(5)
  };
}).filter((m) => m.sourceText.length >= 20);

writeFileSync(join(outDir, 'merged.json'), JSON.stringify(merged, null, 1));
console.log(`[merge] ${merged.length} merged records from ${all.length} raw`);
const bySrc = {};
for (const m of merged) for (const s of m.sources) bySrc[s.source] = (bySrc[s.source] || 0) + 1;
console.log('[merge] source mentions:', bySrc);
