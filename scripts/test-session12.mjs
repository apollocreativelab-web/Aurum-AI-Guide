// Unit tests for session 12: shared confirmation pop-up, bottom sheet, walk editing tools.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDialogs() {
  const els = new Map();
  const docHandlers = new Map();
  const winHandlers = new Map();
  const events = [];
  const history = { stack: [], state: null, back() { this.stack.pop(); this.state = this.stack[this.stack.length - 1] || null; for (const fn of winHandlers.get('popstate') || []) fn(); } };
  function el(id) {
    if (!els.has(id)) {
      const handlers = new Map();
      els.set(id, {
        id, hidden: id === 'confirm' || id === 'toast' || id === 'appPopup', textContent: '', innerHTML: '', className: '', src: '',
        classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on === undefined ? !this._s.has(c) : on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
        addEventListener(t, fn) { if (!handlers.has(t)) handlers.set(t, []); handlers.get(t).push(fn); },
        dispatch(t, ev = {}) { for (const fn of handlers.get(t) || []) fn({ target: els.get(id), preventDefault() {}, stopPropagation() {}, ...ev }); },
        click() { this.dispatch('click'); },
        focus() { this.focused = true; },
        querySelector() { return null; },
        appendChild() {},
        setAttribute() {}, getAttribute() { return null; }
      });
    }
    return els.get(id);
  }
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, setTimeout: () => 1, clearTimeout() {},
    history: { pushState(s) { history.stack.push(s); history.state = s; }, back() { history.back(); }, get state() { return history.state; } },
    document: {
      activeElement: null,
      getElementById: (id) => el(id),
      createElement: () => el('created' + Math.random()),
      contains: () => true,
      addEventListener(t, fn) { if (!docHandlers.has(t)) docHandlers.set(t, []); docHandlers.get(t).push(fn); }
    },
    AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) }
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (t, fn) => { if (!winHandlers.has(t)) winHandlers.set(t, []); winHandlers.get(t).push(fn); };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/dialogs.js'), 'utf8'), ctx, { filename: 'js/dialogs.js' });
  return { sandbox, el, events, docHandlers, history };
}

test('showConfirm: confirm resolves true, cancel resolves false, telemetry logged', async () => {
  const d = makeDialogs();
  const p1 = d.sandbox.AurumDialog.showConfirm({ id: 'end-walk', title: 'End the walk?', message: 'M', confirmText: 'End walk', cancelText: 'Keep going', destructive: true });
  assert.equal(d.el('confirm').hidden, false);
  assert.equal(d.el('cfTitle').textContent, 'End the walk?');
  assert.equal(d.el('cfOk').classList.contains('cf-danger'), true);
  d.el('cfOk').click();
  assert.equal(await p1, true);
  assert.equal(d.el('confirm').hidden, true);
  const p2 = d.sandbox.AurumDialog.showConfirm({ id: 'x', title: 'T', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  d.el('cfCancel').click();
  assert.equal(await p2, false);
  assert.deepEqual(d.events.filter((e) => e.type === 'confirm').map((e) => e.result), ['confirm', 'cancel']);
});

test('showConfirm: Esc, backdrop and Android back all cancel', async () => {
  const d = makeDialogs();
  const p1 = d.sandbox.AurumDialog.showConfirm({ id: 'a', title: 'T', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  for (const fn of d.docHandlers.get('keydown') || []) fn({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(await p1, false);
  const p2 = d.sandbox.AurumDialog.showConfirm({ id: 'b', title: 'T', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  d.el('confirm').dispatch('click', { target: d.el('confirm') });
  assert.equal(await p2, false);
  const p3 = d.sandbox.AurumDialog.showConfirm({ id: 'c', title: 'T', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  d.history.back();
  assert.equal(await p3, false);
  assert.equal(d.el('confirm').hidden, true);
});

test('showConfirm: only one pop-up at a time (second cancels the first)', async () => {
  const d = makeDialogs();
  const p1 = d.sandbox.AurumDialog.showConfirm({ id: 'one', title: 'One', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  const p2 = d.sandbox.AurumDialog.showConfirm({ id: 'two', title: 'Two', message: 'M', confirmText: 'Yes', cancelText: 'No' });
  assert.equal(await p1, false);
  assert.equal(d.el('cfTitle').textContent, 'Two');
  d.el('cfOk').click();
  assert.equal(await p2, true);
});

test('toast: shows text and Undo action, hides after 6 s', async () => {
  const d = makeDialogs();
  let undone = 0;
  d.sandbox.AurumDialog.showToast('Removed The Circus', 'Undo', () => { undone++; });
  assert.equal(d.el('toast').hidden, false);
  assert.equal(d.el('toastT').textContent, 'Removed The Circus');
  assert.equal(d.el('toastA').textContent, 'Undo');
  d.el('toastA').click();
  assert.equal(undone, 1);
  assert.equal(d.el('toast').hidden, true);
});

test('bottom card (AurumPopup) still opens and closes', () => {
  const d = makeDialogs();
  let clicked = 0;
  d.sandbox.AurumPopup.open({ title: 'Add Hannah?', text: 'T', buttons: [{ label: 'Install', primary: true, onClick: () => { clicked++; } }] });
  assert.equal(d.el('appPopup').hidden, false);
  assert.equal(d.sandbox.AurumPopup.isOpen(), true);
  d.sandbox.AurumPopup.close();
  assert.equal(d.sandbox.AurumPopup.isOpen(), false);
  assert.equal(clicked, 0);
});

test('sheet: three heights (peek 150, half 50%, full screen-90) and back steps down then closes', async () => {
  const els = new Map();
  const winHandlers = new Map();
  const events = [];
  const history = { stack: [], state: null, back() { this.stack.pop(); this.state = this.stack[this.stack.length - 1] || null; for (const fn of winHandlers.get('popstate') || []) fn(); } };
  function el(id) {
    if (!els.has(id)) els.set(id, { id, hidden: id === 'sheet', innerHTML: '', dataset: {}, style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, focus() {}, addEventListener() {} });
    return els.get(id);
  }
  let lastPane = null;
  class FakePane {
    constructor(sel, settings) { this.settings = settings; this.breakpoints = { lockedBreakpoints: '' }; this.rendered = true; this.cur = settings.initialBreak; lastPane = this; }
    async present() {}
    async moveToBreak(br) { this.cur = br; }
    currentBreak() { return this.cur; }
    async setBreakpoints() {}
    destroy() { this.rendered = false; return Promise.resolve(); }
    destroyResets() {}
  }
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
    innerHeight: 800,
    history: { pushState(s) { history.stack.push(s); history.state = s; }, back() { history.back(); }, get state() { return history.state; } },
    document: { activeElement: null, getElementById: (id) => el(id), contains: () => true, addEventListener() {} },
    CupertinoPane: FakePane,
    AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) }
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (t, fn) => { if (!winHandlers.has(t)) winHandlers.set(t, []); winHandlers.get(t).push(fn); };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/dialogs.js'), 'utf8'), ctx, { filename: 'js/dialogs.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/sheet.js'), 'utf8'), ctx, { filename: 'js/sheet.js' });
  // Session 17: place cards have no peek — they open at half and close from half.
  await sandbox.AurumSheet.open({ kind: 'place', html: '<p>x</p>', height: 'half' });
  assert.equal(lastPane.settings.breaks.bottom.height, 0);
  assert.equal(lastPane.settings.breaks.middle.height, 400);
  assert.equal(lastPane.settings.breaks.top.height, 710);
  assert.equal(sandbox.AurumSheet.height, 'half');
  await sandbox.AurumSheet.moveTo('full');
  assert.equal(sandbox.AurumSheet.height, 'full');
  sandbox.AurumSheet.stepDown();
  await new Promise((r) => setImmediate(r));
  assert.equal(sandbox.AurumSheet.height, 'half');
  sandbox.AurumSheet.stepDown();
  await new Promise((r) => setImmediate(r));
  assert.equal(sandbox.AurumSheet.isOpen, false);
  assert.deepEqual(events.filter((e) => e.type === 'sheet').map((e) => e.height), ['half', 'full', 'half', 'closed']);
  // Other sheets keep peek.
  await sandbox.AurumSheet.open({ kind: 'stops', html: '<p>x</p>', height: 'peek' });
  assert.equal(lastPane.settings.breaks.bottom.height, 150);
  assert.equal(sandbox.AurumSheet.height, 'peek');
  sandbox.AurumSheet.stepDown();
  await new Promise((r) => setImmediate(r));
  assert.equal(sandbox.AurumSheet.isOpen, false);
});

test('live tools: remove_stop and skip_stop are in the shared tool list', () => {
  const tools = JSON.parse(fs.readFileSync(path.join(root, 'data/hannah-tools.json'), 'utf8'));
  const names = tools[0].functionDeclarations.map((d) => d.name);
  for (const name of ['remove_stop', 'skip_stop']) assert.ok(names.includes(name), `shared tools have ${name}`);
  const live = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  const token = fs.readFileSync(path.join(root, 'api/live-token.js'), 'utf8');
  assert.ok(live.includes("fetch('/data/hannah-tools.json')"), 'client loads shared tools');
  assert.ok(token.includes('loadTools()'), 'server loads shared tools');
});

test('live executeTool: remove_stop resolves a partial name and returns the new stop list', async () => {
  const src = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  // Extract executeTool + findPlaceByName/findVenueByName into a small sandbox.
  const start = src.indexOf('  function findPlaceByName(name) {');
  const end = src.indexOf('  async function handleToolCall(tc) {');
  assert.ok(start > 0 && end > start);
  const code = src.slice(start, end);
  const stops = ['pulteney', 'milsom', 'assembly', 'circus', 'crescent', 'queensq'];
  const byId = Object.fromEntries(stops.map((id) => [id, { id, n: { pulteney: 'Pulteney Bridge', milsom: 'Milsom Street', assembly: 'Assembly Rooms', circus: 'The Circus', crescent: 'Royal Crescent', queensq: 'Queen Square' }[id] }]));
  const events = [];
  let removed = null, skipped = 0;
  const M = {
    S: Object.values(byId), byId,
    trail: { stops: stops.slice(), venue: null },
    walk: { leg: 0 },
    skipped: new Set(),
    async removeStop(i) { removed = i; M.trail.stops = M.trail.stops.filter((_, k) => k !== i); return { name: byId[stops[i]].n }; },
    async skipCurrent() { skipped++; M.walk.leg++; return { name: byId[stops[0]].n }; }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN,
    AurumMap: M, AurumVenues: { ready: () => false }, AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) },
    AurumUI: { refreshStopList() {}, walkStopsLine: () => 'Pulteney Bridge (now), Milsom Street' }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext('function shortHash(s){return "x";}\n' + code + '\nwindow.__exec = runTool;', ctx, { filename: 'js/live.js#tools' });
  const r = await sandbox.__exec('remove_stop', { name: 'the Circus' });
  assert.equal(r.ok, true);
  assert.equal(r.removed, 'The Circus');
  assert.equal(removed, 3);
  assert.deepEqual(r.stops, ['Pulteney Bridge', 'Milsom Street', 'Assembly Rooms', 'Royal Crescent', 'Queen Square']);
  assert.equal(events.filter((e) => e.type === 'walk_edit' && e.action === 'remove' && e.via === 'voice').length, 1);
  const s = await sandbox.__exec('skip_stop', {});
  assert.equal(s.ok, true);
  assert.equal(skipped, 1);
  assert.equal(s.skipped, 'Pulteney Bridge');
  const miss = await sandbox.__exec('remove_stop', { name: 'Stonehenge' });
  assert.equal(miss.ok, false);
});
