// build.mjs — write js/facts.json (+ compact index) from checked nuggets,
// report counts per theme/area/kind and coverage gaps.
//   node scripts/facts/build.mjs
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { BBOX, VISITOR_THEMES } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const outDir = join(here, 'out');
import { existsSync } from 'fs';
const checkedPath = existsSync(join(outDir, 'checked.json')) ? join(outDir, 'checked.json') : join(outDir, 'written.json');
const checked = JSON.parse(readFileSync(checkedPath, 'utf8'));

// Link nuggets to existing stops (data.js S) when within 40 m of a stop.
let stops = [];
try {
  const raw = readFileSync(join(root, 'js', 'data.js'), 'utf8');
  const json = raw.trim().replace(/^\/\*[\s\S]*?\*\//, '').trim().replace(/^window\.AURUM_DATA\s*=\s*/, '').replace(/;\s*$/, '');
  stops = JSON.parse(json).S || [];
} catch (e) { console.log('[build] could not load stops:', e.message); }
function hav(a, b) {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
// Deterministic keywords (write.mjs adds model keywords when a key is set):
// theme synonyms + years + salient title words, so search_facts retrieval
// works even before the model pass. E.g. ww2 -> bombing, blitz, raid, war, 1942.
const THEME_KEYWORDS = {
  ww2: ['bombing', 'bombed', 'blitz', 'raid', 'raids', 'war', '1942', 'baedeker', 'air raid'],
  roman: ['roman', 'romans', 'aquae sulis', 'sulis'],
  'spa-water': ['spa', 'spring', 'waters', 'bathing', 'pump room'],
  austen: ['jane austen', 'austen', 'persuasion', 'northanger'],
  christmas: ['christmas', 'xmas', 'carol', 'market', 'lights'],
  halloween: ['halloween', 'ghost', 'haunted', 'spooky', 'samhain'],
  'legends-ghosts': ['ghost', 'legend', 'haunted', 'story'],
  'film-tv': ['film', 'tv', 'screen', 'bridgerton', 'movie'],
  'regency-days': ['regency', 'promenade', 'festival', 'costume'],
  festivals: ['festival', 'music', 'concert', 'literature'],
  medieval: ['medieval', 'abbey', 'monk', 'priory'],
  georgian: ['georgian', 'crescent', 'terrace', 'assembly rooms'],
  'famous-residents': ['lived', 'home', 'house'],
  food: ['food', 'bun', 'tea', 'inn', 'tavern'],
  'gardens-river': ['garden', 'river', 'canal', 'park'],
  'victorian-industrial': ['victorian', 'railway', 'canal', 'bridge', 'mill']
};
function keywordsFor(w) {
  const out = new Set();
  for (const t of w.themes || []) for (const k of THEME_KEYWORDS[t] || []) out.add(k);
  for (const m of String(w.fact || '').matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)) out.add(m[1]);
  for (const word of String(w.title || '').toLowerCase().split(/[^a-z]+/).filter((s) => s.length > 3)) out.add(word);
  return [...out].slice(0, 24);
}
// Walkable-centre polygon (Mac): Royal Crescent – Bathwick – Widcombe – Green Park.
const CENTRE_POLY = [
  [51.3865, -2.3720], [51.3880, -2.3660], [51.3870, -2.3580], [51.3845, -2.3500],
  [51.3810, -2.3460], [51.3775, -2.3480], [51.3755, -2.3540], [51.3765, -2.3620],
  [51.3790, -2.3680], [51.3825, -2.3710]
];
function inPoly(lat, lng, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const nuggets = [];
let n = 0;
for (const w of Object.values(checked)) {
  if (w.skip || !w.fact) continue;
  n++;
  const id = `n${String(n).padStart(4, '0')}`;
  const primary = w.sources?.[0] || {};
  let stop = null, bestD = 40;
  for (const s of stops) {
    const d = hav({ lat: w.lat, lng: w.lng }, s);
    if (d < bestD) { bestD = d; stop = s.id; }
  }
  nuggets.push({
    id, lat: w.lat, lng: w.lng,
    title: w.title, fact: w.fact,
    themes: w.themes?.length ? w.themes : ['georgian'],
    keywords: w.keywords?.length ? w.keywords : keywordsFor(w),
    kind: w.kind, era: w.era,
    ...(stop ? { stop } : {}),
    source: primary.source ? `${primary.source} ${primary.sourceId || ''}`.trim() : 'unknown',
    ...(primary.url ? { sourceUrl: primary.url } : {}),
    confidence: w.confidence || 'medium',
    verified: w.verified === true,
    ...(w.checkFlag ? { checkFlag: w.checkFlag } : {}),
    visible: w.visible !== false
  });
}
nuggets.sort((a, b) => a.lat - b.lat || a.lng - b.lng);
nuggets.forEach((g, i) => { g.id = `n${String(i + 1).padStart(4, '0')}`; });

writeFileSync(join(root, 'js', 'facts.json'), JSON.stringify(nuggets));
console.log(`[build] wrote js/facts.json: ${nuggets.length} nuggets`);

// Counts per theme / kind / visitor theme
const byTheme = {}, byKind = {}, byVisitor = {};
for (const g of nuggets) {
  for (const t of g.themes) byTheme[t] = (byTheme[t] || 0) + 1;
  byKind[g.kind] = (byKind[g.kind] || 0) + 1;
  for (const v of VISITOR_THEMES) if (g.themes.some((t) => v.tags.includes(t))) byVisitor[v.id] = (byVisitor[v.id] || 0) + 1;
}
console.log('[build] by theme:', byTheme);
console.log('[build] by kind:', byKind);
console.log('[build] by visitor theme:', byVisitor);

// Coverage over the WALKABLE CENTRE polygon only (Mac): % of grid points
// with >=3 nuggets within 120 m. Full-bbox figure kept for reference.
function coverage(poly) {
  let total = 0, covered = 0; const gaps = [];
  const lats = poly.map((p) => p[0]), lngs = poly.map((p) => p[1]);
  for (let lat = Math.min(...lats); lat <= Math.max(...lats); lat += 0.0015) {
    for (let lng = Math.min(...lngs); lng <= Math.max(...lngs); lng += 0.0015) {
      if (!inPoly(lat, lng, poly)) continue;
      total++;
      const c = nuggets.filter((g) => hav({ lat, lng }, g) <= 120).length;
      if (c >= 3) covered++; else gaps.push({ lat: +lat.toFixed(4), lng: +lng.toFixed(4), count: c });
    }
  }
  return { total, covered, pct: total ? +((covered / total) * 100).toFixed(1) : 0, gaps };
}
const centre = coverage(CENTRE_POLY);
console.log(`[build] walkable-centre coverage: ${centre.covered}/${centre.total} (${centre.pct}%) have >=3 nuggets within 120 m`);
console.log(`[build] centre gaps (first 20): ${JSON.stringify(centre.gaps.slice(0, 20))}`);
let bTotal = 0, bCovered = 0;
for (let lat = BBOX.south; lat <= BBOX.north; lat += 0.002) for (let lng = BBOX.west; lng <= BBOX.east; lng += 0.002) { bTotal++; if (nuggets.filter((g) => hav({ lat, lng }, g) <= 120).length >= 3) bCovered++; }
console.log(`[build] full-bbox coverage (reference): ${bCovered}/${bTotal} (${((bCovered / bTotal) * 100).toFixed(1)}%)`);
const verifiedCount = nuggets.filter((g) => g.verified).length;
console.log(`[build] verified: ${verifiedCount}/${nuggets.length} (rest verified:false — do not deploy until checked/approved)`);
writeFileSync(join(outDir, 'build-report.json'), JSON.stringify({ count: nuggets.length, byTheme, byKind, byVisitor, centreCoveragePct: centre.pct, centreCovered: centre.covered, centreTotal: centre.total, gaps: centre.gaps.slice(0, 200), verified: verifiedCount }, null, 1));
