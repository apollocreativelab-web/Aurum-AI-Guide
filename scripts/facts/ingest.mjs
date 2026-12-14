// ingest.mjs — ingest Mac-provided facts (facts-input.csv / .json in repo root)
// as the PRIMARY source. Validates required fields, normalises themes/kind/era,
// geocodes address-only rows via Nominatim (ODbL, 1 req/s), and writes
// scripts/facts/raw/provided.json in the same shape as collect.mjs output.
//   node scripts/facts/ingest.mjs [path/to/file.csv|json]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { THEMES, KINDS, ERAS, UA } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const rawDir = join(here, 'raw');
mkdirSync(rawDir, { recursive: true });

const inputPath = process.argv[2]
  ? (process.argv[2].startsWith(':') ? process.argv[2] : join(root, process.argv[2]))
  : (existsSync(join(root, 'facts-input.json')) ? join(root, 'facts-input.json') : join(root, 'facts-input.csv'));
if (!existsSync(inputPath)) {
  console.error(`[ingest] no input found. Expected ${join(root, 'facts-input.csv')} or facts-input.json (or pass a path).`);
  process.exit(1);
}
console.log(`[ingest] reading ${inputPath}`);

// --- minimal CSV parser (quoted fields, commas inside quotes) ---
function parseCsv(text) {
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

let rows;
if (inputPath.endsWith('.json')) {
  const j = JSON.parse(readFileSync(inputPath, 'utf8'));
  rows = Array.isArray(j) ? j : (j.facts || []);
} else {
  rows = parseCsv(readFileSync(inputPath, 'utf8'));
}
console.log(`[ingest] ${rows.length} rows`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function geocode(address) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address + ', Bath, UK')}`;
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) return null;
  const j = await r.json();
  return j[0] ? { lat: parseFloat(j[0].lat), lng: parseFloat(j[0].lon) } : null;
}

const out = []; const problems = [];
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const title = String(r.title || '').trim();
  const fact = String(r.fact || '').trim();
  const source = String(r.source || '').trim();
  let lat = parseFloat(r.lat), lng = parseFloat(r.lng);
  if (!title || !fact || !source) { problems.push(`row ${i + 2}: missing ${!title ? 'title ' : ''}${!fact ? 'fact ' : ''}${!source ? 'source' : ''}`.trim()); continue; }
  if ((isNaN(lat) || isNaN(lng)) && r.address) {
    const g = await geocode(String(r.address));
    if (g) { lat = g.lat; lng = g.lng; await sleep(1100); }
  }
  if (isNaN(lat) || isNaN(lng)) { problems.push(`row ${i + 2} "${title}": no lat/lng and no geocodable address`); continue; }
  const themesRaw = Array.isArray(r.themes) ? r.themes : String(r.themes || '').split(',').map((s) => s.trim()).filter(Boolean);
  const themes = themesRaw.filter((t) => THEMES.includes(t));
  out.push({
    source: 'provided', sourceId: `provided-${i + 1}`, lat, lng, title, text: fact,
    themes: themes.length ? themes : ['georgian'],
    kind: KINDS.includes(r.kind) ? r.kind : 'building',
    era: ERAS.includes(r.era) ? r.era : 'georgian',
    stop: r.stop || undefined, sourceUrl: r.sourceUrl || undefined,
    confidence: ['high', 'medium', 'legend'].includes(r.confidence) ? r.confidence : 'high',
    visible: String(r.visible ?? 'true') !== 'false',
    providedFact: fact, providedSource: source
  });
}
writeFileSync(join(rawDir, 'provided.json'), JSON.stringify(out, null, 1));
console.log(`[ingest] wrote ${out.length} records to raw/provided.json`);
if (problems.length) { console.log('[ingest] problems:'); for (const p of problems.slice(0, 30)) console.log('  -', p); }
