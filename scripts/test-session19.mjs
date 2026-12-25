// Session 19 tests: reorder stops (locks, break, best order, debounce, tools).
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

const NAMES = {
  pulteney: 'Pulteney Bridge', milsom: 'Milsom Street', assembly: 'Assembly Rooms',
  circus: 'The Circus', crescent: 'Royal Crescent', queensq: 'Queen Square'
};
const STOPS = Object.keys(NAMES);

function makeMapHarness(opts = {}) {
  const events = [];
  const byId = Object.fromEntries(STOPS.map((id) => [id, { id, n: NAMES[id], lat: 51.38, lng: -2.36 }]));
  const state = {
    trail: {
      stops: STOPS.slice(), venue: opts.venue || null, brAfter: opts.brAfter ?? -1, brMinutes: 20,
      len: 3600, loop: false, origin: { lat: 51.38, lng: -2.36 }
    },
    walk: { leg: opts.leg || 0, d: 0, run: !!opts.run, startedAt: opts.startedAt || 0 },
    skipped: new Set()
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN, isFinite,
    byId, S: Object.values(byId), walk: state.walk, skipped: state.skipped,
    AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) },
    AurumSaved: { twoOptOrder: (ids) => ids.slice().reverse() },
    AurumVenues: { hoursAt: () => ({ open: true, text: 'open' }) },
    itinerary: () => ({ totals: { totalMinutes: 100, metres: 3600, endsAt: '11:45' }, rows: [] }),
    planDate: () => new Date('2026-12-22T10:00:00'), nowDate: () => new Date('2026-12-19T12:00:00'),
    sunsetHm: () => '16:03', londonDate: (d) => d,
    // Review B7: the real check compares finish and sunset as times on the day.
    endsAfterDark: (it) => it.totals.endsAt > '16:03',
    fmt: (m) => `${Math.floor(m / 60)} hr ${m % 60} min`,
    async editTrail(stops, o) {
      state.trail = { ...state.trail, stops: stops.slice(), brAfter: o.brAfter ?? state.trail.brAfter, venue: o.venueId ? state.trail.venue : null };
      return true;
    }
  };
  sandbox.window = sandbox;
  const start = map.indexOf('  function isLockedRow(i) {');
  const end = map.indexOf('  // Remove a stop (index) or the café break');
  assert.ok(start > 0 && end > start, 'reorder block found in map.js');
  const code = map.slice(start, end) + '\nwindow.__reorder = { isLockedRow, reorderStop, applyOrder, moveBreak, bestOrder, walkWarnings };';
  const ctx = vm.createContext(sandbox);
  vm.runInContext('let trail = null; let walk = null; let skipped = null;', ctx);
  vm.runInContext(code, ctx, { filename: 'js/map.js#reorder' });
  // Bind the closure variables to the harness state.
  vm.runInContext('trail = __state.trail; walk = __state.walk; skipped = __state.skipped;', Object.assign(ctx, { __state: state }));
  return { sandbox, state, events, R: sandbox.__reorder };
}

test('session 19: shared tool list has move_stop and reorder_stops (22 tools)', () => {
  const tools = JSON.parse(read('data/hannah-tools.json'));
  const names = tools[0].functionDeclarations.map((d) => d.name);
  assert.equal(names.length, 22);
  for (const n of ['move_stop', 'reorder_stops']) assert.ok(names.includes(n), `shared tools have ${n}`);
  const rules = JSON.parse(read('data/hannah-rules.json')).rules.join('\n');
  assert.ok(/REORDERING:/.test(rules), 'WALK RULES mention reordering');
});

test('session 19: before the walk starts every stop can move, including the first', () => {
  const { R } = makeMapHarness();
  assert.deepEqual(STOPS.map((_, i) => R.isLockedRow(i)), [false, false, false, false, false, false]);
});

test('session 19: once started, visited and current stops are locked; later stops are free', () => {
  const { R } = makeMapHarness({ run: true, leg: 2, startedAt: 1 });
  assert.deepEqual(STOPS.map((_, i) => R.isLockedRow(i)), [true, true, true, false, false, false]);
});

test('session 19: reorderStop moves a stop and keeps the break attached to its stop', async () => {
  const { R, state } = makeMapHarness({ venue: { id: 'cafe-lucca', n: 'Café Lucca' }, brAfter: 2 });
  const snap = await R.reorderStop(3, 2);
  assert.ok(snap, 'snapshot returned for Undo');
  assert.equal(snap.name, 'The Circus');
  assert.deepEqual(state.trail.stops, ['pulteney', 'milsom', 'circus', 'assembly', 'crescent', 'queensq']);
  assert.equal(state.trail.brAfter, 3, 'break stays after Assembly Rooms');
});

test('session 19: reorderStop refuses a locked stop', async () => {
  const { R, state } = makeMapHarness({ run: true, leg: 1, startedAt: 1 });
  assert.equal(await R.reorderStop(0, 3), null);
  assert.equal(await R.reorderStop(3, 1), null);
  assert.deepEqual(state.trail.stops, STOPS);
});

test('session 19: applyOrder applies several moves in one go and rejects locked changes', async () => {
  const { R, state } = makeMapHarness();
  const snap = await R.applyOrder(['pulteney', 'milsom', 'circus', 'assembly', 'crescent', 'queensq']);
  assert.ok(snap);
  assert.deepEqual(state.trail.stops, ['pulteney', 'milsom', 'circus', 'assembly', 'crescent', 'queensq']);
  const locked = makeMapHarness({ run: true, leg: 1, startedAt: 1 });
  assert.equal(await locked.R.applyOrder(['milsom', 'pulteney', 'assembly', 'circus', 'crescent', 'queensq']), null);
});

test('session 19: moveBreak moves the café to the end of the walk', async () => {
  const { R, state } = makeMapHarness({ venue: { id: 'cafe-lucca', n: 'Café Lucca' }, brAfter: 2 });
  const snap = await R.moveBreak(5);
  assert.ok(snap);
  assert.equal(snap.kind, 'break');
  assert.equal(state.trail.brAfter, 5);
  assert.deepEqual(state.trail.stops, STOPS);
});

test('session 19: bestOrder re-optimises free stops and logs the decision', async () => {
  const { R, state, events } = makeMapHarness();
  const res = await R.bestOrder();
  assert.ok(res);
  assert.deepEqual(state.trail.stops, STOPS.slice().reverse());
  const d = events.find((e) => e.type === 'decision' && e.what === 'best_order');
  assert.ok(d, 'decision logged');
  assert.equal(typeof d.kmBefore, 'number');
  assert.equal(typeof d.kmAfter, 'number');
});

test('session 19: walkWarnings flags a walk over 4 hours and after sunset', () => {
  const { R, sandbox } = makeMapHarness();
  sandbox.itinerary = () => ({ totals: { totalMinutes: 260, metres: 9000, endsAt: '17:30' }, rows: [] });
  const w = R.walkWarnings().map((x) => x.text).join(' | ');
  assert.ok(/after dark/.test(w), 'sunset warning');
  assert.ok(/over 4 hours/.test(w), '4-hour warning');
});

test('session 19: doReorder debounces 400 ms so five quick moves make one request', async () => {
  const calls = [];
  const timers = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].cancelled = true; },
    M: {
      trail: { stops: STOPS.slice(), venue: null, brAfter: -1 },
      isLockedRow: () => false,
      itinerary: () => ({ totals: { totalMinutes: 100, metres: 3600 } }),
      walkWarnings: () => [],
      async applyOrder(stops) { calls.push(stops.slice()); return { name: 'The Circus' }; },
      async undoEdit() { return true; }
    },
    renderStopList() {}, banner() {}, tellHannahWalk() {},
    AurumDialog: { showToast() {} }, AurumTelemetry: { log() {} }
  };
  sandbox.window = sandbox;
  const start = app.indexOf('  let reorderPending = null;');
  const end = app.indexOf('  async function doBestOrder(via) {');
  assert.ok(start > 0 && end > start, 'doReorder block found in app.js');
  const ctx = vm.createContext(sandbox);
  vm.runInContext(app.slice(start, end) + '\nwindow.__doReorder = doReorder;', ctx, { filename: 'js/app.js#reorder' });
  await sandbox.__doReorder(3, 2, 'buttons');
  await sandbox.__doReorder(2, 1, 'buttons');
  await sandbox.__doReorder(1, 0, 'buttons');
  await sandbox.__doReorder(0, 3, 'buttons');
  await sandbox.__doReorder(3, 4, 'buttons');
  const live = timers.filter((t) => !t.cancelled);
  assert.equal(live.length, 1, 'only the last timer survives');
  assert.equal(live[0].ms, 400, 'debounce is 400 ms');
  live[0].fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 1, 'one routing request for five moves');
  assert.deepEqual(calls[0], ['pulteney', 'milsom', 'assembly', 'crescent', 'circus', 'queensq']);
});

test('session 19: move_stop and reorder_stops tools move stops and log walk_edit', async () => {
  const start = live.indexOf('  function findPlaceByName(name) {');
  const end = live.indexOf('  async function handleToolCall(tc) {');
  assert.ok(start > 0 && end > start);
  const code = live.slice(start, end);
  const byId = Object.fromEntries(STOPS.map((id) => [id, { id, n: NAMES[id] }]));
  const events = [];
  const trail = { stops: STOPS.slice(), venue: { id: 'cafe-lucca', n: 'Café Lucca' }, brAfter: 2, brMinutes: 20 };
  const M = {
    S: Object.values(byId), byId, trail, walk: { leg: 0 }, skipped: new Set(),
    itinerary: () => ({ totals: { totalMinutes: 100, metres: 3600 } }),
    walkWarnings: () => [],
    async reorderStop(from, to) {
      const [m] = trail.stops.splice(from, 1);
      trail.stops.splice(to, 0, m);
      return { name: byId[m].n };
    },
    async moveBreak(to) { trail.brAfter = to; return { name: 'Café Lucca' }; },
    async editTrail(stops) { trail.stops = stops.slice(); return { name: 'x' }; }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN,
    AurumMap: M, AurumVenues: { ready: () => false }, AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) },
    AurumUI: { refreshStopList() {}, walkStopsLine: () => '' }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext('function shortHash(s){return "x";}\n' + code + '\nwindow.__exec = runTool;', ctx, { filename: 'js/live.js#tools' });
  const r = await sandbox.__exec('move_stop', { name: 'the Circus', before: 'Assembly Rooms' });
  assert.equal(r.ok, true);
  assert.equal(r.moved, 'The Circus');
  assert.equal(r.position, 3);
  assert.deepEqual(r.order, ['Pulteney Bridge', 'Milsom Street', 'The Circus', 'Assembly Rooms', 'Royal Crescent', 'Queen Square']);
  assert.equal(events.filter((e) => e.type === 'walk_edit' && e.action === 'reorder').length, 1);
  const b = await sandbox.__exec('move_stop', { name: 'the café', position: 'end' });
  assert.equal(b.ok, true);
  assert.equal(b.moved, 'Café Lucca');
  assert.equal(trail.brAfter, 5);
  const o = await sandbox.__exec('reorder_stops', { order: ['Royal Crescent', 'The Circus'] });
  assert.equal(o.ok, true);
  assert.deepEqual(o.order, ['Pulteney Bridge', 'Milsom Street', 'Royal Crescent', 'Assembly Rooms', 'The Circus', 'Queen Square']);
  const miss = await sandbox.__exec('move_stop', { name: 'Stonehenge', position: 'end' });
  assert.equal(miss.ok, false);
});
