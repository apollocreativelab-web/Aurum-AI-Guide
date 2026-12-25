/* Hannah — saved walks, planning helpers, share links, calendar and offline packs (session 13).
   Pure helpers (sunTimes, twoOptOrder, encode/decode, ics, autoName, fmtDay) are DOM-free so
   they can be unit-tested in Node. Storage is IndexedDB on the device (localStorage fallback). */
(function () {
  'use strict';
  const DB_NAME = 'aurum-saved-db';
  const STORE = 'walks';
  const LS_KEY = 'aurum-saved-walks';
  const META_PREFIX = 'aurum-saved-meta-';
  const CACHE_PREFIX = 'aurum-saved-';
  const TILE_TMPL = 'https://tiles.basemaps.cartocdn.com/v/20261118-01/vectortiles/carto.streets/v2/{z}/{x}/{y}.mvt';
  const TILE_ZOOMS = [14, 15];
  const TILE_CAP = 140;
  const GLYPH_TMPL = 'https://tiles.basemaps.cartocdn.com/v/20261118-01/fonts/{fontstack}/{range}.pbf';
  const SPRITE_BASE = 'https://tiles.basemaps.cartocdn.com/v/20261118-01/gl/positron-gl-style/sprite';
  const FONT_STACKS = ['Montserrat Medium', 'Montserrat Regular Italic', 'Montserrat SemiBold', 'Montserrat SemiBold Italic', 'Noto Sans CJK JP Regular', 'Noto Sans Regular', 'Open Sans Bold', 'Open Sans Italic', 'Open Sans Regular'];
  const GLYPH_RANGES = ['0-255'];

  // ---- Pure helpers ----
  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateStr(d) { const x = d instanceof Date ? d : new Date(d); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; }
  // Bath's date, not the phone's: a visitor planning from abroad (review B1).
  function todayStr() { const M = window.AurumMap; return dateStr(M?.londonDate ? M.londonDate() : new Date()); }
  function parseDateStr(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3]);
  }
  function fmtDay(s) {
    const d = parseDateStr(s);
    if (!d) return '';
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    return `${wd} ${d.getDate()} ${mo}`;
  }
  function daysAhead(s) {
    const d = parseDateStr(s);
    if (!d) return 0;
    const t = parseDateStr(todayStr());
    return Math.round((d.getTime() - t.getTime()) / 86400000);
  }
  function isPast(walk) {
    if (!walk || !walk.date) return false;
    return walk.date < todayStr();
  }
  function isToday(walk) {
    return !!(walk && walk.date && walk.date === todayStr());
  }
  function autoName(walk) {
    if (walk && walk.name) return walk.name;
    if (walk && walk.presetTitle) return walk.presetTitle;
    if (walk && walk.date) return `Walk for ${fmtDay(walk.date)}`;
    return 'Saved walk';
  }

  // NOAA sunrise/sunset (standard formula, no API). Returns {sunrise:{h,m}, sunset:{h,m}} in UTC.
  function sunTimes(date, lat, lng) {
    const rad = Math.PI / 180;
    const d = date instanceof Date ? date : new Date(date);
    const dayOfYear = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000);
    const lngHour = lng / 15;
    function calc(isSunrise) {
      const N = dayOfYear;
      const t = N + ((isSunrise ? 6 : 18) - lngHour) / 24;
      const M = (0.9856 * t) - 3.289;
      let L = M + (1.916 * Math.sin(M * rad)) + (0.020 * Math.sin(2 * M * rad)) + 282.634;
      L = ((L % 360) + 360) % 360;
      let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
      RA = ((RA % 360) + 360) % 360;
      const Lq = Math.floor(L / 90) * 90, RAq = Math.floor(RA / 90) * 90;
      RA = (RA + (Lq - RAq)) / 15;
      const sinDec = 0.39782 * Math.sin(L * rad);
      const cosDec = Math.cos(Math.asin(sinDec));
      const zenith = 90.833;
      const cosH = (Math.cos(zenith * rad) - (sinDec * Math.sin(lat * rad))) / (cosDec * Math.cos(lat * rad));
      if (cosH > 1 || cosH < -1) return null;
      let H = isSunrise ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad;
      H = H / 15;
      const T = H + RA - (0.06571 * t) - 6.622;
      let UT = T - lngHour;
      UT = ((UT % 24) + 24) % 24;
      const h = Math.floor(UT), m = Math.round((UT - h) * 60);
      return { h: h + Math.floor(m / 60), m: m % 60 };
    }
    return { sunrise: calc(true), sunset: calc(false) };
  }
  function hmOf(t) { return t ? `${pad2(t.h)}:${pad2(t.m)}` : null; }

  // Round-trip ordering: nearest neighbour, then a 2-opt pass so the loop does not cross itself.
  function twoOptOrder(ids, coords, origin, loop) {
    const dist = (a, b) => {
      const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
      const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
      return 2 * 6371000 * Math.asin(Math.sqrt(h));
    };
    const left = ids.slice(), out = [];
    let cur = origin;
    while (left.length) {
      left.sort((a, b) => dist(cur, coords[a]) - dist(cur, coords[b]));
      const n = left.shift(); out.push(n); cur = coords[n];
    }
    if (out.length < 3) return out;
    const pathLen = (arr) => {
      let len = 0, prev = origin;
      for (const id of arr) { len += dist(prev, coords[id]); prev = coords[id]; }
      if (loop) len += dist(prev, origin);
      return len;
    };
    let best = out.slice(), bestLen = pathLen(best);
    let improved = true, guard = 0;
    while (improved && guard++ < 40) {
      improved = false;
      for (let i = 0; i < best.length - 1; i++) {
        for (let k = i + 1; k < best.length; k++) {
          const cand = best.slice(0, i).concat(best.slice(i, k + 1).reverse(), best.slice(k + 1));
          const len = pathLen(cand);
          if (len + 1 < bestLen) { best = cand; bestLen = len; improved = true; }
        }
      }
    }
    return best;
  }

  // ---- Share link encoding (base64url JSON, no server) ----
  function b64urlEncode(str) {
    const b = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(str))) : Buffer.from(str, 'utf8').toString('base64');
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = b + '='.repeat((4 - (b.length % 4)) % 4);
    const raw = typeof atob === 'function' ? atob(pad) : Buffer.from(pad, 'base64').toString('utf8');
    return decodeURIComponent(escape(raw));
  }
  function encode(walk) {
    const slim = {
      v: 1, n: walk.name || '', p: walk.presetId || null, s: walk.stops || [],
      b: walk.break ? { k: walk.break.kind, v: walk.break.venueId, a: walk.break.after } : null,
      st: walk.start ? { l: walk.start.label, la: walk.start.lat, ln: walk.start.lng, k: walk.start.kind || null } : null,
      d: walk.date || null, t: walk.time || null, lp: !!walk.loop, nd: walk.needs || null
    };
    return b64urlEncode(JSON.stringify(slim));
  }
  function decode(str, knownIds) {
    let j;
    try { j = JSON.parse(b64urlDecode(str)); } catch (e) { return null; }
    if (!j || !Array.isArray(j.s)) return null;
    const known = knownIds ? new Set(knownIds) : null;
    const dropped = [];
    const stops = j.s.filter((id) => {
      if (known && !known.has(id)) { dropped.push(id); return false; }
      return true;
    });
    const walk = {
      id: 'shared-' + Date.now().toString(36),
      name: j.n || '',
      presetId: j.p || null,
      stops,
      break: j.b ? { kind: j.b.k || null, venueId: j.b.v || null, after: j.b.a != null ? j.b.a : null } : null,
      start: j.st ? { label: j.st.l || 'Bath Spa station', lat: j.st.la, lng: j.st.ln, kind: j.st.k || null } : null,
      date: j.d || null,
      time: j.t || null,
      loop: !!j.lp,
      needs: Array.isArray(j.nd) ? j.nd : null,
      createdAt: Date.now()
    };
    return { walk, dropped };
  }
  function shareUrl(walk) {
    const base = (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin + '/' : '/';
    return base + '?walk=' + encode(walk);
  }

  // ---- Calendar (.ics) ----
  function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function icsFold(line) {
    const out = [];
    let cur = line;
    while (cur.length > 74) { out.push(cur.slice(0, 74)); cur = ' ' + cur.slice(74); }
    out.push(cur);
    return out.join('\r\n');
  }
  function ics(walk, stops, opts = {}) {
    // An "Any day" walk goes in tomorrow's calendar, not today (maybe already
    // past) (review W10).
    const t0 = parseDateStr(todayStr());
    const date = walk.date || dateStr(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 1));
    const time = walk.time || '10:00';
    const [hh, mm] = time.split(':').map(Number);
    const start = `${date.replace(/-/g, '')}T${pad2(hh)}${pad2(mm)}00`;
    const mins = opts.minutes || 120;
    // By the clock, not by elapsed time: correct on the days the clocks change.
    const d0 = parseDateStr(date);
    const endD = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 0, hh * 60 + mm + mins);
    const end = `${dateStr(endD).replace(/-/g, '')}T${pad2(endD.getHours())}${pad2(endD.getMinutes())}00`;
    const url = shareUrl(walk);
    const stopNames = (stops || []).map((s) => (typeof s === 'string' ? s : s.n)).filter(Boolean);
    const desc = `Stops: ${stopNames.join(' → ')}\nOpen in Hannah: ${url}`;
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hannah Bath Guide//EN',
      'CALSCALE:GREGORIAN',
      // Europe/London rules, so calendar apps that need VTIMEZONE (older
      // Outlook) show Bath time (review W10).
      'BEGIN:VTIMEZONE', 'TZID:Europe/London',
      'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0000', 'TZOFFSETTO:+0100', 'TZNAME:BST', 'DTSTART:19700329T010000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0000', 'TZNAME:GMT', 'DTSTART:19701025T020000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      `UID:${walk.id || 'walk'}@hannah-bath`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`,
      `DTSTART;TZID=Europe/London:${start}`,
      `DTEND;TZID=Europe/London:${end}`,
      `SUMMARY:${icsEscape(walk.name || 'Hannah walk')}`,
      `DESCRIPTION:${icsEscape(desc)}`,
      `URL:${url}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT1H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape('Hannah walk starts in 1 hour')}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ];
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }
  function downloadIcs(walk, stops, opts) {
    try {
      const text = ics(walk, stops, opts);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
      a.download = (walk.name || 'hannah-walk').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return true;
    } catch (e) { return false; }
  }

  // ---- Storage (IndexedDB, localStorage fallback) ----
  let cache = null;
  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') { resolve(null); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { try { req.result.createObjectStore(STORE, { keyPath: 'id' }); } catch (e) {} };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return dbPromise;
  }
  function lsAll() {
    try { const a = JSON.parse(localStorage.getItem(LS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function lsSave(arr) { try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) {} }
  async function idbAll() {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function idbPut(walk) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(walk);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  async function idbDelete(id) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  async function load() {
    const rows = await idbAll();
    if (rows) cache = rows;
    else cache = lsAll();
    cache.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return cache;
  }
  function all() { return cache || []; }
  function get(id) { return (cache || []).find((w) => w.id === id) || null; }
  async function persistOnce() {
    try {
      if (localStorage.getItem('aurum-persist-asked') === '1') return;
      localStorage.setItem('aurum-persist-asked', '1');
      if (navigator.storage?.persist) await navigator.storage.persist();
    } catch (e) {}
  }
  async function save(walk) {
    if (!cache) await load();
    const w = { ...walk };
    if (!w.id) w.id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!w.createdAt) w.createdAt = Date.now();
    if (!w.name) w.name = autoName(w);
    const i = cache.findIndex((x) => x.id === w.id);
    if (i >= 0) cache[i] = w; else cache.unshift(w);
    await persistOnce();
    const ok = await idbPut(w);
    if (!ok) lsSave(cache);
    return w;
  }
  async function update(id, patch) {
    const w = get(id);
    if (!w) return null;
    const next = { ...w, ...patch };
    return save(next);
  }
  async function remove(id) {
    if (!cache) await load();
    cache = cache.filter((w) => w.id !== id);
    const ok = await idbDelete(id);
    if (!ok) lsSave(cache);
    await deleteCache(id);
    try { localStorage.removeItem(META_PREFIX + id); } catch (e) {}
    return true;
  }
  function fromTrail(trail, opts = {}) {
    if (!trail) return null;
    const stops = (trail.stops || []).filter((id) => id !== '__detour__');
    // A walk built from the visitor's position is not a station start (review W3).
    let start = null;
    if (trail.origin) {
      const S0 = window.AurumMap?.START;
      const atStation = S0 && Math.hypot((trail.origin.lat - S0.lat) * 111320, (trail.origin.lng - S0.lng) * 69440) < 60;
      start = trail.startLabel
        ? { label: trail.startLabel, lat: trail.origin.lat, lng: trail.origin.lng, kind: trail.startKind || 'station' }
        : atStation
          ? { label: 'Bath Spa station', lat: trail.origin.lat, lng: trail.origin.lng, kind: 'station' }
          : { label: 'Your starting point', lat: trail.origin.lat, lng: trail.origin.lng, kind: 'here' };
    }
    return {
      id: opts.id || null,
      name: opts.name || trail.title || '',
      presetId: trail.preset ? (opts.presetId || trail.title) : null,
      stops,
      break: trail.venue ? { kind: trail.brKind || null, venueId: trail.venue.id, after: trail.brAfter } : null,
      start,
      date: trail.plan?.date || null,
      time: trail.plan?.time || null,
      loop: !!trail.loop,
      needs: opts.needs || null,
      // Its length, for the calendar entry (review W10).
      mins: trail.mins || (trail === window.AurumMap?.trail ? window.AurumMap.itinerary?.()?.totals?.totalMinutes : null) || null,
      createdAt: opts.createdAt || Date.now()
    };
  }
  let activeId = null;
  function setActive(id) { activeId = id || null; }
  function getActive() { return activeId; }
  async function syncActive(trail) {
    if (!activeId || !trail) return;
    const w = get(activeId);
    if (!w) return;
    const stops = (trail.stops || []).filter((id) => id !== '__detour__');
    await update(activeId, {
      stops,
      break: trail.venue ? { kind: trail.brKind || null, venueId: trail.venue.id, after: trail.brAfter } : null,
      loop: !!trail.loop
    });
  }

  // ---- Offline pack (per saved walk cache: aurum-saved-<id>) ----
  function metaKey(id) { return META_PREFIX + id; }
  function getMeta(id) {
    try { return JSON.parse(localStorage.getItem(metaKey(id)) || 'null'); } catch (e) { return null; }
  }
  function setMeta(id, meta) { try { localStorage.setItem(metaKey(id), JSON.stringify(meta)); } catch (e) {} }
  function cacheName(id) { return CACHE_PREFIX + id; }
  async function deleteCache(id) {
    try { if (typeof caches !== 'undefined') await caches.delete(cacheName(id)); } catch (e) {}
  }
  function tileXY(lat, lng, z) {
    const n = 2 ** z;
    const x = Math.floor((lng + 180) / 360 * n);
    const latR = lat * Math.PI / 180;
    const y = Math.floor((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n);
    return { x, y };
  }
  function tilesFor(points) {
    if (!points.length) return [];
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const p of points) { minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat); minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng); }
    const pad = 0.004;
    minLat -= pad; maxLat += pad; minLng -= pad; maxLng += pad;
    const out = [];
    for (const z of TILE_ZOOMS) {
      const a = tileXY(maxLat, minLng, z), b = tileXY(minLat, maxLng, z);
      for (let x = a.x; x <= b.x; x++) for (let y = a.y; y <= b.y; y++) out.push({ z, x, y });
    }
    return out.slice(0, TILE_CAP);
  }
  async function offlinePack(walk, trail, opts = {}) {
    const id = walk.id;
    if (!id) return { status: 'failed', sizeKB: 0 };
    if (typeof caches === 'undefined' || typeof fetch !== 'function') { setMeta(id, { status: 'pending', sizeKB: 0 }); return { status: 'pending', sizeKB: 0 }; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMeta(id, { status: 'pending', sizeKB: 0 });
      return { status: 'pending', sizeKB: 0 };
    }
    setMeta(id, { status: 'pending', sizeKB: 0 });
    let bytes = 0;
    try {
      const cache = await caches.open(cacheName(id));
      const points = [];
      const stops = (walk.stops || []).map((sid) => window.AurumMap?.byId?.[sid]).filter(Boolean);
      for (const s of stops) points.push({ lat: s.lat, lng: s.lng });
      if (walk.start && walk.start.lat != null) points.push({ lat: walk.start.lat, lng: walk.start.lng });
      if (trail?.legs) for (const leg of trail.legs) for (const p of (leg.pts || [])) points.push(p);
      if (trail?.returnLeg?.pts) for (const p of trail.returnLeg.pts) points.push(p);
      const tiles = tilesFor(points);
      const put = async (url) => {
        try {
          const res = await fetch(url, { mode: 'cors' });
          if (!res || !res.ok) return;
          const buf = await res.clone().arrayBuffer();
          bytes += buf.byteLength || 0;
          await cache.put(url, res);
        } catch (e) {}
      };
      for (const t of tiles) await put(TILE_TMPL.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y));
      // MapLibre needs the style's glyphs and sprite to draw labels offline.
      for (const f of FONT_STACKS) for (const r of GLYPH_RANGES) await put(GLYPH_TMPL.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', r));
      await put(SPRITE_BASE + '.json');
      await put(SPRITE_BASE + '.png');
      await put(SPRITE_BASE + '@2x.json');
      await put(SPRITE_BASE + '@2x.png');
      for (const s of stops) if (s.img) await put(s.img);
      // Stories, facts and direction clips (route steps) as one JSON entry.
      const pack = {
        id, name: walk.name, stops: stops.map((s) => ({ id: s.id, n: s.n, lat: s.lat, lng: s.lng, s: s.s, a: s.a, img: s.img || null, m: s.m || 0, steep: !!s.steep })),
        steps: trail?.legs ? trail.legs.map((l) => ({ steps: l.steps || null, startCue: l.startCue || null })) : [],
        returnSteps: trail?.returnLeg ? { steps: trail.returnLeg.steps || null, startCue: trail.returnLeg.startCue || null } : null,
        facts: (() => { try { const F = window.AurumFacts; if (!F?.ready?.()) return []; return stops.flatMap((s) => F.nearby({ lat: s.lat, lng: s.lng }, { radiusM: 60, limit: 4 })).map((g) => ({ title: g.title, fact: g.fact })); } catch (e) { return []; } })(),
        savedAt: Date.now()
      };
      const packRes = new Response(JSON.stringify(pack), { headers: { 'Content-Type': 'application/json' } });
      bytes += JSON.stringify(pack).length;
      await cache.put('/__saved/' + id + '.json', packRes);
      const sizeKB = Math.max(1, Math.round(bytes / 1024));
      setMeta(id, { status: 'ready', sizeKB });
      return { status: 'ready', sizeKB };
    } catch (e) {
      setMeta(id, { status: 'pending', sizeKB: Math.round(bytes / 1024) });
      return { status: 'pending', sizeKB: Math.round(bytes / 1024) };
    }
  }
  async function readPack(id) {
    try {
      if (typeof caches === 'undefined') return null;
      const cache = await caches.open(cacheName(id));
      const res = await cache.match('/__saved/' + id + '.json');
      if (!res) return null;
      return await res.json();
    } catch (e) { return null; }
  }
  function offlineStatus(id) {
    const m = getMeta(id);
    if (!m) return { status: 'pending', sizeKB: 0 };
    return m;
  }
  function log(action, fields = {}) {
    try { window.AurumTelemetry?.log('saved', { action, offline: fields.offline || null, sizeKB: fields.sizeKB || 0, ...fields }); } catch (e) {}
  }
  function logPlan(fields = {}) {
    try { window.AurumTelemetry?.log('plan', { mode: fields.mode || 'ahead', daysAhead: fields.daysAhead ?? null, start: fields.start || null, loop: !!fields.loop, via: fields.via || 'sheet' }); } catch (e) {}
  }

  window.AurumSaved = {
    load, all, get, save, update, remove, fromTrail, setActive, getActive, syncActive,
    encode, decode, shareUrl, ics, downloadIcs, autoName, fmtDay, daysAhead, isPast, isToday, todayStr, dateStr, parseDateStr,
    sunTimes, hmOf, twoOptOrder, offlinePack, readPack, offlineStatus, deleteCache, log, logPlan,
    get cachePrefix() { return CACHE_PREFIX; }
  };
})();
