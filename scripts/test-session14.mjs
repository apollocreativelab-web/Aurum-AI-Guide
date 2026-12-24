// Unit tests for session 14: nearby engine (toilets, food filters), needs, detour helpers.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const toilets = JSON.parse(fs.readFileSync(path.join(root, 'js/toilets.json'), 'utf8'));
const venues = JSON.parse(fs.readFileSync(path.join(root, 'js/venues.json'), 'utf8'));
const nearbyPlaces = JSON.parse(fs.readFileSync(path.join(root, 'js/nearby-places.json'), 'utf8'));
const amenities = JSON.parse(fs.readFileSync(path.join(root, 'data/amenities.json'), 'utf8'));

function makeEngine(opts = {}) {
  const events = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN, isFinite,
    setTimeout, clearTimeout,
    fetch: async (url) => {
      if (url.includes('amenities.json')) return { ok: true, json: async () => amenities };
      if (url.includes('toilets.json')) return { ok: true, json: async () => toilets };
      if (url.includes('nearby-places.json')) return { ok: true, json: async () => nearbyPlaces };
      return { ok: false, json: async () => null };
    },
    AurumTelemetry: { log: (type, fields, sensitive) => events.push({ type, ...fields, ...(sensitive ? { sensitive } : {}) }) },
    AurumVenues: {
      ready: () => true,
      all: () => venues,
      byId: (id) => venues.find((v) => v.id === id) || null,
      parseHours: (str) => {
        if (!str) return null;
        const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
        const rules = [];
        for (const part of String(str).split(';')) {
          const m = part.trim().match(/^([A-Za-z,\-\s]+)\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/);
          if (!m) continue;
          const days = new Set();
          for (const tok of m[1].split(',')) {
            const t = tok.trim();
            if (t.includes('-')) {
              const [a, b] = t.split('-').map((s) => s.trim());
              let i = DAYS.indexOf(a), j = DAYS.indexOf(b);
              if (i < 0 || j < 0) continue;
              while (true) { days.add(DAYS[i]); if (i === j) break; i = (i + 1) % 7; }
            } else if (DAYS.includes(t)) days.add(t);
          }
          const toMin = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
          rules.push({ days, open: toMin(m[2]), close: toMin(m[3]) });
        }
        return rules.length ? rules : null;
      },
      openAt: (v, date) => {
        const rules = sandbox.AurumVenues.parseHours(v.hours);
        if (!rules) return null;
        const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
        const day = DAYS[date.getDay()];
        const mins = date.getHours() * 60 + date.getMinutes();
        for (const r of rules) {
          if (!r.days.has(day)) continue;
          if (r.close > r.open) { if (mins >= r.open && mins < r.close) return true; }
          else if (mins >= r.open || mins < r.close) return true;
        }
        return false;
      },
      hoursAt: (v, date) => {
        const rules = sandbox.AurumVenues.parseHours(v.hours);
        if (!rules) return { open: null, close: null, text: 'hours not known' };
        const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
        const day = DAYS[date.getDay()];
        const mins = date.getHours() * 60 + date.getMinutes();
        const today = rules.filter((r) => r.days.has(day));
        if (!today.length) return { open: false, close: null, text: 'closed today' };
        for (const r of today) {
          if (r.close > r.open) {
            if (mins >= r.open && mins < r.close) return { open: true, close: String(Math.floor(r.close / 60)).padStart(2, '0') + ':' + String(r.close % 60).padStart(2, '0'), text: 'open' };
          } else if (mins >= r.open || mins < r.close) return { open: true, close: String(Math.floor(r.close / 60)).padStart(2, '0') + ':' + String(r.close % 60).padStart(2, '0'), text: 'open' };
        }
        return { open: false, close: null, text: 'closed' };
      }
    },
    AurumMap: {
      me: { lat: 51.38148, lng: -2.35873 },
      S: [],
      trail: null,
      walk: { leg: 0 },
      nowDate: () => new Date('2026-12-19T11:00:00'),
      osrmTable: opts.osrmTable || null
    }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/amenities.js'), 'utf8'), ctx, { filename: 'js/amenities.js' });
  return { sandbox, events };
}

test('toilets: nearest open toilet by the Abbey at 11:00 is chosen; closed/off excluded', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const rows = await sandbox.AurumAmenities.find('toilets', {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T11:00:00'));
  assert.ok(rows.length > 0);
  assert.equal(rows[0].status !== 'off', true);
  assert.ok(rows.every((r) => r.id !== 'seven-dials'), 'off toilet never used');
  assert.ok(rows.every((r) => r.kind !== 'changing_places'), 'Changing Places only when asked');
  assert.ok(rows[0].walkMin >= 1);
});

test('toilets: at 15:55 Parade Gardens (closes 16:00) is not chosen', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const rows = await sandbox.AurumAmenities.find('toilets', {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T15:55:00'));
  assert.ok(rows.every((r) => r.id !== 'parade-gardens'), 'Parade Gardens closes within 10 min of arrival');
});

test('toilets: accessible + baby change filters only matching ones', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const rows = await sandbox.AurumAmenities.find('toilets', { accessible: true, baby_change: true }, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T11:00:00'));
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.accessible === true && r.baby_change === true));
});

test('toilets: changing_places only when asked', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const rows = await sandbox.AurumAmenities.find('toilets', { changing_places: true }, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T11:00:00'));
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.changing_places === true));
});

test('food: vegan + dogs only matches both, or missing-one list; blank never yes', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const res = await sandbox.AurumAmenities.findFood('lunch', { vegan: true, dogs: true }, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T12:00:00'));
  if (res.exact) {
    assert.ok(res.results.length > 0);
    assert.ok(res.results.every((r) => r.tags.includes('vegan') && r.tags.includes('dogs welcome inside') || r.tags.includes('dogs welcome outside')));
  } else {
    assert.ok(res.near.length > 0);
    assert.ok(res.near.every((r) => r.missing.length === 1));
  }
});

test('food: blank dogs/diet never shows as yes', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  const res = await sandbox.AurumAmenities.findFood('lunch', { dogs: true }, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T12:00:00'));
  const all = res.exact ? res.results : res.near;
  assert.ok(all.length > 0);
  for (const r of all) {
    const v = venues.find((x) => x.id === (r.venueId || r.id));
    if (v && v.dogs) assert.ok(['inside', 'outside_only'].includes(v.dogs), `${r.name} has dogs set`);
    else assert.ok(r.missing.includes('dogs not known'), `${r.name} blank dogs is reported as not known`);
  }
});

test('other kinds: cash, pharmacy, water, getting_back, help return ranked rows', async () => {
  const { sandbox } = makeEngine();
  await sandbox.AurumAmenities.load();
  for (const kind of ['cash', 'pharmacy', 'water', 'getting_back', 'help']) {
    const rows = await sandbox.AurumAmenities.find(kind, {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T11:00:00'));
    assert.ok(rows.length > 0, `${kind} has rows`);
    assert.ok(rows[0].walkMin >= 1);
  }
});

test('needs: setNeeds/clearNeeds keep needs on the phone and log them only as sensitive', () => {
  const src = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(src.includes("const NEEDS_KEY = 'aurum-needs'"));
  assert.ok(src.includes('function setNeeds'));
  assert.ok(src.includes('function clearNeeds'));
  assert.ok(src.includes('GDPR-SENSITIVE: visitor needs'));
});

test('live tools: find_nearby extended + go_to_nearby/set_needs/clear_needs in the shared list', () => {
  const tools = JSON.parse(fs.readFileSync(path.join(root, 'data/hannah-tools.json'), 'utf8'));
  const names = tools[0].functionDeclarations.map((d) => d.name);
  for (const name of ['find_nearby', 'go_to_nearby', 'set_needs', 'clear_needs']) assert.ok(names.includes(name), `shared tools have ${name}`);
  const live = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  const token = fs.readFileSync(path.join(root, 'api/live-token.js'), 'utf8');
  assert.ok(live.includes("fetch('/data/hannah-tools.json')"), 'client loads shared tools');
  assert.ok(token.includes('loadTools()'), 'server loads shared tools');
});

test('detour: map.js has temporary stop, pause/resume, skip and navy dotted leg', () => {
  const src = fs.readFileSync(path.join(root, 'js/map.js'), 'utf8');
  for (const needle of ['function startDetour', 'function skipDetour', 'function resumeDetour', 'function arriveDetour', 'function checkDetourProximity', 'pin-detour', "dashArray: '2 10'", '__detour__']) {
    assert.ok(src.includes(needle), `map.js has ${needle}`);
  }
});

test('sw precaches toilets.json and nearby-places.json', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.ok(sw.includes("'/js/toilets.json'"));
  assert.ok(sw.includes("'/js/nearby-places.json'"));
});

// ---- Corrections review (20 Dec) ----

function makeRealEngine() {
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, Promise, JSON, Object, Array, String, Number, Math, Date, isNaN, isFinite,
    setTimeout, clearTimeout, URLSearchParams, location: { search: '' },
    fetch: async (url) => {
      if (url.includes('venues.json')) return { ok: true, json: async () => venues };
      if (url.includes('toilets.json')) return { ok: true, json: async () => toilets };
      if (url.includes('nearby-places.json')) return { ok: true, json: async () => nearbyPlaces };
      return { ok: false, json: async () => null };
    },
    AurumTelemetry: { log() {} },
    AurumMap: { me: { lat: 51.38148, lng: -2.35873 }, S: [], trail: null, walk: { leg: 0 }, nowDate: () => new Date(), osrmTable: null }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/venues.js'), 'utf8'), ctx, { filename: 'js/venues.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/amenities.js'), 'utf8'), ctx, { filename: 'js/amenities.js' });
  return sandbox;
}

test('Fix 1: venues.json is the v170 set (78 venues, none unverified, diet migrated)', () => {
  assert.equal(venues.length, 78);
  assert.equal(venues.filter((v) => v.unverified).length, 0);
  assert.ok(venues.filter((v) => (v.diet || []).includes('vegan_options')).length >= 5);
  const btp = venues.find((v) => v.n === 'Boston Tea Party');
  assert.ok(btp.diet.includes('vegan_options') && btp.diet.includes('veggie_options'));
  const oak = venues.find((v) => v.n === 'Oak');
  assert.ok(oak.diet.includes('vegetarian_only') && oak.diet.includes('vegan_options'));
});

test('Fix 2: after 5 pm the nearest toilet is one that is open then, not unknown hours', async () => {
  const sb = makeRealEngine();
  await sb.AurumVenues.load();
  await sb.AurumAmenities.load();
  const rows = await sb.AurumAmenities.find('toilets', {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T17:30:00'));
  assert.ok(rows.length > 0);
  assert.equal(rows[0].openNow, true, `top result ${rows[0].id} is open at 17:30`);
  assert.equal(rows[0].unknownHours, false);
});

test('Fix 3: toilets.json row merges with its venue (Pump Room gets venue hours, no duplicate)', async () => {
  const sb = makeRealEngine();
  await sb.AurumVenues.load();
  await sb.AurumAmenities.load();
  const cands = sb.AurumAmenities.toiletCandidates();
  const pump = cands.find((c) => c.id === 'roman-baths-pump-room');
  assert.ok(pump, 'Pump Room toilet row kept');
  assert.equal(pump.venueId, 'pump-room');
  assert.equal(pump.hours, 'Mo-Su 10:00-16:30');
  assert.equal(cands.filter((c) => c.venueId === 'pump-room').length, 1, 'no duplicate Pump Room entry');
  const pret = cands.find((c) => c.id === 'pret-stall-street');
  assert.equal(pret.venueId, undefined, 'Pret is not merged with the Pump Room 35 m away');
});

test('Fix 6: 24/7 and 24:00 hours mean always open with no closing time', () => {
  const sb = makeRealEngine();
  const V = sb.AurumVenues;
  for (const hours of ['24/7', 'Mo-Su 00:00-24:00']) {
    const v = { hours };
    assert.equal(V.openNow(v, new Date('2026-12-19T23:55:00')), true, `${hours} open at 23:55`);
    assert.equal(V.openNow(v, new Date('2026-12-19T03:00:00')), true, `${hours} open at 03:00`);
    const h = V.hoursAt(v, new Date('2026-12-19T23:55:00'));
    assert.equal(h.open, true);
    assert.equal(h.close, null, `${hours} has no closing time`);
  }
});

test('toilet data: confirmed rows are verified/public/free with the no-ticket note', async () => {
  const sb = makeRealEngine();
  await sb.AurumVenues.load();
  await sb.AurumAmenities.load();
  const rows = await sb.AurumAmenities.find('toilets', {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-19T11:00:00'));
  for (const id of ['bath-abbey', 'victoria-art-gallery', 'holburne-museum', 'roman-baths-pump-room']) {
    const t = toilets.find((x) => x.id === id);
    assert.equal(t.status, 'verified', id);
    assert.equal(t.access, 'public', id);
    assert.equal(t.fee, 'free', id);
    assert.equal(t.checked_date, '2026-12-20', id);
    assert.ok(t.opening_hours || id === 'roman-baths-pump-room', `${id} keeps its hours`);
  }
  const abbey = rows.find((r) => r.id === 'bath-abbey');
  assert.ok(abbey && /No ticket needed for the toilets/.test(abbey.note), 'no-ticket note');
  assert.ok(!JSON.stringify(toilets).includes('Stall Street store'), 'no Stall Street M&S reference');
});

test('late night: Abbey Mon 23:30 offers no unknown-hours venue caf?s (noneOpen)', async () => {
  const sb = makeRealEngine();
  await sb.AurumVenues.load();
  await sb.AurumAmenities.load();
  const rows = await sb.AurumAmenities.find('toilets', {}, { lat: 51.38148, lng: -2.35873 }, new Date('2026-12-21T23:30:00'));
  assert.equal(rows.length, 0, 'nothing open at 23:30');
  for (const id of ['venue-janes-espresso', 'venue-wild-cafe', 'venue-gainsborough-afternoon-tea']) {
    assert.ok(!rows.some((r) => r.id === id), id + ' not offered at night');
  }
});

test('daytime: unknown-hours venue caf?s are still offered between 08:00 and 17:00', async () => {
  const sb = makeRealEngine();
  await sb.AurumVenues.load();
  await sb.AurumAmenities.load();
  // Stand right by Jane's Espresso Bar (no hours known) at 11:00.
  const rows = await sb.AurumAmenities.find('toilets', {}, { lat: 51.38246, lng: -2.35839 }, new Date('2026-12-21T11:00:00'));
  assert.ok(rows.some((r) => r.id === 'venue-janes-espresso'), 'Jane\'s Espresso offered at 11:00');
  // Same spot at 23:30: the unknown-hours caf? is dropped.
  const night = await sb.AurumAmenities.find('toilets', {}, { lat: 51.38246, lng: -2.35839 }, new Date('2026-12-21T23:30:00'));
  assert.ok(!night.some((r) => r.id === 'venue-janes-espresso'), 'Jane\'s Espresso not offered at 23:30');
});
