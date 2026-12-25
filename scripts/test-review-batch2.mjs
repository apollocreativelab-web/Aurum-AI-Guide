// Review batch 2 tests (docs/reviews/2026-12-24-full-review.md, section 6):
// A1 needs in food picks, A2/C2 going to a café, B1 Bath time for planned
// walks, B3 jump ahead needs good fixes, B4 restore limit, B5/B6 last stop and
// skip, B7 after dark past midnight, W9 bank holidays, W3/W10/W11 saved walks,
// calendar and plan days, P1 plan sheet preview and save (25 Dec screenshot).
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
const map = read('js/map.js');
const app = read('js/app.js');
const live = read('js/live.js');

function slice(src, from, to, label) {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${label} block found`);
  return src.slice(a, b);
}

// Load whole browser files into one sandbox with small stubs.
function load(files, extra = {}) {
  const w = {
    location: { search: '', origin: 'https://hannah.test', href: 'https://hannah.test/' },
    fetch: () => Promise.reject(new Error('no network in tests')),
    URLSearchParams, Intl, Date, console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, addEventListener() {}, document: { addEventListener() {}, getElementById: () => null },
    setTimeout, clearTimeout, btoa, atob, unescape, encodeURIComponent, ...extra
  };
  w.window = w;
  const ctx = vm.createContext(w);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return w;
}

// Run a snippet in a child Node with another time zone (TZ is read at start).
function inZone(tz, code) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: tz }, cwd: root, encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop());
}

// ---- W9: bank holidays and London time in venue hours ----
const V = load(['js/venues.js']).AurumVenues;
const at = (iso) => new Date(iso);

test('W9: England bank holidays, with Easter and weekend substitutes', () => {
  const h26 = V.bankHolidays(2026), h27 = V.bankHolidays(2027);
  assert.equal(h26['2026-12-25'], 'Christmas Day');
  assert.equal(h26['2026-12-28'], 'Boxing Day (substitute)', 'Boxing Day 2026 is a Saturday');
  assert.equal(h26['2026-04-03'], 'Good Friday');
  assert.equal(h26['2026-08-31'], 'Summer bank holiday');
  assert.equal(h27['2027-03-26'], 'Good Friday', 'Easter Sunday 2027 is 28 March');
  assert.equal(h27['2027-03-29'], 'Easter Monday');
  assert.equal(h27['2027-12-27'], 'Christmas Day (substitute)');
  assert.equal(V.holidayName(at('2026-12-29T12:00:00Z')), null);
});

test('W9: "PH off" closes on bank holidays only; Christmas hours are not guessed', () => {
  const v = { hours: 'Mo-Su 09:00-17:00; PH off' };
  assert.equal(V.openNow(v, at('2026-12-28T12:00:00Z')), false, 'closed on the Boxing Day substitute');
  assert.equal(V.openNow(v, at('2026-12-29T12:00:00Z')), true, 'open the next day');
  const xmas = V.hoursAt(v, at('2026-12-25T12:00:00Z'));
  assert.equal(xmas.open, false);
  assert.equal(xmas.text, 'closed today (Christmas Day)', 'no "hours may differ" on a known closure');
  const plain = V.hoursAt({ hours: 'Mo-Su 09:00-17:00' }, at('2026-12-25T12:00:00Z'));
  assert.equal(plain.open, null, 'normal weekly hours say nothing about Christmas Day');
  assert.match(plain.text, /Christmas Day/);
  const gf = V.hoursAt({ hours: 'Mo-Su 09:00-17:00' }, at('2027-03-26T10:00:00Z'));
  assert.equal(gf.open, true);
  assert.match(gf.text, /Good Friday: hours may differ/);
});

test('W9: venue hours use Bath time, not the phone time zone', () => {
  // 23:30 UTC on 1 July is 00:30 on 2 July in Bath (BST).
  assert.deepEqual({ ...V.londonParts(at('2026-07-01T23:30:00Z')) }, { y: 2026, mo: 7, d: 2, ymd: '2026-07-02', dow: 4, mins: 30 });
  const r = inZone('America/Los_Angeles', `
    import fs from 'node:fs'; import vm from 'node:vm';
    const w = { location: { search: '' }, fetch: () => Promise.reject(), URLSearchParams, Intl, Date }; w.window = w;
    vm.runInContext(fs.readFileSync('js/venues.js', 'utf8'), vm.createContext(w));
    // 18:30 in Bath on a Monday, 10:30 in Los Angeles.
    const d = new Date('2026-12-21T18:30:00Z');
    console.log(JSON.stringify({ open: w.AurumVenues.openNow({ hours: 'Mo-Fr 09:00-17:00' }, d) }));`);
  assert.equal(r.open, false, 'a shop shut at 17:00 Bath time is shut, even if the phone says 10:30');
});

// ---- A1: needs filters on venues ----
test('A1: venueMatches applies diet, dogs and step-free needs', () => {
  const A = load(['js/venues.js', 'js/amenities.js']).AurumAmenities;
  const v = { diet: ['vegan_options'], dogs: 'inside', stepFree: 'yes', goodFor: [] };
  assert.equal(A.venueMatches(v, { step_free: true, dogs: true }), true);
  assert.equal(A.venueMatches({ ...v, stepFree: 'unknown' }, { step_free: true }), false);
  assert.equal(A.venueMatches({ ...v, dogs: 'no' }, { dogs: true }), false);
});

test('A2/C2: find_food returns venue ids that go_to_nearby and guide_to_place can use', () => {
  assert.ok(live.includes('UI?.needsFilters?.()') && live.includes('A.venueMatches(v, needF, arrival)'), 'unfiltered find_food applies the visitor needs');
  assert.ok(live.includes("To guide the visitor to one, call go_to_nearby with its id from ids."), 'find_food tells Hannah to use the ids');
  assert.ok(live.includes("foundKind: 'food'") || live.includes("foundKind = 'food'"), 'go_to_nearby finds a venue by id');
  assert.ok(/findVenueByName\(args\.place\)[\s\S]{0,400}startDetour\('food'/.test(live), 'guide_to_place goes to a venue by name');
  assert.ok(/startDetour\('food', \{ id: /.test(app), 'venue card Directions adds a detour, not a new walk');
  const tools = JSON.parse(read('data/hannah-tools.json'));
  const all = JSON.stringify(tools);
  assert.ok(/go_to_nearby[\s\S]*find_food/.test(all), 'tool descriptions mention find_food ids');
});

// ---- B1 / B7: planned walks in Bath time; after dark past midnight ----
const timeCode = (body) => `
  import fs from 'node:fs'; import vm from 'node:vm';
  const map = fs.readFileSync('js/map.js', 'utf8');
  const cut = (a, b) => { const i = map.indexOf(a); return map.slice(i, map.indexOf(b, i + a.length)); };
  const code = cut('  function planDate(plan) {', '  function haversine(') + cut('  function londonDate(', '  const isTeaOnly');
  const ctx = vm.createContext({ Intl, Date, String, Number, BATH_ABBEY: { lat: 51.3815, lng: -2.3592 },
    window: { AurumSaved: { sunTimes: () => ({ sunset: { h: 16, m: 3 } }) } } });
  vm.runInContext(code + '\\nthis.T = { planDate, fromLondon, endsAfterDark, sunsetDate, londonDate, hm };', ctx);
  const T = ctx.T;
  ${body}`;

for (const tz of ['America/Los_Angeles', 'Asia/Tokyo', 'Europe/London']) {
  test(`B1: a planned 10:00 walk starts at 10:00 Bath time (phone in ${tz})`, () => {
    const r = inZone(tz, timeCode(`console.log(JSON.stringify({
      winter: T.planDate({ date: '2026-12-27', time: '10:00' }).toISOString(),
      summer: T.planDate({ date: '2027-07-01', time: '10:00' }).toISOString(),
      hm: T.hm(T.planDate({ date: '2026-12-27', time: '10:00' }))
    }));`));
    assert.equal(r.winter, '2026-12-27T10:00:00.000Z');
    assert.equal(r.summer, '2027-07-01T09:00:00.000Z', 'BST is UTC+1');
    assert.equal(r.hm, '10:00');
  });
}

test('B7: a walk ending at 00:30 counts as after dark; one ending at 15:00 does not', () => {
  const r = inZone('Europe/London', timeCode(`
    const day = T.londonDate(T.planDate({ date: '2026-12-27', time: '20:00' }));
    const late = { totals: { endsAt: '00:30', endsAtDate: T.fromLondon(2026, 11, 28, 0, 30) } };
    const early = { totals: { endsAt: '15:00', endsAtDate: T.fromLondon(2026, 11, 27, 15, 0) } };
    console.log(JSON.stringify({ late: T.endsAfterDark(late, day), early: T.endsAfterDark(early, day) }));`));
  assert.equal(r.late, true, '"00:30" < "16:03" as text, but it is after sunset');
  assert.equal(r.early, false);
  assert.ok(/endsAtDate/.test(map), 'itinerary gives the finish as a moment');
  assert.ok(app.includes('M.endsAfterDark(it, day)'), 'walk summary uses the same check');
});

// ---- B3: jumping to a later stop needs two good fixes ----
function arrivalHarness() {
  const byId = { a: { lat: 51.380, lng: -2.360 }, b: { lat: 51.382, lng: -2.360 }, c: { lat: 51.384, lng: -2.360 } };
  const arrived = [];
  const code = `let aheadHit = null; const AHEAD_ACC_MAX = 50;
    let me = { lat: 0, lng: 0 }, gpsAccuracy = 10, useGps = true, detour = null;
    const skipped = new Set();
    ${slice(map, '  function checkArrival() {', '  // Session 13: on a circular walk', 'checkArrival')}
    this.H = { checkArrival, skipped, fix(p, acc) { me = p; gpsAccuracy = acc; } };`;
  const ctx = vm.createContext({
    trail: { stops: ['a', 'b', 'c'] }, walk: { leg: 0, run: true }, byId, Set, Math,
    arrivalRadius: () => 30, dist: (p, q) => Math.hypot((p.lat - q.lat) * 111320, (p.lng - q.lng) * 69440),
    drawPins() {}, arriveAt: (i, how) => arrived.push([i, how]), checkDetourProximity() {}
  });
  vm.runInContext(code, ctx, { filename: 'js/map.js#checkArrival' });
  return { ...ctx.H, walk: ctx.walk, arrived, byId };
}

test('B3: one fix at a later stop does not skip the stops in between', () => {
  const h = arrivalHarness();
  h.fix(h.byId.c, 10);
  assert.equal(h.checkArrival(), false, 'first fix at stop 3 waits');
  assert.equal(h.walk.leg, 0);
  h.fix(h.byId.c, 10);
  assert.equal(h.checkArrival(), true, 'second good fix in a row counts');
  assert.equal(h.walk.leg, 3);
  assert.deepEqual([...h.skipped], [0, 1]);
});

test('B3: a vague fix (over 50 m) never jumps ahead; the next stop still arrives at once', () => {
  const h = arrivalHarness();
  h.fix(h.byId.c, 120); h.checkArrival();
  h.fix(h.byId.c, 120);
  assert.equal(h.checkArrival(), false);
  assert.equal(h.walk.leg, 0);
  h.fix(h.byId.a, 120);
  assert.equal(h.checkArrival(), true, 'the stop you are walking to needs only one fix');
  assert.deepEqual(h.arrived, [[0, 'gps']]);
});

// ---- B4 / B5 / B6 ----
test('B4: welcome and restore use the same 8-hour limit', () => {
  assert.ok(map.includes('const WALK_RESTORE_MS = 8 * 3600 * 1000;') && map.includes('> WALK_RESTORE_MS) return null;'));
  assert.ok(app.includes('(M.WALK_RESTORE_MS || 8 * 3600 * 1000)'), 'hasWalkInProgress uses it');
  assert.ok(!app.includes('12 * 3600 * 1000'), 'no 12-hour limit left');
  assert.ok(/else if \(hasWalkInProgress\(\)\) \{[\s\S]{0,300}removeItem\('aurum-walk'\)/.test(app), 'a failed restore clears the stale walk');
});

test('B5: skipping or removing the last stop shows the end card when stops were visited', async () => {
  const calls = [];
  const M = { trail: { stops: ['a', 'b'] }, walk: { leg: 1 }, async skipCurrent() { calls.push('skip'); M.walk.leg = 2; return { name: 'b' }; } };
  const ctx = vm.createContext({
    M, showEndCard() { calls.push('end-card'); M.trail = null; }, endWalkAndClear(via) { calls.push('clear:' + via); M.trail = null; }
  });
  vm.runInContext(slice(app, '  async function finishWalkEarly(via) {', '  function endWalkAndClear(', 'finishWalkEarly') + '\nthis.f = finishWalkEarly;', ctx);
  await ctx.f('last_stop_removed');
  assert.deepEqual(calls, ['skip', 'end-card'], 'visited walk: skip the last stop, then the end card (which clears)');
  calls.length = 0; M.trail = { stops: ['a'] }; M.walk.leg = 0;
  await ctx.f('last_stop_removed');
  assert.deepEqual(calls, ['clear:last_stop_removed'], 'nothing visited: just clear');
});

test('B6: walk_control skip_next uses the same skip as the button', () => {
  const block = slice(live, "if (action === 'skip_next') {", "if (action === 'reroute_from_here') {", 'skip_next');
  assert.ok(block.includes('await M.skipCurrent()'));
  assert.ok(!block.includes('M.skipped.add('), 'no hand-made skip that left the route and times stale');
});

// ---- W3 / W10: saved walk start label, calendar ----
function savedHarness(today = new Date(2026, 11, 25, 12, 0)) {
  const trail = { title: 'T', stops: ['roman'], origin: { lat: 51.3900, lng: -2.3700 }, mins: null, plan: null, loop: false };
  const w = load(['js/saved.js'], {
    AurumMap: { START: { lat: 51.3781, lng: -2.3574 }, londonDate: () => today, trail, itinerary: () => ({ totals: { totalMinutes: 95 } }) }
  });
  return { S: w.AurumSaved, trail };
}

test('W3: a walk built from the visitor position is not saved as a station start', () => {
  const { S, trail } = savedHarness();
  assert.equal(S.fromTrail(trail).start.label, 'Your starting point');
  assert.equal(S.fromTrail({ ...trail, origin: { lat: 51.3781, lng: -2.3574 } }).start.label, 'Bath Spa station');
  assert.match(app, /M\.dist\(t\.origin, M\.START\) < 60 \? 'Bath Spa station' : 'Your location'/, 'summary start label');
});

test('W10: the calendar uses the walk length; "Any day" goes in tomorrow with Bath time zone rules', () => {
  const { S, trail } = savedHarness();
  assert.equal(S.fromTrail(trail).mins, 95, 'length saved with the walk');
  const ics = S.ics({ name: 'Walk', stops: ['roman'] }, ['Roman Baths'], { minutes: 95 });
  assert.match(ics, /DTSTART;TZID=Europe\/London:20261226T100000/);
  assert.match(ics, /DTEND;TZID=Europe\/London:20261226T113500/);
  assert.match(ics, /BEGIN:VTIMEZONE[\s\S]*TZID:Europe\/London[\s\S]*END:VTIMEZONE/);
  assert.ok(app.includes('w.mins || 120'), 'calendar button falls back to the saved length');
});

// ---- W11: plan days by calendar date ----
test('W11: the day chips show 7 different days across the clock change', () => {
  const r = inZone('Europe/London', `
    import fs from 'node:fs'; import vm from 'node:vm';
    const app = fs.readFileSync('js/app.js', 'utf8');
    const i = app.indexOf('  function planDays() {');
    const code = app.slice(i, app.indexOf('  function planSheetHtml()', i));
    const p2 = (n) => String(n).padStart(2, '0');
    const Sv = { todayStr: () => '2026-10-24', parseDateStr: (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); },
      dateStr: (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()), fmtDay: (s) => s };
    const ctx = vm.createContext({ Sv, Date, String });
    vm.runInContext(code + '\\nthis.days = planDays().map((x) => x.date);', ctx);
    console.log(JSON.stringify(ctx.days));`);
  assert.deepEqual(r, ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']);
  assert.ok(app.includes('const left = times.filter((x) => x > now);'), 'past times hidden for today');
});

// ---- P1: plan sheet preview and save without a call ----
test('P1: the plan sheet shows the walk first; the call is optional', () => {
  const html = slice(app, '  function planSheetHtml() {', '  function openPlanSheet() {', 'planSheetHtml');
  const iShow = html.indexOf('data-act="plan-show"'), iPre = html.indexOf('data-act="plan-preset"'), iCall = html.indexOf('data-act="plan-hannah"');
  assert.ok(iShow > 0 && iShow < iPre && iPre < iCall, 'Show my walk first, then ready-made, then the call');
  assert.ok(html.includes('class="btn pri grow" data-act="plan-show"'), 'Show my walk is the main button');
  assert.ok(html.includes('Talk it through with Hannah'));
  const fn = slice(app, '  async function showPlannedWalk() {', '  async function planWithHannah() {', 'showPlannedWalk');
  assert.ok(fn.includes("mode: 'build'") && fn.includes('local('), 'Hannah planner online, built-in planner offline');
  assert.ok(fn.includes('Object.assign(r, planAsTrail(d))'), 'day, time, start and route kept on the walk');
  assert.ok(fn.includes('openWalkSummary()'), 'opens the summary with Save, Share and Calendar');
  assert.ok(!fn.includes('startIntake'), 'no voice call');
});

test('P1: a ready-made walk picked from the plan sheet keeps the plan and opens the summary', () => {
  const fn = slice(app, '  async function pickPreset(title) {', "  $('preMenu')", 'pickPreset');
  assert.ok(fn.includes('...(pp ? planAsTrail(pp) : {})'));
  assert.ok(fn.includes('openWalkSummary()'));
  assert.ok(app.includes("pendingPlan = { ...planDraft, at: Date.now() }"));
  // planAsTrail itself
  const ctx = vm.createContext({});
  vm.runInContext(slice(app, '  function planAsTrail(d) {', '  async function showPlannedWalk() {', 'planAsTrail') + '\nthis.p = planAsTrail;', ctx);
  const t = ctx.p({ date: '2026-12-27', time: '11:15', start: { id: 'abbey', label: 'Bath Abbey' }, loop: 0, minutes: 120 });
  assert.deepEqual(JSON.parse(JSON.stringify(t)), { plan: { date: '2026-12-27', time: '11:15', start: { id: 'abbey', label: 'Bath Abbey' } }, loop: false });
});
