/* Hannah — practical amenities + nearby engine (session 06 item 2, extended session 14).
   Loads data/amenities.json (OSM), js/toilets.json (Mac's toilet list) and
   js/nearby-places.json (OSM cash/pharmacy/water/taxi/police + stations/A&E).
   One engine for every kind: toilets, food, coffee, cash, pharmacy, water,
   shelter, getting_back, help. Exposes window.AurumAmenities. */
(function () {
  'use strict';
  let items = null;      // data/amenities.json items (legacy kinds)
  let toilets = null;    // js/toilets.json
  let places = null;     // js/nearby-places.json
  let meta = null;
  let loadPromise = null;

  const KINDS = {
    toilets: 'toilets', toilet: 'toilets',
    drinking_water: 'drinking water', water: 'drinking water',
    benches: 'benches', pharmacy: 'pharmacies', taxi: 'taxi ranks',
    step_free_entrance: 'step-free entrances',
    food: 'places to eat', coffee: 'coffee', cash: 'cash machines',
    shelter: 'places out of the rain', getting_back: 'the way back',
    help: 'help'
  };
  const ALIAS = {
    toilet: 'toilets', wc: 'toilets', loo: 'toilets', restroom: 'toilets', bathroom: 'toilets', washroom: 'toilets',
    water: 'drinking_water', fountain: 'drinking_water', tap: 'drinking_water', refill: 'drinking_water',
    bench: 'benches', seat: 'benches', seating: 'benches',
    pharmacies: 'pharmacy', chemist: 'pharmacy', chemist_shop: 'pharmacy',
    taxis: 'taxi', taxi_rank: 'taxi', cab: 'taxi',
    step_free: 'step_free_entrance', entrance: 'step_free_entrance', accessible: 'step_free_entrance',
    atm: 'cash', cash_machine: 'cash', cashpoint: 'cash', bank: 'cash',
    cafe: 'coffee', 'café': 'coffee', coffee_shop: 'coffee',
    eat: 'food', restaurant: 'food', lunch: 'food', dinner: 'food', afternoon_tea: 'food',
    rain: 'shelter', indoor: 'shelter', out_of_the_rain: 'shelter',
    station: 'getting_back', back: 'getting_back', getting_back: 'getting_back', home: 'getting_back',
    emergency: 'help', police: 'help', hospital: 'help', ae: 'help'
  };
  const NEW_KINDS = ['food', 'coffee', 'cash', 'pharmacy', 'water', 'shelter', 'getting_back', 'help'];

  function load() {
    if (items && toilets && places) return Promise.resolve({ items, toilets, places });
    if (!loadPromise) {
      const get = (url, fallback) => fetch(url).then((r) => (r.ok ? r.json() : fallback)).catch(() => fallback);
      loadPromise = Promise.all([
        get('/data/amenities.json', null),
        get('/js/toilets.json', []),
        get('/js/nearby-places.json', { items: [] })
      ]).then(([a, t, p]) => {
        meta = a && typeof a === 'object' ? { generated: a.generated, source: a.source, counts: a.counts } : null;
        items = Array.isArray(a?.items) ? a.items : (Array.isArray(a) ? a : []);
        toilets = Array.isArray(t) ? t : [];
        places = Array.isArray(p?.items) ? p.items : (Array.isArray(p) ? p : []);
        return { items, toilets, places };
      });
    }
    return loadPromise;
  }
  function ready(kind) {
    const k = kind ? normKind(kind) : null;
    if (k === 'toilets') return !!toilets;
    if (k === 'food' || k === 'coffee') return !!(window.AurumVenues?.ready?.());
    if (k && NEW_KINDS.includes(k)) return !!places;
    return !!(items && toilets && places);
  }
  function all() { return items || []; }
  function normKind(k) {
    const s = String(k || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (KINDS[s]) return s;
    return ALIAS[s] || null;
  }
  function hav(a, b) {
    const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function compass(deg) {
    return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8];
  }
  function bearing(a, b) {
    const r = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  const walkMinOf = (m) => Math.max(1, Math.round((m * 1.3) / 60)); // 3.6 km/h gentle pace

  // ---- Opening hours (OSM syntax, same parser as venues) ----
  function openAt(hours, date) {
    const Vv = window.AurumVenues;
    if (Vv?.openAt) return Vv.openAt({ hours }, date);
    return null;
  }
  function hoursAt(hours, date) {
    const Vv = window.AurumVenues;
    if (Vv?.hoursAt) return Vv.hoursAt({ hours }, date);
    return { open: null, close: null, text: 'hours not known' };
  }
  function closeMinutesAway(closeStr, date) {
    if (!closeStr) return null;
    const [h, m] = String(closeStr).split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    const nowM = window.AurumVenues?.londonParts ? window.AurumVenues.londonParts(date).mins : date.getHours() * 60 + date.getMinutes();
    let diff = h * 60 + m - nowM;
    if (diff < 0) diff += 1440;
    return diff;
  }

  // ---- Toilet candidates: toilets.json + cafés (A2) ----
  function normBool(v) {
    const s = String(v || '').toLowerCase().trim();
    if (s.startsWith('yes')) return true;
    if (s.startsWith('no')) return false;
    return null;
  }
  function toiletFromJson(t) {
    return {
      id: t.id, name: t.name, kind: t.kind, access: t.access, fee: t.fee || 'unknown', payment: t.payment || '',
      hours: t.opening_hours || '', accessible: normBool(t.accessible), baby_change: normBool(t.baby_change),
      changing_places: String(t.changing_places || '').toLowerCase() === 'yes',
      address: t.address || '', lat: t.lat, lng: t.lng, status: t.status || 'to_check',
      checkedDate: t.checked_date || null, notes: t.notes || '', source: 'toilets'
    };
  }
  function toiletFromVenue(v) {
    return {
      id: 'venue-' + v.id, venueId: v.id, name: v.n, kind: 'cafe', access: 'customers', fee: 'free', payment: '',
      hours: v.hours || '', accessible: v.stepFree === 'yes' ? true : v.stepFree === 'no' ? false : null,
      baby_change: null, changing_places: false, address: v.addr || '', lat: v.lat, lng: v.lng,
      status: v.unverified ? 'to_check' : 'verified', checkedDate: v.checked || null, notes: '', source: 'venue'
    };
  }
  function normVenueName(s) {
    return String(s || '').toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/&/g, ' and ')
      .replace(/[?']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\bthe\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  const GENERIC_NAME_WORDS = new Set(['the', 'and', 'restaurant', 'cafe', 'coffee', 'bar', 'kitchen', 'bath', 'toilets', 'toilet', 'customer', 'customers', 'shop', 'house', 'room']);
  function nameTokens(s) {
    return normVenueName(s).split(' ').filter((w) => w.length >= 3 && !GENERIC_NAME_WORDS.has(w));
  }
  function namesMatch(toiletName, venueName) {
    const tn = normVenueName(toiletName), vn = normVenueName(venueName);
    if (!tn || !vn) return false;
    if (tn === vn || tn.includes(vn) || vn.includes(tn)) return true;
    const vt = nameTokens(venueName);
    if (!vt.length) return false;
    const tt = new Set(nameTokens(toiletName));
    return vt.every((w) => tt.has(w));
  }
  function toiletCandidates() {
    const out = [];
    const Vv = window.AurumVenues;
    const venues = Vv?.ready?.() ? Vv.all().filter((v) => !v.sample) : [];
    const usedVenues = new Set();
    for (const t of toilets || []) {
      if (t.status === 'off') continue;
      if (t.kind === 'changing_places') continue; // offered only when asked (A3)
      const c = toiletFromJson(t);
      // Fix 3: if a toilets.json row is within 40 m of a venue with a matching
      // name, keep ONE entry: the toilet details + the venue's hours if the
      // toilet has none, and set venueId for the tie-break.
      let match = null;
      for (const v of venues) {
        if (usedVenues.has(v.id)) continue;
        if (hav(c, v) > 40) continue;
        if (namesMatch(t.name, v.n)) { match = v; break; }
      }
      if (match) {
        usedVenues.add(match.id);
        c.venueId = match.id;
        if (!c.hours && match.hours) c.hours = match.hours;
        if (c.accessible == null && match.stepFree === 'yes') c.accessible = true;
        if (c.accessible == null && match.stepFree === 'no') c.accessible = false;
      }
      out.push(c);
    }
    for (const v of venues) {
      if (usedVenues.has(v.id)) continue;
      const kinds = v.kinds || [];
      const isCafe = kinds.includes('cafe');
      const hasToilets = v.toilets === 'customers' || (!v.toilets && isCafe);
      if (!hasToilets) continue;
      if (v.toilets === 'no') continue;
      out.push(toiletFromVenue(v));
    }
    return out;
  }
  function changingPlacesCandidates() {
    return (toilets || []).filter((t) => t.status !== 'off' && t.kind === 'changing_places').map(toiletFromJson);
  }

  // ---- Walking times: OSRM table (2 s cap) else straight-line x 1.3 ----
  async function walkingTimes(from, list) {
    const fallback = list.map((x) => walkMinOf(hav(from, x)));
    const M = window.AurumMap;
    if (!M?.osrmTable || !list.length) return fallback;
    try {
      const pts = [from, ...list.map((x) => ({ lat: x.lat, lng: x.lng }))];
      const tbl = await Promise.race([
        M.osrmTable(pts),
        new Promise((res) => setTimeout(() => res(null), 2000))
      ]);
      if (!tbl || !tbl[0]) return fallback;
      return list.map((x, i) => {
        const d = tbl[0][i + 1];
        return d != null && isFinite(d) ? Math.max(1, Math.round(d / 60)) : fallback[i];
      });
    } catch (e) { return fallback; }
  }

  // Venue cafés with no hours are only offered in daytime (08:00-17:00 arrival).
  function unknownVenueHoursOk(c, arrival) {
    if (c.hours || c.source !== 'venue') return true;
    const m = window.AurumVenues?.londonParts ? window.AurumVenues.londonParts(arrival).mins : arrival.getHours() * 60 + arrival.getMinutes();
    return m >= 8 * 60 && m < 17 * 60;
  }

  // ---- Toilet ranking (A3) ----
  async function findToilets(filters = {}, from, atTime) {
    const now = atTime || new Date();
    const f = filters || {};
    let cands = toiletCandidates();
    if (f.changing_places) cands = [...cands, ...changingPlacesCandidates()];
    if (f.accessible) cands = cands.filter((c) => c.accessible === true);
    if (f.baby_change) cands = cands.filter((c) => c.baby_change === true);
    if (f.changing_places) cands = cands.filter((c) => c.changing_places === true);
    if (f.free) cands = cands.filter((c) => c.fee === 'free');
    if (!cands.length) return [];
    // First drop places closed at the straight-line arrival time, or closing
    // within 10 minutes of it; then take the 6 nearest that are left, get
    // walking times, and re-check the hours with the real times (Fix 2).
    const straight = cands.map((c) => ({ c, d: hav(from, c) })).sort((a, b) => a.d - b.d);
    const pre = [];
    for (const x of straight) {
      const c = x.c;
      const w0 = walkMinOf(x.d);
      const arr0 = new Date(now.getTime() + w0 * 60000);
      if (!unknownVenueHoursOk(c, arr0)) continue;
      if (c.hours) {
        const o0 = openAt(c.hours, arr0);
        if (o0 === false) continue;
        if (o0 === true) {
          const h0 = hoursAt(c.hours, arr0);
          const away0 = closeMinutesAway(h0.close, arr0);
          if (away0 != null && away0 <= 10) continue;
        }
      }
      pre.push(c);
      if (pre.length >= 6) break;
    }
    const near = pre;
    const mins = await walkingTimes(from, near);
    const M = window.AurumMap;
    const trail = M?.trail;
    const nextStop = trail && M.walk && M.walk.leg < trail.stops.length ? M.byId[trail.stops[M.walk.leg]] : null;
    const breakVenue = trail?.venue || null;
    const rows = [];
    near.forEach((c, i) => {
      const w = mins[i];
      const arrival = new Date(now.getTime() + w * 60000);
      if (!unknownVenueHoursOk(c, arrival)) return;
      const open = c.hours ? openAt(c.hours, arrival) : null;
      const h = c.hours ? hoursAt(c.hours, arrival) : { open: null, close: null, text: 'hours not known' };
      if (open === false) return; // closed at arrival
      if (open === true) {
        const away = closeMinutesAway(h.close, arrival);
        if (away != null && away <= 10) return; // closes within 10 min of arrival
      }
      const isBreak = !!(breakVenue && c.venueId && breakVenue.id === c.venueId);
      const isNextStop = !!(nextStop && c.venueId && nextStop.id === c.venueId);
      const detour = nextStop ? hav(nextStop, c) : 0;
      rows.push({
        id: c.id, name: c.name, kind: c.kind, lat: c.lat, lng: c.lng, walkMin: w,
        openNow: open, closesAt: h.close || null, hoursText: h.text || 'hours not known',
        fee: c.fee, access: c.access, payment: c.payment, accessible: c.accessible, baby_change: c.baby_change,
        changing_places: c.changing_places, status: c.status, checkedDate: c.checkedDate,
        address: c.address, notes: c.notes, venueId: c.venueId || null,
        tags: [c.kind === 'cafe' ? 'cafe' : c.kind, c.access === 'customers' ? 'customers' : 'public', c.fee === 'free' ? 'free' : c.fee],
        note: toiletNote(c), detour, isBreak, isNextStop, unknownHours: open === null
      });
    });
    // Order: known-open before unknown unless unknown is 3+ min nearer; then
    // walking minutes; ties within 1 min: no-detour, smaller detour, free.
    rows.sort((a, b) => {
      if (a.unknownHours !== b.unknownHours) {
        if (a.unknownHours && a.walkMin + 3 <= b.walkMin) return -1;
        if (b.unknownHours && b.walkMin + 3 <= a.walkMin) return 1;
        return a.unknownHours ? 1 : -1;
      }
      if (Math.abs(a.walkMin - b.walkMin) > 1) return a.walkMin - b.walkMin;
      const pa = (a.isBreak || a.isNextStop) ? 0 : 1, pb = (b.isBreak || b.isNextStop) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (Math.abs(a.detour - b.detour) > 1) return a.detour - b.detour;
      const fa = a.fee === 'free' ? 0 : 1, fb = b.fee === 'free' ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return a.walkMin - b.walkMin;
    });
    return rows;
  }
  function toiletNote(c) {
    if (c.kind === 'cafe') return "It's a café, so it's customers' toilets. Grab a drink.";
    if (c.kind === 'attraction' && c.access === 'public') return `It's inside ${c.name.replace(/\s+(toilets|&\s*Changing Places).*$/i, '')}. No ticket needed for the toilets.`;
    if (c.kind === 'shop' && /M&S|Marks/i.test(c.name)) return 'Customer toilets in M&S.';
    if (c.kind === 'station') return 'Station toilets.';
    if (c.fee === '20p') return c.payment && /contactless/i.test(c.payment) ? '20p, and it takes cards.' : '20p.';
    if (c.fee === 'free') return 'Free.';
    return '';
  }

  // ---- Food / coffee with filters (B2) ----
  const DIET_TAGS = {
    vegan: ['vegan_only', 'vegan_options'],
    vegetarian: ['vegetarian_only', 'veggie_options'],
    gluten_free: ['gluten_free_options']
  };
  function venueMatches(v, filters, arrival) {
    const f = filters || {};
    const Vv = window.AurumVenues;
    if (f.open_now) { const o = Vv?.openAt ? Vv.openAt(v, arrival) : null; if (o !== true) return false; }
    if (f.vegan && !(v.diet || []).some((d) => DIET_TAGS.vegan.includes(d))) return false;
    if (f.vegetarian && !(v.diet || []).some((d) => DIET_TAGS.vegetarian.includes(d))) return false;
    if (f.gluten_free && !(v.diet || []).includes('gluten_free_options')) return false;
    if (f.dogs && !['inside', 'outside_only'].includes(v.dogs)) return false;
    if (f.kids && !(v.goodFor || []).includes('kids')) return false;
    if (f.step_free && v.stepFree !== 'yes') return false;
    if (f.outdoor && !(v.goodFor || []).includes('outdoor')) return false;
    if (f.quick && !(v.goodFor || []).includes('quick')) return false;
    if (f.band && (v.band || '££') !== f.band) return false;
    return true;
  }
  function venueTags(v, filters) {
    const tags = [];
    const f = filters || {};
    if (f.vegan) tags.push('vegan');
    if (f.vegetarian) tags.push('vegetarian');
    if (f.gluten_free) tags.push('gluten-free options');
    if (f.dogs) tags.push(v.dogs === 'inside' ? 'dogs welcome inside' : 'dogs welcome outside');
    if (f.kids) tags.push('kids');
    if (f.step_free) tags.push('step-free');
    if (f.outdoor) tags.push('outdoor seating');
    if (f.quick) tags.push('quick bite');
    if (f.band) tags.push(f.band);
    return tags;
  }
  function missingFilters(v, filters, arrival) {
    const f = filters || {};
    const miss = [];
    const Vv = window.AurumVenues;
    if (f.open_now) { const o = Vv?.openAt ? Vv.openAt(v, arrival) : null; if (o !== true) miss.push('open now'); }
    if (f.vegan && !(v.diet || []).some((d) => DIET_TAGS.vegan.includes(d))) miss.push('vegan options not known');
    if (f.vegetarian && !(v.diet || []).some((d) => DIET_TAGS.vegetarian.includes(d))) miss.push('vegetarian options not known');
    if (f.gluten_free && !(v.diet || []).includes('gluten_free_options')) miss.push('gluten-free options not known');
    if (f.dogs && !['inside', 'outside_only'].includes(v.dogs)) miss.push('dogs not known');
    if (f.kids && !(v.goodFor || []).includes('kids')) miss.push('kids not known');
    if (f.step_free && v.stepFree !== 'yes') miss.push('step-free not known');
    if (f.outdoor && !(v.goodFor || []).includes('outdoor')) miss.push('outdoor seating not known');
    if (f.quick && !(v.goodFor || []).includes('quick')) miss.push('quick bite not known');
    if (f.band && (v.band || '££') !== f.band) miss.push('price band');
    return miss;
  }
  function findFood(kind, filters, from, atTime) {
    const Vv = window.AurumVenues;
    if (!Vv?.ready?.()) return { exact: false, results: [], near: [] };
    const now = atTime || new Date();
    const f = filters || {};
    const wantKind = kind === 'coffee' ? 'cafe' : kind === 'food' ? null : kind;
    let pool = Vv.all().filter((v) => !v.sample);
    if (wantKind === 'afternoon_tea') {
      pool = pool.filter((v) => (v.kinds || []).includes('cafe') && (/afternoon tea/i.test(v.cuisine || '') || /afternoon tea/i.test(v.d || '')));
    } else if (wantKind) {
      pool = pool.filter((v) => (v.kinds || []).includes(wantKind));
    } else {
      pool = pool.filter((v) => (v.kinds || []).some((k) => ['cafe', 'lunch', 'dinner'].includes(k)));
    }
    const rows = pool.map((v) => {
      const d = hav(from, v);
      const w = walkMinOf(d);
      const arrival = new Date(now.getTime() + w * 60000);
      const h = Vv.hoursAt ? Vv.hoursAt(v, arrival) : { open: null, close: null, text: 'hours not known' };
      return { v, d, w, arrival, h };
    });
    const exact = rows.filter((r) => venueMatches(r.v, f, r.arrival)).sort((a, b) => a.w - b.w);
    const toResult = (r, missing) => ({
      id: r.v.id, name: r.v.n, kind: 'food', venueId: r.v.id, lat: r.v.lat, lng: r.v.lng, walkMin: r.w,
      openNow: r.h.open, closesAt: r.h.close, hoursText: r.h.text, fee: r.v.band || '££', access: 'public',
      tags: venueTags(r.v, f), note: r.v.cuisine || '', cuisine: r.v.cuisine || '', band: r.v.band || '££',
      checkedDate: r.v.checked || null, status: r.v.unverified ? 'to_check' : 'verified', missing: missing || [], partner: !!r.v.partner
    });
    if (exact.length) return { exact: true, results: exact.map((r) => toResult(r)), near: [] };
    // No exact match: nearest places that miss only one filter.
    const near = rows.map((r) => ({ r, miss: missingFilters(r.v, f, r.arrival) }))
      .filter((x) => x.miss.length === 1)
      .sort((a, b) => a.r.w - b.r.w)
      .slice(0, 5)
      .map((x) => toResult(x.r, x.miss));
    return { exact: false, results: [], near };
  }

  // ---- Other kinds (C1/C2) ----
  function placeRows(kind, from, atTime) {
    const now = atTime || new Date();
    const out = [];
    const add = (p, extra = {}) => {
      const d = hav(from, p);
      const w = walkMinOf(d);
      const arrival = new Date(now.getTime() + w * 60000);
      const h = p.opening_hours ? hoursAt(p.opening_hours, arrival) : { open: null, close: null, text: 'hours not known' };
      out.push({
        id: p.id, name: p.name || label(kind), kind, lat: p.lat, lng: p.lng, walkMin: w, subkind: p.kind || null, sublabel: p.sublabel || null,
        openNow: h.open, closesAt: h.close, hoursText: h.text, fee: p.fee || 'unknown', access: 'public',
        tags: [], note: p.note || p.address || '', checkedDate: null, status: 'verified', ...extra
      });
    };
    if (kind === 'cash') {
      for (const p of places || []) if (p.kind === 'cash') add(p);
    } else if (kind === 'pharmacy') {
      for (const p of places || []) if (p.kind === 'pharmacy') add(p);
    } else if (kind === 'water') {
      for (const p of places || []) if (p.kind === 'water') add(p, { tags: p.refill ? ['refill'] : [] });
    } else if (kind === 'getting_back') {
      for (const p of places || []) if (['station', 'bus_station', 'taxi'].includes(p.kind)) add(p, { tags: [p.kind], sublabel: p.kind === 'taxi' ? (p.name || 'Taxi rank') : p.kind === 'bus_station' ? 'Bus station' : 'Station' });
      for (const r of out) if (r.kind === 'getting_back' && r.subkind === 'taxi' && r.sublabel) r.name = r.sublabel;
    } else if (kind === 'shelter') {
      const M = window.AurumMap;
      const Vv = window.AurumVenues;
      for (const s of M?.S || []) {
        if (s.indoor || (s.t || []).includes('indoor')) add({ id: 'poi-' + s.id, name: s.n, lat: s.lat, lng: s.lng, note: 'Indoor landmark' }, { tags: ['indoor'] });
      }
      if (Vv?.ready?.()) {
        for (const v of Vv.all()) {
          if (v.sample) continue;
          if (v.indoor || (v.goodFor || []).includes('rainy_day')) add({ id: 'venue-' + v.id, name: v.n, lat: v.lat, lng: v.lng, opening_hours: v.hours, note: v.cuisine || 'Indoor venue' }, { tags: ['indoor'] });
        }
      }
    } else if (kind === 'help') {
      for (const p of places || []) if (['police', 'hospital'].includes(p.kind)) add(p, { tags: [p.kind] });
    }
    return out;
  }
  function rankPlaces(rows) {
    return rows.sort((a, b) => {
      const oa = a.openNow === false ? 1 : 0, ob = b.openNow === false ? 1 : 0;
      if (oa !== ob) return oa - ob;
      return a.walkMin - b.walkMin;
    });
  }

  // ---- Public: find(kind, filters, from, atTime) -> ranked list ----
  async function find(kind, filters = {}, from, atTime) {
    const k = normKind(kind);
    if (!k) return [];
    const me = from || window.AurumMap?.me || { lat: 51.38148, lng: -2.35873 };
    const now = atTime || (window.AurumMap?.nowDate ? window.AurumMap.nowDate() : new Date());
    if (k === 'toilets') return findToilets(filters, me, now);
    if (k === 'food' || k === 'coffee') {
      const r = findFood(k, filters, me, now);
      return r.exact ? r.results : r.near;
    }
    return rankPlaces(placeRows(k, me, now));
  }
  async function findFoodFiltered(kind, filters, from, atTime) {
    const me = from || window.AurumMap?.me || { lat: 51.38148, lng: -2.35873 };
    const now = atTime || (window.AurumMap?.nowDate ? window.AurumMap.nowDate() : new Date());
    return findFood(kind, filters, me, now);
  }

  // ---- Legacy API (session 06): nearby(me, kind, limit) with distM/dir ----
  function nearby(me, kind, limit = 3) {
    const k = normKind(kind);
    if (!me || !k) return [];
    if (k === 'toilets') {
      return toiletCandidates().map((c) => ({ ...c, distM: Math.round(hav(me, c)), dir: compass(bearing(me, c)) }))
        .sort((a, b) => a.distM - b.distM).slice(0, limit);
    }
    if (NEW_KINDS.includes(k)) {
      return placeRows(k, me, new Date()).map((r) => ({ ...r, distM: Math.round(hav(me, r)), dir: compass(bearing(me, r)) }))
        .sort((a, b) => a.distM - b.distM).slice(0, limit);
    }
    if (!items) return [];
    return items
      .filter((x) => x.kind === k)
      .map((x) => ({ ...x, distM: Math.round(hav(me, x)), dir: compass(bearing(me, x)) }))
      .sort((a, b) => a.distM - b.distM)
      .slice(0, limit);
  }
  function describe(x) {
    const bits = [];
    if (x.n || x.name) bits.push(x.n || x.name);
    if (x.distM != null) bits.push(`${x.distM} m ${x.dir}`);
    if (x.walkMin != null && x.distM != null && x.distM > 5000) {
      const M = window.AurumMap;
      bits.push(M?.distLabel ? M.distLabel(x) : `${Math.round(x.distM / 1000)} km away`);
    } else if (x.walkMin != null) bits.push(`about ${x.walkMin} min walk`);
    if (x.wheelchair === 'yes' || x.accessible === true) bits.push('wheelchair accessible');
    else if (x.wheelchair === 'no' || x.accessible === false) bits.push('not wheelchair accessible');
    else if (x.wheelchair === 'limited') bits.push('limited wheelchair access');
    if (x.opening || x.hoursText) bits.push(`hours: ${x.opening || x.hoursText}`);
    if (x.fee === 'yes' || x.fee === '20p') bits.push(x.fee === '20p' ? '20p' : 'fee');
    else if (x.fee === 'no' || x.fee === 'free') bits.push('free');
    return bits.join(', ');
  }
  function label(kind) { return KINDS[normKind(kind)] || String(kind || ''); }

  window.AurumAmenities = {
    load, ready, all, nearby, find, findFood: findFoodFiltered, venueMatches, describe, label, normKind, KINDS, NEW_KINDS,
    meta: () => meta,
    toilets: () => toilets || [],
    places: () => places || [],
    toiletCandidates
  };
})();
