// Live review with the user (2026-12-25): issues found while clicking through the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
function slice(start, end) { const a = app.indexOf(start), b = app.indexOf(end, a); assert.ok(a >= 0 && b > a, 'slice ' + start); return app.slice(a, b); }

test('1: a walk planned for a later day is a preview; today or no date is not', () => {
  const ctx = { M: { walk: { run: false, leg: 0, d: 0 } }, Sv: { todayStr: () => '2026-12-25' } };
  vm.createContext(ctx);
  vm.runInContext(slice('function walkStarted()', 'async function askEndWalk') + 'this.f = { walkStarted, isLaterPlan };', ctx);
  assert.equal(ctx.f.isLaterPlan({ plan: { date: '2026-12-26' } }), true);
  assert.equal(ctx.f.isLaterPlan({ plan: { date: '2026-12-25' } }), false);
  assert.equal(ctx.f.isLaterPlan({ plan: null }), false);
  assert.equal(ctx.f.walkStarted(), false);
  ctx.M.walk.leg = 1; assert.equal(ctx.f.walkStarted(), true);
});

test("1: one start button, Close before start, I'm at only once started", () => {
  const status = slice('function status()', 'function arrive(');
  assert.match(status, /!started && isLaterPlan\(t\)/);
  assert.match(status, /const locOff = started &&/);
  assert.match(status, /started \? 'End walk' : 'Close'/);
  const sum = slice('function walkSummaryHtml()', 'function openWalkSummary()');
  assert.match(sum, /laterStart \? '<button[^']*ws-start/);
});

test("2: offline 'navigate to Sally Lunn's' finds the stop through the AI matcher", async () => {
  const src = slice('async function guideRequest(q)', '// Practical help offline');
  const stop = { id: 'sallylunn', n: "Sally Lunn's Bun" };
  let guided = null;
  const ctx = {
    GUIDE_RE: /\b(take me|guide me|navigate|directions? to)\b/i,
    noWalkRunning: () => true,
    findPlace: () => null,
    byId: { sallylunn: stop },
    M: { guideTo: async (id) => { guided = id; ctx.M.trail = { stops: [id] }; return true; } },
    window: { AurumLive: { findPlaceMatch: (q) => ({ place: /sally lunn/i.test(q) ? stop : null }) } }
  };
  vm.createContext(ctx);
  vm.runInContext(src + 'this.g = guideRequest;', ctx);
  const r = await ctx.g("navigate to Sally Lunn's?");
  assert.equal(guided, 'sallylunn');
  assert.match(r, /Sally Lunn's Bun/);
  assert.equal(await ctx.g('tell me about cheese'), null);
});

test('2: chat placeholder is not a broken ellipsis', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /placeholder="Ask Hannah\u2026"/);
});

test('3: the menu is a list; Popular walks and Create are their own pages', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const menu = html.slice(html.indexOf('<div class="modal" id="menu"'), html.indexOf('<div class="modal" id="walkEnd"'));
  for (const id of ['menuPopular', 'menuCreate', 'menuPlan', 'menuSaved', 'menuNearby', 'menuChat', 'openSetMenu', 'menuWalk']) assert.ok(menu.includes(`id="${id}"`), id);
  for (const v of ['home', 'popular', 'create']) assert.ok(menu.includes(`data-v="${v}"`), v);
  const popular = menu.match(/data-v="popular"[\s\S]*?<\/section>/)[0];
  assert.ok(popular.includes('id="preMenu"') && popular.includes('data-back'), 'popular page has the walks and a back button');
  const create = menu.match(/data-v="create"[\s\S]*?<\/section>/)[0];
  for (const id of ['qMenu', 'exMenu', 'buildMenu', 'micQMenu']) assert.ok(create.includes(`id="${id}"`), 'create page ' + id);
  assert.ok(!menu.includes('id="openNearby"'), 'no duplicate Nearby button');
  // Shortcuts that mean "choose a walk" land on Popular walks.
  assert.equal((app.match(/openModal\('menu'\)/g) || []).length, 1, 'only openMenu opens the modal');
  assert.ok((app.match(/openMenu\('popular'\)/g) || []).length >= 5);
  assert.match(app, /dataset\.view !== 'home'\) \{ menuView\('home'\); return; \}/, 'Escape on a page goes back to the list');
});

test('3: menu view switching shows one page and labels the dialog', () => {
  const src = slice('const MENU_HEADS', '  $(\'menuBtn\')');
  const sections = ['home', 'popular', 'create'].map((v) => ({ dataset: { v }, hidden: false }));
  const attrs = {};
  const menu = { dataset: {}, classList: { contains: () => false }, querySelectorAll: () => sections, querySelector: () => null, setAttribute: (k, v) => { attrs[k] = v; } };
  const ctx = { $: (id) => (id === 'menu' ? menu : null), M: { trail: null, walk: {} }, Sv: { all: () => [] }, setTimeout, openModal() {}, walkStarted: () => false, isLaterPlan: () => false };
  vm.createContext(ctx);
  vm.runInContext(src + 'this.menuView = menuView;', ctx);
  ctx.menuView('popular');
  assert.deepEqual(sections.map((s) => s.hidden), [true, false, true]);
  assert.equal(attrs['aria-labelledby'], 'menuPopH');
  ctx.menuView('nonsense');
  assert.equal(menu.dataset.view, 'home');
});

test('4: Save answers at once; the offline map downloads in the background', () => {
  const fn = slice('async function saveCurrentWalk(', '// Plan sheet');
  assert.ok(!/await Sv\.offlinePack/.test(fn), 'offline pack is not awaited');
  assert.match(fn, /Sv\.offlinePack\(saved, M\.trail\)\.then/);
  const h = slice("if (act === 'ws-save') {", "if (act === 'ws-share')");
  assert.match(h, /b\.disabled = true; b\.textContent = 'Saving…'/);
  assert.match(slice('function walkSummaryHtml()', 'function openWalkSummary()'), /Sv\.getActive\(\) \? '♥ Saved' : '♥ Save'/);
});
