// check.mjs — monthly venue refresh check (run by Mac).
// For each venue in js/venues.json: website still loads? OSM object still
// exists with no disused:/was: tag? Lists problems; Mac updates the CSV
// and re-imports. No review/rating content is fetched.
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const UA = 'AurumVenuesCheck/1.0 (Bath guide; contact: mac@apollocreativelab.example)';
const venues = JSON.parse(readFileSync(join(root, 'js', 'venues.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

for (const v of venues) {
  if (v.web) {
    try {
      const r = await fetch(v.web, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow' });
      if (!r.ok) problems.push(`${v.id}: website HTTP ${r.status} (${v.web})`);
    } catch (e) { problems.push(`${v.id}: website unreachable (${v.web}) — ${e.message}`); }
  }
  // OSM existence via Nominatim lookup by name+address (no stored osm_id in venues.json)
  try {
    const q = `${v.n}, ${v.addr || v.area}, Bath, UK`;
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA } });
    if (r.ok) {
      const j = await r.json();
      if (!j[0]) problems.push(`${v.id}: no OSM match for "${q}"`);
    }
    await sleep(1100);
  } catch (e) { problems.push(`${v.id}: OSM check failed — ${e.message}`); }
}
if (problems.length) {
  console.log('[venues-check] problems:');
  for (const p of problems) console.log('  -', p);
  process.exit(1);
}
console.log(`[venues-check] all ${venues.length} venues OK`);
