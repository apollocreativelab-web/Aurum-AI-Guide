// Session 18 tests: ending a walk clears everything (one end-walk path).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const app = read('js/app.js');
const map = read('js/map.js');
const live = read('js/live.js');

function makeEndHarness() {
  const calls = { stopWalk: 0, sheetClose: [], modals: [], banners: [], notes: [], logs: [], toasts: 0, confirms: 0, battery: 0, pocket: 0 };
  const els = new Map();
  function el(id) {
    if (!els.has(id)) els.set(id, { id, hidden: false, innerHTML: '', textContent: '', classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } } });
    return els.get(id);
  }
  const M = {
    trail: { stops: ['a', 'b', 'c'], title: 'Georgian Bath' },
    walk: { leg: 1 },
    stopWalk() { calls.stopWalk++; M.trail = null; M.walk = { leg: 0 }; }
  };
  const sheet = { isOpen: true, kind: 'stops', close(reason) { calls.sheetClose.push(reason); sheet.isOpen = false; } };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, setTimeout: () => 1, clearTimeout() {},
    M, sheetMode: 'stops', sheetItem: { id: 'x' }, endShownFor: 'k', endSummary: { title: 'x' }, endThumbCanvas: {}, endThumbShare: {}, pocketHintTimer: 1,
    $: (id) => el(id),
    closeModal: (id) => calls.modals.push(id),
    openModal: (id) => calls.modals.push('open:' + id),
    openMenu: (v) => calls.modals.push('open:menu' + (v ? ':' + v : '')),
    banner: (a, b, opts) => calls.banners.push({ a, b, opts }),
    stopBatteryLog: () => { calls.battery++; },
    AurumSheet: sheet,
    AurumDialog: { cancelConfirm: () => { calls.confirms++; }, hideToast: () => { calls.toasts++; } },
    AurumVoice: { stopSpeaking() {} },
    speechSynthesis: { cancel() {} },
    AurumPocket: { exit: () => { calls.pocket++; } },
    AurumCall: { isActive: () => true },
    AurumLive: { connected: true, sendClientContent: (t) => calls.notes.push(t) },
    AurumTelemetry: { log: (type, fields) => calls.logs.push({ type, ...fields }) }
  };
  sandbox.window = sandbox;
  const start = app.indexOf('  function endWalkAndClear(reason, opts = {}) {');
  const end = app.indexOf('\n  function endWalk() {', start);
  assert.ok(start > 0 && end > start, 'endWalkAndClear found in app.js');
  const code = app.slice(start, end) + '\nwindow.__endWalkAndClear = endWalkAndClear;';
  const ctx = vm.createContext(sandbox);
  vm.runInContext(code, ctx, { filename: 'js/app.js#endWalkAndClear' });
  return { sandbox, calls, el, sheet, M };
}

test('session 18: endWalkAndClear closes the stop list, clears the walk, logs and shows the banner', () => {
  const h = makeEndHarness();
  const ok = h.sandbox.__endWalkAndClear('button');
  assert.equal(ok, true);
  assert.equal(h.calls.stopWalk, 1, 'M.stopWalk called');
  assert.equal(h.M.trail, null, 'trail cleared');
  assert.equal(h.M.walk.leg, 0, 'leg cleared');
  assert.deepEqual(h.calls.sheetClose, ['walk_end'], 'stop list sheet closed');
  assert.equal(h.sheet.isOpen, false, 'sheet is closed');
  assert.equal(h.sandbox.sheetMode, null, 'sheetMode cleared');
  assert.equal(h.sandbox.sheetItem, null, 'sheetItem cleared');
  assert.ok(h.calls.modals.includes('walkEnd'), 'end-of-walk card closed');
  assert.ok(h.calls.modals.includes('pocketIntro'), 'pocket intro closed');
  assert.equal(h.calls.confirms, 1, 'confirm pop-up cancelled');
  assert.equal(h.calls.toasts, 1, 'toast hidden');
  assert.equal(h.calls.battery, 1, 'battery logging stopped');
  assert.equal(h.calls.pocket, 1, 'pocket mode exited');
  assert.equal(h.sandbox.endShownFor, null, 'end card key reset');
  assert.equal(h.calls.notes.length, 1, 'Hannah told the walk ended');
  assert.ok(h.calls.notes[0].includes('ended the walk'), 'note text');
  const log = h.calls.logs.find((e) => e.type === 'walk' && e.action === 'end');
  assert.ok(log, 'walk end logged');
  assert.equal(log.reason, 'button');
  assert.equal(log.stopsVisited, 1);
  assert.equal(log.stopsTotal, 3);
  assert.equal(h.calls.banners.length, 1, 'banner shown');
  assert.equal(h.calls.banners[0].a, 'Walk ended');
  assert.equal(h.calls.banners[0].opts.buttons[0].label, 'Choose another walk');
  h.calls.banners[0].opts.buttons[0].onClick();
  assert.ok(h.calls.modals.includes('open:menu:popular'), 'banner button opens Popular walks');
});

test('session 18: a place card opened from the map stays open; silent end shows no banner or note', () => {
  const h = makeEndHarness();
  h.sheet.kind = 'place';
  h.sandbox.sheetMode = 'stop';
  h.sandbox.__endWalkAndClear('replaced', { silent: true });
  assert.deepEqual(h.calls.sheetClose, [], 'place card not closed');
  assert.equal(h.sheet.isOpen, true, 'place card stays open');
  assert.equal(h.calls.banners.length, 0, 'no banner when silent');
  assert.equal(h.calls.notes.length, 0, 'no Hannah note when silent');
  assert.equal(h.calls.logs.find((e) => e.type === 'walk').reason, 'replaced');
});

test('session 18: noNote skips the Hannah note (button end closes the call itself)', () => {
  const h = makeEndHarness();
  h.sandbox.__endWalkAndClear('button', { noNote: true });
  assert.equal(h.calls.notes.length, 0, 'no note');
  assert.equal(h.calls.banners.length, 1, 'banner still shown');
});

test('session 18: every end path calls endWalkAndClear', () => {
  assert.ok(app.includes("endWalkAndClear('button', { noNote: true })"), 'endWalk uses endWalkAndClear');
  assert.ok(app.includes("endWalkAndClear('button', { silent: true })"), 'getting_back ends the walk first');
  // Review B5: the last stop goes through finishWalkEarly (end card, then clear).
  assert.ok(app.includes("finishWalkEarly('last_stop_removed')") && /async function finishWalkEarly[\s\S]{0,400}endWalkAndClear\(via\)/.test(app), 'last stop removed/skipped ends the walk');
  assert.ok(app.includes("endWalkAndClear('finished', { silent: true, keepEndCard: true })"), 'end-of-walk card clears the walk');
  assert.ok(map.includes("window.AurumUI?.endWalkAndClear?.('replaced', { silent: true })"), 'replacing a walk clears the old one');
  assert.ok(live.includes("UI?.endWalkAndClear?.(via)"), 'clear_walk / walk_control end_walk');
  assert.ok(live.includes("UI?.endWalkAndClear?.(via, { silent: true })"), 'go_to_nearby end_walk');
  assert.ok(live.includes("(UI?.finishWalkEarly || UI?.endWalkAndClear)?.('last_stop_removed')"), 'voice last stop removed/skipped');
  assert.ok(!live.includes('M.stopWalk()'), 'no direct stopWalk left in live.js');
  assert.ok(app.includes('endWalkAndClear,'), 'endWalkAndClear exported on AurumUI');
});

test('session 18: new walks replace the old one; internal rebuilds do not', () => {
  assert.ok(app.includes("await M.applyTrail(r, false, { replace: true })"), 'build replaces');
  assert.ok(app.includes("await M.applyTrail({ ...p, fixed: 1, preset: 1, source: 'preset', ...(pp ? planAsTrail(pp) : {}) }, false, { replace: true })"), 'pickPreset replaces');
  assert.ok(app.includes("M.applyTrail(w, false, { replace: true })"), 'offline walk replaces');
  assert.ok(map.includes("return applyTrail({ title: 'To ' + target.n, stops, fixed: 1, br: null }, true, { replace: true })"), 'guideTo replaces');
  assert.ok(live.includes('}, true, { replace: true });'), 'show_walk replaces');
  // Review batch 2: addVenueBreak edits the walk in place (keeps progress).
  assert.ok(app.includes('M.editTrail([...M.trail.stops], { venueId: v.id'), 'addVenueBreak does not replace');
});

test('session 18: removing the last stop ends the walk; stop list shows the remove button', () => {
  assert.ok(map.includes('if (trail.stops.length <= 1) return { ...snap, name, kind: \'stop\', index, last: true };'), 'removeStop flags the last stop');
  assert.ok(app.includes('if (snap.last) { await finishWalkEarly(\'last_stop_removed\'); return; }'), 'stop list ends on last stop');
  assert.ok(!app.includes('t.stops.length > 1 ? `<button type="button" class="sl-btn sl-x"'), 'remove button shown for the last stop too');
  assert.ok(!app.includes('A walk needs at least one stop</div>'), 'no "needs at least one stop" hint');
  assert.ok(live.includes('if (snap.last) {'), 'voice remove_stop handles the last stop');
});

test('session 18: stopWalk clears storage and the synthetic detour stop', () => {
  const sw = map.match(/function stopWalk\(\) \{[\s\S]*?\n  \}/);
  assert.ok(sw, 'stopWalk found');
  assert.ok(sw[0].includes("localStorage.removeItem('aurum-walk')"), 'saved walk removed');
  assert.ok(sw[0].includes('delete byId.__detour__'), 'detour stop removed');
  assert.ok(sw[0].includes('window.AurumNav?.reset()'), 'navigation reset');
  assert.ok(!sw[0].includes('banner('), 'stopWalk no longer shows the old banner');
});

test('session 18: banner supports a single button', () => {
  assert.ok(app.includes('bB.hidden = !y;'), 'second button hidden when only one given');
  assert.ok(app.includes("banner('Walk ended', '', { id: 'walk-ended', ms: 10000, buttons: [{ label: 'Choose another walk'"), 'Walk ended banner with button');
});
