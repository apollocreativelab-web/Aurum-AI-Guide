// Unit tests for pocket mode (session 10, Part C).
// Run: npm test  (node --test scripts/test-live.mjs scripts/test-nav.mjs scripts/test-pocket.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makePocket(opts = {}) {
  let now = 1_700_000_000_000;
  let nextId = 1;
  const timers = new Map();
  const rafs = new Map();
  const events = [];
  const banners = [];
  const bar = { content: '#f6f6f5', getAttribute() { return bar.content; }, setAttribute(k, v) { bar.content = v; } };
  const els = new Map();
  const docHandlers = new Map();
  const wake = { requests: 0, fail: !!opts.wakeFail, released: 0, listeners: [] };
  const fsState = { requests: 0, exits: 0, fail: !!opts.fsFail, active: false };

  function el(id) {
    if (!els.has(id)) {
      const handlers = new Map();
      els.set(id, {
        id, hidden: id === 'pocket', style: { setProperty(k, v) { this[k] = v; } }, textContent: '', checked: false,
        classList: { add() {}, remove() {}, contains() { return false; } },
        addEventListener(t, fn) { if (!handlers.has(t)) handlers.set(t, []); handlers.get(t).push(fn); },
        dispatch(t, ev = {}) { for (const fn of handlers.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, target: els.get(id), ...ev }); },
        contains() { return false; }, setAttribute() {}, getAttribute() { return null; }
      });
    }
    return els.get(id);
  }

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    Math, Date: { now: () => now }, Promise, JSON, Object, Array, String, Number, isNaN,
    setTimeout: (fn, ms = 0) => { const id = nextId++; timers.set(id, { id, fn, at: now + ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms = 0) => { const id = nextId++; timers.set(id, { id, fn, at: now + ms, interval: ms }); return id; },
    clearInterval: (id) => timers.delete(id),
    requestAnimationFrame: (fn) => { const id = nextId++; rafs.set(id, fn); return id; },
    cancelAnimationFrame: (id) => rafs.delete(id),
    navigator: {
      wakeLock: {
        request: async () => {
          wake.requests++;
          if (wake.fail) throw new Error('battery saver');
          return { addEventListener(t, fn) { wake.listeners.push(fn); }, release: async () => { wake.released++; } };
        }
      }
    },
    document: {
      readyState: 'complete', visibilityState: 'visible',
      body: { classList: { add() {}, remove() {} } },
      documentElement: {
        requestFullscreen: async () => { fsState.requests++; if (fsState.fail) throw new Error('no fullscreen'); fsState.active = true; },
      },
      exitFullscreen: async () => { fsState.exits++; fsState.active = false; },
      get fullscreenElement() { return fsState.active ? {} : null; },
      getElementById: (id) => el(id),
      querySelector: (sel) => sel.includes('theme-color') ? bar : null,
      addEventListener(t, fn) { if (!docHandlers.has(t)) docHandlers.set(t, []); docHandlers.get(t).push(fn); }
    },
    AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) },
    AurumUI: {
      banner: (a, b, o) => banners.push({ a, b, o }),
      openModal() {}, closeModal() {}
    },
    AurumStore: { pocketIntro: true, setPocketIntro(v) { this.pocketIntro = v; } },
    AurumMap: { trail: null, walk: { leg: 0, d: 0 }, byId: {}, refreshPosition() {} },
    AurumCall: { isActive: () => false },
    AurumLive: null
  };
  sandbox.window = sandbox;
  sandbox.AurumSetBarColour = (hex) => { bar.content = hex; };
  sandbox.AurumSyncBarColour = () => { bar.content = '#f6f6f5'; };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/pocket.js'), 'utf8'), ctx, { filename: 'js/pocket.js' });
  // The module wires its listeners on load (readyState complete); the fake
  // document does not run them, so wire the hold button here as the browser would.
  const btn = el('pocketUnlock');
  btn.addEventListener('pointerdown', (e) => { e.stopPropagation(); });

  async function advance(ms) {
    const target = now + ms;
    for (;;) {
      let next = null;
      for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at)) next = t;
      if (!next) break;
      now = next.at;
      if (next.interval != null) next.at = now + next.interval; else timers.delete(next.id);
      next.fn();
      await new Promise((r) => setImmediate(r));
    }
    now = target;
    await new Promise((r) => setImmediate(r));
  }
  function frame() { for (const [id, fn] of [...rafs]) { rafs.delete(id); fn(); } }
  return { sandbox, els, el, bar, wake, fs: fsState, events, banners, advance, frame, docHandlers, get now() { return now; } };
}

test('pocket mode: bars go black on entry and restore on exit; events logged', async () => {
  const p = makePocket();
  await p.sandbox.AurumPocket.enter();
  assert.equal(p.bar.content, '#000000');
  assert.equal(p.el('pocket').hidden, false);
  assert.equal(p.sandbox.AurumPocket.on, true);
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'on').length, 1);
  p.sandbox.AurumPocket.exit();
  assert.equal(p.bar.content, '#f6f6f5');
  assert.equal(p.el('pocket').hidden, true);
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'off').length, 1);
});

test('pocket mode: a 1 s hold does not exit; a 3 s hold does', async () => {
  const p = makePocket();
  await p.sandbox.AurumPocket.enter();
  const btn = p.el('pocketUnlock');
  btn.dispatch('pointerdown');
  await p.advance(1000);
  p.frame();
  btn.dispatch('pointerup');
  await p.advance(5000);
  assert.equal(p.sandbox.AurumPocket.on, true, '1 s hold must not exit');
  btn.dispatch('pointerdown');
  await p.advance(3000);
  assert.equal(p.sandbox.AurumPocket.on, false, '3 s hold exits');
  assert.equal(p.bar.content, '#f6f6f5');
});

test('pocket mode: taps, swipes and multi-touch on the overlay are swallowed', async () => {
  const p = makePocket();
  await p.sandbox.AurumPocket.enter();
  const overlay = p.el('pocket');
  let prevented = 0;
  const ev = { preventDefault() { prevented++; }, stopPropagation() {}, target: overlay };
  for (const t of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'pointerup', 'click']) overlay.dispatch(t, ev);
  assert.equal(prevented, 7);
  assert.equal(p.sandbox.AurumPocket.on, true);
});

test('pocket mode: wake lock is re-requested after visibilitychange and every 60 s', async () => {
  const p = makePocket();
  await p.sandbox.AurumPocket.enter();
  const first = p.wake.requests;
  assert.ok(first >= 1);
  for (const fn of p.docHandlers.get('visibilitychange') || []) fn();
  await new Promise((r) => setImmediate(r));
  assert.ok(p.wake.requests > first, 're-requested on visibilitychange');
  const before = p.wake.requests;
  await p.advance(60000);
  assert.ok(p.wake.requests > before, 're-requested after 60 s');
});

test('pocket mode: warning shown when the wake lock request fails', async () => {
  const p = makePocket({ wakeFail: true });
  await p.sandbox.AurumPocket.enter();
  assert.equal(p.banners.length, 1);
  assert.match(p.banners[0].a, /may lock itself/);
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'wakelock-fail').length, 1);
  assert.equal(p.sandbox.AurumPocket.on, true, 'still enters pocket mode after warning');
});

test('pocket mode: first-time pop-up is shown once, then skipped', async () => {
  const p = makePocket();
  p.sandbox.AurumPocket.start();
  assert.equal(p.sandbox.AurumPocket.on, false, 'pop-up first, not straight in');
  p.el('piDont').checked = true;
  p.el('piStart').dispatch('click');
  await new Promise((r) => setImmediate(r));
  assert.equal(p.sandbox.AurumStore.pocketIntro, false);
  assert.equal(p.sandbox.AurumPocket.on, true);
  p.sandbox.AurumPocket.exit();
  p.sandbox.AurumPocket.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.sandbox.AurumPocket.on, true, 'second time goes straight in');
});

test('pocket mode: fullscreen is requested on entry, exited on exit, and a drop stays in pocket mode', async () => {
  const p = makePocket();
  await p.sandbox.AurumPocket.enter();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.fs.requests, 1);
  assert.equal(p.fs.active, true);
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'fullscreen-on').length, 1);
  // Android drops fullscreen (edge swipe): stay in pocket mode, log it.
  p.fs.active = false;
  for (const fn of p.docHandlers.get('fullscreenchange') || []) fn();
  assert.equal(p.sandbox.AurumPocket.on, true, 'still in pocket mode');
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'fullscreen-lost').length, 1);
  // A deliberate tap on the unlock area re-requests fullscreen once.
  p.el('pocketUnlock').dispatch('pointerdown');
  await new Promise((r) => setImmediate(r));
  assert.equal(p.fs.requests, 2);
  p.el('pocketUnlock').dispatch('pointerup');
  // Exit releases fullscreen.
  p.sandbox.AurumPocket.exit();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.fs.exits, 1);
  assert.equal(p.fs.active, false);
});

test('pocket mode: fullscreen failure is logged and pocket mode still works', async () => {
  const p = makePocket({ fsFail: true });
  await p.sandbox.AurumPocket.enter();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.sandbox.AurumPocket.on, true);
  assert.equal(p.events.filter((e) => e.type === 'pocket' && e.kind === 'fullscreen-fail').length, 1);
});
