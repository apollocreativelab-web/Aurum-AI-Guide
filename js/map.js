/* Aurum map — Leaflet + plain CARTO Positron basemap + OSRM foot routing + GPS/simulated walk */
(function () {
  'use strict';
  const D = window.AURUM_DATA;
  const S = D.S, V = D.V, START = D.START;
  const byId = Object.fromEntries(S.map((s) => [s.id, s]));
  // Old ids from merged duplicates still resolve (saved walks, presets, AI replies).
  const ALIAS = {
    bathspa: 'roman', beehive: 'assembly', bathwick2: 'sydney', widcombe2: 'widcombe', camdenplace: 'camden',
    bathmarket: 'greenpark', riverside: 'avon', combedownv: 'combedown', smallcombe2: 'smallcombe', avonst2: 'avonst',
    clavel2: 'clavel', avonvalley: 'dundas', dundas2: 'dundas', limpleystoke: 'limpley', limpleyview: 'limpley',
    limpley2: 'limpley', limpley3: 'limpley', limpleyview2: 'limpley', lambridge2: 'lambridge', bathwickmill2: 'bathwickmill',
    bathuni2: 'bathuni', clavel3: 'american', quietst: 'bargates'
  };
  for (const [a, t] of Object.entries(ALIAS)) if (byId[t]) byId[a] = byId[t];
  const normId = (i) => ALIAS[i] || i;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : m + ' min');
  const km = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m');
  const walkMin = (m) => m / 60; // 3.6 km/h gentle pace for older visitors

  function haversine(a, b) {
    const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function dist(a, b) { return haversine(a, b); }

  // ---- Leaflet map with plain muted basemap ----
  // CARTO Positron GL style via MapLibre bridge (plain light-grey streets/
  // labels, keyless, proper CORS). NOTE: leaflet-maplibre-gl@0.1.3 collapses
  // its container to height 0 with MapLibre v4 — styles.css forces
  // .maplibregl-canvas-container/.maplibregl-canvas to 100% height.
  // (CARTO raster light_all is now API-key gated; OpenFreeMap GL style also
  // collapsed through the bridge and sends no CORS headers.)
  const map = L.map('map', { zoomControl: false, attributionControl: false }).setView([51.3815, -2.3595], 15);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const osmTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  });
  let glLayer = null;
  let glFailed = false;
  function failGl() {
    if (glFailed) return;
    glFailed = true;
    try { if (glLayer && map.hasLayer(glLayer)) map.removeLayer(glLayer); } catch (e) {}
    if (!map.hasLayer(osmTiles)) osmTiles.addTo(map);
  }
  function addGlLayer() {
    if (!window.maplibregl || !L.maplibreGL) { osmTiles.addTo(map); return; }
    try {
      const _warn = console.warn.bind(console);
      console.warn = (...a) => { if (!String(a[0] || '').includes('is not a number')) _warn(...a); };
      glLayer = L.maplibreGL({
        style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
        attributionControl: false
      });
      glLayer.on('error', failGl);
      glLayer.addTo(map);
      setTimeout(() => {
        if (glFailed || !glLayer || !map.hasLayer(glLayer)) return;
        const el = glLayer.getContainer?.();
        if (!el?.querySelector?.('canvas')) failGl();
      }, 8000);
    } catch (e) {
      failGl();
    }
  }
  addGlLayer();

  const pinsLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const meMarker = L.marker([START.lat, START.lng], {
    icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }),
    interactive: false, zIndexOffset: 1000
  }).addTo(map);
  // Accuracy circle around the blue dot (shows GPS precision)
  const meCircle = L.circle([START.lat, START.lng], { radius: 30, color: '#2f7cf6', weight: 1, fillColor: '#2f7cf6', fillOpacity: 0.12, interactive: false }).addTo(map);

  let trail = null;
  let walk = { leg: 0, d: 0, run: false, last: 0 };
  let follow = false;
  let pendingBreak = false;
  let me = { lat: START.lat, lng: START.lng };
  let gpsWatch = null;
  let useGps = false;
  const DEMO = new URLSearchParams(location.search).get('demo') === '1';
  const BATH_ABBEY = { lat: 51.38148, lng: -2.35873 };
  let gpsPerm = 'prompt'; // granted | denied | prompt | unavailable
  let skipped = new Set(); // stop indices passed without stopping (item 7)
  let offRouteSince = 0, offRouteShown = false;

  // Venues come from js/venues.js (real venues; demo samples only with ?demo=1).
  // Legacy kinds (coffee/wine/food) map onto cafe/dinner/lunch for icons.
  const venueKind = (v) => (v.kinds && v.kinds[0]) || (v.k === 'coffee' ? 'cafe' : v.k === 'wine' ? 'dinner' : 'lunch');
  const venueIcon = (v) => ({ cafe: '☕', lunch: '🍽', dinner: '🍷' }[venueKind(v)] || '•');

  function drawPins() {
    pinsLayer.clearLayers();
    const inTrail = trail ? new Set(trail.stops) : new Set();
    const layers = window.AurumStore?.layers || [1, 2, 3];
    for (const s of S) {
      if (inTrail.has(s.id)) continue;
      if (!layers.includes(s.layer || 2)) continue; // layer toggled off in Settings
      const cls = s.layer === 1 ? 'pin-dot icon' : s.layer === 3 ? 'pin-dot hidden-gem' : 'pin-dot';
      const m = L.marker([s.lat, s.lng], {
        icon: L.divIcon({ className: '', html: `<div class="${cls}"><i></i></div>`, iconSize: [22, 22], iconAnchor: [11, 11] })
      });
      m.on('click', () => window.AurumUI?.openStop(s, false));
      m.addTo(pinsLayer);
    }
    const zoom = map.getZoom();
    const venues = window.AurumVenues?.ready?.() ? window.AurumVenues.all() : [];
    for (const v of venues) {
      const big = trail && trail.venue && trail.venue.id === v.id;
      if (!big && zoom < 16) continue; // real venue pins from zoom 16 (or when asked for food)
      const band = v.band || '';
      const m = L.marker([v.lat, v.lng], {
        icon: L.divIcon({ className: '', html: `<div class="pin-venue">${venueIcon(v)}${band ? `<span class="pin-band">${band}</span>` : ''}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
        zIndexOffset: big ? 500 : 0
      });
      m.on('click', () => window.AurumUI?.openVenue(v, false));
      m.addTo(pinsLayer);
    }
    if (trail) {
      trail.stops.forEach((id, i) => {
        const s = byId[id];
        const done = i < walk.leg;
        const cls = skipped.has(i) ? 'pin-num skipped' : done ? 'pin-num done' : 'pin-num';
        const m = L.marker([s.lat, s.lng], {
          icon: L.divIcon({ className: '', html: `<div class="${cls}"><span>${i + 1}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 30] }),
          zIndexOffset: 600
        });
        m.on('click', () => window.AurumUI?.openStop(s, false));
        m.addTo(pinsLayer);
      });
    }
  }

  function moveMe() {
    meMarker.setLatLng([me.lat, me.lng]);
    try { meCircle.setLatLng([me.lat, me.lng]); if (gpsAccuracy) meCircle.setRadius(Math.max(15, gpsAccuracy)); } catch (e) {}
  }

  // ---- OSRM foot routing via FOSSGIS (free, no key) with straight-line fallback ----
  // NOTE: router.project-osrm.org ignores the profile in the URL and always
  // serves its CAR profile (one-way streets apply) — verified Bath Spa ->
  // Roman Baths: 798 m by car vs 440 m on foot. FOSSGIS routed-foot is a real
  // pedestrian profile; its usage policy allows max 1 request/second. To stay
  // fast AND within policy, a whole walk is fetched in ONE multi-waypoint
  // request (per-leg distances come back in route.legs) and guideTo validates
  // candidates with ONE table request (all pairwise distances) instead of
  // per-leg calls. Requests are still serialised with a 1.1 s gap.
  let osrmChain = Promise.resolve();
  let osrmLast = 0;
  function osrmFetch(url) {
    const run = async () => {
      const wait = Math.max(0, osrmLast + 1100 - Date.now());
      if (wait) await new Promise((r) => setTimeout(r, wait));
      osrmLast = Date.now();
      // 8s cap: a hung routing request must fall back to straight lines,
      // not stall the walk draw on weak signal.
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try { return await fetch(url, { signal: ctrl.signal }); }
      finally { clearTimeout(timer); }
    };
    const p = osrmChain.then(run, run);
    osrmChain = p.then(() => {}, () => {});
    return p;
  }
  function legFromPts(pts) {
    const cum = [0];
    let len = 0;
    for (let i = 1; i < pts.length; i++) { len += dist(pts[i - 1], pts[i]); cum.push(len); }
    return { pts, cum, len };
  }
  function straightLeg(from, to) {
    const len = dist(from, to);
    return { pts: [from, to], cum: [0, len], len };
  }
  async function osrmLeg(from, to) {
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    try {
      const r = await osrmFetch(url);
      if (!r.ok) throw new Error('osrm ' + r.status);
      const j = await r.json();
      const route = j.routes && j.routes[0];
      if (!route) throw new Error('no route');
      return legFromPts(route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })));
    } catch (e) {
      // Offline / OSRM down: straight line so the walk still works
      return straightLeg(from, to);
    }
  }
  // Route origin -> stops... in ONE request. Returns one leg per stop (same
  // shape as osrmLeg), splitting the full geometry at each waypoint's snapped
  // point. Falls back to per-leg straight lines if the request fails.
  async function osrmRoute(points) {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson`;
    try {
      const r = await osrmFetch(url);
      if (!r.ok) throw new Error('osrm ' + r.status);
      const j = await r.json();
      const route = j.routes && j.routes[0];
      if (!route || !route.geometry || !j.waypoints) throw new Error('no route');
      const all = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
      const snaps = j.waypoints.map((w) => w.location);
      const legs = [];
      let start = 0;
      for (let i = 1; i < points.length; i++) {
        const [slng, slat] = snaps[i];
        // Split at the geometry point nearest the snapped waypoint,
        // searching forward — exact float equality was brittle (item 8).
        let end = -1, best = Infinity;
        for (let k = start + 1; k < all.length; k++) {
          const d = dist(all[k], { lat: slat, lng: slng });
          if (d < best) { best = d; end = k; }
        }
        if (end < 0) throw new Error('waypoint split failed');
        legs.push(legFromPts(all.slice(start, end + 1)));
        start = end;
      }
      legs.approx = false;
      return legs;
    } catch (e) {
      const legs = [];
      for (let i = 1; i < points.length; i++) legs.push(straightLeg(points[i - 1], points[i]));
      legs.approx = true;
      return legs;
    }
  }
  // All pairwise foot distances among points in ONE table request (null on failure).
  async function osrmTable(points) {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const url = `https://routing.openstreetmap.de/routed-foot/table/v1/foot/${coords}?annotations=distance`;
    try {
      const r = await osrmFetch(url);
      if (!r.ok) return null;
      const j = await r.json();
      return Array.isArray(j.distances) ? j.distances : null;
    } catch (e) {
      return null;
    }
  }

  // Walks always start from the visitor's current position (live GPS once
  // fixed; Bath Spa station only as the pre-GPS fallback). A visitor more
  // than 5 km from Bath Abbey gets a preview planned from the station
  // instead of a 100+ km "walk" from wherever they are (item 5).
  function walkStart() {
    if (gpsFixed && dist(me, BATH_ABBEY) <= 5000) return { lat: me.lat, lng: me.lng };
    return { lat: START.lat, lng: START.lng };
  }
  function isPreview() {
    return gpsFixed && dist(me, BATH_ABBEY) > 5000;
  }

  function nnOrder(ids, from) {
    const left = ids.slice(), out = [];
    let cur = from || walkStart();
    while (left.length) {
      left.sort((a, b) => dist(cur, byId[a]) - dist(cur, byId[b]));
      const n = left.shift(); out.push(n); cur = byId[n];
    }
    return out;
  }

  // Rich guidance: never leave the visitor walking >500 m with nothing to
  // hear about. If a leg (from the visitor's position to the first stop, or
  // between stops) is longer than 500 m, insert the best nearby POI from any
  // layer as an extra stop so Aurum can talk about it on the way.
  function fillGaps(ids, origin, opts) {
    const out = [];
    let cur = origin;
    const used = new Set(ids);
    for (const id of ids) {
      // At most ONE filler per long leg, and only if it lies almost on the
      // line (tight corridor) — guidance without detours.
      if (dist(cur, byId[id]) > 500) {
        let best = null, bestScore = Infinity;
        for (const s of S) {
          if (used.has(s.id)) continue;
          if (opts?.gentle && s.steep) continue;
          if (!opts?.allowEdge && s.zone === 'edge') continue;
          const d1 = dist(cur, s), d2 = dist(s, byId[id]);
          if (d1 + d2 > dist(cur, byId[id]) * 1.12 + 60) continue; // too far off-route
          const score = (d1 + d2) + (s.layer || 2) * 60;
          if (score < bestScore) { bestScore = score; best = s; }
        }
        if (best) { out.push(best.id); used.add(best.id); }
      }
      out.push(id); cur = byId[id];
    }
    return out;
  }

  // "Take me to X" with no walk running: route straight from the visitor's
  // current position to that one place. On-path POIs are only kept if the
  // REAL road route via them is barely longer than the direct road route —
  // a POI on the straight line can still mean a huge road detour (one-way
  // systems, valleys), and users expect the direct way there.
  async function guideTo(targetId) {
    const target = byId[targetId];
    if (!target) return false;
    const origin = walkStart();
    const total = dist(origin, target);
    // Candidates near the straight line, ordered by progress along it.
    const candidates = S.filter((s) => s.id !== targetId && s.zone !== 'edge')
      .map((s) => {
        const d1 = dist(origin, s), d2 = dist(s, target);
        const prog = total > 0 ? (d1 * d1 + total * total - d2 * d2) / (2 * total * total) : 0;
        return { s, d1, d2, prog };
      })
      .filter((x) => x.d1 + x.d2 <= total * 1.08 + 50 && x.d1 > 80 && x.prog > 0.03 && x.prog < 0.97)
      .sort((a, b) => a.prog - b.prog)
      .slice(0, 8);
    // Validate against the road network: keep a POI only if going via it
    // adds at most 15% (or 150 m) over the direct road distance. One table
    // request gives every pairwise foot distance (origin, candidates, target).
    const pts = [origin, ...candidates.map((c) => c.s), target];
    const tbl = await osrmTable(pts);
    const kept = [];
    if (tbl) {
      const directLen = tbl[0][pts.length - 1];
      let curIdx = 0, curLen = 0;
      for (let ci = 0; ci < candidates.length && kept.length < 4; ci++) {
        const idx = ci + 1;
        const via = curLen + tbl[curIdx][idx] + tbl[idx][pts.length - 1];
        if (via <= directLen * 1.15 + 150) { kept.push(candidates[ci].s.id); curLen += tbl[curIdx][idx]; curIdx = idx; }
      }
    } else {
      // Table unavailable: one direct route only, no on-path stops — the
      // old per-leg fallback made up to 17 sequential calls (~19 s) (item 8).
      await osrmLeg(origin, target);
    }
    const stops = [...kept, targetId];
    return applyTrail({ title: 'To ' + target.n, stops, fixed: 1, br: null }, true);
  }

  async function applyTrail(t, quiet) {
    let ids = [...new Set((t.stops || []).map(normId).filter((i) => byId[i]))];
    if (!ids.length) return false;
    const origin = walkStart(); // visitor's current location
    const allowEdge = !!t.allowEdge || dist(origin, BATH_ABBEY) > 1500;
    const gentle = !!t.gentle;
    if (!t.fixed) {
      ids = ids.filter((i) => (allowEdge || byId[i].zone !== 'edge') && !(gentle && byId[i].steep));
      if (!ids.length) return false;
      ids = nnOrder(ids, origin);
    }
    // Fixed presets: if the visitor is clearly nearer the LAST stop than the
    // first, walk the preset in reverse (never reverse guideTo routes).
    if (t.fixed && t.preset && ids.length > 1) {
      const dFirst = dist(origin, byId[ids[0]]), dLast = dist(origin, byId[ids[ids.length - 1]]);
      if (dLast + 150 < dFirst) ids = ids.slice().reverse();
    }
    // Fixed routes (direct guidance to one place) keep their exact stops —
    // no extra fillers, the visitor asked for the direct way there.
    if (!t.fixed) ids = fillGaps(ids, origin, { gentle, allowEdge }); // insert guidance POIs on long empty legs
    // Break: {kind, band} — legacy br strings map to kinds; band defaults ££.
    const brKind = t.brKind || ({ wine: 'dinner', coffee: 'cafe', food: 'lunch' }[t.br] || null);
    const brBand = t.brBand || '££';
    let venue = null, brAfter = -1;
    if (brKind) {
      brAfter = brKind === 'dinner' ? ids.length - 1 : (t.brAt != null ? Math.min(t.brAt, ids.length - 1) : Math.floor((ids.length - 1) / 2));
      const at = byId[ids[brAfter]];
      const allV = window.AurumVenues?.ready?.() ? window.AurumVenues.all() : [];
      const cands = allV.filter((v) => (v.kinds || []).includes(brKind));
      const banded = cands.filter((v) => (v.band || '££') === brBand);
      const pool = banded.length ? banded : cands;
      // Prefer open at expected arrival (if hours known), then least detour.
      // Partners may list first within a band, never as "best".
      const scored = pool.map((v) => {
        const detour = dist(at, v);
        const open = window.AurumVenues?.openNow?.(v);
        return { v, detour, openPenalty: open === false ? 100000 : 0, partnerBonus: v.partner ? -50 : 0 };
      }).sort((a, b) => (a.openPenalty + a.detour + a.partnerBonus) - (b.openPenalty + b.detour + b.partnerBonus));
      venue = scored[0]?.v || null;
    }
    // Restoring a saved walk (item 2): re-attach the exact venue by id.
    if (!venue && t.venueId && window.AurumVenues?.ready?.()) {
      venue = window.AurumVenues.byId?.(t.venueId) || null;
      if (venue && t.brAfter != null) brAfter = Math.min(t.brAfter, ids.length - 1);
    }
    // One multi-waypoint request for the whole walk (was one request per leg,
    // which at FOSSGIS's 1 req/s took 5-10 s for a typical walk).
    const legs = await osrmRoute([origin, ...ids.map((i) => byId[i])]);
    let len = 0, mins = 0;
    legs.forEach((L, i) => { len += L.len; mins += walkMin(L.len) * (byId[ids[i]].steep ? 1.25 : 1) + byId[ids[i]].m; });
    if (venue) mins += 30;
    const sf = ids.every((i) => byId[i].sf !== false);
    const steep = ids.some((i) => byId[i].steep);
    trail = {
      title: t.title || 'Your walk', intro: t.intro || '', stops: ids, venue, brAfter, legs, len,
      mins: Math.max(15, Math.round(mins / 5) * 5), sf, steep, a: t.a || byId[ids[0]].a, origin,
      fixed: !!t.fixed, preset: !!t.preset, preview: isPreview(), approx: !!legs.approx
    };
    walk = { leg: 0, d: 0, run: false, last: 0 };
    skipped = new Set();
    offRouteSince = 0; offRouteShown = false;
    if (!gpsFixed) { me = { lat: origin.lat, lng: origin.lng }; moveMe(); }
    pendingBreak = false; follow = false;
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail();
    fitTrail();
    if (!quiet) window.AurumUI?.closeModal('story');
    saveWalk();
    return true;
  }

  function drawRoute() {
    routeLayer.clearLayers();
    if (!trail) return;
    trail.legs.forEach((leg, i) => {
      const latlngs = leg.pts.map((p) => [p.lat, p.lng]);
      const done = i < walk.leg;
      L.polyline([latlngs], { color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
      L.polyline([latlngs], { color: done ? '#8c9399' : getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f8a96', weight: 5.5, opacity: done ? 0.55 : 1, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
    });
  }

  function fitTrail() {
    if (!trail) return;
    const o = trail.origin || START;
    const pts = [[o.lat, o.lng], ...trail.stops.map((i) => [byId[i].lat, byId[i].lng])];
    if (trail.venue) pts.push([trail.venue.lat, trail.venue.lng]);
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [20, 110], paddingBottomRight: [90, 130], maxZoom: 17 });
  }

  function posAt(L, d) {
    let i = 1;
    while (i < L.cum.length - 1 && L.cum[i] < d) i++;
    const a = L.pts[i - 1], b = L.pts[i];
    const seg = L.cum[i] - L.cum[i - 1] || 1;
    const f = Math.min(1, Math.max(0, (d - L.cum[i - 1]) / seg));
    return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
  }

  // ---- Walk persistence (item 2): survive reload / app kill ----
  function saveWalk() {
    try {
      if (!trail) { localStorage.removeItem('aurum-walk'); return; }
      localStorage.setItem('aurum-walk', JSON.stringify({
        title: trail.title, stops: trail.stops, venueId: trail.venue?.id || null,
        brAfter: trail.brAfter, fixed: trail.fixed ? 1 : 0, preset: trail.preset ? 1 : 0, leg: walk.leg, run: walk.run,
        skipped: [...skipped], savedAt: Date.now()
      }));
    } catch (e) {}
  }
  function loadSavedWalk() {
    try {
      const w = JSON.parse(localStorage.getItem('aurum-walk') || 'null');
      if (!w || !Array.isArray(w.stops) || !w.stops.length) return null;
      if (Date.now() - (w.savedAt || 0) > 8 * 3600 * 1000) return null;
      return w;
    } catch (e) { return null; }
  }
  async function restoreWalk() {
    const w = loadSavedWalk();
    if (!w) return false;
    const ids = w.stops.map(normId).filter((i) => byId[i]);
    if (!ids.length) return false;
    const ok = await applyTrail({
      title: w.title, stops: ids, fixed: w.fixed ? 1 : 0, preset: w.preset ? 1 : 0,
      brKind: w.venueId ? 'lunch' : null, venueId: w.venueId, brAfter: w.brAfter
    }, true);
    if (!ok || !trail) return false;
    walk.leg = Math.min(w.leg || 0, trail.stops.length);
    walk.run = !!w.run && walk.leg < trail.stops.length;
    skipped = new Set((w.skipped || []).filter((i) => i < trail.stops.length));
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  // Arrival at stop index i (already advanced past it). Real GPS keeps
  // walk.run true so the next stop rings without pressing Continue (item 1);
  // the simulated demo walk pauses at each stop as before.
  function arriveAt(i, via) {
    walk.d = 0; walk.last = 0;
    if (!DEMO) walk.run = true;
    drawRoute(); drawPins();
    saveWalk();
    window.AurumUI?.arrive(i, via);
  }

  // Manual arrival ("I'm at …" when location is off, item 4) and the
  // re-route-from-here action (item 7). Both advance like a GPS arrival.
  function manualArrive() {
    if (!trail || walk.leg >= trail.stops.length) return false;
    const i = walk.leg;
    walk.leg++;
    arriveAt(i, 'manual');
    return true;
  }
  async function rerouteFromHere() {
    if (!trail) return false;
    const remaining = trail.stops.slice(walk.leg);
    if (!remaining.length) return false;
    const wasRun = walk.run;
    const ok = await applyTrail({
      title: trail.title, stops: remaining, fixed: trail.fixed ? 1 : 0, preset: trail.preset ? 1 : 0,
      brKind: trail.venue ? ((trail.venue.kinds && trail.venue.kinds[0]) || null) : null,
      brBand: trail.venue?.band || '££'
    }, true);
    if (!ok) return false;
    walk.run = wasRun;
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  // Insert a place among the REMAINING stops only (item 3): visited stops
  // stay visited, walk.leg is kept, fixed presets are never reordered and
  // no fillers are added. Returns extra minutes (or -1 on failure).
  async function addToWalk(id) {
    if (!trail || !byId[id]) return -1;
    if (trail.stops.includes(id)) return 0;
    const done = trail.stops.slice(0, walk.leg);
    const rest = trail.stops.slice(walk.leg);
    const target = byId[id];
    let bestPos = rest.length, bestExtra = Infinity;
    let prev = walk.leg > 0 ? byId[trail.stops[walk.leg - 1]] : walkStart();
    for (let p = 0; p <= rest.length; p++) {
      const next = p < rest.length ? byId[rest[p]] : null;
      const extra = dist(prev, target) + (next ? dist(target, next) : 0) - (next ? dist(prev, next) : 0);
      if (extra < bestExtra) { bestExtra = extra; bestPos = p; }
      if (next) prev = next;
    }
    const newRest = [...rest.slice(0, bestPos), id, ...rest.slice(bestPos)];
    const wasRun = walk.run;
    const ok = await applyTrail({
      title: trail.title, stops: [...done, ...newRest], fixed: 1, preset: trail.preset ? 1 : 0,
      brKind: trail.venue ? ((trail.venue.kinds && trail.venue.kinds[0]) || null) : null,
      brBand: trail.venue?.band || '££'
    }, true);
    if (!ok) return -1;
    walk.leg = done.length;
    walk.run = wasRun;
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return Math.max(1, Math.round(walkMin(Math.max(0, bestExtra))));
  }

  let lastStatus = 0;
  function step(ts) {
    if (!walk.run || useGps || !DEMO) return;
    const L = trail.legs[walk.leg];
    if (!L) return;
    const dt = walk.last ? Math.min((ts - walk.last) / 1000, 0.1) : 0;
    walk.last = ts;
    walk.d += dt * 55; // simulated pace ~55 m/s demo speed (demo used same)
    if (walk.d >= L.len) {
      walk.leg++;
      const arrived = byId[trail.stops[walk.leg - 1]];
      me = { lat: arrived.lat, lng: arrived.lng }; moveMe();
      arriveAt(walk.leg - 1, 'demo');
      return;
    }
    me = posAt(L, walk.d); moveMe();
    if (follow) map.panTo([me.lat, me.lng], { animate: false });
    if (ts - lastStatus > 500) { lastStatus = ts; window.AurumUI?.status(); }
    requestAnimationFrame(step);
  }

  let gpsAccuracy = null;
  let gpsFixed = false;
  let gpsHeading = null;
  let lastFixAt = 0;
  function arrivalRadius() {
    const acc = gpsAccuracy != null && !isNaN(gpsAccuracy) ? gpsAccuracy : 35;
    return Math.min(60, Math.max(30, acc * 1.2));
  }
  // Distance from a point to the current leg's polyline (item 7 off-route).
  function distToLeg(p, leg) {
    if (!leg || !leg.pts || leg.pts.length < 2) return Infinity;
    let best = Infinity;
    for (let i = 1; i < leg.pts.length; i++) {
      const a = leg.pts[i - 1], b = leg.pts[i];
      const abx = b.lng - a.lng, aby = b.lat - a.lat;
      const t = (abx || aby) ? Math.min(1, Math.max(0, ((p.lng - a.lng) * abx + (p.lat - a.lat) * aby) / (abx * abx + aby * aby))) : 0;
      const q = { lat: a.lat + aby * t, lng: a.lng + abx * t };
      best = Math.min(best, dist(p, q));
    }
    return best;
  }
  function onGpsFix(pos) {
    me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    gpsAccuracy = pos.coords.accuracy;
    if (pos.coords.heading != null && !isNaN(pos.coords.heading)) gpsHeading = pos.coords.heading;
    gpsFixed = true;
    gpsPerm = 'granted';
    lastFixAt = Date.now();
    moveMe();
    if (follow) map.panTo([me.lat, me.lng]);
    window.AurumUI?.updateLocLabel?.();
    if (!trail || !walk.run || walk.leg >= trail.stops.length) return;
    const radius = arrivalRadius();
    // Arrival at ANY later stop (item 7): stops passed without stopping
    // are marked skipped; arriving at an already-visited stop never rings.
    let hit = -1;
    for (let i = walk.leg; i < trail.stops.length; i++) {
      if (dist(me, byId[trail.stops[i]]) < radius) { hit = i; break; }
    }
    if (hit >= 0) {
      for (let i = walk.leg; i < hit; i++) skipped.add(i);
      walk.leg = hit + 1;
      if (skipped.size) { drawPins(); }
      arriveAt(hit, 'gps');
      return;
    }
    // Off-route: >120 m from the leg line for >60 s → offer a re-route.
    const leg = trail.legs[walk.leg];
    if (leg && distToLeg(me, leg) > 120) {
      if (!offRouteSince) offRouteSince = Date.now();
      if (!offRouteShown && Date.now() - offRouteSince > 60000) {
        offRouteShown = true;
        window.AurumUI?.banner?.('Shall I re-route you from here?', 'Tap the banner to re-plan from your position');
        try { window.AurumLive?.sendClientContent?.('The visitor seems to have wandered off the route. Briefly offer to re-route them from where they are now.'); } catch (e) {}
      }
    } else {
      offRouteSince = 0;
    }
  }
  function startGps() {
    if (!navigator.geolocation) { gpsPerm = 'unavailable'; return false; }
    if (gpsPerm === 'denied') return false;
    useGps = true;
    if (gpsWatch == null) {
      gpsWatch = navigator.geolocation.watchPosition(
        onGpsFix,
        (err) => {
          useGps = false;
          // A transient timeout must not flip a working GPS to "unavailable"
          // (that showed the "I'm at …" button and caused a false arrival).
          if (err && err.code === 1) {
            gpsFixed = false; gpsPerm = 'denied';
            window.AurumUI?.banner?.('Location is off', 'Allow Location for this site in your browser settings, then reopen Aurum');
          } else if (!gpsFixed || Date.now() - lastFixAt > 60000) {
            gpsFixed = false; gpsPerm = 'unavailable';
          }
          window.AurumUI?.updateLocLabel?.();
          window.AurumUI?.status?.();
        },
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    }
    return true;
  }
  // One-shot fix for chat context (does not start a walk)
  function refreshPosition() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(onGpsFix, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 });
  }
  function stopGps() {
    if (gpsWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatch);
    gpsWatch = null; useGps = false;
  }

  function toggleWalk() {
    if (!trail) return;
    if (walk.leg >= trail.stops.length) {
      walk = { leg: 0, d: 0, run: false, last: 0 };
      skipped = new Set();
      if (!gpsFixed && trail.origin) { me = { lat: trail.origin.lat, lng: trail.origin.lng }; moveMe(); }
      drawRoute(); drawPins(); window.AurumUI?.renderTrail();
    }
    walk.run = !walk.run; walk.last = 0;
    if (walk.run) {
      follow = true;
      // Prefer real GPS. Simulation only in demo mode (item 4) — never
      // silently when location is denied/unavailable.
      if (!useGps) startGps();
      if (!useGps && DEMO) requestAnimationFrame(step);
      map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
    }
    saveWalk();
    window.AurumUI?.status();
  }

  function continueWalk() {
    if (!trail || walk.leg >= trail.stops.length) return;
    walk.run = true; walk.last = 0; follow = true;
    if (!useGps) startGps();
    if (!useGps && DEMO) requestAnimationFrame(step);
    saveWalk();
    window.AurumUI?.status();
  }

  // Stop the walk entirely and clear it (pill Stop button)
  function stopWalk() {
    walk = { leg: 0, d: 0, run: false, last: 0 };
    trail = null;
    pendingBreak = false;
    follow = false;
    skipped = new Set();
    offRouteSince = 0; offRouteShown = false;
    try { localStorage.removeItem('aurum-walk'); } catch (e) {}
    if (!gpsFixed) me = { lat: START.lat, lng: START.lng }; // keep real GPS position when fixed
    moveMe();
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    window.AurumUI?.banner?.('Walk stopped', 'Pick a walk from the menu (top left)');
  }

  // Expose
  window.AurumMap = {
    map, byId, S, V, START, dist, fmt, km, walkMin, esc, normId,
    get venues() { return window.AurumVenues?.ready?.() ? window.AurumVenues.all() : []; },
    get trail() { return trail; },
    get walk() { return walk; },
    get me() { return me; },
    get gpsFixed() { return gpsFixed; },
    get gpsAccuracy() { return gpsAccuracy; },
    get gpsHeading() { return gpsHeading; },
    get useGps() { return useGps; },
    get gpsPerm() { return gpsPerm; },
    get demo() { return DEMO; },
    get skipped() { return skipped; },
    startGps, refreshPosition,
    get pendingBreak() { return pendingBreak; },
    set pendingBreak(v) { pendingBreak = v; },
    applyTrail, guideTo, drawPins, drawRoute, fitTrail, toggleWalk, continueWalk, stopWalk, moveMe,
    manualArrive, rerouteFromHere, addToWalk, restoreWalk, saveWalk, isPreview,
    setFollow(v) { follow = v; },
    get follow() { return follow; },
    centreOnMe() {
      startGps(); refreshPosition();
      map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
      follow = true;
      if (!gpsFixed) window.AurumUI?.banner?.('Finding you…', 'GPS fix takes a few seconds — keep Location on');
    },
    // Location lock toggle (top-right icon): on = map follows you, off = free pan
    toggleLock() {
      follow = !follow;
      if (follow) {
        startGps(); refreshPosition();
        map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
        if (!gpsFixed) window.AurumUI?.banner?.('Finding you…', 'GPS fix takes a few seconds — keep Location on');
      }
      return follow;
    }
  };

  // Overview + locate buttons (zoom buttons are Leaflet's own)
  document.addEventListener('DOMContentLoaded', () => {
    $('overview')?.addEventListener('click', () => { follow = false; fitTrail(); });
  });
})();
