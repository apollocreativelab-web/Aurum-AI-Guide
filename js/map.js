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
  // Bath Spa station is the walk start, not one of the 93 POIs; add it as a
  // routable target so "take me back to the station" works. Its own id: the
  // old POI id `bathspa` is an alias of the Roman Baths (review C1).
  const STATION_ID = 'station';
  byId[STATION_ID] = { id: STATION_ID, n: 'Bath Spa station', lat: START.lat, lng: START.lng, t: ['station'], m: 0, p: 0, a: 'station', s: 'Bath Spa station — the city\'s main railway station, a short walk from the Abbey and the Roman Baths.', zone: 'centre', layer: 1 };
  // True when the visitor means the railway station, not a guide place with
  // "Station" in its name (Green Park Station, Claverton Pumping Station…).
  const STATION_GENERIC = new Set(['station', 'stations', 'train', 'trains', 'railway', 'rail', 'the', 'bath', 'spa', 'main', 'back', 'to', 'take', 'me', 'get', 'go', 'way', 'nearest', 'a', 'and', 'of', 'please', 'how', 'far', 'is', 'where', 'guide', 'show', 'route', 'directions', 'for', 'my', 'i', 'need', 'want']);
  const stationWords = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' ').split(/[^a-z0-9]+/).filter((w) => w && !STATION_GENERIC.has(w));
  function isStationQuery(text) {
    const low = String(text || '').toLowerCase();
    if (!/\b(station|train|railway)\b/.test(low)) return false;
    const q = stationWords(low);
    if (!q.length) return true;
    return !S.some((s) => /station/i.test(s.n) && stationWords(s.n).some((w) => w.length >= 4 && q.some((x) => x === w || (x.length >= 5 && w.startsWith(x.slice(0, 5))))));
  }
  const normId = (i) => ALIAS[i] || i;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (m) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : m + ' min');
  const km = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m');
  const walkMin = (m) => m / 60; // 3.6 km/h gentle pace for older visitors
  const BREAK_MIN = { cafe: 20, lunch: 45, afternoon_tea: 60, dinner: 75 };
  // Session 13: planning start points (OSM/Nominatim coordinates, ODbL).
  const STARTS = [
    { id: 'station', label: 'Bath Spa station', lat: START.lat, lng: START.lng, kind: 'station' },
    { id: 'bus', label: 'Bath bus station', lat: 51.377731, lng: -2.359122, kind: 'bus' },
    { id: 'abbey', label: 'Bath Abbey', lat: 51.38148, lng: -2.35873, kind: 'abbey' },
    { id: 'lansdown', label: 'Lansdown Park & Ride', lat: 51.411095, lng: -2.388134, kind: 'parkride' },
    { id: 'newbridge', label: 'Newbridge Park & Ride', lat: 51.389831, lng: -2.405055, kind: 'parkride' },
    { id: 'odddown', label: 'Odd Down Park & Ride', lat: 51.351678, lng: -2.385999, kind: 'parkride' }
  ];
  const LOOP_DEFAULT_KINDS = ['station', 'bus', 'parkride', 'address'];
  function defaultLoop(start) { return !!(start && LOOP_DEFAULT_KINDS.includes(start.kind)); }
  function startById(id) { return STARTS.find((s) => s.id === id) || null; }
  function planDate(plan) {
    if (!plan || !plan.date) return null;
    const m = String(plan.date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const [hh, mm] = String(plan.time || '10:00').split(':').map(Number);
    return fromLondon(+m[1], +m[2] - 1, +m[3], hh || 0, mm || 0);
  }
  // The moment when Bath's clocks show y-mo-d hh:mm. A planned 10:00 walk
  // starts at 10:00 Bath time whatever time zone the phone is in (review B1).
  function fromLondon(y, mo, d, hh, mm) {
    const want = Date.UTC(y, mo, d, hh, mm);
    let t = want;
    for (let k = 0; k < 3; k++) {
      const l = londonDate(new Date(t));
      const diff = Date.UTC(l.getFullYear(), l.getMonth(), l.getDate(), l.getHours(), l.getMinutes()) - want;
      if (!diff) break;
      t -= diff;
    }
    return new Date(t);
  }
  function sunsetDate(date) {
    const st = window.AurumSaved?.sunTimes?.(date, BATH_ABBEY.lat, BATH_ABBEY.lng);
    if (!st?.sunset) return null;
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), st.sunset.h, st.sunset.m));
  }
  function sunsetHm(date) { const d = sunsetDate(date); return d ? hm(d) : null; }
  // Compare moments, not "HH:MM" text: a walk ending at 00:30 is after dark
  // (review B7).
  function endsAfterDark(it, day) {
    const sun = day ? sunsetDate(day) : null;
    return !!(sun && it?.totals?.endsAtDate && it.totals.endsAtDate.getTime() > sun.getTime());
  }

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
  const zoomCtl = L.control.zoom({ position: 'bottomright' }).addTo(map);
  const zc = zoomCtl.getContainer();
  zc.querySelector('.leaflet-control-zoom-in')?.setAttribute('aria-label', 'Zoom in');
  zc.querySelector('.leaflet-control-zoom-out')?.setAttribute('aria-label', 'Zoom out');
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
      // The bridge never fires 'error' when the style fetch fails, so watch the
      // MapLibre map directly and fall back to OSM raster if the style is not loaded.
      const gl = glLayer.getMaplibreMap?.();
      let glReady = false;
      gl?.on('load', () => { glReady = true; });
      gl?.on('idle', () => { glReady = true; });
      gl?.on('error', () => { if (!gl.isStyleLoaded()) failGl(); });
      setTimeout(() => {
        if (glFailed || !glLayer || !map.hasLayer(glLayer)) return;
        const el = glLayer.getContainer?.();
        if (!el?.querySelector?.('canvas') || !gl?.isStyleLoaded() || !glReady) failGl();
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
    interactive: false, keyboard: false, zIndexOffset: 1000
  }).addTo(map);
  // Not a button: a labelled image, out of the tab order (review U3).
  try { const el = meMarker.getElement(); el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Your position'); el.removeAttribute('tabindex'); } catch (e) {}
  // Accuracy circle around the blue dot (shows GPS precision)
  const meCircle = L.circle([START.lat, START.lng], { radius: 30, color: '#2f7cf6', weight: 1, fillColor: '#2f7cf6', fillOpacity: 0.12, interactive: false }).addTo(map);

  let trail = null;
  let walk = { leg: 0, d: 0, run: false, last: 0, startedAt: 0 };
  let follow = false;
  let pendingBreak = false;
  let me = { lat: START.lat, lng: START.lng };
  let gpsWatch = null;
  let useGps = false;
  const DEMO = new URLSearchParams(location.search).get('demo') === '1';
  const NOW_FAKE = DEMO ? (() => { const s = new URLSearchParams(location.search).get('now'); if (!s) return null; const d = new Date(s); return isNaN(d.getTime()) ? null : d; })() : null;
  function nowDate() { return NOW_FAKE ? new Date(NOW_FAKE) : new Date(); }
  function londonDate(d = nowDate()) {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
    return new Date(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  }
  function hm(d) { const x = londonDate(d); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); }
  const isTeaOnly = (v) => /afternoon tea/i.test(v.cuisine || '') && !(v.kinds || []).includes('dinner');
  const isTeaTime = (d) => { const x = londonDate(d); const h = x.getHours() + x.getMinutes() / 60; return h >= 14.5 && h < 17; };
  function breakKindFor(t, arrival) {
    const x = londonDate(arrival);
    const h = x.getHours() + x.getMinutes() / 60;
    const k = t.brKind || ({ wine: 'dinner', coffee: 'cafe', food: 'lunch' }[t.br] || null);
    if (k === 'afternoon_tea') return 'afternoon_tea';
    if (k === 'dinner') return 'dinner';
    if (k === 'lunch') return h >= 17 ? 'dinner' : 'lunch';
    if (k === 'cafe') return (t.hungry && h >= 11 && h < 17) ? 'lunch' : 'cafe';
    return null;
  }
  const BATH_ABBEY = { lat: 51.38148, lng: -2.35873 };
  // Session 17 Part B: no walk time beyond 5 km; no distance at all beyond 15 km from Bath.
  const FAR_WALK_M = 5000, FAR_BATH_M = 15000;
  function distLabel(o, opts = {}) {
    const d = Math.round(dist(me, o));
    if (d > FAR_BATH_M) return o.area ? String(o.area) : 'In Bath city centre';
    if (d > FAR_WALK_M) return `${Math.round(d / 1000)} km away`;
    if (opts.walkMin != null) return `About ${opts.walkMin} min walk`;
    const mins = Math.max(1, Math.round(walkMin(d * 1.3)));
    return opts.short ? `${mins} min` : `${mins} min walk · ${km(d)}`;
  }
  let gpsPerm = 'prompt'; // granted | denied | prompt | unavailable
  let skipped = new Set(); // stop indices passed without stopping (item 7)
  let selected = null; // { kind: 'poi'|'venue'|'stop', id } — pin shown bigger/navy while its card is open (session 12)
  let offRouteSince = 0, offRouteShown = false;
  // A walk is restored within 8 h; the welcome screen uses the same limit (review B4).
  const WALK_RESTORE_MS = 8 * 3600 * 1000;
  let aheadHit = null; // { i, n }: fixes in a row at a later stop (review B3)
  const AHEAD_ACC_MAX = 50;
  let venueReveal = false; // visitor asked for food → show venue pins during a walk

  // Venues come from js/venues.js (real venues; demo samples only with ?demo=1).
  // Legacy kinds (coffee/wine/food) map onto cafe/dinner/lunch for icons.
  const venueKind = (v) => (v.kinds && v.kinds[0]) || (v.k === 'coffee' ? 'cafe' : v.k === 'wine' ? 'dinner' : 'lunch');
  const venueIcon = (v) => ({ cafe: '☕', lunch: '🍽', dinner: '🍷' }[venueKind(v)] || '•');

  // B5: every pin has a 44×44 transparent hit area (visual dot unchanged).
  // Visible POIs and venues are greedily clustered at 46px so no two pins sit
  // within 44px at default zoom; tapping a cluster zooms in, then lists places.
  const PIN_HIT = 44;
  const CLUSTER_R = 46;
  function pinHit(inner) { return `<div class="pin-hit">${inner}</div>`; }
  // Every pin is a button; give it a name screen readers can say (review U3).
  function addNamed(m, label) {
    m.addTo(pinsLayer);
    const el = m.getElement?.();
    if (el && label) { el.setAttribute('aria-label', label); el.removeAttribute('title'); }
    return m;
  }
  const VENUE_WORD = { cafe: 'café', lunch: 'restaurant', dinner: 'restaurant or bar' };
  function addPoiPin(it) {
    const cls = `${it.cls}${it.small ? ' sm' : ''}${it.sel ? ' sel' : ''}`;
    const m = L.marker([it.lat, it.lng], {
      icon: L.divIcon({ className: '', html: pinHit(`<div class="${cls}"><i></i></div>`), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, PIN_HIT / 2] }),
      zIndexOffset: it.sel ? 800 : 0
    });
    m.on('click', () => window.AurumUI?.openStop(it.s, false, 'pin'));
    addNamed(m, it.name);
  }
  function addVenuePin(it) {
    const band = it.v.band || '';
    const m = L.marker([it.lat, it.lng], {
      icon: L.divIcon({ className: '', html: pinHit(`<div class="pin-venue${it.sel ? ' sel' : ''}">${venueIcon(it.v)}${band ? `<span class="pin-band">${band}</span>` : ''}</div>`), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, PIN_HIT / 2] }),
      zIndexOffset: it.sel ? 800 : 0
    });
    m.on('click', () => window.AurumUI?.openVenue(it.v, false, 'pin'));
    addNamed(m, `${it.v.n}, ${VENUE_WORD[venueKind(it.v)] || 'food and drink'}`);
  }
  function addClusterPin(cl) {
    const count = cl.items.length;
    const m = L.marker([cl.lat, cl.lng], {
      icon: L.divIcon({ className: '', html: pinHit(`<div class="pin-cluster${trail ? ' muted' : ''}"><span>${count}</span></div>`), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, PIN_HIT / 2] }),
      zIndexOffset: 100
    });
    m.on('click', () => {
      const z = map.getZoom();
      if (z < 18) { map.setView([cl.lat, cl.lng], Math.min(z + 2, 18)); return; }
      const list = cl.items.map((it) => ({ type: it.type, id: it.id, name: it.name }));
      if (window.AurumUI?.openCluster) { window.AurumUI.openCluster(list); return; }
      const it = cl.items[0];
      if (it.type === 'poi') window.AurumUI?.openStop(it.s, false, 'pin');
      else window.AurumUI?.openVenue(it.v, false, 'pin');
    });
    const names = cl.items.slice(0, 3).map((it) => it.name);
    addNamed(m, `${count} places: ${names.join(', ')}${count > 3 ? ' and more' : ''}. Zoom in`);
  }
  function drawPins() {
    pinsLayer.clearLayers();
    const inTrail = trail ? new Set(trail.stops) : new Set();
    const layers = window.AurumStore?.layers || [1, 2, 3];
    const zoom = map.getZoom();
    const activeWalk = !!(trail && walk.run && walk.leg < trail.stops.length);
    const items = [];
    for (const s of S) {
      if (inTrail.has(s.id)) continue;
      if (!layers.includes(s.layer || 2)) continue; // layer toggled off in Settings
      const sel = selected && selected.kind === 'poi' && selected.id === s.id;
      // During a walk: other layer-1 POIs small, layers 2/3 hidden until zoom 17.
      if (!sel && activeWalk && (s.layer || 2) !== 1 && zoom < 17) continue;
      const cls = s.layer === 1 ? 'pin-dot icon' : s.layer === 3 ? 'pin-dot hidden-gem' : 'pin-dot';
      const small = activeWalk && s.layer === 1;
      items.push({ type: 'poi', id: s.id, name: s.n, lat: s.lat, lng: s.lng, prio: s.layer || 2, sel, small, cls, s });
    }
    const venueZoom = activeWalk && !venueReveal ? 17 : 16;
    const venues = window.AurumVenues?.ready?.() ? window.AurumVenues.all() : [];
    for (const v of venues) {
      const big = trail && trail.venue && trail.venue.id === v.id;
      const vsel = selected && selected.kind === 'venue' && selected.id === v.id;
      if (big) {
        // Break venue: same pin style as the numbered stops, with its kind icon.
        const m = L.marker([v.lat, v.lng], {
          icon: L.divIcon({ className: '', html: pinHit(`<div class="pin-num brk${vsel ? ' sel' : ''}"><span>${venueIcon(v)}</span></div>`), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, 35] }),
          zIndexOffset: 650
        });
        m.on('click', () => window.AurumUI?.openVenue(v, false, 'pin'));
        addNamed(m, `Break: ${v.n}`);
        continue;
      }
      if (!vsel && zoom < venueZoom) continue; // venue pins from zoom 16 (17 during an active walk)
      items.push({ type: 'venue', id: v.id, name: v.n, lat: v.lat, lng: v.lng, prio: 4, sel: vsel, v });
    }
    // Selected pins stay visible on their own; everything else is clustered.
    const singles = items.filter((it) => it.sel);
    const rest = items.filter((it) => !it.sel);
    const projected = rest.map((it) => ({ it, p: map.project(L.latLng(it.lat, it.lng), zoom) }));
    projected.sort((a, b) => a.it.prio - b.it.prio);
    const clusters = [];
    for (const x of projected) {
      let hit = null;
      for (const cl of clusters) {
        if (Math.hypot(cl.p.x - x.p.x, cl.p.y - x.p.y) <= CLUSTER_R) { hit = cl; break; }
      }
      if (hit) hit.items.push(x.it);
      else clusters.push({ p: x.p, lat: x.it.lat, lng: x.it.lng, items: [x.it] });
    }
    for (const cl of clusters) {
      if (cl.items.length === 1) {
        const it = cl.items[0];
        if (it.type === 'poi') addPoiPin(it); else addVenuePin(it);
      } else addClusterPin(cl);
    }
    for (const it of singles) {
      if (it.type === 'poi') addPoiPin(it); else addVenuePin(it);
    }
    if (trail) {
      trail.stops.forEach((id, i) => {
        const s = byId[id];
        if (s.detour) {
          const m = L.marker([s.lat, s.lng], {
            icon: L.divIcon({ className: '', html: pinHit('<div class="pin-detour"><span>WC</span></div>'), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, PIN_HIT / 2] }),
            zIndexOffset: 700
          });
          m.on('click', () => window.AurumUI?.openDetourCard?.(detour, 'pin'));
          addNamed(m, `Detour: ${s.n || 'toilet'}`);
          return;
        }
        const done = i < walk.leg;
        const cls = skipped.has(i) ? 'pin-num skipped' : done ? 'pin-num done' : 'pin-num';
        const ssel = selected && selected.kind === 'stop' && selected.id === s.id;
        const m = L.marker([s.lat, s.lng], {
          icon: L.divIcon({ className: '', html: pinHit(`<div class="${cls}${ssel ? ' sel' : ''}"><span>${i + 1}</span></div>`), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, 35] }),
          zIndexOffset: 600
        });
        m.on('click', () => window.AurumUI?.openStop(s, false, 'pin'));
        addNamed(m, `Stop ${i + 1}: ${s.n}${skipped.has(i) ? ', skipped' : done ? ', visited' : ''}`);
      });
      // Session 13: a circular walk shows a navy flag pin at the start point.
      if (trail.loop && trail.origin) {
        const m = L.marker([trail.origin.lat, trail.origin.lng], {
          icon: L.divIcon({ className: '', html: pinHit('<div class="pin-flag"><span>⚑</span></div>'), iconSize: [PIN_HIT, PIN_HIT], iconAnchor: [PIN_HIT / 2, PIN_HIT / 2] }),
          zIndexOffset: 640
        });
        addNamed(m, 'Start and finish of the walk');
      }
    }
  }
  map.on('zoomend', drawPins);
  // Tapping the map while the bottom sheet is open: down to peek, then close (session 12).
  map.on('click', () => { try { window.AurumSheet?.onMapTap?.(); } catch (e) {} });

  // Map button (above zoom): centre on me / show whole walk.
  function syncMapBtn() {
    const b = $('mapBtn');
    if (!b) return;
    // Centre on me is always available, walks included (session 10 follow-up).
    b.hidden = false;
    b.dataset.next = 'locate';
    b.setAttribute('aria-label', 'Centre on me');
    b.title = 'Centre on me';
  }
  map.on('dragstart', () => { if (follow) { follow = false; syncMapBtn(); } });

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
    // Session 19: offline / routing failure uses straight-line distance x 1.3.
    const len = dist(from, to) * 1.3;
    return { pts: [from, to], cum: [0, len], len };
  }
  async function osrmLeg(from, to) {
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
    try {
      const r = await osrmFetch(url);
      if (!r.ok) throw new Error('osrm ' + r.status);
      const j = await r.json();
      const route = j.routes && j.routes[0];
      if (!route) throw new Error('no route');
      const leg = legFromPts(route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })));
      leg.rawSteps = route.legs?.[0]?.steps || null;
      return leg;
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
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson&steps=true`;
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
        const leg = legFromPts(all.slice(start, end + 1));
        leg.rawSteps = route.legs?.[i - 1]?.steps || null;
        legs.push(leg);
        start = end;
      }
      legs.approx = false;
      return legs;
    } catch (e) {
      try { window.AurumTelemetry?.log('routing', { action: 'fallback', reason: String(e && e.message || e).slice(0, 120), legs: points.length - 1 }); } catch (e2) {}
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
          if ((opts?.gentle || opts?.withChildren) && s.steep) continue;
          if (!opts?.allowEdge && s.zone === 'edge') continue;
          const d1 = dist(cur, s), d2 = dist(s, byId[id]);
          if (d1 + d2 > dist(cur, byId[id]) * 1.12 + 60) continue; // too far off-route
          const score = (d1 + d2) + (s.layer || 2) * 60 - (opts?.withChildren && (s.t || []).includes('family') ? 120 : 0);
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
    return applyTrail({ title: 'To ' + target.n, stops, fixed: 1, br: null }, true, { replace: true });
  }

  // Rough walk length in minutes (straight line x 1.3, steep x 1.25, plus
  // time at each stop, plus the way back on a loop): same model as estArrival.
  function estWalkMinutes(ids, origin, loop) {
    let mins = 0, prev = origin;
    for (const id of ids) {
      const s = byId[id]; if (!s) continue;
      mins += walkMin(dist(prev, s) * 1.3) * (s.steep ? 1.25 : 1) + (s.m || 0);
      prev = s;
    }
    if (loop && ids.length) mins += walkMin(dist(prev, origin) * 1.3);
    return mins;
  }
  // Drop stops until the walk fits (10% slack), never below two: minor places
  // first (layer 3, then 2), headline sights (layer 1) last; within a layer,
  // the one that saves the most time.
  function trimToBudget(ids, origin, loop, budget) {
    if (!budget || budget <= 0) return ids;
    let out = ids.slice();
    while (out.length > 2 && estWalkMinutes(out, origin, loop) > budget * 1.1) {
      const layerOf = (id) => byId[id]?.layer || 3;
      const top = Math.max(...out.map(layerOf));
      let best = -1, bestMins = Infinity;
      for (let i = 0; i < out.length; i++) {
        if (layerOf(out[i]) !== top) continue;
        const m = estWalkMinutes(out.filter((_, j) => j !== i), origin, loop);
        if (m < bestMins) { bestMins = m; best = i; }
      }
      out.splice(best, 1);
    }
    return out;
  }
  function estArrival(origin, ids, brAfter) {
    let mins = 0, prev = origin;
    for (let i = 0; i <= brAfter; i++) {
      const s = byId[ids[i]];
      mins += walkMin(dist(prev, s) * 1.3) * (s.steep ? 1.25 : 1) + (s.m || 0);
      prev = s;
    }
    return new Date(nowDate().getTime() + mins * 60000);
  }

  let lastApplyError = null;

  async function applyTrail(t, quiet, opts = {}) {
    lastApplyError = null;
    let ids = [...new Set((t.stops || []).map(normId).filter((i) => byId[i]))];
    if (!ids.length) { lastApplyError = 'No recognised places in that list.'; return false; }
    // Session 13: a planned walk starts from its chosen start point (station,
    // bus station, Abbey, Park & Ride, pin or address) and may be a loop.
    const plan = t.plan || (t.date || t.time || t.start ? { date: t.date || null, time: t.time || null, start: t.start || null } : null);
    const startPt = plan?.start && plan.start.lat != null ? plan.start : null;
    const origin = startPt ? { lat: startPt.lat, lng: startPt.lng } : walkStart();
    const loop = t.loop != null ? !!t.loop : (plan ? defaultLoop(startPt) : false);
    const allowEdge = !!t.allowEdge || dist(origin, BATH_ABBEY) > 1500;
    const gentle = !!t.gentle;
    if (!t.fixed) {
      ids = ids.filter((i) => (allowEdge || byId[i].zone !== 'edge') && !(gentle && byId[i].steep));
      if (!ids.length) { lastApplyError = 'No stops left after filtering.'; return false; }
      ids = loop ? window.AurumSaved.twoOptOrder(ids, Object.fromEntries(S.map((s) => [s.id, s])), origin, true) : nnOrder(ids, origin);
    }
    // Fixed presets: if the visitor is clearly nearer the LAST stop than the
    // first, walk the preset in reverse (never reverse guideTo routes, and
    // never reverse an edited/reordered walk — session 19).
    if (t.fixed && t.preset && !t.noReverse && ids.length > 1) {
      const dFirst = dist(origin, byId[ids[0]]), dLast = dist(origin, byId[ids[ids.length - 1]]);
      if (dLast + 150 < dFirst) ids = ids.slice().reverse();
    }
    // Fixed routes (direct guidance to one place) keep their exact stops —
    // no extra fillers, the visitor asked for the direct way there.
    if (!t.fixed) ids = fillGaps(ids, origin, { gentle, allowEdge, withChildren: !!t.withChildren }); // insert guidance POIs on long empty legs
    // Keep to the time the visitor chose (live review 5: a "2 h" plan came
    // back as 2 h 55 min with a steep climb to Beckford's Tower).
    if (!t.fixed && t.budgetMin) ids = trimToBudget(ids, origin, loop, t.budgetMin - (t.br || t.brKind || t.venueId ? 30 : 0));
    // Break: explicit venue (venueId) wins; otherwise pick by kind/band.
    const Vv = window.AurumVenues;
    const rawKind = t.brKind || ({ wine: 'dinner', coffee: 'cafe', food: 'lunch' }[t.br] || null);
    const brBand = t.brBand || '££';
    let venue = null, brAfter = -1, brKind = null, brMinutes = null;
    const clampAfter = (i) => Math.max(0, Math.min(i, ids.length - 1));
    // Session 19: a reorder can move the break to the end of the walk, so
    // brAfter may equal ids.length - 1 (after the last stop) — clampAfter
    // already allows that; the break row then sits after the final stop.
    if (t.venueId && Vv?.ready?.()) {
      venue = Vv.byId?.(t.venueId) || null;
      if (venue) {
        brKind = isTeaOnly(venue) ? 'afternoon_tea' : ((venue.kinds || [])[0] || 'lunch');
        const after = t.brAfter != null && t.brAfter >= 0 ? t.brAfter : (t.brAt != null && t.brAt >= 0 ? t.brAt : null);
        brAfter = after != null ? clampAfter(after) : (brKind === 'dinner' ? ids.length - 1 : Math.floor((ids.length - 1) / 2));
        brMinutes = t.brMinutes || BREAK_MIN[brKind] || 30;
      }
    }
    if (!venue && rawKind) {
      brAfter = t.brAfter != null ? clampAfter(t.brAfter) : (t.brAt != null ? clampAfter(t.brAt) : (rawKind === 'dinner' ? ids.length - 1 : Math.floor((ids.length - 1) / 2)));
      const arrival = estArrival(origin, ids, brAfter);
      brKind = breakKindFor({ ...t, brKind: rawKind }, arrival);
      brMinutes = t.brMinutes || BREAK_MIN[brKind] || 30;
      const allV = Vv?.ready?.() ? Vv.all() : [];
      let cands = allV.filter((v) => (v.kinds || []).includes(brKind === 'afternoon_tea' ? 'cafe' : brKind));
      if (brKind === 'afternoon_tea') cands = cands.filter((v) => /afternoon tea/i.test(v.cuisine || '') || /afternoon tea/i.test(v.d || ''));
      if (brKind === 'cafe' && !isTeaTime(arrival)) cands = cands.filter((v) => !isTeaOnly(v));
      const banded = cands.filter((v) => (v.band || '££') === brBand);
      const pool = banded.length ? banded : cands;
      const prev = byId[ids[brAfter]];
      const next = brAfter + 1 < ids.length ? byId[ids[brAfter + 1]] : null;
      // Prefer open at expected arrival (if hours known), then least detour.
      // Partners may list first within a band, never as "best".
      const scored = pool.map((v) => {
        const detour = next ? dist(prev, v) + dist(v, next) - dist(prev, next) : dist(prev, v);
        const open = Vv?.openAt?.(v, arrival);
        return { v, detour, openPenalty: open === false ? 100000 : 0, partnerBonus: v.partner ? -50 : 0 };
      }).sort((a, b) => (a.openPenalty + a.detour + a.partnerBonus) - (b.openPenalty + b.detour + b.partnerBonus));
      venue = scored[0]?.v || null;
    }
    if (t.venueId && !venue && Vv?.ready?.()) { lastApplyError = 'Venue not found.'; return false; }
    if (t.requireOpen && venue) {
      const arrival = estArrival(origin, ids, brAfter);
      const open = Vv?.openAt?.(venue, arrival);
      if (open === false) {
        const h = Vv.hoursAt(venue, arrival);
        lastApplyError = `${venue.n} is ${h.text} at about ${hm(arrival)}. Offer another place or a different time.`;
        return false;
      }
    }
    // One multi-waypoint request for the whole walk (was one request per leg,
    // which at FOSSGIS's 1 req/s took 5-10 s for a typical walk). A loop adds
    // the return leg to the start point in the same request.
    const routePts = [origin, ...ids.map((i) => byId[i])];
    if (loop) routePts.push(origin);
    const legs = await osrmRoute(routePts);
    const returnLeg = loop ? legs.pop() : null;
    legs.forEach((leg, i) => {
      const s = byId[ids[i]];
      window.AurumNav?.buildLeg(leg, leg.rawSteps, { stop: s, origin: i === 0 ? origin : byId[ids[i - 1]], S });
      delete leg.rawSteps;
    });
    if (returnLeg) {
      const backStop = { n: startPt?.label || 'the start', steep: false };
      window.AurumNav?.buildLeg(returnLeg, returnLeg.rawSteps, { stop: backStop, origin: byId[ids[ids.length - 1]], S });
      delete returnLeg.rawSteps;
    }
    let len = 0, mins = 0;
    const arrivals = [];
    // A planned walk is timed from its planned start, so the break's opening
    // hours are checked for that day and time, not for now.
    let clock = (planDate(plan) || nowDate()).getTime();
    let brArrive = null;
    legs.forEach((L, i) => {
      const s = byId[ids[i]];
      const w = walkMin(L.len) * (s.steep ? 1.25 : 1);
      len += L.len; mins += w + s.m;
      clock += w * 60000;
      arrivals.push(new Date(clock));
      clock += s.m * 60000;
      if (venue && i === brAfter) {
        brArrive = new Date(clock);
        clock += brMinutes * 60000;
      }
    });
    let returnMin = 0;
    if (returnLeg) {
      const w = walkMin(returnLeg.len);
      len += returnLeg.len; mins += w;
      returnMin = Math.max(1, Math.round(w));
    }
    let brHoursText = null, brOpen = null;
    if (venue) {
      mins += brMinutes;
      const h = Vv?.hoursAt?.(venue, brArrive);
      brHoursText = h?.text || 'hours not known';
      brOpen = h?.open ?? null;
      if (t.requireOpen && brOpen === false) {
        lastApplyError = `${venue.n} is ${brHoursText} at about ${hm(brArrive)}. Offer another place or a different time.`;
        return false;
      }
    }
    const sf = ids.every((i) => byId[i].sf !== false);
    const steep = ids.some((i) => byId[i].steep);
    // Replacing a walk: clear the old one completely before setting up the new one.
    if (opts.replace && trail) window.AurumUI?.endWalkAndClear?.('replaced', { silent: true });
    trail = {
      title: t.title || 'Your walk', intro: t.intro || '', stops: ids, venue, brAfter, brKind, brMinutes, brArrive, brHoursText, brOpen, arrivals, legs, len,
      mins: Math.max(15, Math.round(mins / 5) * 5), sf, steep, a: t.a || byId[ids[0]].a, origin,
      fixed: !!t.fixed, preset: !!t.preset, edited: !!t.edited, preview: isPreview(), approx: !!legs.approx, budgetMin: t.budgetMin || null,
      loop, returnLeg, returnMin, startLabel: startPt?.label || null, startKind: startPt?.kind || null,
      plan: plan ? { date: plan.date || null, time: plan.time || null, start: startPt } : null
    };
    walk = { leg: 0, d: 0, run: false, last: 0, startedAt: 0 };
    detour = null; detourPaused = false;
    skipped = new Set();
    offRouteSince = 0; offRouteShown = false; aheadHit = null;
    venueReveal = false;
    if (t.source) {
      const req = t.requestedVenue || null;
      const chosen = venue?.n || null;
      const it = itinerary();
      try {
        window.AurumTelemetry?.log('walk_built', {
          source: t.source, requestedVenue: req, chosenVenue: chosen,
          mismatch: !!(req && chosen && req.toLowerCase() !== chosen.toLowerCase()),
          totalMinutes: it?.totals.totalMinutes ?? trail.mins, endsAt: it?.totals.endsAt,
          itinerary: it?.rows.map((r) => r.type === 'walk' ? `${r.minutes} min walk to ${r.to}` : r.type === 'stop' ? `${r.arrive} ${r.name} ${r.minutes} min` : `${r.arrive} ${r.name} ${r.minutes} min`),
          warnings: []
        });
      } catch (e) {}
    }
    if (!gpsFixed) { me = { lat: origin.lat, lng: origin.lng }; moveMe(); }
    pendingBreak = false; follow = false;
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail();
    fitTrail();
    syncMapBtn();
    if (!quiet) window.AurumUI?.closeModal('story');
    saveWalk();
    return true;
  }

  function drawRoute() {
    routeLayer.clearLayers();
    if (!trail) return;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f8a96';
    trail.legs.forEach((leg, i) => {
      const latlngs = leg.pts.map((p) => [p.lat, p.lng]);
      const done = i < walk.leg;
      const isDetourLeg = !!(detour && (i === detour.stopIndex || i === detour.stopIndex + 1));
      L.polyline([latlngs], { color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
      if (isDetourLeg) {
        L.polyline([latlngs], { color: '#172d50', weight: 5, opacity: 0.95, dashArray: '2 10', lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
      } else {
        L.polyline([latlngs], { color: done ? '#8c9399' : accent, weight: 5.5, opacity: done ? 0.55 : 1, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
      }
    });
    // Session 13: the return leg of a circular walk is drawn in the same gold, dashed.
    if (trail.returnLeg) {
      const latlngs = trail.returnLeg.pts.map((p) => [p.lat, p.lng]);
      L.polyline([latlngs], { color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
      L.polyline([latlngs], { color: '#c9a032', weight: 5, opacity: 0.95, dashArray: '8 10', lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
    }
  }

  function fitTrail() {
    if (!trail) return;
    const o = trail.origin || START;
    const pts = [[o.lat, o.lng], ...trail.stops.map((i) => [byId[i].lat, byId[i].lng])];
    if (trail.venue) pts.push([trail.venue.lat, trail.venue.lng]);
    if (trail.returnLeg?.pts) for (const p of trail.returnLeg.pts) pts.push([p.lat, p.lng]);
    if (detour) pts.push([detour.lat, detour.lng]);
    if (detour) pts.push([detour.lat, detour.lng]);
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
        brAfter: trail.brAfter, brMinutes: trail.brMinutes, fixed: trail.fixed ? 1 : 0, preset: trail.preset ? 1 : 0, edited: trail.edited ? 1 : 0, leg: walk.leg, run: walk.run,
        startedAt: walk.startedAt || 0, skipped: [...skipped], savedAt: Date.now(),
        steps: trail.legs.map((l) => l.steps || null), startCues: trail.legs.map((l) => l.startCue || null),
        loop: trail.loop ? 1 : 0, returnSteps: trail.returnLeg?.steps || null, returnStartCue: trail.returnLeg?.startCue || null,
        startLabel: trail.startLabel || null, startKind: trail.startKind || null, plan: trail.plan || null,
        origin: trail.origin || null,
        detourStop: trail.stops.includes('__detour__') && byId.__detour__ ? { n: byId.__detour__.n, lat: byId.__detour__.lat, lng: byId.__detour__.lng } : null,
        detour: detour ? { kind: detour.kind, id: detour.id, name: detour.name, lat: detour.lat, lng: detour.lng, dwellMin: detour.dwellMin, stopIndex: detour.stopIndex, arrived: detour.arrived, pausedAt: detour.pausedAt, oneOff: detour.oneOff } : null
      }));
    } catch (e) {}
  }
  function loadSavedWalk() {
    try {
      const w = JSON.parse(localStorage.getItem('aurum-walk') || 'null');
      if (!w || !Array.isArray(w.stops) || !w.stops.length) return null;
      if (Date.now() - (w.savedAt || 0) > WALK_RESTORE_MS) return null;
      return w;
    } catch (e) { return null; }
  }
  async function restoreWalk() {
    const w = loadSavedWalk();
    if (!w) return false;
    // A stop Hannah swapped in (replace_next) lives only in byId: put it back
    // so later stops keep their positions (review B2).
    if (w.detourStop && w.stops.includes('__detour__') && !byId.__detour__) {
      byId.__detour__ = { id: '__detour__', n: w.detourStop.n, lat: w.detourStop.lat, lng: w.detourStop.lng, t: ['detour'], m: 0, p: 0, a: 'detour', s: '', zone: 'centre', layer: 1, detour: true };
    }
    const ids = w.stops.map(normId).filter((i) => byId[i]);
    if (!ids.length) return false;
    // Restore exactly the saved order: never re-sort, add fillers or reverse,
    // or visited stops and the next stop change after a reload (review B2).
    const o = w.origin && w.origin.lat != null ? w.origin : START;
    const ok = await applyTrail({
      title: w.title, stops: ids, fixed: 1, noReverse: true, preset: w.preset ? 1 : 0, edited: !!w.edited,
      venueId: w.venueId, brAfter: w.brAfter, brMinutes: w.brMinutes,
      loop: w.loop ? true : undefined, plan: w.plan || undefined,
      start: w.plan?.start || (w.startLabel ? { label: w.startLabel, lat: o.lat, lng: o.lng, kind: w.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) return false;
    trail.fixed = !!w.fixed;
    // Offline restore: OSRM was unreachable, so reuse the saved turn steps.
    if (Array.isArray(w.steps)) {
      trail.legs.forEach((leg, i) => {
        if ((!leg.steps || !leg.steps.length) && Array.isArray(w.steps[i])) {
          leg.steps = w.steps[i];
          if (w.startCues?.[i]) leg.startCue = w.startCues[i];
        }
      });
    }
    if (trail.returnLeg && Array.isArray(w.returnSteps) && (!trail.returnLeg.steps || !trail.returnLeg.steps.length)) {
      trail.returnLeg.steps = w.returnSteps;
      if (w.returnStartCue) trail.returnLeg.startCue = w.returnStartCue;
    }
    if (w.detour) {
      detour = { ...w.detour };
      trail.detour = detour;
      detourPaused = !!detour.arrived;
    }
    walk.leg = Math.min(w.leg || 0, trail.stops.length);
    walk.run = !!w.run && walk.leg < trail.stops.length;
    walk.startedAt = w.startedAt || 0;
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
    if (trail && trail.stops[i] === '__detour__') { arriveDetour(); return; }
    walk.d = 0; walk.last = 0;
    if (!walk.startedAt) walk.startedAt = nowDate().getTime();
    if (!DEMO) walk.run = true;
    window.AurumNav?.onArrive(i, via);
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
  // Re-route only the leg being walked, from where the visitor is now. Stops,
  // progress, skipped stops, start time, break and the walk's start point
  // (a circular walk still returns there) are all kept (review W8).
  async function rerouteFromHere() {
    if (!trail || !me) return false;
    const onReturn = walk.leg >= trail.stops.length && trail.loop && trail.returnLeg;
    if (walk.leg >= trail.stops.length && !onReturn) return false;
    const i = walk.leg;
    const target = onReturn ? trail.origin : byId[trail.stops[i]];
    if (!target) return false;
    const from = { lat: me.lat, lng: me.lng };
    const t0 = trail;
    const leg = await osrmLeg(from, target);
    if (trail !== t0 || walk.leg !== i) return false; // the walk changed while routing
    const stop = onReturn ? { n: trail.startLabel || 'the start', steep: false } : target;
    window.AurumNav?.buildLeg(leg, leg.rawSteps, { stop, origin: from, S });
    delete leg.rawSteps;
    const old = onReturn ? trail.returnLeg : trail.legs[i];
    trail.len = Math.max(0, (trail.len || 0) - (old?.len || 0) + leg.len);
    if (onReturn) {
      trail.returnLeg = leg;
      trail.returnMin = Math.max(1, Math.round(walkMin(leg.len)));
    } else {
      trail.legs[i] = leg;
    }
    walk.d = 0;
    drawRoute();
    window.AurumNav?.reset?.();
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
      venueId: trail.venue?.id || null, brAfter: trail.brAfter, brMinutes: trail.brMinutes,
      loop: trail.loop, plan: trail.plan, start: trail.plan?.start || (trail.startLabel ? { label: trail.startLabel, lat: trail.origin.lat, lng: trail.origin.lng, kind: trail.startKind || 'station' } : undefined)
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

  // ---- Session 12, Part C: edit the walk (remove / skip / undo / add) ----
  // Rebuilds the route, leg times, turn-by-turn steps and arrivals while
  // keeping progress (walk.leg, run, startedAt, skipped) and the break.
  async function editTrail(stops, opts = {}) {
    if (!trail) return false;
    const ids = stops.map(normId).filter((i) => byId[i]);
    if (!ids.length) return false;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevVenue = prev.venue, prevBrAfter = prev.brAfter, prevBrMinutes = prev.brMinutes;
    const prevOrigin = prev.origin;
    const ok = await applyTrail({
      title: prev.title, stops: ids, fixed: 1, preset: prev.preset ? 1 : 0, edited: true, noReverse: true,
      venueId: opts.venueId !== undefined ? opts.venueId : (prevVenue?.id || null),
      brAfter: opts.brAfter !== undefined ? opts.brAfter : prevBrAfter,
      brMinutes: opts.brMinutes !== undefined ? opts.brMinutes : prevBrMinutes,
      loop: prev.loop, plan: prev.plan, start: prev.plan?.start || (prev.startLabel ? { label: prev.startLabel, lat: prevOrigin.lat, lng: prevOrigin.lng, kind: prev.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) return false;
    trail.origin = prevOrigin || trail.origin;
    walk.leg = Math.min(prevLeg, trail.stops.length);
    walk.run = prevRun && walk.leg < trail.stops.length;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prev.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    if (opts.skipCurrent && walk.leg < trail.stops.length) {
      skipped.add(walk.leg);
      walk.leg++;
      walk.d = 0;
      if (walk.leg >= trail.stops.length) walk.run = false;
    }
    if (opts.leg != null) walk.leg = Math.min(opts.leg, trail.stops.length);
    if (opts.run != null) walk.run = !!opts.run && walk.leg < trail.stops.length;
    if (opts.startedAt != null) walk.startedAt = opts.startedAt;
    if (opts.skipped) skipped = new Set(opts.skipped);
    if (opts.venueId !== undefined) {
      if (opts.venueId) {
        const v = window.AurumVenues?.byId?.(opts.venueId) || null;
        if (v) {
          trail.venue = v;
          trail.brAfter = Math.max(0, Math.min(opts.brAfter != null ? opts.brAfter : trail.brAfter, trail.stops.length - 1));
          trail.brKind = isTeaOnly(v) ? 'afternoon_tea' : ((v.kinds || [])[0] || 'lunch');
          trail.brMinutes = opts.brMinutes || BREAK_MIN[trail.brKind] || 30;
          const arr = trail.arrivals?.[trail.brAfter];
          const h = window.AurumVenues?.hoursAt?.(v, arr || nowDate());
          trail.brHoursText = h?.text || 'hours not known';
          trail.brOpen = h?.open ?? null;
        }
      } else {
        trail.venue = null; trail.brAfter = -1; trail.brKind = null; trail.brMinutes = null; trail.brArrive = null; trail.brHoursText = null; trail.brOpen = null;
      }
    }
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  // ---- Session 19: reorder stops (drag, ▲▼, Best order, voice/chat) ----
  // A row is locked when the walk has started: visited stops and the stop the
  // visitor is heading to now can't move. Before the walk starts every stop
  // can move, including the first.
  function isLockedRow(i) {
    if (!trail) return true;
    if (i < 0 || i >= trail.stops.length) return true;
    if (trail.stops[i] === '__detour__') return true;
    const started = walk.run || walk.leg > 0 || walk.d > 0 || !!walk.startedAt;
    if (!started) return false;
    return i <= walk.leg;
  }
  // Move a stop (index) to a new index. Returns a snapshot for Undo, or null.
  async function reorderStop(from, to, opts = {}) {
    if (!trail) return null;
    const n = trail.stops.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return null;
    if (isLockedRow(from) || isLockedRow(to)) return null;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevOrigin = prev.origin;
    const prevVenue = prev.venue, prevBrAfter = prev.brAfter, prevBrMinutes = prev.brMinutes;
    const stops = trail.stops.slice();
    const [moved] = stops.splice(from, 1);
    stops.splice(to, 0, moved);
    // Keep the break attached to the same stop when stops move around it.
    let brAfter = prevBrAfter;
    if (prevVenue && prevBrAfter >= 0) {
      const brStopId = prev.stops[prevBrAfter];
      const ni = stops.indexOf(brStopId);
      if (ni >= 0) brAfter = ni;
    }
    const snap = {
      stops: prev.stops.slice(), venueId: prevVenue?.id || null, brAfter: prevBrAfter, brMinutes: prevBrMinutes,
      leg: prevLeg, run: prevRun, startedAt: prevStarted, skipped: [...prevSkipped], d: walk.d,
      name: byId[moved]?.n || '', from, to
    };
    const ok = await editTrail(stops, { venueId: prevVenue?.id || null, brAfter, brMinutes: prevBrMinutes });
    if (!ok) return null;
    return snap;
  }
  // Apply a whole new stop order in one go (session 19 debounce: several quick
  // moves become one routing request). Locked rows must keep their stop.
  async function applyOrder(stops) {
    if (!trail) return null;
    const prev = trail;
    const n = prev.stops.length;
    if (!Array.isArray(stops) || stops.length !== n) return null;
    if (new Set(stops).size !== n) return null;
    for (let i = 0; i < n; i++) if (isLockedRow(i) && stops[i] !== prev.stops[i]) return null;
    if (stops.every((id, i) => id === prev.stops[i])) return null;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevVenue = prev.venue, prevBrAfter = prev.brAfter, prevBrMinutes = prev.brMinutes;
    let brAfter = prevBrAfter;
    if (prevVenue && prevBrAfter >= 0) {
      const brStopId = prev.stops[prevBrAfter];
      const ni = stops.indexOf(brStopId);
      if (ni >= 0) brAfter = ni;
    }
    const snap = {
      stops: prev.stops.slice(), venueId: prevVenue?.id || null, brAfter: prevBrAfter, brMinutes: prevBrMinutes,
      leg: prevLeg, run: prevRun, startedAt: prevStarted, skipped: [...prevSkipped], d: walk.d,
      name: byId[stops.find((id, i) => id !== prev.stops[i])]?.n || ''
    };
    const ok = await editTrail(stops, { venueId: prevVenue?.id || null, brAfter, brMinutes: prevBrMinutes });
    if (!ok) return null;
    return snap;
  }
  // Move the break (café) to after a different stop (session 19: the break is
  // a row like any other and can be moved).
  async function moveBreak(to) {
    if (!trail || !trail.venue) return null;
    const n = trail.stops.length;
    const target = Math.max(0, Math.min(n - 1, to));
    if (target === trail.brAfter) return null;
    if (isLockedRow(trail.brAfter) || isLockedRow(target)) return null;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const snap = {
      stops: prev.stops.slice(), venueId: prev.venue?.id || null, brAfter: prev.brAfter, brMinutes: prev.brMinutes,
      leg: prevLeg, run: prevRun, startedAt: prevStarted, skipped: [...prevSkipped], d: walk.d,
      name: prev.venue.n, kind: 'break', from: prev.brAfter, to: target
    };
    const ok = await editTrail(prev.stops.slice(), { venueId: prev.venue.id, brAfter: target, brMinutes: prev.brMinutes });
    if (!ok) return null;
    return snap;
  }
  // Best order: re-optimise the unlocked stops for the shortest walk, keeping
  // locked rows fixed. Uses the session 13 ordering (nearest neighbour + 2-opt).
  async function bestOrder() {
    if (!trail) return null;
    const n = trail.stops.length;
    const locked = [];
    for (let i = 0; i < n; i++) if (isLockedRow(i)) locked.push(i);
    const freeIdx = [];
    for (let i = 0; i < n; i++) if (!isLockedRow(i)) freeIdx.push(i);
    if (freeIdx.length < 2) return null;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevOrigin = prev.origin;
    const prevVenue = prev.venue, prevBrAfter = prev.brAfter, prevBrMinutes = prev.brMinutes;
    const coords = Object.fromEntries(S.map((s) => [s.id, s]));
    const freeIds = freeIdx.map((i) => prev.stops[i]);
    // Order the free stops from the last locked stop before them (or the origin).
    const firstFree = freeIdx[0];
    const anchorIdx = firstFree > 0 ? firstFree - 1 : -1;
    const anchor = anchorIdx >= 0 ? byId[prev.stops[anchorIdx]] : prev.origin;
    const ordered = window.AurumSaved.twoOptOrder(freeIds, coords, anchor, !!prev.loop);
    const stops = prev.stops.slice();
    freeIdx.forEach((idx, k) => { stops[idx] = ordered[k]; });
    let brAfter = prevBrAfter;
    if (prevVenue && prevBrAfter >= 0) {
      const brStopId = prev.stops[prevBrAfter];
      const ni = stops.indexOf(brStopId);
      if (ni >= 0) brAfter = ni;
    }
    const kmBefore = Math.round((prev.len || 0) / 100) / 10;
    const snap = {
      stops: prev.stops.slice(), venueId: prevVenue?.id || null, brAfter: prevBrAfter, brMinutes: prevBrMinutes,
      leg: prevLeg, run: prevRun, startedAt: prevStarted, skipped: [...prevSkipped], d: walk.d,
      name: 'Best order', kind: 'best_order'
    };
    const ok = await editTrail(stops, { venueId: prevVenue?.id || null, brAfter, brMinutes: prevBrMinutes });
    if (!ok) return null;
    const kmAfter = Math.round((trail.len || 0) / 100) / 10;
    try { window.AurumTelemetry?.log('decision', { what: 'best_order', stops: trail.stops.map((id) => byId[id]?.n || id), kmBefore, kmAfter }); } catch (e) {}
    return { ...snap, kmBefore, kmAfter };
  }
  // Walk checks for the current order and times (session 19, Part B4):
  // opening hours at each arrival, sunset, 4-hour maximum, break timing.
  function walkWarnings() {
    const out = [];
    if (!trail) return out;
    const t = trail;
    const it = itinerary();
    if (!it) return out;
    const day = londonDate(t.plan?.date ? planDate(t.plan) : nowDate());
    const sun = day ? sunsetHm(day) : null;
    if (sun && endsAfterDark(it, day)) out.push({ row: null, text: `Finishes after dark — sunset ${sun}` });
    if (it.totals.totalMinutes > 240) out.push({ row: null, text: `The walk is over 4 hours (${fmt(it.totals.totalMinutes)})` });
    if (t.venue && t.brAfter >= 0) {
      const brRow = it.rows.find((r) => r.type === 'break');
      if (brRow) {
        const arr = t.arrivals?.[t.brAfter] || day;
        const h = window.AurumVenues?.hoursAt?.(t.venue, arr);
        if (h && h.open === false) out.push({ row: 'break', text: `${t.venue.n} is ${h.text} at ${brRow.arrive}` });
      }
    }
    return out;
  }

  // Remove a stop (index) or the café break ('break'). Returns a snapshot for Undo.
  // Removing the last remaining stop returns { last: true } so the caller can end the walk.
  async function removeStop(index) {
    if (!trail) return null;
    const isBreak = index === 'break';
    if (!isBreak && (index < 0 || index >= trail.stops.length)) return null;
    const snap = {
      stops: trail.stops.slice(), venueId: trail.venue?.id || null, brAfter: trail.brAfter, brMinutes: trail.brMinutes,
      leg: walk.leg, run: walk.run, startedAt: walk.startedAt || 0, skipped: [...skipped], d: walk.d
    };
    if (isBreak) {
      if (!trail.venue) return null;
      const ok = await editTrail(trail.stops, { venueId: null });
      return ok ? { ...snap, name: snap.venueId ? (window.AurumVenues?.byId?.(snap.venueId)?.n || 'break') : 'break', kind: 'break' } : null;
    }
    const name = byId[trail.stops[index]]?.n || '';
    if (trail.stops.length <= 1) return { ...snap, name, kind: 'stop', index, last: true };
    const stops = trail.stops.filter((_, i) => i !== index);
    let brAfter = trail.brAfter;
    if (trail.venue && index <= trail.brAfter) brAfter = Math.max(0, trail.brAfter - 1);
    const ok = await editTrail(stops, { venueId: trail.venue?.id || null, brAfter, brMinutes: trail.brMinutes });
    return ok ? { ...snap, name, kind: 'stop', index } : null;
  }

  // Skip the current stop: mark skipped, route on to the next, keep it in the list.
  async function skipCurrent() {
    if (!trail || walk.leg >= trail.stops.length) return null;
    const i = walk.leg;
    const name = byId[trail.stops[i]]?.n || '';
    const snap = {
      stops: trail.stops.slice(), venueId: trail.venue?.id || null, brAfter: trail.brAfter, brMinutes: trail.brMinutes,
      leg: walk.leg, run: walk.run, startedAt: walk.startedAt || 0, skipped: [...skipped], d: walk.d
    };
    const ok = await editTrail(trail.stops, { skipCurrent: true, venueId: trail.venue?.id || null, brAfter: trail.brAfter, brMinutes: trail.brMinutes });
    return ok ? { ...snap, name, kind: 'skip' } : null;
  }

  // Undo: put the walk back exactly as it was (stops, break, progress, skipped).
  async function undoEdit(snap) {
    if (!trail || !snap) return false;
    const ok = await editTrail(snap.stops, {
      venueId: snap.venueId, brAfter: snap.brAfter, brMinutes: snap.brMinutes,
      leg: snap.leg, run: snap.run, startedAt: snap.startedAt, skipped: snap.skipped
    });
    if (ok) { walk.d = snap.d || 0; saveWalk(); }
    return ok;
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
    if (detour) { checkDetourProximity(); if (!walk.run) return; }
    window.AurumNav?.onFix({ accuracy: 5 });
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
  function checkArrival() {
    if (!trail || walk.leg >= trail.stops.length) return false;
    if (detour) { checkDetourProximity(); if (!walk.run) return false; }
    if (!walk.run) return false;
    const radius = arrivalRadius();
    // Arrival at ANY later stop (item 7): stops passed without stopping
    // are marked skipped; arriving at an already-visited stop never rings.
    let hit = -1;
    for (let i = walk.leg; i < trail.stops.length; i++) {
      if (dist(me, byId[trail.stops[i]]) < radius) { hit = i; break; }
      // The next stop also counts as reached at the end of its route: the
      // footpath can end well away from the pin (live review 5: the Royal
      // Crescent's route ends 41 m from its pin on the lawn, so a visitor
      // standing in front of it never arrived).
      if (i === walk.leg) {
        const L = trail.legs?.[i], e = L?.pts?.[L.pts.length - 1];
        const end = e ? (Array.isArray(e) ? { lat: e[0], lng: e[1] } : e) : null;
        if (end && dist(end, byId[trail.stops[i]]) < 150 && dist(me, end) < radius) { hit = i; break; }
      }
    }
    if (hit < 0) { aheadHit = null; return false; }
    // A later stop that the route to the current one passes by is not a
    // jump ahead (live review 5: the way to Great Pulteney Street crosses
    // Pulteney Bridge, stop 10, and stop 9 was skipped).
    if (hit > walk.leg) {
      const L = trail.legs?.[walk.leg], p = byId[trail.stops[hit]];
      const onTheWay = !!L?.pts?.length && (L.pts || []).some((q) => dist(Array.isArray(q) ? { lat: q[0], lng: q[1] } : q, p) < radius + 10);
      if (onTheWay && walk.d < (L.len || 0) - 60) { aheadHit = null; return false; }
    }
    // Jumping ahead to a later stop skips every stop in between, so it needs a
    // good fix (≤ 50 m) at that stop twice in a row; one wild fix or brushing
    // past a later stop no longer drops stories (review B3).
    if (hit > walk.leg && useGps) {
      if (gpsAccuracy != null && gpsAccuracy > AHEAD_ACC_MAX) return false;
      if (!aheadHit || aheadHit.i !== hit) { aheadHit = { i: hit, n: 1 }; return false; }
      if (++aheadHit.n < 2) return false;
    }
    aheadHit = null;
    for (let i = walk.leg; i < hit; i++) skipped.add(i);
    walk.leg = hit + 1;
    if (skipped.size) { drawPins(); }
    arriveAt(hit, 'gps');
    return true;
  }
  // Session 13: on a circular walk, arriving back at the start point after the
  // last stop finishes the walk (the return leg is walked, not a stop).
  function checkReturnArrival() {
    if (!trail || !trail.loop || !trail.returnLeg) return false;
    if (walk.leg < trail.stops.length || !walk.run) return false;
    if (dist(me, trail.origin) > arrivalRadius()) return false;
    walk.run = false;
    walk.d = 0;
    drawRoute(); drawPins();
    saveWalk();
    window.AurumUI?.status?.();
    window.AurumUI?.showEndCard?.();
    return true;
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
    syncMapBtn();
    window.AurumUI?.updateLocLabel?.();
    if (!trail || walk.leg >= trail.stops.length) { checkReturnArrival(); return; }
    // A walk planned from home is a preview; once the visitor is in Bath it
    // is not (live review 5: the 'You're not in Bath yet' line stayed on
    // at Bath Spa station).
    if (trail.preview && dist(me, BATH_ABBEY) <= 5000) { trail.preview = false; saveWalk(); window.AurumUI?.status?.(); }
    // B1: a walk picked before location was granted was planned from Bath
    // Spa station. Once GPS fixes near Bath, re-plan it from the visitor.
    // Only for walks with no chosen start: a walk the visitor set to start at
    // the station keeps that start, else every fix re-planned it (review W2).
    if (walk.leg === 0 && !trail.preview && trail.origin && !trail.startLabel && !trail.plan?.start
      && dist(trail.origin, START) < 5 && dist(me, START) > 50 && dist(me, BATH_ABBEY) <= 5000) {
      replanFromHere();
      return;
    }
    if (detour) { checkDetourProximity(); if (!walk.run) return; }
    if (!walk.run) return;
    if (checkArrival()) return;
    // Turn-by-turn directions + off-route re-route (nav.js, session 10).
    window.AurumNav?.onFix({ accuracy: gpsAccuracy });
  }
  let replanning = false;
  async function replanFromHere() {
    if (!trail || replanning) return false;
    const prev = trail;
    const wasRun = walk.run, wasStarted = walk.startedAt || 0;
    replanning = true;
    try {
      const ok = await applyTrail({
        title: prev.title, stops: prev.stops.slice(), fixed: prev.fixed ? 1 : 0, preset: prev.preset ? 1 : 0, edited: !!prev.edited,
        venueId: prev.venue?.id || null, brAfter: prev.brAfter, brMinutes: prev.brMinutes,
        loop: prev.loop, plan: prev.plan, start: prev.plan?.start || (prev.startLabel ? { label: prev.startLabel, lat: prev.origin.lat, lng: prev.origin.lng, kind: prev.startKind || 'station' } : undefined)
      }, true);
      if (!ok || !trail) return false;
      walk.run = wasRun; walk.startedAt = wasStarted;
      window.AurumUI?.renderTrail?.();
      window.AurumUI?.status?.();
      saveWalk();
      if (walk.run) checkArrival();
      return true;
    } finally { replanning = false; }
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
            window.AurumUI?.banner?.('Location is off', 'To turn it on: tap the padlock or tune icon in the address bar › Permissions › Location. The map still works without it.');
          } else if (!gpsFixed || Date.now() - lastFixAt > 60000) {
            gpsFixed = false; gpsPerm = 'unavailable';
          }
          window.AurumUI?.updateLocLabel?.();
          window.AurumUI?.status?.();
          syncMapBtn();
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
      walk = { leg: 0, d: 0, run: false, last: 0, startedAt: 0 };
      skipped = new Set();
      if (!gpsFixed && trail.origin) { me = { lat: trail.origin.lat, lng: trail.origin.lng }; moveMe(); }
      drawRoute(); drawPins(); window.AurumUI?.renderTrail();
    }
    walk.run = !walk.run; walk.last = 0;
    if (walk.run) {
      window.AurumNav?.onWalkStart();
      if (!walk.startedAt) walk.startedAt = nowDate().getTime();
      follow = true;
      // Prefer real GPS. Simulation only in demo mode (item 4) — never
      // silently when location is denied/unavailable.
      if (!useGps) { if (window.AurumUIEnsureGpsExplained) window.AurumUIEnsureGpsExplained(); else startGps(); }
      if (!useGps && DEMO) requestAnimationFrame(step);
      map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
      if (gpsFixed) checkArrival();
    }
    drawPins();
    saveWalk();
    syncMapBtn();
    window.AurumUI?.status();
  }

  // Session 13: switch a walk between one way and back to start. Rebuilds the
  // route, times and steps like removing a stop (session 12), keeping progress.
  async function setLoop(loop) {
    if (!trail) return false;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevOrigin = prev.origin;
    const ok = await applyTrail({
      title: prev.title, stops: prev.stops.slice(), fixed: 1, preset: prev.preset ? 1 : 0, edited: true,
      venueId: prev.venue?.id || null, brAfter: prev.brAfter, brMinutes: prev.brMinutes,
      loop: !!loop, plan: prev.plan, start: prev.plan?.start || (prev.startLabel ? { label: prev.startLabel, lat: prevOrigin.lat, lng: prevOrigin.lng, kind: prev.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) return false;
    trail.origin = prevOrigin || trail.origin;
    walk.leg = Math.min(prevLeg, trail.stops.length);
    walk.run = prevRun && walk.leg < trail.stops.length;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prev.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    try { window.AurumTelemetry?.log('walk_loop', { loop: !!trail.loop, returnMin: trail.returnMin || 0 }); } catch (e) {}
    return true;
  }

  // Session 13: start a planned walk from where the visitor is now ("Start from
  // here"): replaces the first leg with a route from their position and
  // recalculates times from now.
  async function startFromHere() {
    if (!trail) return false;
    const prev = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const here = { lat: me.lat, lng: me.lng };
    const ok = await applyTrail({
      title: prev.title, stops: prev.stops.slice(), fixed: 1, preset: prev.preset ? 1 : 0, edited: true,
      venueId: prev.venue?.id || null, brAfter: prev.brAfter, brMinutes: prev.brMinutes,
      loop: prev.loop, plan: null, start: { label: 'Here', lat: here.lat, lng: here.lng, kind: 'here' }
    }, true);
    if (!ok || !trail) return false;
    trail.origin = here;
    trail.plan = null;
    trail.startLabel = 'Here';
    trail.startKind = 'here';
    walk.leg = Math.min(prevLeg, trail.stops.length);
    walk.run = prevRun && walk.leg < trail.stops.length;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prev.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  function continueWalk() {
    if (!trail || walk.leg >= trail.stops.length) return;
    window.AurumNav?.onWalkStart();
    if (!walk.startedAt) walk.startedAt = nowDate().getTime();
    walk.run = true; walk.last = 0; follow = true;
    if (!useGps) { if (window.AurumUIEnsureGpsExplained) window.AurumUIEnsureGpsExplained(); else startGps(); }
    if (!useGps && DEMO) requestAnimationFrame(step);
    if (gpsFixed) checkArrival();
    drawPins();
    saveWalk();
    syncMapBtn();
    window.AurumUI?.status();
  }

  // Clear the walk from the map and state. UI cleanup, banner and logging
  // live in AurumUI.endWalkAndClear (the one end-walk path).
  function stopWalk() {
    walk = { leg: 0, d: 0, run: false, last: 0, startedAt: 0 };
    trail = null;
    detour = null; detourPaused = false;
    pendingBreak = false;
    follow = false;
    skipped = new Set();
    offRouteSince = 0; offRouteShown = false; aheadHit = null;
    lastApplyError = null;
    window.AurumNav?.reset();
    venueReveal = false;
    if (byId.__detour__) delete byId.__detour__;
    try { localStorage.removeItem('aurum-walk'); } catch (e) {}
    if (!gpsFixed) me = { lat: START.lat, lng: START.lng }; // keep real GPS position when fixed
    moveMe();
    drawRoute(); drawPins();
    syncMapBtn();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
  }

  // One itinerary for the sheet, the tool result, the chat reply and the log.
  function itinerary(startTime) {
    if (!trail) return null;
    const t = trail;
    const planned = planDate(t.plan);
    const start = startTime ? new Date(startTime) : (planned || nowDate());
    const rows = [];
    let clock = start.getTime();
    let walkMinutes = 0, metres = 0, stayMinutes = 0;
    const round5 = (d) => new Date(Math.round(d.getTime() / 300000) * 300000);
    const Vv = window.AurumVenues;
    const todoOf = (s) => {
      if (s.todo) return s.todo;
      const first = s.s ? String(s.s).split(/(?<=[.!?])\s/)[0] : '';
      return first.length > 100 ? first.slice(0, 97).replace(/\s+\S*$/, '') + '…' : first;
    };
    for (let i = 0; i < t.stops.length; i++) {
      const s = byId[t.stops[i]];
      const L = t.legs[i];
      const done = i < walk.leg;
      const rem = done ? 0 : (i === walk.leg ? Math.max(0, L.len - (walk.d || 0)) : L.len);
      const w = walkMin(rem) * (s.steep ? 1.25 : 1);
      const from = i === 0 ? 'start' : byId[t.stops[i - 1]].n;
      if (!done) rows.push({ type: 'walk', from, to: s.n, metres: Math.round(rem), minutes: Math.max(1, Math.round(w)), done });
      walkMinutes += w; metres += rem;
      clock += w * 60000;
      const arrive = round5(new Date(clock));
      if (s.detour) {
        if (!done) {
          rows.push({ type: 'detour', id: detour?.id || s.id, name: s.n, kind: detour?.kind || 'toilet', arrive: hm(arrive), minutes: detour?.dwellMin || 0, done: false });
          stayMinutes += detour?.dwellMin || 0;
          clock += (detour?.dwellMin || 0) * 60000;
        }
      } else {
        rows.push({ type: 'stop', id: s.id, name: s.n, arrive: done ? 'Visited' : hm(arrive), minutes: done ? 0 : (s.m || 0), mode: 'outside', todo: todoOf(s), openAtArrival: null, hoursToday: null, warning: null, done });
        if (!done) { stayMinutes += s.m || 0; clock += (s.m || 0) * 60000; }
      }
      if (t.venue && i === t.brAfter && !done) {
        const bArrive = round5(new Date(clock));
        const h = Vv?.hoursAt?.(t.venue, bArrive);
        rows.push({ type: 'break', venueId: t.venue.id, name: t.venue.n, band: t.venue.band || '', arrive: hm(bArrive), minutes: t.brMinutes || 30, hoursToday: h?.text || 'hours not known', partner: !!t.venue.partner, kind: t.brKind || 'lunch' });
        stayMinutes += t.brMinutes || 30;
        clock += (t.brMinutes || 30) * 60000;
      }
    }
    // Session 13: the return leg of a circular walk is part of the itinerary.
    let returnMin = 0;
    if (t.loop && t.returnLeg) {
      const w = walkMin(t.returnLeg.len);
      walkMinutes += w; metres += t.returnLeg.len;
      clock += w * 60000;
      returnMin = Math.max(1, Math.round(w));
      rows.push({ type: 'return', to: t.startLabel || 'the start', arrive: hm(round5(new Date(clock))), minutes: returnMin });
    }
    const totalMinutes = Math.round(walkMinutes + stayMinutes);
    const endsAtDate = round5(new Date(start.getTime() + totalMinutes * 60000));
    const endsAt = hm(endsAtDate);
    return {
      rows,
      totals: { walkMinutes: Math.round(walkMinutes), metres: Math.round(metres), stayMinutes: Math.round(stayMinutes), totalMinutes, endsAt, endsAtDate, returnMin },
      started: walk.leg > 0 || walk.d > 0
    };
  }

  // End-of-walk summary (session 06 item 1): visited stops, distance walked,
  // elapsed time and Hannah's favourite fact from the stops visited.
  function walkSummary() {
    if (!trail) return null;
    const t = trail;
    const visited = [], skippedNames = [];
    t.stops.forEach((id, i) => {
      if (id === '__detour__') return;
      if (skipped.has(i)) skippedNames.push(byId[id].n);
      else if (i < walk.leg) visited.push(byId[id]);
    });
    let metres = 0;
    for (let i = 0; i < Math.min(walk.leg, t.legs.length); i++) metres += t.legs[i].len;
    if (t.loop && t.returnLeg && walk.leg >= t.stops.length) metres += t.returnLeg.len;
    const end = nowDate().getTime();
    const start = walk.startedAt || end;
    const minutes = Math.max(1, Math.round((end - start) / 60000));
    let fact = null;
    try {
      const F = window.AurumFacts;
      if (F?.ready?.() && F.favouriteFor) fact = F.favouriteFor(visited.map((s) => s.id), { theme: window.AurumStore?.theme || 'surprise' });
    } catch (e) {}
    if (!fact && visited.length) {
      const s = visited[0];
      const first = String(s.s || '').split(/(?<=[.!?])\s/)[0];
      fact = { title: s.n, fact: first.length > 160 ? first.slice(0, 157).replace(/\s+\S*$/, '') + '…' : first };
    }
    return {
      title: t.title, visited, skipped: skippedNames, total: t.stops.length,
      distanceM: Math.round(metres), minutes, fact,
      venue: t.venue ? t.venue.n : null
    };
  }

  // Map thumbnail for the end-of-walk card and Share image: route polyline
  // with numbered stops, drawn on a canvas so it works offline.
  function walkThumb(w = 600, h = 300) {
    if (!trail) return null;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) return null;
    const css = getComputedStyle(document.documentElement);
    const brand = css.getPropertyValue('--brand').trim() || '#172D50';
    const accent = css.getPropertyValue('--accent').trim() || '#1f8a96';
    const gold = css.getPropertyValue('--gold').trim() || '#c9a227';
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, w, h);
    const pts = [];
    trail.legs.forEach((L) => (L.pts || []).forEach((p) => pts.push(p)));
    trail.stops.forEach((id) => pts.push(byId[id]));
    if (trail.origin) pts.push(trail.origin);
    if (!pts.length) return c;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const p of pts) { minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat); minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng); }
    const pad = 34;
    const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const spanX = Math.max(1e-6, (maxLng - minLng) * kx), spanY = Math.max(1e-6, maxLat - minLat);
    const sc = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const ox = (w - spanX * sc) / 2, oy = (h - spanY * sc) / 2;
    const xy = (p) => [ox + (p.lng - minLng) * kx * sc, oy + (maxLat - p.lat) * sc];
    g.lineCap = 'round'; g.lineJoin = 'round';
    trail.legs.forEach((L, i) => {
      if (!L.pts || L.pts.length < 2) return;
      g.beginPath();
      L.pts.forEach((p, j) => { const [x, y] = xy(p); if (j) g.lineTo(x, y); else g.moveTo(x, y); });
      g.strokeStyle = i < walk.leg ? '#9aa1a7' : accent;
      g.lineWidth = 6;
      g.stroke();
    });
    trail.stops.forEach((id, i) => {
      const s = byId[id];
      if (s.detour) return;
      const [x, y] = xy(s);
      const done = i < walk.leg && !skipped.has(i);
      g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2);
      g.fillStyle = done ? brand : '#ffffff';
      g.fill();
      g.lineWidth = 3; g.strokeStyle = done ? brand : accent; g.stroke();
      g.fillStyle = done ? '#ffffff' : brand;
      g.font = '700 14px Inter, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i + 1), x, y + 0.5);
    });
    if (trail.loop && trail.origin) {
      const [x, y] = xy(trail.origin);
      g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2);
      g.fillStyle = brand; g.fill();
      g.lineWidth = 3; g.strokeStyle = gold; g.stroke();
      g.fillStyle = '#ffffff';
      g.font = '700 14px Inter, Arial, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('⚑', x, y + 0.5);
    }
    g.fillStyle = gold; g.fillRect(0, h - 6, w, 6);
    return c;
  }

  // ---- Session 14: temporary detour stop (toilet, cash, water, food...) ----
  // A detour is a temporary stop inserted before the next stop. It is not a
  // POI: it has no story, no arrival card, and does not count in progress.
  let detour = null;
  let detourPaused = false;

  function detourDwell(kind) {
    if (kind === 'toilet') return 5;
    if (kind === 'cash') return 3;
    if (kind === 'water') return 2;
    if (kind === 'pharmacy') return 10;
    if (kind === 'food' || kind === 'coffee') return 20;
    if (kind === 'shelter') return 0;
    return 5;
  }
  function detourDwellFor(kind, place) {
    if (kind === 'toilet') {
      if (place && (place.kind === 'cafe' || place.kind === 'shop')) return 10;
      return 5;
    }
    if (kind === 'food' || kind === 'coffee') {
      const k = place?.kind === 'cafe' ? 'cafe' : 'lunch';
      return BREAK_MIN[k] || 20;
    }
    return detourDwell(kind);
  }

  async function startDetour(kind, place, opts = {}) {
    if (!place || place.lat == null) return { ok: false, error: 'No place.' };
    const dwellMin = opts.dwellMin != null ? opts.dwellMin : detourDwellFor(kind, place);
    const origin = walkStart();
    if (!trail || walk.leg >= trail.stops.length) {
      const target = { id: '__detour__', n: place.name, lat: place.lat, lng: place.lng, t: ['detour'], m: 0, p: 0, a: 'detour', s: '', zone: 'centre', layer: 1, detour: true };
      const prevById = byId.__detour__;
      byId.__detour__ = target;
      const ok = await applyTrail({ title: 'To ' + place.name, stops: ['__detour__'], fixed: 1, br: null }, true);
      if (!ok) { if (prevById) byId.__detour__ = prevById; else delete byId.__detour__; return { ok: false, error: lastApplyError || 'Could not plan a route.' }; }
      detour = { kind, id: place.id, name: place.name, lat: place.lat, lng: place.lng, dwellMin, stopIndex: 0, arrived: false, pausedAt: 0, oneOff: true };
      trail.detour = detour;
      walk.run = true;
      drawRoute(); drawPins();
      window.AurumUI?.renderTrail?.();
      window.AurumUI?.status?.();
      saveWalk();
      return { ok: true, addedMin: 0, oneOff: true, next: null, place };
    }
    const prevTrail = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevById = byId.__detour__;
    const target = { id: '__detour__', n: place.name, lat: place.lat, lng: place.lng, t: ['detour'], m: 0, p: 0, a: 'detour', s: '', zone: 'centre', layer: 1, detour: true };
    byId.__detour__ = target;
    const stops = [...trail.stops.slice(0, walk.leg), '__detour__', ...trail.stops.slice(walk.leg)];
    const ok = await applyTrail({
      title: trail.title, stops, fixed: 1, noReverse: true, preset: trail.preset ? 1 : 0, edited: true,
      venueId: trail.venue?.id || null, brAfter: trail.brAfter, brMinutes: trail.brMinutes,
      loop: trail.loop, plan: trail.plan, start: trail.plan?.start || (trail.startLabel ? { label: trail.startLabel, lat: trail.origin.lat, lng: trail.origin.lng, kind: trail.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) {
      if (prevById) byId.__detour__ = prevById; else delete byId.__detour__;
      return { ok: false, error: lastApplyError || 'Could not add the detour.' };
    }
    trail.origin = prevTrail.origin || trail.origin;
    walk.leg = prevLeg;
    walk.run = prevRun;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prevTrail.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    detour = { kind, id: place.id, name: place.name, lat: place.lat, lng: place.lng, dwellMin, stopIndex: walk.leg, arrived: false, pausedAt: 0, oneOff: false };
    trail.detour = detour;
    recalcDetourArrivals();
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    const next = walk.leg + 1 < trail.stops.length ? byId[trail.stops[walk.leg + 1]] : null;
    const addedMin = Math.max(0, Math.round((trail.mins || 0) - (prevTrail.mins || 0)));
    return { ok: true, addedMin, next, place, warnings: detourWarnings() };
  }

  function recalcDetourArrivals() {
    if (!trail || !detour) return;
    const t = trail;
    let clock = nowDate().getTime();
    const arrivals = [];
    for (let i = 0; i < t.stops.length; i++) {
      const s = byId[t.stops[i]];
      const L = t.legs[i];
      const w = walkMin(L.len) * (s.steep ? 1.25 : 1);
      clock += w * 60000;
      arrivals.push(new Date(clock));
      clock += (s.m || 0) * 60000;
      if (i === detour.stopIndex) clock += (detour.dwellMin || 0) * 60000;
    }
    t.arrivals = arrivals;
    t.mins = Math.max(15, Math.round((clock - nowDate().getTime()) / 60000 / 5) * 5);
  }

  function detourWarnings() {
    const out = [];
    if (!trail || !detour) return out;
    const t = trail;
    const it = itinerary();
    if (it && it.totals.totalMinutes > 240) out.push('The walk is now over 4 hours.');
    if (t.venue && t.brAfter >= 0 && t.arrivals?.[t.brAfter]) {
      const h = window.AurumVenues?.hoursAt?.(t.venue, t.arrivals[t.brAfter]);
      if (h && h.open === false) out.push(`${t.venue.n} will be closed by the time you get there.`);
    }
    return out;
  }

  function arriveDetour() {
    if (!detour) return;
    detour.arrived = true;
    detour.pausedAt = nowDate().getTime();
    detourPaused = true;
    walk.run = false;
    walk.d = 0;
    window.AurumNav?.onArrive(walk.leg, 'detour');
    drawRoute(); drawPins();
    saveWalk();
    window.AurumUI?.detourArrive?.(detour);
  }

  async function resumeDetour(via) {
    if (!detour) return false;
    detourPaused = false;
    const pauseSec = detour.pausedAt ? Math.max(0, Math.round((nowDate().getTime() - detour.pausedAt) / 1000)) : 0;
    try { window.AurumTelemetry?.log('detour', { action: via === 'auto' ? 'resume_auto' : 'resume_tap', kind: detour.kind, pauseSec }); } catch (e) {}
    const idx = detour.stopIndex;
    const oneOff = detour.oneOff;
    const prevById = byId.__detour__;
    const prevDetour = detour;
    detour = null;
    if (trail) delete trail.detour;
    if (oneOff) { stopWalk(); return true; }
    const stops = trail.stops.filter((_, i) => i !== idx);
    if (!stops.length) { stopWalk(); return true; }
    const prevTrail = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevVenue = prevTrail.venue, prevBrAfter = prevTrail.brAfter, prevBrMinutes = prevTrail.brMinutes;
    const prevOrigin = prevTrail.origin;
    const ok = await applyTrail({
      title: prevTrail.title, stops, fixed: 1, preset: prevTrail.preset ? 1 : 0, edited: true,
      venueId: prevVenue?.id || null, brAfter: prevBrAfter, brMinutes: prevBrMinutes,
      loop: prevTrail.loop, plan: prevTrail.plan, start: prevTrail.plan?.start || (prevTrail.startLabel ? { label: prevTrail.startLabel, lat: prevOrigin.lat, lng: prevOrigin.lng, kind: prevTrail.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) { if (prevById) byId.__detour__ = prevById; detour = prevDetour; return false; }
    trail.origin = prevOrigin || trail.origin;
    walk.leg = Math.min(prevLeg, trail.stops.length);
    walk.run = prevRun && walk.leg < trail.stops.length;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prevTrail.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  async function skipDetour() {
    if (!detour) return false;
    const d = detour;
    try { window.AurumTelemetry?.log('detour', { action: 'skip', kind: d.kind, pauseSec: d.pausedAt ? Math.max(0, Math.round((nowDate().getTime() - d.pausedAt) / 1000)) : 0 }); } catch (e) {}
    const idx = d.stopIndex;
    const oneOff = d.oneOff;
    const prevById = byId.__detour__;
    detour = null; detourPaused = false;
    if (trail) delete trail.detour;
    if (oneOff) { stopWalk(); return true; }
    const stops = trail.stops.filter((_, i) => i !== idx);
    if (!stops.length) { stopWalk(); return true; }
    const prevTrail = trail;
    const prevLeg = walk.leg, prevRun = walk.run, prevStarted = walk.startedAt || 0;
    const prevSkipped = new Set(skipped);
    const prevVenue = prevTrail.venue, prevBrAfter = prevTrail.brAfter, prevBrMinutes = prevTrail.brMinutes;
    const prevOrigin = prevTrail.origin;
    const ok = await applyTrail({
      title: prevTrail.title, stops, fixed: 1, preset: prevTrail.preset ? 1 : 0, edited: true,
      venueId: prevVenue?.id || null, brAfter: prevBrAfter, brMinutes: prevBrMinutes,
      loop: prevTrail.loop, plan: prevTrail.plan, start: prevTrail.plan?.start || (prevTrail.startLabel ? { label: prevTrail.startLabel, lat: prevOrigin.lat, lng: prevOrigin.lng, kind: prevTrail.startKind || 'station' } : undefined)
    }, true);
    if (!ok || !trail) { if (prevById) byId.__detour__ = prevById; detour = d; return false; }
    trail.origin = prevOrigin || trail.origin;
    walk.leg = Math.min(prevLeg, trail.stops.length);
    walk.run = prevRun && walk.leg < trail.stops.length;
    walk.startedAt = prevStarted;
    skipped = new Set();
    prevSkipped.forEach((i) => {
      const id = prevTrail.stops[i];
      const ni = trail.stops.indexOf(id);
      if (ni >= 0 && ni < walk.leg) skipped.add(ni);
    });
    drawRoute(); drawPins();
    window.AurumUI?.renderTrail?.();
    window.AurumUI?.status?.();
    saveWalk();
    return true;
  }

  function checkDetourProximity() {
    if (!detour || !trail) return;
    const d = dist(me, detour);
    if (!detour.arrived && d <= 25) { arriveDetour(); return; }
    if (detour.arrived && detourPaused && d >= 60) { resumeDetour('auto'); }
  }

  // Expose
  window.AurumMap = {
    map, byId, S, V, START, STATION_ID, isStationQuery, dist, fmt, km, walkMin, estWalkMinutes, trimToBudget, esc, normId, itinerary, walkSummary, walkThumb, nowDate, hm, londonDate, breakKindFor, BREAK_MIN, isTeaOnly, isTeaTime, distLabel, FAR_WALK_M, FAR_BATH_M,
    WALK_RESTORE_MS, STARTS, startById, defaultLoop, planDate, fromLondon, sunsetHm, sunsetDate, endsAfterDark, setLoop, startFromHere, checkReturnArrival,
    get lastApplyError() { return lastApplyError; },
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
    applyTrail, guideTo, drawPins, drawRoute, fitTrail, toggleWalk, continueWalk, stopWalk, moveMe, osrmTable, walkStart,
    revealVenues() { venueReveal = true; drawPins(); },
    manualArrive, rerouteFromHere, addToWalk, restoreWalk, saveWalk, isPreview,
    editTrail, removeStop, skipCurrent, undoEdit, startDetour, skipDetour, resumeDetour, arriveDetour, detourDwellFor,
    reorderStop, applyOrder, moveBreak, bestOrder, isLockedRow, walkWarnings,
    get detour() { return detour; },
    get detourPaused() { return detourPaused; },
    setDetour(d) { detour = d || null; detourPaused = !!(d && d.arrived); if (trail) trail.detour = detour; },
    get selected() { return selected; },
    setSelected(sel) { selected = sel || null; drawPins(); },
    setFollow(v) { follow = v; },
    get follow() { return follow; },
    centreOnMe() {
      if (window.AurumUIEnsureGpsExplained) window.AurumUIEnsureGpsExplained(); else startGps();
      refreshPosition();
      map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
      follow = true;
      syncMapBtn();
      if (!gpsFixed) window.AurumUI?.banner?.('Finding you…', 'GPS fix takes a few seconds — keep Location on');
    },
    // Location lock toggle (top-right icon): on = map follows you, off = free pan
    toggleLock() {
      follow = !follow;
      if (follow) {
        if (window.AurumUIEnsureGpsExplained) window.AurumUIEnsureGpsExplained(); else startGps();
        refreshPosition();
        map.setView([me.lat, me.lng], Math.max(map.getZoom(), 16));
        if (!gpsFixed) window.AurumUI?.banner?.('Finding you…', 'GPS fix takes a few seconds — keep Location on');
      }
      syncMapBtn();
      return follow;
    }
  };

  // Map button (zoom buttons are Leaflet's own)
  document.addEventListener('DOMContentLoaded', () => {
    $('mapBtn')?.addEventListener('click', () => {
      window.AurumMap.centreOnMe();
      syncMapBtn();
    });
    syncMapBtn();
  });
})();
