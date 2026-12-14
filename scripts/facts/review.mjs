// review.mjs — generate review.html: nuggets by area on a map (Leaflet),
// plus 30 samples (~4 per visitor theme, incl. legend/medium) and 5 SKIPs.
//   node scripts/facts/review.mjs [--samples-only]
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { VISITOR_THEMES } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
const srcPath = existsSync(join(outDir, 'checked.json')) ? join(outDir, 'checked.json')
  : existsSync(join(outDir, 'written.json')) ? join(outDir, 'written.json') : null;
const data = srcPath ? JSON.parse(readFileSync(srcPath, 'utf8')) : {};
const all = Object.values(data);
let facts = all.filter((w) => !w.skip && w.fact);
const skips = all.filter((w) => w.skip);
if (!facts.length) {
  // Fall back to the built js/facts.json (seed set) so review.html always renders.
  try {
    const built = JSON.parse(readFileSync(join(here, '..', '..', 'js', 'facts.json'), 'utf8'));
    facts = built.map((g) => ({ key: g.id, lat: g.lat, lng: g.lng, title: g.title, fact: g.fact, themes: g.themes, kind: g.kind, era: g.era, confidence: g.confidence, visible: g.visible, sources: [{ source: g.source, sourceId: '', url: g.sourceUrl }] }));
  } catch (e) {}
}

// Pick ~4 per visitor theme, spread by latitude, incl. legend/medium where possible.
function pickSamples() {
  const picked = [];
  const used = new Set();
  for (const v of VISITOR_THEMES) {
    if (v.id === 'surprise') continue;
    const pool = facts.filter((w) => (w.themes || []).some((t) => v.tags.includes(t)) && !used.has(w.key))
      .sort((a, b) => a.lat - b.lat);
    const want = [];
    // prefer one legend/medium if available
    const special = pool.find((w) => w.confidence === 'legend') || pool.find((w) => w.confidence === 'medium');
    if (special) want.push(special);
    for (let i = 0; want.length < 4 && i < pool.length; i++) {
      const cand = pool[Math.floor((i + 0.5) * pool.length / 4)];
      if (cand && !want.includes(cand)) want.push(cand);
    }
    for (const w of want) { if (!used.has(w.key)) { used.add(w.key); picked.push({ ...w, visitorTheme: v.n }); } }
  }
  // top up to 30 with spread picks
  const rest = facts.filter((w) => !used.has(w.key)).sort((a, b) => a.lat - b.lat);
  while (picked.length < 30 && rest.length) {
    const w = rest.splice(Math.floor(rest.length / 2), 1)[0];
    used.add(w.key); picked.push({ ...w, visitorTheme: 'Surprise me' });
  }
  return picked.slice(0, 30);
}
const samples = pickSamples();
const skipSamples = skips.slice(0, 5);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const srcLine = (w) => (w.sources || []).map((s) => `${esc(s.source)} ${esc(s.sourceId || '')}`).join(' · ');

const sampleCards = samples.map((w) => `
  <article class="card">
    <h3>${esc(w.title)}</h3>
    <p class="meta">${esc(w.visitorTheme)} · ${esc((w.themes || []).join(', '))} · ${esc(w.kind)} · ${esc(w.era)} · confidence: <b>${esc(w.confidence)}</b> · visible: ${w.visible ? 'yes' : 'no'}</p>
    <p>${esc(w.fact)}</p>
    <p class="src">Source: ${srcLine(w)}${w.checkFlag ? `<br>⚠ Check flag: ${esc(w.checkFlag)}` : ''}</p>
  </article>`).join('');

const skipCards = skipSamples.map((w) => `
  <article class="card skip">
    <h3>SKIP — ${esc(w.title)}</h3>
    <p class="meta">Reason: ${esc(w.reason || 'too thin')}</p>
    <p class="src">Source: ${srcLine(w)}</p>
  </article>`).join('');

const points = facts.map((w) => [w.lat, w.lng, w.title]).map((p) => JSON.stringify(p)).join(',\n');

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Hannah facts — review</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f5f3ef;color:#1d2124}
header{padding:16px 20px;background:#13414a;color:#fff} header h1{margin:0;font-size:1.4rem}
main{max-width:1100px;margin:0 auto;padding:16px}
#map{height:420px;border-radius:12px;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.card{background:#fff;border:1px solid #e7e4de;border-radius:12px;padding:14px}
.card h3{margin:0 0 6px;font-size:1.05rem}.meta{color:#5f666b;font-size:.85rem;margin:0 0 8px}
.src{color:#5f666b;font-size:.85rem}.skip{opacity:.75;border-style:dashed}
h2{margin:24px 0 10px}
</style></head><body>
<header><h1>Hannah — Bath facts review</h1><p>${facts.length} facts · ${skips.length} skipped · ${samples.length} samples below (Mac: approve style before full batch)</p></header>
<main>
<div id="map"></div>
<h2>30 samples (~4 per visitor theme)</h2>
<div class="grid">${sampleCards}</div>
<h2>5 records skipped (check the threshold)</h2>
<div class="grid">${skipCards}</div>
</main>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const pts = [${points}];
const map = L.map('map').setView([51.3815,-2.3595],14);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);
for (const [lat,lng,t] of pts) L.circleMarker([lat,lng],{radius:4}).addTo(map).bindPopup(t);
</script>
</body></html>`;

writeFileSync(join(outDir, 'review.html'), html);
console.log(`[review] wrote out/review.html: ${samples.length} samples, ${skipSamples.length} skips, ${facts.length} mapped`);
