// Review batch 4 tests (docs/reviews/2026-12-24-full-review.md, section 6):
// A4-A12 prompt, tools and chat robustness; W7 menu footer; U2-U4 screen and
// accessibility fixes; C3/C4/D4 data and logs; B8 voice start points; plus the
// broken characters found in the translated stories once check-text read data/.
// No request reaches Gemini: the stream test uses a fake fetch.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const live = read('js/live.js');
const app = read('js/app.js');
const map = read('js/map.js');
const call = read('js/call.js');
const rules = JSON.parse(read('data/hannah-rules.json')).rules;
const tools = JSON.parse(read('data/hannah-tools.json'))[0].functionDeclarations;
const tool = (n) => tools.find((t) => t.name === n);

function slice(src, from, to, label) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${label} block found`);
  return src.slice(a, b);
}
function realData() {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(read('js/data.js'), ctx);
  return ctx.window.AURUM_DATA;
}
const D = realData();

// The real matcher (js/live.js) on the real places, with the station target.
function matcher(extra = {}) {
  const S = D.S;
  const byId = Object.fromEntries(S.map((s) => [s.id, s]));
  const sctx = vm.createContext({ S, byId, START: D.START, String, Set, Object, Array });
  vm.runInContext(slice(map, '  const STATION_ID = ', '  const normId = ', 'station') + '\nthis.st = { STATION_ID, isStationQuery };', sctx);
  const M = { S, byId, ...sctx.st, ...extra };
  const ctx = vm.createContext({ window: { AurumMap: M }, String, Array, Math, Set, Object, Number });
  vm.runInContext(slice(live, '  const PLACE_ALIASES = {', '  function logPlaceMiss(', 'matcher') + '\nthis.f = findPlaceMatch; this.k = kindConflict; this.r = resolveVoiceStart;', ctx);
  return { find: (q) => ctx.f(q).place?.n || null, kindConflict: ctx.k, resolveStart: ctx.r, M };
}

// ---- A5: broken text, and check-text now reads data/ ----
test('A5: no "caf?" left, and check-text scans data/*.json and api/', () => {
  assert.ok(!/caf\?/i.test(read('data/hannah-rules.json') + read('data/hannah-tools.json')));
  const ct = read('scripts/check-text.mjs');
  assert.ok(ct.includes("readdirSync(path.join(root, 'data'))") && ct.includes("['js', 'api']"), 'data and api scanned');
  assert.match(execFileSync(process.execPath, ['scripts/check-text.mjs'], { cwd: root, encoding: 'utf8' }), /check-text: ok/);
});

test('Translated stories: no lost characters (found by the wider check-text)', () => {
  for (const lg of ['fr', 'pl', 'ja', 'zh', 'ko', 'de', 'es', 'it', 'nl']) {
    const txt = read(`data/stories-i18n.${lg}.json`);
    assert.ok(!txt.includes('\uFFFD'), `${lg}: no replacement character`);
    assert.ok(!/ \? /.test(txt), `${lg}: no " ? " for a lost dash`);
  }
  assert.ok(!read('data/stories-i18n.json').includes('\uFFFD'));
  assert.match(JSON.parse(read('data/stories-i18n.ja.json')).kennet, /ジョン レニー/);
  assert.match(JSON.parse(read('data/stories-i18n.zh.json')).avon, /苍鹭/);
});

// ---- A6 / A7: prompt and tool contradictions, set_loop ----
test('A6: one length rule, food goes to find_food, open_in_maps not for pharmacies or the station', () => {
  assert.ok(!rules.some((r) => /2-4 natural sentences/.test(r)), 'no 2-4 sentence cap that fights HOW TO TALK');
  const practical = rules.find((r) => r.startsWith('PRACTICAL HELP'));
  assert.ok(!/languages\), food, coffee/.test(practical) && /For food and coffee use find_food/.test(practical));
  const om = tool('open_in_maps').description;
  assert.ok(!/a pharmacy|a train station/.test(om));
  assert.match(om, /Bath Spa station \(use guide_to_place\)/);
});

test('A7: set_loop is declared with a loop flag; no value means make it a loop', () => {
  const wc = tool('walk_control');
  assert.match(wc.parameters.properties.action.description, /set_loop/);
  assert.equal(wc.parameters.properties.loop.type, 'BOOLEAN');
  const line = slice(live, "if (action === 'set_loop') {", 'const ok = await M.setLoop(want);', 'set_loop');
  assert.ok(line.includes(": true;") && !line.includes('!M.trail.loop'), 'missing loop is true, not a toggle');
});

// ---- A4: no second reply after output has started ----
test('A4: a model that fails mid-stream does not fall back to a second model', async () => {
  const saved = { key: process.env.GEMINI_API_KEY, fetch: globalThis.fetch };
  process.env.GEMINI_API_KEY = 'test-key-not-real';
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url).match(/models\/([^:]+)/)[1]);
    const enc = new TextEncoder();
    let n = 0;
    const body = new ReadableStream({
      pull(ctrl) {
        if (n++ === 0) ctrl.enqueue(enc.encode('data: {"candidates":[{"content":{"parts":[{"text":"Half a rep"}]}}]}\n'));
        else ctrl.error(new Error('connection reset'));
      }
    });
    return { ok: true, status: 200, body };
  };
  try {
    const { geminiChatStream } = await import('../api/_lib.js');
    const got = [];
    await assert.rejects(async () => {
      for await (const ev of geminiChatStream({ system: 's', contents: [], tools: [], models: ['model-a', 'model-b'] })) got.push(ev);
    }, /connection reset/);
    assert.deepEqual(calls, ['model-a'], 'second model never called');
    assert.equal(got.length, 1);
  } finally {
    if (saved.key == null) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = saved.key;
    globalThis.fetch = saved.fetch;
  }
});

// ---- A10 / A11 / A12: call and chat robustness ----
test('A10: a reconnect waits for the new setupComplete; the refresh summary checks the new session', () => {
  const timer = slice(live, '    reconnectTimer = setTimeout(async () => {', '    }, delay);', 'reconnect timer');
  assert.ok(timer.indexOf('sessionReady = false') >= 0 && timer.indexOf('sessionReady = false') < timer.indexOf('await connect('), 'reset before connecting');
  assert.ok(live.includes('readyGen = gen;') && live.includes('if (readyGen === pendingGen) {'));
});

test('A11: when reconnecting gives up, the call ends with "try again"', () => {
  assert.ok(live.includes("new CustomEvent('aurum-live-gave-up', { cancelable: true"));
  const l = slice(call, "window.addEventListener('aurum-live-gave-up'", '});', 'listener');
  assert.ok(l.includes('e.preventDefault()') && l.includes("failCall('network'"));
});

test('A12: a server error mid-stream is not swallowed', () => {
  const block = slice(app, '        const onEvent = (j, evName) => {', '        };', 'onEvent');
  assert.ok(!block.includes('throw new Error(j.error)'), 'no throw inside parseSseChunk');
  assert.ok(block.includes('serverErr = String(j.error)'));
  assert.ok(app.includes("text = streamed ? streamed + ' \\u2026 (I was cut off. Please ask again in a moment.)' : '';"));
});

// ---- A8: place matching ----
test('A8: other kinds of place and extra words no longer match the wrong landmark', () => {
  const { find } = matcher();
  assert.equal(find('Bath Spa University'), null, 'not Thermae, not the University of Bath');
  assert.equal(find('Bathampton Mill Bath'), null);
  assert.equal(find('The Circus Restaurant'), null, 'falls through to the venue lookup');
  assert.equal(find('Royal Crescent Hotel'), null);
  assert.equal(find('the station'), 'Bath Spa station');
});

test('A8: normal names, typos and extra filler still match', () => {
  const { find } = matcher();
  const cases = {
    'Royal Cresent': 'Royal Crescent', 'Pultney Bridge': 'Pulteney Bridge', 'Jane Austin Centre': 'Jane Austen Centre',
    'take me to the Circus please': 'The Circus', 'Austen centre': 'Jane Austen Centre', 'Thermae': 'Thermae Bath Spa',
    'Roman Baths museum': 'Roman Baths', 'number 1 royal crescent': 'Royal Crescent', 'Holburne museum': 'Holburne Museum'
  };
  for (const [q, want] of Object.entries(cases)) assert.equal(find(q), want, q);
  assert.ok(app.includes('window.AurumLive?.kindConflict?.(q, hit.n)'), 'offline typed matcher uses the same check');
});

// ---- A9: find_food with filters keeps where and when ----
test('A9: filtered find_food searches from the walk at the arrival time', () => {
  const fn = slice(live, "      if (name === 'find_food') {", "      if (name === 'find_nearby')", 'find_food');
  assert.equal((fn.match(/const onWalk = args\.near === 'on_walk'/g) || []).length, 1, 'anchor computed once, before both branches');
  assert.ok(fn.indexOf('const onWalk') < fn.indexOf('A.findFood('), 'before the filtered branch');
  assert.ok(fn.includes('await A.findFood(kind, f, from, arrival)'));
  assert.equal((fn.match(/\+ farNoteF \}/g) || []).length, 2, 'far note on both filtered answers');
});

// ---- W7 / U2 / U3 / U4 ----
test('W7: the menu footer no longer calls real venues samples', () => {
  const html = read('index.html');
  assert.ok(!/sample venues/i.test(html));
  assert.match(html, /Any paid partner is labelled Partner/);
});

test('U4: the photo credit names Wikimedia Commons once', () => {
  const ctx = vm.createContext({ String });
  vm.runInContext(slice(app, '  function photoCredit(c) {', '  function openStop(', 'photoCredit') + '\nthis.p = photoCredit;', ctx);
  assert.equal(ctx.p('Wikimedia Commons'), 'Photo: Wikimedia Commons');
  assert.equal(ctx.p('Diliff'), 'Photo: Diliff · Wikimedia Commons');
  assert.equal(ctx.p('NH53\nderivative work'), 'Photo: NH53 derivative work · Wikimedia Commons');
});

test('U3: every map pin has a name; the position dot is not a button', () => {
  const pins = slice(map, '  function addPoiPin(it) {', '  map.on(\'zoomend\', drawPins);', 'pins');
  assert.ok(!pins.includes('m.addTo(pinsLayer)'), 'all pins go through addNamed');
  assert.ok((pins.match(/addNamed\(m, /g) || []).length >= 7);
  assert.match(pins, /places: \$\{names\.join\(', '\)\}/);
  assert.match(map, /interactive: false, keyboard: false, zIndexOffset: 1000/);
});

test('U2: button labels wrap and the turn card is opaque', () => {
  const css = read('styles.css');
  assert.match(css, /\.pc-row \.btn\{white-space:normal/);
  assert.match(css, /\.opts button\{min-width:0;[^}]*hyphens:auto/);
  assert.match(css, /#status\{background:var\(--bg\);backdrop-filter:none/);
});

// ---- D4 / C3 / C4 ----
test('D4: the place-miss log keeps the visitor\'s words in the sensitive field', () => {
  const fn = slice(live, '  function logPlaceMiss(', '  function findVenueByName(', 'logPlaceMiss');
  assert.match(fn, /GDPR-SENSITIVE/);
  assert.match(fn, /log\('place-miss', \{ tool, closest \}, \{ query:/);
});

test('C3: every venue near list uses current place ids', () => {
  const out = execFileSync(process.execPath, ['scripts/venues/refresh-near.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /0 venue\(s\) have a stale near list/);
  const ids = new Set(D.S.map((s) => s.id));
  for (const v of JSON.parse(read('js/venues.json'))) for (const n of v.near || []) assert.ok(ids.has(n), `${v.id}: ${n}`);
});

test('C4: the nearby import refuses to overwrite with a big drop', () => {
  const src = read('scripts/import-osm-nearby.mjs');
  const ctx = vm.createContext({ existsSync: (p) => p === 'cur', readFileSync: () => JSON.stringify({ counts: { cash: 30, pharmacy: 10, water: 8, police: 1 } }), JSON, Object });
  vm.runInContext(slice(src, 'export function shrunkKinds(', '\n}', 'shrunkKinds').replace('export ', '') + '\n}\nthis.f = shrunkKinds;', ctx);
  const drops = ctx.f('cur', { cash: 4, pharmacy: 9, water: 8 });
  assert.deepEqual(drops.map((d) => d.kind), ['cash'], 'cash 30 -> 4 stops the write; small kinds are ignored');
  assert.equal(ctx.f('none', { cash: 1 }).length, 0, 'no current file: write');
  assert.ok(src.includes("process.argv.includes('--force')") && src.includes('process.exit(1)'));
});

// ---- B8: voice start points ----
test('B8: a voice start must be a place the app knows, never guessed coordinates', () => {
  const STARTS = [{ id: 'station', label: 'Bath Spa station', lat: 51.3781, lng: -2.3574, kind: 'station' }, { id: 'abbey', label: 'Bath Abbey', lat: 51.38148, lng: -2.35873, kind: 'abbey' }, { id: 'lansdown', label: 'Lansdown Park & Ride', lat: 51.411, lng: -2.388, kind: 'parkride' }];
  const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 69440);
  const { resolveStart } = matcher({ STARTS, startById: (id) => STARTS.find((s) => s.id === id), gpsFixed: true, me: { lat: 51.3830, lng: -2.3600 }, dist });
  assert.equal(resolveStart('Bath Abbey').id, 'abbey');
  assert.equal(resolveStart({ label: 'the train station' }).id, 'station');
  assert.equal(resolveStart('Lansdown park and ride').id, 'lansdown');
  assert.equal(resolveStart({ label: 'The Circus' }).kind, 'place');
  assert.equal(resolveStart('here').kind, 'here');
  assert.equal(resolveStart({ label: 'Royal Hotel, Manvers Street', lat: 51.379, lng: -2.357 }), null, 'a made-up hotel point is refused');
  assert.equal(resolveStart({ label: 'x', lat: 51.38301, lng: -2.36001 }).kind, 'here', 'the visitor\'s own position is accepted');
  assert.match(slice(live, '        let planStart = null;', '        const plan = ', 'planStart'), /cannot look up a hotel or street address by voice/);
  assert.match(tool('show_walk').parameters.properties.start.description, /Never make up lat\/lng/);
});
