// Review batch 1 tests (docs/reviews/2026-12-24-full-review.md, section 6):
// C1 station target, U1 turn arrows, W2 re-plan loop, W8 re-route from here,
// W1 saved walk overwrite, B2 restore order, D1 shared link reload.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const map = read('js/map.js');
const app = read('js/app.js');
const live = read('js/live.js');

function slice(src, from, to, label) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${label} block found`);
  return src.slice(a, b);
}

// Real place data from js/data.js.
function realData() {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(read('js/data.js'), ctx, { filename: 'js/data.js' });
  return ctx.window.AURUM_DATA;
}
const D = realData();

function stationHarness() {
  const S = D.S;
  const byId = Object.fromEntries(S.map((s) => [s.id, s]));
  byId.bathspa = byId.roman; // the old alias stays for saved data
  const ctx = vm.createContext({ S, byId, START: D.START, String, Set, Object, Array });
  const code = slice(map, '  const STATION_ID = ', '  const normId = ', 'station') + '\nthis.__st = { STATION_ID, isStationQuery };';
  vm.runInContext(code, ctx, { filename: 'js/map.js#station' });
  return { byId, S, ...ctx.__st };
}

function liveMatcher(st) {
  const M = { S: st.S, byId: st.byId, STATION_ID: st.STATION_ID, isStationQuery: st.isStationQuery };
  const ctx = vm.createContext({ window: { AurumMap: M }, String, Set, Object, Array, Math });
  const code = slice(live, '  const PLACE_ALIASES = {', '  function logPlaceMiss(', 'live matcher') + '\nthis.__m = { findPlaceMatch };';
  vm.runInContext(code, ctx, { filename: 'js/live.js#match' });
  return ctx.__m.findPlaceMatch;
}

test('C1: the station has its own target at the real station, and bathspa stays the Roman Baths alias', () => {
  const st = stationHarness();
  const station = st.byId[st.STATION_ID];
  assert.equal(st.STATION_ID, 'station');
  assert.equal(station.n, 'Bath Spa station');
  assert.equal(station.lat, D.START.lat);
  assert.equal(station.lng, D.START.lng);
  assert.equal(st.byId.bathspa.id, 'roman');
});

test('C1: station requests are recognised; places with "Station" in their name are not', () => {
  const { isStationQuery } = stationHarness();
  for (const q of ['take me back to the station', 'Bath Spa station', 'the train station', 'railway station', 'Take me to Bath Spa railway station please', 'how far is the station']) {
    assert.equal(isStationQuery(q), true, q);
  }
  for (const q of ['Green Park Station', 'Claverton Pumping Station', 'Oldfield Park & the Station', 'Thermae Bath Spa', 'Roman Baths']) {
    assert.equal(isStationQuery(q), false, q);
  }
});

test('C1: voice/chat matcher sends station requests to the station and keeps named places', () => {
  const st = stationHarness();
  const find = liveMatcher(st);
  for (const q of ['back to the station', 'Bath Spa station', 'the train station', 'railway station']) {
    assert.equal(find(q).place?.id, 'station', q);
  }
  assert.equal(find('Green Park Station').place?.id, 'greenpark');
  assert.equal(find('Thermae Bath Spa').place?.id, 'thermae');
  assert.equal(find('Roman Baths').place?.id, 'roman');
});

test('C1: offline matcher and offline "way to the station" answer use the station target', () => {
  const fp = slice(app, '  function findPlace(q) {', '  // Old merged ids', 'findPlace');
  assert.ok(/M\.isStationQuery\?\.\(q\)/.test(fp) && fp.indexOf('isStationQuery') < fp.indexOf('S.find('), 'station check runs before the substring match');
  assert.ok(!/byId\.bathspa/.test(app) && !/byId\.bathspa/.test(live), 'no code routes to the old bathspa id');
});

test('U1: each turn arrow head points the way its name says', () => {
  const block = slice(app, '  const TURN_ICONS = {', '  function turnIcon(', 'TURN_ICONS');
  const ctx = vm.createContext({});
  vm.runInContext(block.replace('const TURN_ICONS', 'this.T'), ctx);
  // Arrow head = second path. Its tip x is the point after the first move:
  // absolute "L6 6" or relative "l4 4" (tip = start x + 4).
  const tipX = (svg) => {
    const head = svg.match(/<path d="([^"]+)"\/>$/)[1];
    const m = head.match(/^M(\d+) \d+([Ll])(-?\d+) /);
    return m[2] === 'L' ? Number(m[3]) : Number(m[1]) + Number(m[3]);
  };
  assert.ok(tipX(ctx.T.left) < 12, `left arrow tip is on the left (x=${tipX(ctx.T.left)})`);
  assert.ok(tipX(ctx.T.right) > 12, `right arrow tip is on the right (x=${tipX(ctx.T.right)})`);
  assert.ok(/a4 4 0 0 0/.test(ctx.T.left), 'left arrow shaft bends left');
  assert.ok(/a4 4 0 0 1/.test(ctx.T.right), 'right arrow shaft bends right');
});

// ---- W2: re-plan only for walks without a chosen start ----
function gpsHarness(trailOpts) {
  const calls = { replan: 0, nav: 0, arrival: 0 };
  const START = { lat: 51.3781, lng: -2.3574 };
  const ctx = vm.createContext({
    window: { AurumNav: { onFix: () => { calls.nav++; } }, AurumUI: { updateLocLabel() {} } },
    START, BATH_ABBEY: { lat: 51.38148, lng: -2.35873 }, isNaN, Math,
    dist: (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 69440),
    moveMe() {}, syncMapBtn() {}, checkReturnArrival() {}, checkDetourProximity() {},
    replanFromHere: () => { calls.replan++; }, checkArrival: () => { calls.arrival++; return false; },
    map: { panTo() {} }
  });
  vm.runInContext('let me = null, gpsAccuracy = null, gpsHeading = null, gpsFixed = false, gpsPerm = "prompt", lastFixAt = 0, follow = false, detour = null, trail = null, walk = null;', ctx);
  vm.runInContext(slice(map, '  function onGpsFix(pos) {', '  let replanning = false;', 'onGpsFix'), ctx);
  ctx.__t = { stops: ['abbey', 'roman'], origin: { ...START }, preview: false, ...trailOpts };
  vm.runInContext('trail = __t; walk = { leg: 0, run: true };', ctx);
  const fix = () => ctx.onGpsFix({ coords: { latitude: 51.38735, longitude: -2.3678, accuracy: 10, heading: null } });
  return { calls, fix };
}

test('W2: a walk set to start at the station is not re-planned on every GPS fix; turn-by-turn runs', () => {
  const { calls, fix } = gpsHarness({ startLabel: 'Bath Spa station', plan: { start: { label: 'Bath Spa station', lat: 51.3781, lng: -2.3574 } } });
  for (let i = 0; i < 5; i++) fix();
  assert.equal(calls.replan, 0);
  assert.equal(calls.nav, 5);
});

test('W2: a walk with no chosen start, planned from the station before GPS, is still re-planned from the visitor', () => {
  const { calls, fix } = gpsHarness({ startLabel: null, plan: null });
  fix();
  assert.equal(calls.replan, 1);
});

// ---- W8: re-route from here keeps the walk ----
function rerouteHarness({ leg = 2, loop = false } = {}) {
  const ids = ['pulteney', 'milsom', 'assembly', 'circus', 'crescent', 'queensq'];
  const byId = Object.fromEntries(ids.map((id, i) => [id, { id, n: id, lat: 51.38 + i * 0.001, lng: -2.36 }]));
  const origin = { lat: 51.3781, lng: -2.3574 };
  const mk = (from, len) => ({ pts: [from], len });
  const state = {
    trail: {
      title: 'Georgian Bath', stops: ids.slice(), legs: ids.map((id) => mk({ lat: 0, lng: 0 }, 300)), len: 1800,
      origin, loop, returnLeg: loop ? mk({ lat: 0, lng: 0 }, 500) : null, startLabel: loop ? 'Bath Spa station' : null
    },
    walk: { leg, run: true, startedAt: 12345, d: 80 },
    skipped: new Set([1])
  };
  const calls = { draw: 0, save: 0, navReset: 0, built: null };
  const ctx = vm.createContext({
    byId, S: Object.values(byId), Math,
    window: { AurumNav: { buildLeg: (legObj, raw, c) => { calls.built = c; }, reset: () => { calls.navReset++; } }, AurumUI: { status() {} } },
    osrmLeg: async (from, to) => ({ pts: [from, to], len: 250, rawSteps: [], to }),
    walkMin: (m) => m / 60, drawRoute: () => { calls.draw++; }, saveWalk: () => { calls.save++; }
  });
  vm.runInContext('let trail, walk, skipped, me;', ctx);
  vm.runInContext(slice(map, '  async function rerouteFromHere() {', '  // Insert a place among the REMAINING', 'rerouteFromHere'), ctx);
  Object.assign(ctx, { __s: state });
  vm.runInContext('trail = __s.trail; walk = __s.walk; skipped = __s.skipped; me = { lat: 51.3874, lng: -2.3678 };', ctx);
  return { ctx, state, calls, ids };
}

test('W8: re-route keeps every stop, progress, skipped stops and the start time', async () => {
  const { ctx, state, calls, ids } = rerouteHarness({ leg: 2 });
  const ok = await ctx.rerouteFromHere();
  assert.equal(ok, true);
  assert.deepEqual(state.trail.stops, ids, 'all 6 stops kept');
  assert.equal(state.walk.leg, 2);
  assert.equal(state.walk.run, true);
  assert.equal(state.walk.startedAt, 12345);
  assert.deepEqual([...state.skipped], [1]);
  assert.deepEqual(state.trail.origin, { lat: 51.3781, lng: -2.3574 }, 'walk start kept');
  assert.ok(calls.draw === 1 && calls.save === 1 && calls.navReset === 1);
});

test('W8: the new leg starts where the visitor is and goes to the current stop', async () => {
  const { ctx, state, calls } = rerouteHarness({ leg: 2 });
  await ctx.rerouteFromHere();
  const leg = state.trail.legs[2];
  assert.deepEqual({ ...leg.pts[0] }, { lat: 51.3874, lng: -2.3678 });
  assert.equal(leg.to.id, 'assembly');
  assert.deepEqual({ ...calls.built.origin }, { lat: 51.3874, lng: -2.3678 });
  assert.equal(state.trail.legs[1].len, 300, 'other legs untouched');
  assert.equal(state.trail.len, 1800 - 300 + 250);
  assert.equal(state.walk.d, 0);
});

test('W8: on a circular walk\'s way back, re-route goes from the visitor to the real start', async () => {
  const { ctx, state } = rerouteHarness({ leg: 6, loop: true });
  const ok = await ctx.rerouteFromHere();
  assert.equal(ok, true);
  assert.deepEqual({ ...state.trail.returnLeg.to }, { lat: 51.3781, lng: -2.3574 });
  assert.equal(state.trail.stops.length, 6);
});

// ---- W1: ending a walk forgets the active saved walk ----
test('W1: ending or replacing a walk clears the active saved walk before anything else is drawn', () => {
  const body = slice(app, '  function endWalkAndClear(reason, opts = {}) {', '    M.stopWalk();', 'endWalkAndClear');
  assert.ok(/AurumSaved\?\.setActive\?\.\(null\)/.test(body), 'setActive(null) in endWalkAndClear');
  // A new walk always goes through applyTrail(..., { replace: true }), which
  // calls endWalkAndClear first; startSavedWalk sets the id only afterwards.
  assert.ok(/opts\.replace && trail\) window\.AurumUI\?\.endWalkAndClear/.test(map));
  const start = slice(app, '  async function startSavedWalk(w, opts = {}) {', '  function savedCardHtml(', 'startSavedWalk');
  assert.ok(start.indexOf('M.applyTrail(') < start.indexOf('Sv.setActive(w.id)'));
});

test('W1: auto-save writes only into the active saved walk, and nothing when none is active', async () => {
  const ctx = vm.createContext({ window: {}, localStorage: { getItem: () => null, setItem() {} }, console, Date, JSON, Math, Promise, Object, Array, String, Number, URLSearchParams, setTimeout, clearTimeout });
  ctx.self = ctx.window;
  vm.runInContext(read('js/saved.js'), ctx, { filename: 'js/saved.js' });
  const Sv = ctx.window.AurumSaved;
  assert.ok(Sv && Sv.syncActive, 'saved.js loaded');
  const a = await Sv.save({ name: 'History walk', stops: ['abbey', 'roman', 'milsom', 'assembly'], break: { venueId: 'cafe-lucca', after: 1 } });
  Sv.setActive(a.id);
  Sv.setActive(null); // what endWalkAndClear does now
  await Sv.syncActive({ stops: ['circus', 'crescent'], venue: null, loop: false });
  assert.deepEqual(Sv.get(a.id).stops, ['abbey', 'roman', 'milsom', 'assembly']);
});

// ---- B2: restore keeps the saved order ----
test('B2: restore never re-sorts, fills or reverses, and keeps a swapped-in stop in place', async () => {
  const byId = { abbey: { id: 'abbey' }, roman: { id: 'roman' }, milsom: { id: 'milsom' } };
  let applied = null;
  const saved = {
    title: 'History walk', stops: ['milsom', '__detour__', 'abbey', 'roman'], fixed: 0, preset: 0, leg: 2, run: true, startedAt: 5, skipped: [],
    detourStop: { n: 'Café Lucca', lat: 51.385, lng: -2.361 }, origin: { lat: 51.381, lng: -2.359 }, startLabel: 'Here', startKind: 'here'
  };
  const ctx = vm.createContext({
    byId, START: { lat: 51.3781, lng: -2.3574 }, normId: (i) => i, Array, Set, Math,
    loadSavedWalk: () => saved,
    applyTrail: async (t) => { applied = t; vm.runInContext('trail = { stops: __a.stops, legs: [], fixed: !!__a.fixed }', Object.assign(ctx, { __a: t })); return true; },
    drawRoute() {}, drawPins() {}, saveWalk() {}, window: {}
  });
  vm.runInContext('let trail = null, walk = { leg: 0 }, skipped = new Set(), detour = null, detourPaused = false;', ctx);
  vm.runInContext(slice(map, '  async function restoreWalk() {', '  // Arrival at stop index i', 'restoreWalk'), ctx);
  const ok = await ctx.restoreWalk();
  assert.equal(ok, true);
  assert.equal(applied.fixed, 1);
  assert.equal(applied.noReverse, true);
  assert.deepEqual(applied.stops, ['milsom', '__detour__', 'abbey', 'roman'], 'order and swapped-in stop kept');
  assert.equal(byId.__detour__.n, 'Café Lucca');
  assert.deepEqual({ lat: applied.start.lat, lng: applied.start.lng }, saved.origin, 'a "Here" start keeps its own point');
  assert.equal(vm.runInContext('trail.fixed', ctx), false, 'original fixed flag restored');
  assert.equal(vm.runInContext('walk.leg', ctx), 2);
});

// ---- D1: shared link read once ----
function sharedHarness({ inProgress = false, confirm = true, existing = [] } = {}) {
  const calls = { replace: [], saved: 0, started: 0, asked: 0, banners: [] };
  const list = existing.slice();
  const Sv = {
    decode: () => ({ walk: { name: 'Test share', stops: ['abbey', 'roman', 'pulteney'] }, dropped: [] }),
    all: () => list,
    save: async (w) => { calls.saved++; const s = { ...w, id: 'shared-' + calls.saved }; list.push(s); return s; },
    setActive() {}
  };
  const ctx = vm.createContext({
    location: { search: '?walk=abc&debug=1', href: 'https://x.test/?walk=abc&debug=1#map' },
    history: { state: null, replaceState: (s, t, u) => calls.replace.push(u) },
    URL, URLSearchParams, JSON, S: [{ id: 'abbey' }, { id: 'roman' }, { id: 'pulteney' }], Sv,
    banner: (a, b) => calls.banners.push(a), hasWalkInProgress: () => inProgress,
    startSavedWalk: async () => { calls.started++; return true; }, renderWelcome() {},
    window: { AurumDialog: { showConfirm: async () => { calls.asked++; return confirm; } } }
  });
  vm.runInContext(slice(app, '  async function openSharedWalk() {', '  // Map pin for "Drop a pin', 'openSharedWalk'), ctx);
  return { ctx, calls, list };
}

test('D1: opening a shared link removes ?walk= so a reload does not import it again', async () => {
  const { ctx, calls } = sharedHarness();
  assert.equal(await ctx.openSharedWalk(), true);
  assert.deepEqual(calls.replace, ['/?debug=1#map']);
  assert.equal(calls.started, 1);
});

test('D1: the same shared walk is not saved twice', async () => {
  const { ctx, calls, list } = sharedHarness({ existing: [{ id: 'shared-old', name: 'Test share', stops: ['abbey', 'roman', 'pulteney'] }] });
  await ctx.openSharedWalk();
  assert.equal(calls.saved, 0);
  assert.equal(list.length, 1);
});

test('D1: with a walk in progress the visitor is asked; "Keep my walk" keeps it and still saves the shared one', async () => {
  const { ctx, calls } = sharedHarness({ inProgress: true, confirm: false });
  assert.equal(await ctx.openSharedWalk(), false);
  assert.equal(calls.asked, 1);
  assert.equal(calls.started, 0);
  assert.equal(calls.saved, 1);
});
