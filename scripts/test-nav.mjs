// Unit tests for turn-by-turn directions (session 10, Part B).
// Run: npm test  (node --test scripts/test-live.mjs scripts/test-nav.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/osrm-abbey-pulteney-circus.json'), 'utf8'));

function loadData() {
  const src = fs.readFileSync(path.join(root, 'js/data.js'), 'utf8');
  const i = src.indexOf('"S": [');
  const j = src.indexOf('"V":');
  return JSON.parse(src.slice(i + 5, j).replace(/,\s*$/, ''));
}
const S = loadData();
const byId = Object.fromEntries(S.map((s) => [s.id, s]));

function dist(a, b) {
  const R = Math.PI / 180, dl = (b.lat - a.lat) * R, dg = (b.lng - a.lng) * R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(dg / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
function legFromPts(pts) {
  const cum = [0]; let len = 0;
  for (let i = 1; i < pts.length; i++) { len += dist(pts[i - 1], pts[i]); cum.push(len); }
  return { pts, cum, len };
}
function posAt(leg, d) {
  const { pts, cum } = leg;
  if (d <= 0) return { ...pts[0] };
  if (d >= leg.len) return { ...pts[pts.length - 1] };
  let i = 1;
  while (i < cum.length && cum[i] < d) i++;
  const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * t, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * t };
}
function offset(p, metres, bearingDeg = 90) {
  const R = 6371000, b = bearingDeg * Math.PI / 180;
  const lat = p.lat + (metres * Math.cos(b)) / R * 180 / Math.PI;
  const lng = p.lng + (metres * Math.sin(b)) / (R * Math.cos(p.lat * Math.PI / 180)) * 180 / Math.PI;
  return { lat, lng };
}

// Build the two fixture legs (Abbey -> Pulteney Bridge -> Circus) with cues.
function makeWorld() {
  const route = fixture.routes[0];
  const legs = route.legs.map((rl, i) => {
    const pts = [];
    for (const s of rl.steps) {
      for (const [lng, lat] of s.geometry.coordinates) {
        const p = { lat, lng };
        if (!pts.length || dist(pts[pts.length - 1], p) > 0.01) pts.push(p);
      }
    }
    const leg = legFromPts(pts);
    leg.rawSteps = rl.steps;
    return leg;
  });
  const stops = ['pulteney', 'circus'];
  const said = [], events = [], banners = [];
  let now = 1_700_000_000_000;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    Math, Date: { now: () => now }, Promise, JSON, Object, Array, String, Number, isNaN,
    setTimeout, clearTimeout,
    navigator: { vibrate() {} },
    window: null,
    AurumTelemetry: { log: (type, fields) => events.push({ type, ...fields }) },
    AurumUI: { banner: (a, b, o) => banners.push({ a, o }) },
    AurumLive: null,
    AurumCall: null,
    AurumStore: { lang: 'en' },
    AurumMap: null
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/nav.js'), 'utf8'), ctx, { filename: 'js/nav.js' });
  const Nav = sandbox.AurumNav;
  legs.forEach((leg, i) => Nav.buildLeg(leg, leg.rawSteps, { stop: byId[stops[i]], origin: i === 0 ? byId.abbey : byId[stops[i - 1]], S }));
  const trail = { title: 'Test walk', stops, legs, origin: byId.abbey };
  const walk = { leg: 0, d: 0, run: true };
  let reroutes = 0;
  const map = {
    trail, walk, byId, S, gpsAccuracy: 10,
    get me() { return map._me; }, _me: { ...byId.abbey },
    rerouteFromHere: async () => { reroutes++; return true; }
  };
  sandbox.AurumMap = map;
  return {
    Nav, map, trail, walk, events, banners, legs,
    get said() { return banners.map((b) => ({ text: b.a, kind: String(b.o?.id || '').replace(/^nav-/, '') })); },
    get reroutes() { return reroutes; },
    setNow(v) { now = v; },
    fix(p, accuracy = 10) { map._me = p; map.gpsAccuracy = accuracy; Nav.onFix({ accuracy }); }
  };
}

test('fixture: every turn gets one cue 60-80 m before and one reminder ~15 m before, on the snapped route', () => {
  const w = makeWorld();
  const leg = w.legs[0];
  assert.ok(leg.steps.length >= 2, 'leg 0 should have turns');
  for (const t of leg.steps) {
    assert.ok(t.cue && t.reminder, 'cue + reminder text');
    assert.ok(['poi', 'street', 'feature', 'distance'].includes(t.cueSource));
  }
  // Walk the whole leg in 2 m steps.
  for (let d = 0; d <= leg.len; d += 2) w.fix(posAt(leg, d), 10);
  const cues = w.said.filter((s) => s.kind === 'turn-cue');
  const rems = w.said.filter((s) => s.kind === 'turn-reminder');
  assert.equal(cues.length, leg.steps.length, 'one cue per turn');
  assert.equal(rems.length, leg.steps.length, 'one reminder per turn');
  const cueEvents = w.events.filter((e) => e.type === 'nav' && e.kind === 'turn-cue');
  const remEvents = w.events.filter((e) => e.type === 'nav' && e.kind === 'turn-reminder');
  for (const e of cueEvents) assert.ok(e.distM >= 60 && e.distM <= 80, `cue at ${e.distM} m`);
  for (const e of remEvents) assert.ok(e.distM >= 10 && e.distM <= 20, `reminder at ${e.distM} m`);
  // Closely spaced turns (a junction split into micro-turns) can only be
  // announced once the previous turn is behind us — never later than 80 m.
  const gaps = leg.steps.map((t, i) => (i ? t.at - leg.steps[i - 1].at : t.at));
  cueEvents.forEach((e, i) => {
    if (e.distM < 60) assert.ok(gaps[i] < 80, `turn ${i} cue at ${e.distM} m with gap ${gaps[i]}`);
  });
  assert.equal(w.events.filter((e) => e.type === 'nav' && e.kind === 'leg-start').length, 1);
  assert.equal(w.events.filter((e) => e.type === 'nav' && e.kind === 'off-route').length, 0);
});

test('cue text prefers a landmark, then a street name, and falls back to distance only', () => {
  const w = makeWorld();
  const leg1 = w.legs[1];
  const byStreet = leg1.steps.find((t) => t.cueSource === 'street');
  assert.ok(byStreet, 'leg 1 has a named-street cue');
  assert.match(byStreet.cue, /Broad Street|George Street|Bartlett Street|Miles's Buildings|St Andrew's Terrace|Bennett Street|The Circus/);
  const byPoi = leg1.steps.find((t) => t.cueSource === 'poi');
  assert.ok(byPoi, 'leg 1 has a landmark cue');
  assert.match(byPoi.cue, /When you reach /);
  // A synthetic unnamed turn far from any POI -> distance fallback.
  const far = legFromPts([{ lat: 51.4, lng: -2.4 }, { lat: 51.401, lng: -2.4 }, { lat: 51.401, lng: -2.399 }]);
  w.Nav.buildLeg(far, [
    { maneuver: { type: 'depart', modifier: 'straight', location: [-2.4, 51.4] }, name: '', distance: 100 },
    { maneuver: { type: 'turn', modifier: 'left', location: [-2.4, 51.401] }, name: '', distance: 80 },
    { maneuver: { type: 'arrive', location: [-2.399, 51.401] }, name: '', distance: 0 }
  ], { stop: { n: 'Nowhere' }, origin: { lat: 51.4, lng: -2.4 }, S });
  assert.equal(far.steps[0].cueSource, 'distance');
  assert.match(far.steps[0].cue, /^In about \d+ metres, turn left\.$/);
});

test('a 15 m sideways wobble does not trigger off-route', () => {
  const w = makeWorld();
  const leg = w.legs[0];
  for (let d = 0; d <= leg.len; d += 5) {
    const p = posAt(leg, d);
    w.fix(offset(p, 15, 90), 10);
    w.setNow(Date.now() + 5000);
  }
  assert.equal(w.events.filter((e) => e.type === 'nav' && e.kind === 'off-route').length, 0);
  assert.equal(w.reroutes, 0);
});

test('no prompts when GPS accuracy is worse than 50 m', () => {
  const w = makeWorld();
  const leg = w.legs[0];
  for (let d = 0; d <= leg.len; d += 5) w.fix(posAt(leg, d), 60);
  assert.equal(w.said.length, 0);
  assert.equal(w.events.filter((e) => e.type === 'nav').length, 0);
});

test('off-route for 15 s triggers exactly one re-route, not repeated', async () => {
  const w = makeWorld();
  const leg = w.legs[0];
  const start = posAt(leg, 40);
  const away = offset(start, 80, 90);
  w.fix(start, 10);
  const t0 = Date.now();
  w.setNow(t0 + 1000); w.fix(away, 10);
  w.setNow(t0 + 10000); w.fix(away, 10);
  assert.equal(w.reroutes, 0, 'not yet 15 s');
  w.setNow(t0 + 17000); w.fix(away, 10);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.reroutes, 1);
  assert.equal(w.events.filter((e) => e.type === 'nav' && e.kind === 'off-route').length, 1);
  assert.match(w.said.find((s) => s.kind === 'off-route').text, /different way/);
  // Keep standing off-route: no second re-route.
  for (let i = 0; i < 10; i++) { w.setNow(t0 + 20000 + i * 5000); w.fix(away, 10); }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.reroutes, 1);
});

test('straight-line fallback (no OSRM steps) gives a "head towards" start cue and no turns', () => {
  const w = makeWorld();
  const leg = legFromPts([byId.abbey, byId.pulteney]);
  w.Nav.buildLeg(leg, null, { stop: byId.pulteney, origin: byId.abbey, S });
  assert.equal(leg.steps.length, 0);
  assert.match(leg.startCue.text, /head towards Pulteney Bridge, about \d+ minutes/);
  assert.equal(leg.startCue.fallback, true);
});

test('next_direction returns the next turn and metres to it', () => {
  const w = makeWorld();
  const leg = w.legs[0];
  w.fix(posAt(leg, 10), 10);
  const r = w.Nav.currentInstruction();
  assert.equal(r.ok, true);
  assert.equal(r.nextStop, 'Pulteney Bridge');
  assert.ok(r.metresToTurn > 0);
  assert.ok(r.instruction.length > 5);
});
