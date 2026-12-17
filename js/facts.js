/* Hannah — Bath facts ("nuggets") layer.
   Loads js/facts.json lazily after the map is ready (never blocks start-up),
   cached by the service worker for offline use. Grid index by location +
   small text search over title/fact/themes. Exposes window.AurumFacts. */
(function () {
  'use strict';
  const THEME_TAGS = {
    surprise: null, // all
    'roman-waters': ['roman', 'spa-water'],
    georgian: ['georgian'],
    austen: ['austen'],
    famous: ['famous-residents'],
    hidden: ['medieval', 'ww2', 'victorian-industrial'],
    'legends-screen': ['legends-ghosts', 'film-tv'],
    christmas: ['christmas'],
    halloween: ['halloween', 'legends-ghosts'],
    'regency-days': ['regency-days', 'austen', 'georgian'],
    festivals: ['festivals']
  };
  // Seasonal tags boosted automatically in season (still searchable any time).
  const SEASONAL = [
    { tags: ['christmas'], months: [11, 0] }, // late Nov–Jan
    { tags: ['halloween'], months: [9] }, // October
    { tags: ['regency-days'], months: [8] }, // Jane Austen Festival (September)
    { tags: ['festivals'], months: [4, 5] }, // Bath Festival season (May–June)
    { tags: ['spring'], months: [2, 3, 4] },
    { tags: ['summer'], months: [5, 6, 7] },
    { tags: ['autumn'], months: [8, 9, 10] }
  ];
  // Date ranges from data/events.json (loaded lazily; falls back to months).
  let events = null;
  let eventsPromise = null;
  function loadEvents() {
    if (events) return Promise.resolve(events);
    if (!eventsPromise) {
      eventsPromise = fetch('/data/events.json')
        .then((r) => (r.ok ? r.json() : { events: [] }))
        .then((j) => { events = Array.isArray(j.events) ? j.events : []; return events; })
        .catch(() => { events = []; return events; });
    }
    return eventsPromise;
  }
  function eventTags(now) {
    if (!events || !events.length) return null;
    const d = now || new Date();
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const out = [];
    for (const e of events) if (e.start && e.end && ymd >= e.start && ymd <= e.end) out.push(...(e.tags || []));
    return out;
  }
  function seasonalTags() {
    const ev = eventTags();
    if (ev) return ev;
    const m = new Date().getMonth();
    const out = [];
    for (const s of SEASONAL) if (s.months.includes(m)) out.push(...s.tags);
    return out;
  }
  const CELL = 0.002; // ~150 m grid cells
  let nuggets = null; // null = not loaded yet
  let grid = new Map();
  let loadPromise = null;
  const told = new Set(); // session told-list (no repeats)

  function hav(a, b) {
    const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function cellKey(lat, lng) { return `${Math.floor(lat / CELL)},${Math.floor(lng / CELL)}`; }

  function load() {
    loadEvents();
    if (nuggets) return Promise.resolve(nuggets);
    if (!loadPromise) {
      loadPromise = fetch('/js/facts.json')
        .then((r) => (r.ok ? r.json() : []))
        .then((arr) => {
          nuggets = Array.isArray(arr) ? arr : [];
          grid = new Map();
          for (const g of nuggets) {
            const k = cellKey(g.lat, g.lng);
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k).push(g);
          }
          return nuggets;
        })
        .catch(() => { nuggets = []; return nuggets; });
    }
    return loadPromise;
  }

  function themeTags(themeId) { return THEME_TAGS[themeId] || null; }
  function themeScore(g, tags) {
    if (!tags) return 0;
    return (g.themes || []).some((t) => tags.includes(t)) ? 1 : 0;
  }

  // Best nearby nuggets: within radiusM, preferring chosen theme, visible,
  // high confidence, not yet told, and (if heading given) ahead of the visitor.
  function nearby(me, { radiusM = 120, limit = 8, theme = 'surprise', heading = null, includeTold = false } = {}) {
    if (!nuggets || !me) return [];
    const tags = themeTags(theme);
    const seasonal = seasonalTags();
    const ci = Math.floor(me.lat / CELL), cj = Math.floor(me.lng / CELL);
    const span = Math.max(1, Math.ceil(radiusM / 110));
    const cands = [];
    for (let i = ci - span; i <= ci + span; i++) {
      for (let j = cj - span; j <= cj + span; j++) {
        for (const g of grid.get(`${i},${j}`) || []) {
          const d = hav(me, g);
          if (d > radiusM) continue;
          if (!includeTold && told.has(g.id)) continue;
          let ahead = 0;
          if (heading != null) {
            const r = Math.PI / 180;
            const y = Math.sin((g.lng - me.lng) * r) * Math.cos(g.lat * r);
            const x = Math.cos(me.lat * r) * Math.sin(g.lat * r) - Math.sin(me.lat * r) * Math.cos(g.lat * r) * Math.cos((g.lng - me.lng) * r);
            const brg = (Math.atan2(y, x) / r + 360) % 360;
            let diff = Math.abs(((brg - heading + 540) % 360) - 180);
            ahead = diff <= 60 ? 1 : 0;
          }
          const seasonBoost = (g.themes || []).some((t) => seasonal.includes(t)) ? 30 : 0;
          const score = themeScore(g, tags) * 100 + seasonBoost + (g.visible ? 20 : 0) + (g.confidence === 'high' ? 10 : g.confidence === 'medium' ? 4 : 0) + ahead * 15 - d / 20;
          cands.push({ g, d: Math.round(d), score });
        }
      }
    }
    cands.sort((a, b) => b.score - a.score);
    return cands.slice(0, limit).map((c) => ({ ...c.g, distM: c.d }));
  }

  // --- Search: MiniSearch-style (fuzzy + prefix + stemming) with synonyms ---
  // No dependency: inverted index over stemmed tokens of title/fact/themes/
  // keywords/kind/era. Query tokens expand via SYNONYMS, then match exactly,
  // by prefix, or fuzzily (edit distance ≤1 for len≥5, ≤2 for len≥8).
  const SYNONYMS = {
    bombed: ['blitz', 'bombing', 'raid', '1942', 'baedeker', 'war'],
    bombing: ['blitz', 'bombed', 'raid', '1942'],
    blitz: ['bombed', 'bombing', 'raid', '1942', 'baedeker'],
    war: ['blitz', 'bombed', '1942', 'ww2'],
    ww2: ['blitz', 'bombed', '1942', 'war'],
    roman: ['romans', 'aquae sulis', 'sulis', 'baths'],
    spa: ['spring', 'waters', 'bathing', 'pump room', 'thermae'],
    austen: ['jane austen', 'persuasion', 'northanger'],
    christmas: ['xmas', 'carol', 'market', 'lights'],
    halloween: ['ghost', 'haunted', 'spooky', 'samhain'],
    ghost: ['haunted', 'halloween', 'legend'],
    haunted: ['ghost', 'halloween'],
    film: ['movie', 'screen', 'bridgerton', 'tv'],
    movie: ['film', 'screen'],
    regency: ['promenade', 'costume', 'festival', 'austen'],
    festival: ['music', 'concert', 'literature', 'promenade'],
    lived: ['home', 'house', 'resided'],
    home: ['lived', 'house'],
    building: ['house', 'hall', 'church', 'terrace'],
    church: ['abbey', 'chapel'],
    abbey: ['church'],
    river: ['avon', 'canal'],
    canal: ['kennet', 'avon', 'locks'],
    garden: ['park', 'gardens'],
    park: ['garden', 'gardens']
  };
  const STOP = new Set(['a','an','the','and','or','of','to','in','on','at','for','with','is','are','was','were','be','been','being','am','do','does','did','have','has','had','i','me','my','we','our','you','your','he','she','it','its','they','them','their','this','that','these','those','what','which','who','whom','whose','when','where','why','how','tell','say','said','about','please','can','could','would','should','will','shall','may','might','must','not','no','yes','there','here','from','by','as','but','if','so','than','then','too','very','just','some','any','all','more','most','much','many','also','up','out','over','under','again','once','only','own','same','such','both','each','few','other','into','onto','upon','during','before','after','above','below','between','through','against','without','within','along','across','behind','beyond','near','around','off','down','back','still','even','ever','never','now','today','know','want','like','give','get','got','let','us','something','anything','everything','nothing','someone','anyone','everyone','thing','things']);
  function stem(w) {
    let s = String(w).toLowerCase();
    if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y';
    else if (s.length > 4 && s.endsWith('ing')) s = s.slice(0, -3);
    else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
    else if (s.length > 3 && s.endsWith('es')) s = s.slice(0, -2);
    else if (s.length > 3 && s.endsWith('s')) s = s.slice(0, -1);
    return s;
  }
  function tokenize(text) {
    return String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2).map(stem);
  }
  function editDist(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 99;
    const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return dp[m][n];
  }
  let index = null; // Map<stemmedToken, Set<nuggetId>>
  let byIdMap = new Map();
  function buildIndex() {
    index = new Map(); byIdMap = new Map();
    for (const g of nuggets) {
      byIdMap.set(g.id, g);
      const toks = new Set([
        ...tokenize(g.title), ...tokenize(g.fact),
        ...tokenize((g.themes || []).join(' ')), ...tokenize((g.keywords || []).join(' ')),
        ...tokenize(g.kind), ...tokenize(g.era)
      ]);
      for (const t of toks) {
        if (!index.has(t)) index.set(t, new Set());
        index.get(t).add(g.id);
      }
    }
  }
  function expandQuery(query) {
    const raw = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t));
    const out = new Set();
    for (const t of raw) {
      out.add(stem(t));
      for (const s of SYNONYMS[t] || []) for (const p of s.split(/[^a-z0-9]+/).filter(Boolean)) out.add(stem(p));
    }
    return [...out];
  }
  function search(query, { nearMe = false, me = null, theme = 'surprise', limit = 5 } = {}) {
    if (!nuggets) return [];
    if (!index) buildIndex();
    const qToks = expandQuery(query);
    if (!qToks.length) return [];
    const tags = themeTags(theme);
    const scores = new Map();
    const bump = (id, pts) => scores.set(id, (scores.get(id) || 0) + pts);
    for (const qt of qToks) {
      // exact
      for (const id of index.get(qt) || []) bump(id, 3);
      // prefix (MiniSearch prefix:true)
      if (qt.length >= 3) {
        for (const [tok, ids] of index) {
          if (tok !== qt && tok.startsWith(qt)) for (const id of ids) bump(id, 2);
        }
      }
      // fuzzy (MiniSearch fuzzy: 0.2 → distance ≤1–2 by length)
      const maxD = qt.length >= 8 ? 2 : qt.length >= 5 ? 1 : 0;
      if (maxD) {
        for (const [tok, ids] of index) {
          if (tok === qt || tok.startsWith(qt)) continue;
          if (editDist(qt, tok) <= maxD) for (const id of ids) bump(id, 1);
        }
      }
    }
    const scored = [];
    for (const [id, s0] of scores) {
      const g = byIdMap.get(id);
      if (!g) continue;
      let s = s0 + themeScore(g, tags) * 2 + (g.confidence === 'high' ? 0.5 : 0);
      if (g.title && qToks.some((t) => stem(g.title).includes(t))) s += 1;
      let d = null;
      if (me) { d = hav(me, g); if (nearMe) s += Math.max(0, 3 - d / 300); }
      scored.push({ g, s, d });
    }
    scored.sort((a, b) => b.s - a.s || (a.d ?? 1e9) - (b.d ?? 1e9));
    // Minimum match score: a single weak word match (e.g. "centre" in
    // "leisure centre") must not return unrelated facts. Return nothing
    // rather than unrelated facts.
    const minScore = qToks.length >= 2 ? 3 : 2;
    return scored.filter((c) => c.s >= minScore).slice(0, limit).map((c) => ({ ...c.g, distM: c.d != null ? Math.round(c.d) : null }));
  }

  // Best fact from a set of visited stops (end-of-walk card): prefers facts
  // Hannah actually told, then the visitor's theme and high confidence.
  function favouriteFor(stopIds, { theme = 'surprise' } = {}) {
    if (!nuggets || !stopIds || !stopIds.length) return null;
    const ids = new Set(stopIds);
    const tags = themeTags(theme);
    const cands = nuggets.filter((g) => g.stop && ids.has(g.stop) && g.confidence !== 'legend');
    if (!cands.length) return null;
    const score = (g) => (told.has(g.id) ? 100 : 0) + themeScore(g, tags) * 20 + (g.confidence === 'high' ? 10 : 0) + (g.visible ? 2 : 0);
    cands.sort((a, b) => score(b) - score(a));
    return cands[0];
  }

  function markTold(id) { if (id) told.add(id); }
  function isTold(id) { return told.has(id); }
  function clearTold() { told.clear(); }
  function ready() { return !!nuggets; }
  function count() { return nuggets ? nuggets.length : 0; }

  window.AurumFacts = { load, loadEvents, nearby, search, favouriteFor, markTold, isTold, clearTold, ready, count, hav, THEME_TAGS, SYNONYMS };
})();
