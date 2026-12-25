/* Hannah — real venues layer.
   Loads js/venues.json (built by scripts/venues/import.mjs from
   venues-input.csv). The 6 made-up demo venues from data.js V are used
   ONLY behind ?demo=1 (sample:true). No review/rating fields exist here
   by design (see AGENTS.md venue rules). Exposes window.AurumVenues. */
(function () {
  'use strict';
  const DEMO = new URLSearchParams(location.search).get('demo') === '1';
  let venues = null;
  let loadPromise = null;

  function load() {
    if (venues) return Promise.resolve(venues);
    if (!loadPromise) {
      loadPromise = fetch('/js/venues.json')
        .then((r) => (r.ok ? r.json() : []))
        .then((arr) => {
          venues = Array.isArray(arr) ? arr : [];
          if (DEMO) {
            const demo = (window.AURUM_DATA?.V || []).map((v) => ({
              id: v.id, n: v.n, kinds: [v.k === 'coffee' ? 'cafe' : v.k === 'wine' ? 'dinner' : 'lunch'],
              band: '££', priceNote: '', cuisine: '', area: '', addr: '',
              lat: v.lat, lng: v.lng, d: v.d, goodFor: [], stepFree: 'unknown', booking: 'walk_in',
              web: '', ta: '', taId: '', hours: '', partner: false, zone: 'centre', near: [], sample: true
            }));
            venues = [...venues, ...demo];
          }
          return venues;
        })
        .catch(() => {
          venues = DEMO ? (window.AURUM_DATA?.V || []).map((v) => ({ ...v, sample: true })) : [];
          return venues;
        });
    }
    return loadPromise;
  }
  function ready() { return !!venues; }
  function all() { return venues || []; }
  function byId(id) { return (venues || []).find((v) => v.id === id) || null; }

  // Opening-hours helpers (OSM format). No dependency: parse "Mo-Sa 08:00-17:00; Su 09:00-16:00".
  const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  // Opening hours are Bath (London) times, whatever time zone the phone is
  // in: a visitor planning from abroad saw hours judged on their own clock
  // (review B1).
  const LON_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const pad2 = (n) => String(n).padStart(2, '0');
  function londonParts(date = new Date()) {
    const p = Object.fromEntries(LON_FMT.formatToParts(date).map((x) => [x.type, x.value]));
    const y = +p.year, mo = +p.month, d = +p.day;
    return { y, mo, d, ymd: `${y}-${pad2(mo)}-${pad2(d)}`, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), mins: (+p.hour % 24) * 60 + +p.minute };
  }
  // England bank holidays, worked out from the date (no file to keep up to
  // date; one-off extra holidays are not included). Review W9.
  const holidayCache = {};
  function bankHolidays(y) {
    if (holidayCache[y]) return holidayCache[y];
    const out = {};
    const key = (m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`; };
    const dow = (m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    // Easter Sunday (anonymous Gregorian algorithm).
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const em = Math.floor((h + l - 7 * m + 114) / 31), ed = ((h + l - 7 * m + 114) % 31) + 1;
    out[key(em, ed - 2)] = 'Good Friday';
    out[key(em, ed + 1)] = 'Easter Monday';
    const nyd = dow(1, 1);
    out[key(1, 1)] = "New Year's Day";
    if (nyd === 6) out[key(1, 3)] = "New Year's Day (substitute)";
    if (nyd === 0) out[key(1, 2)] = "New Year's Day (substitute)";
    const firstMon = (mo) => { let d = 1; while (dow(mo, d) !== 1) d++; return d; };
    const lastMon = (mo, len) => { let d = len; while (dow(mo, d) !== 1) d--; return d; };
    out[key(5, firstMon(5))] = 'Early May bank holiday';
    out[key(5, lastMon(5, 31))] = 'Spring bank holiday';
    out[key(8, lastMon(8, 31))] = 'Summer bank holiday';
    out[key(12, 25)] = 'Christmas Day';
    out[key(12, 26)] = 'Boxing Day';
    const xd = dow(12, 25);
    if (xd === 5) out[key(12, 28)] = 'Boxing Day (substitute)';
    if (xd === 6) { out[key(12, 27)] = 'Christmas Day (substitute)'; out[key(12, 28)] = 'Boxing Day (substitute)'; }
    if (xd === 0) out[key(12, 27)] = 'Christmas Day (substitute)';
    holidayCache[y] = out;
    return out;
  }
  function holidayName(date = new Date()) {
    const L = date && date.ymd ? date : londonParts(date);
    return bankHolidays(L.y)[L.ymd] || null;
  }
  const isChristmasDay = (L) => L.mo === 12 && L.d === 25;
  function parseHours(str) {
    if (!str) return null;
    const raw = String(str).trim();
    if (/^24\/7$/i.test(raw)) return [{ days: new Set(DAYS), open: 0, close: 1440, allDay: true }];
    const rules = [];
    for (const part of raw.split(';')) {
      if (/^PH\s+(off|closed)$/i.test(part.trim())) { rules.phClosed = true; continue; }
      const m = part.trim().match(/^([A-Za-z,\-\s]+?)\s+((?:\d{1,2}:\d{2}-\d{1,2}:\d{2})(?:,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2})*)$/);
      if (!m) continue;
      const days = new Set();
      for (const tok of m[1].split(',')) {
        const t = tok.trim();
        if (t.includes('-')) {
          const [a, b] = t.split('-').map((s) => s.trim());
          let i = DAYS.indexOf(a), j = DAYS.indexOf(b);
          if (i < 0 || j < 0) continue;
          while (true) { days.add(DAYS[i]); if (i === j) break; i = (i + 1) % 7; }
        } else if (DAYS.includes(t) || t === 'PH') days.add(t);
      }
      const toMin = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
      for (const range of m[2].split(',')) {
        const [a, b] = range.trim().split('-');
        const open = toMin(a), close = toMin(b);
        rules.push({ days, open, close, allDay: open === 0 && close === 1440 });
      }
    }
    return rules.length || rules.phClosed ? rules : null;
  }
  // Which rule day applies: the public-holiday rule (PH) on a bank holiday
  // when the place has one, else the weekday.
  function ruleDay(rules, L, hol) {
    return hol && rules.some((r) => r.days.has('PH')) ? 'PH' : DAYS[L.dow];
  }
  function openNow(v, date = new Date()) {
    const rules = parseHours(v.hours);
    if (!rules) return null; // unknown
    const L = londonParts(date);
    const hol = holidayName(L);
    const day = ruleDay(rules, L, hol);
    if (hol && rules.phClosed && day !== 'PH') return false;
    // Christmas Day: most cafés, pubs and shops are shut whatever their usual
    // hours say, so don't claim "open" (review W9).
    if (isChristmasDay(L) && day !== 'PH' && !rules.some((r) => r.allDay)) return null;
    const mins = L.mins;
    for (const r of rules) {
      if (r.allDay) return true;
      if (!r.days.has(day)) continue;
      if (r.close > r.open) { if (mins >= r.open && mins < r.close) return true; }
      else if (mins >= r.open || mins < r.close) return true; // overnight
    }
    return false;
  }
  const fmtMin = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  function hoursAt(v, date = new Date()) {
    const L = londonParts(date);
    const hol = holidayName(L);
    const res = hoursAtRules(parseHours(v && v.hours), L, hol);
    if (hol) {
      res.holiday = hol;
      if (res.text !== 'hours not known' && !res.christmas && !res.known) res.text += ` (${hol}: hours may differ)`;
    }
    return res;
  }
  function hoursAtRules(rules, L, hol) {
    if (!rules) return { open: null, close: null, text: 'hours not known' };
    const day = ruleDay(rules, L, hol);
    if (hol && rules.phClosed && day !== 'PH') return { open: false, close: null, text: `closed today (${hol})`, known: true };
    if (isChristmasDay(L) && day !== 'PH' && !rules.some((r) => r.allDay)) return { open: null, close: null, text: 'Christmas Day: many places are closed, check before you go', christmas: true };
    const mins = L.mins;
    const today = rules.filter((r) => r.days.has(day));
    if (!today.length) return { open: false, close: null, text: 'closed today' };
    for (const r of today) {
      if (r.allDay) return { open: true, close: null, text: 'open 24 hours' };
      if (r.close > r.open) {
        if (mins >= r.open && mins < r.close) return { open: true, close: fmtMin(r.close), text: `open until ${fmtMin(r.close)} today` };
      } else if (mins >= r.open || mins < r.close) {
        return { open: true, close: fmtMin(r.close), text: `open until ${fmtMin(r.close)} today` };
      }
    }
    const next = today.filter((r) => r.open > mins).sort((a, b) => a.open - b.open)[0];
    if (next) return { open: false, close: null, text: `opens at ${fmtMin(next.open)} today` };
    const last = today.slice().sort((a, b) => b.close - a.close)[0];
    return { open: false, close: last ? fmtMin(last.close) : null, text: last ? `closed at ${fmtMin(last.close)}` : 'closed today' };
  }
  function hoursText(v) {
    if (!v.hours) return 'Hours not known — check before you go';
    const on = openNow(v);
    if (on === true) return 'Open now — check before you go';
    if (on === false) return 'Closed now — check before you go';
    return 'Check before you go';
  }
  function normName(s) {
    return String(s || '').toLowerCase().replace(/[’']/g, '').replace(/^the\s+/, '').replace(/\s+/g, ' ').trim();
  }
  function findByName(name) {
    const q = normName(name);
    if (!q) return null;
    const list = venues || [];
    return list.find((v) => normName(v.n) === q)
      || list.find((v) => normName(v.n).startsWith(q) || q.startsWith(normName(v.n)))
      || list.find((v) => normName(v.n).includes(q) || q.includes(normName(v.n)))
      || null;
  }

  window.AurumVenues = { load, ready, all, byId, parseHours, openNow, openAt: openNow, hoursAt, hoursText, findByName, londonParts, holidayName, bankHolidays, DEMO };
})();
