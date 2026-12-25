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

test('3: the menu is a list; Popular walks is its own page; one Create a walk row', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const menu = html.slice(html.indexOf('<div class="modal" id="menu"'), html.indexOf('<div class="modal" id="walkEnd"'));
  for (const id of ['menuPopular', 'menuPlan', 'menuSaved', 'menuNearby', 'menuChat', 'openSetMenu', 'menuWalk']) assert.ok(menu.includes(`id="${id}"`), id);
  for (const v of ['home', 'popular']) assert.ok(menu.includes(`data-v="${v}"`), v);
  assert.ok(!menu.includes('data-v="create"') && !menu.includes('id="menuCreate"'), 'Create and Plan merged (owner, Dec 2026)');
  assert.match(menu, /<b>Create a walk<\/b><span>Start now or plan for later<\/span>/);
  const popular = menu.match(/data-v="popular"[\s\S]*?<\/section>/)[0];
  assert.ok(popular.includes('id="preMenu"') && popular.includes('data-back'), 'popular page has the walks and a back button');
  assert.ok(!menu.includes('id="openNearby"'), 'no duplicate Nearby button');
  // Shortcuts that mean "choose a walk" land on Popular walks.
  assert.equal((app.match(/openModal\('menu'\)/g) || []).length, 1, 'only openMenu opens the modal');
  assert.ok((app.match(/openMenu\('popular'\)/g) || []).length >= 4);
  assert.match(app, /dataset\.view !== 'home'\) \{ menuView\('home'\); return; \}/, 'Escape on a page goes back to the list');
});

test('3: menu view switching shows one page and labels the dialog', () => {
  const src = slice('const MENU_HEADS', '  $(\'menuBtn\')');
  const sections = ['home', 'popular', 'create'].map((v) => ({ dataset: { v }, hidden: false }));
  const attrs = {};
  const menu = { dataset: {}, classList: { contains: () => false }, querySelectorAll: () => sections, querySelector: () => null, setAttribute: (k, v) => { attrs[k] = v; } };
  const ctx = { $: (id) => (id === 'menu' ? menu : null), M: { trail: null, walk: {} }, Sv: { all: () => [] }, setTimeout, openModal() {}, walkStarted: () => false, isLaterPlan: () => false, syncPresetHearts() { ctx.synced = true; } };
  vm.createContext(ctx);
  vm.runInContext(src + 'this.menuView = menuView;', ctx);
  ctx.menuView('popular');
  assert.deepEqual(sections.map((s) => s.hidden), [true, false, true]);
  assert.equal(attrs['aria-labelledby'], 'menuPopH');
  assert.equal(ctx.synced, true, 'hearts refreshed when Popular walks opens');
  ctx.menuView('nonsense');
  assert.equal(menu.dataset.view, 'home');
});

test('4: Save answers at once; the offline map downloads in the background', () => {
  const fn = slice('async function saveCurrentWalk(', '// Plan sheet');
  assert.ok(!/await Sv\.offlinePack/.test(fn), 'offline pack is not awaited');
  assert.match(fn, /Sv\.offlinePack\(saved, T\)\.then/);
  const h = slice("if (act === 'ws-save') {", "if (act === 'ws-share')");
  assert.match(h, /b\.disabled = true; b\.textContent = 'Saving…'/);
  assert.match(slice('function walkSummaryHtml()', 'function openWalkSummary()'), /Sv\.getActive\(\) \? '♥ Saved' : '♥ Save'/);
});

// ---- Journey test (2026-12-25): a first-time visitor plans at home, then walks it in Bath ----
const mapSrc = fs.readFileSync(new URL('../js/map.js', import.meta.url), 'utf8');
const navSrc = fs.readFileSync(new URL('../js/nav.js', import.meta.url), 'utf8');
const callSrc = fs.readFileSync(new URL('../js/call.js', import.meta.url), 'utf8');
function sliceOf(src, start, end) { const a = src.indexOf(start), b = src.indexOf(end, a); assert.ok(a >= 0 && b > a, 'slice ' + start); return src.slice(a, b); }

test('journey F7: a 2 h plan is trimmed to fit, never below two stops', () => {
  // Points on a line, x in metres; 80 m a minute; 10 min at each stop.
  const byId = {}; for (let i = 1; i <= 10; i++) byId['s' + i] = { x: i * 300, m: 10 };
  const ctx = { byId, dist: (a, b) => Math.abs(a.x - b.x), walkMin: (m) => m / 80 };
  vm.createContext(ctx);
  vm.runInContext(sliceOf(mapSrc, 'function estWalkMinutes(', 'function estArrival(') + 'this.f = { estWalkMinutes, trimToBudget };', ctx);
  const ids = Object.keys(byId), origin = { x: 0 };
  assert.ok(ctx.f.estWalkMinutes(ids, origin, true) > 120 * 1.1);
  const out = ctx.f.trimToBudget(ids, origin, true, 120);
  assert.ok(ctx.f.estWalkMinutes(out, origin, true) <= 120 * 1.1, 'fits the budget');
  assert.ok(out.length >= 2 && out.length < ids.length);
  assert.equal(ctx.f.trimToBudget(ids, origin, true, 5).length, 2);
  assert.deepEqual(ctx.f.trimToBudget(ids, origin, true, 0), ids);
  // Headline sights (layer 1) stay while minor places can go.
  byId.s10.layer = 1; byId.s9.layer = 1;
  const kept = ctx.f.trimToBudget(ids, origin, true, 120);
  assert.ok(kept.includes('s10') && kept.includes('s9'), 'headline sights kept');
  assert.match(mapSrc, /if \(!t\.fixed && t\.budgetMin\) ids = trimToBudget\(/);
});

test('journey F13: raw Commons photo credits are cleaned and kept short', () => {
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(slice('function photoCredit(c)', 'function openStop(') + 'this.f = photoCredit;', ctx);
  assert.equal(ctx.f('Thermae_Spa.jpg: NH53 derivative work: Simple Bob (talk)'), 'Photo: Simple Bob · Wikimedia Commons');
  assert.equal(ctx.f('Diliff'), 'Photo: Diliff · Wikimedia Commons');
  assert.ok(ctx.f('x'.repeat(80)).length < 48 + 30);
});

test('journey F16: asides skip facts about the stop just visited or the next one', () => {
  const ctx = { M: { trail: { stops: ['a', 'b', 'c'] }, walk: { leg: 1 }, dist: (p, q) => Math.abs(p.lat - q.lat) * 111000 }, byId: { a: { n: 'Abbey', lat: 51.38 }, b: { n: 'Pump Room', lat: 51.381 }, c: { n: 'Circus', lat: 51.386 } } };
  vm.createContext(ctx);
  vm.runInContext(slice('function asideAboutStop(g)', 'function chattyTick()') + 'this.f = asideAboutStop;', ctx);
  assert.equal(ctx.f({ title: 'Pump Room', lat: 51.39 }), true);
  assert.equal(ctx.f({ title: 'Statue', lat: 51.3801 }), true, 'within 70 m of the last stop');
  assert.equal(ctx.f({ title: 'Statue', lat: 51.395, fact: 'Near the Abbey…' }), true);
  assert.equal(ctx.f({ title: 'Cross Bath', lat: 51.395, fact: 'Hot spring.' }), false);
});

test('journey F17/F20: arrival at the leg end; a later stop on the way is not a skip', () => {
  const ca = sliceOf(mapSrc, 'function checkArrival()', '\n  function ');
  assert.match(ca, /150/, 'leg end within 150 m of the stop counts');
  assert.match(ca, /onTheWay && walk\.d < \(L\.len \|\| 0\) - 60/);
});

test('journey F21: a loop walk ends at the start, not at its last stop', () => {
  assert.match(app, /if \(!opts\.force && t\.loop && t\.returnLeg && M\.walk\.run\)/);
  assert.match(app, /That was the last stop/);
  assert.match(app, /showEndCard\(\{ force: true \}\)/);
});

test('journey F1/F8: Plan a walk opens the planner; Now and Skip only once started', () => {
  assert.match(app, /welcomeLog\('plan'\); hideWelcome\(\); openPlanSheet\(\);/);
  assert.match(app, /const now = i === M\.walk\.leg && walkStarted\(\);/);
});

test('journey: Save on the walk-complete card saves the finished walk without making it active', () => {
  const fn = slice('async function saveCurrentWalk(', '// Plan sheet');
  assert.match(fn, /const T = opts\.trail \|\| M\.trail;/);
  assert.match(fn, /if \(!opts\.trail\) Sv\.setActive\(saved\.id\)/);
  assert.match(app, /saveCurrentWalk\(M\.trail \? \{\} : \{ trail: endTrail \}\)/);
  assert.match(app, /endTrail = M\.trail;\n\s*const wasSaved = !!Sv\.getActive\(\);/);
});

test('journey F18/F19: no leg cue while the call rings; no turn banner over the turn card', () => {
  assert.match(callSrc, /isRinging: \(\) => \$\('hannahPill'\)\?\.dataset\.mode === 'ring'/);
  assert.match(navSrc, /const arrivalBusy = window\.AurumCall\?\.isRinging\?\.\(\)/);
  assert.match(navSrc, /if \(cardShown && kind !== 'leg-start'\) return;/);
});

test('owner: Add to walk is greyed out with no walk and explains instead of starting a route', () => {
  const card = slice('function placeCardHtml(s, mode)', 'const info =');
  assert.match(card, /class="btn\$\{M\.trail \? '' : ' is-off'\}" data-act="toggle"/);
  const tog = slice('async function toggleStopOnWalk(s)', 'const i = M.trail.stops.indexOf');
  assert.match(tog, /if \(!M\.trail\) \{ noWalkToAdd\(\); return; \}/);
  assert.ok(!/guideTo/.test(tog), 'no route started from Add to walk');
  assert.match(slice('async function nearbyAdd(kind, id)', 'const A = '), /noWalkToAdd\(\)/);
  assert.match(app, /banner\('No walk yet', 'Plan a walk first, then add places to it'/);
});

test('owner: the Popular walks heart saves, and a second tap unsaves with Undo', () => {
  const h = slice('function addPresetHearts()', 'addPresetHearts();\n');
  assert.match(h, /const mine = Sv\.all\(\)\.filter\(\(x\) => x\.presetId === p\.title\);/);
  assert.match(h, /await Sv\.remove\(x\.id\)/);
  assert.match(h, /preMsg\(\`\$\{p\.title\} removed from Saved walks\.\`, async \(\) =>/, 'removal offers Undo');
  assert.ok(!/banner\(\`\$\{p\.title/.test(h), 'no banner: it sits behind the open menu');
  assert.match(h, /function syncPresetHearts\(\)/);
  assert.match(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /id="preMsg"[^>]*role="status"/);
  assert.match(app, /await Sv\.load\(\);\n\s*renderWelcome\(\);\n\s*syncPresetHearts\(\);/);
});

test('owner: one Create a walk planner for now or later, with optional free text', () => {
  const html = slice('function planSheetHtml()', 'function openPlanSheet()');
  assert.match(html, /<h2>Create a walk<\/h2>/);
  assert.match(html, /data-date="now" aria-pressed="\$\{!!d\.now\}">Now<\/button>/);
  assert.match(html, /\$\{d\.now \? '' : `<div class="grow"><p class="lbl">Start time<\/p>/, 'no start time for Now');
  assert.match(html, /id="planExtra"/);
  assert.match(html, /<option value="me"/);
  const ctx = vm.createContext({});
  vm.runInContext(slice('  function planAsTrail(d) {', '  async function showPlannedWalk() {') + '\nthis.p = planAsTrail;', ctx);
  const now = JSON.parse(JSON.stringify(ctx.p({ now: true, date: '2026-12-25', time: '10:00', start: { id: 'me' }, loop: 1 })));
  assert.deepEqual(now, { plan: { date: null, time: null, start: { id: 'me' } }, loop: true }, 'a Now walk has no planned date, so it starts at once');
  const fn = slice('async function showPlannedWalk()', '// Share link, calendar');
  assert.match(fn, /\$\{extra \? ' ' \+ extra : ''\}/, 'free text goes to Hannah');
  assert.match(app, /function inBathNow\(\)/);
});
