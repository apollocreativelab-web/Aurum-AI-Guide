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
  function parseHours(str) {
    if (!str) return null;
    const raw = String(str).trim();
    if (/^24\/7$/i.test(raw)) return [{ days: new Set(DAYS), open: 0, close: 1440, allDay: true }];
    const rules = [];
    for (const part of raw.split(';')) {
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
        } else if (DAYS.includes(t)) days.add(t);
      }
      const toMin = (s) => { const [h, mm] = s.split(':').map(Number); return h * 60 + mm; };
      for (const range of m[2].split(',')) {
        const [a, b] = range.trim().split('-');
        const open = toMin(a), close = toMin(b);
        rules.push({ days, open, close, allDay: open === 0 && close === 1440 });
      }
    }
    return rules.length ? rules : null;
  }
  function openNow(v, date = new Date()) {
    const rules = parseHours(v.hours);
    if (!rules) return null; // unknown
    const day = DAYS[date.getDay()];
    const mins = date.getHours() * 60 + date.getMinutes();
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
    const rules = parseHours(v && v.hours);
    if (!rules) return { open: null, close: null, text: 'hours not known' };
    const day = DAYS[date.getDay()];
    const mins = date.getHours() * 60 + date.getMinutes();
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

  window.AurumVenues = { load, ready, all, byId, parseHours, openNow, openAt: openNow, hoursAt, hoursText, findByName, DEMO };
})();
