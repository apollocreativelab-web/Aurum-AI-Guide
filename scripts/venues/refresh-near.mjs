// Recompute each venue's `near` (its 3 nearest guide places) in js/venues.json
// from the current js/data.js, with the same rule as import.mjs. No network;
// no other field changes. Run after places are merged or renamed (review C3:
// 21 venues still listed merged ids such as beehive, quietst and bathspa).
// Usage: node scripts/venues/refresh-near.mjs [--check]
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
function hav(a, b) {
  const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const raw = readFileSync(join(root, 'js', 'data.js'), 'utf8');
const stops = JSON.parse(raw.trim().replace(/^\/\*[\s\S]*?\*\//, '').trim().replace(/^window\.AURUM_DATA\s*=\s*/, '').replace(/;\s*$/, '')).S || [];
const path = join(root, 'js', 'venues.json');
const venues = JSON.parse(readFileSync(path, 'utf8'));
let changed = 0;
for (const v of venues) {
  if (!Number.isFinite(v.lat) || !Number.isFinite(v.lng)) continue;
  const near = stops.map((s) => ({ id: s.id, d: hav(v, s) })).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => x.id);
  if (JSON.stringify(near) !== JSON.stringify(v.near || [])) { v.near = near; changed++; }
}
if (process.argv.includes('--check')) {
  console.log(`[venues] ${changed} venue(s) have a stale near list`);
  process.exit(changed ? 1 : 0);
}
writeFileSync(path, JSON.stringify(venues));
console.log(`[venues] near refreshed for ${changed} of ${venues.length} venues`);
