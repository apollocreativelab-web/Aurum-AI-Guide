// Bump the app version everywhere in one step:
//   node scripts/bump.mjs        -> increments the current version
//   node scripts/bump.mjs 113    -> sets an explicit version
// Updates: sw.js CACHE + SHELL ?v=, index.html ?v=, js/live.js ?v=,
// and window.AurumVersion in js/app.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const swPath = path.join(root, 'sw.js');
const htmlPath = path.join(root, 'index.html');
const appPath = path.join(root, 'js', 'app.js');
const livePath = path.join(root, 'js', 'live.js');

const sw = fs.readFileSync(swPath, 'utf8');
const m = sw.match(/const CACHE = 'aurum-v(\d+)';/);
if (!m) { console.error('CACHE not found in sw.js'); process.exit(1); }
const cur = Number(m[1]);
const next = process.argv[2] ? Number(process.argv[2]) : cur + 1;
if (!Number.isFinite(next) || next <= 0) { console.error('Invalid version'); process.exit(1); }

const from = String(cur), to = String(next);
const bump = (s) => s.replace(new RegExp(`\\?v=${from}\\b`, 'g'), `?v=${to}`);

let swOut = sw.replace(`const CACHE = 'aurum-v${from}';`, `const CACHE = 'aurum-v${to}';`);
swOut = bump(swOut);
fs.writeFileSync(swPath, swOut);

fs.writeFileSync(htmlPath, bump(fs.readFileSync(htmlPath, 'utf8')));
fs.writeFileSync(livePath, bump(fs.readFileSync(livePath, 'utf8')));

const app = fs.readFileSync(appPath, 'utf8');
const appOut = app.replace(/window\.AurumVersion = '\d+';/, `window.AurumVersion = '${to}';`);
if (appOut === app) { console.error('window.AurumVersion not found in js/app.js'); process.exit(1); }
fs.writeFileSync(appPath, appOut);

console.log(`Bumped aurum-v${from} -> aurum-v${to}`);
