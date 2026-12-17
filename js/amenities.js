/* Hannah — practical amenities layer (session 06 item 2).
   Loads data/amenities.json (built by scripts/amenities/fetch.mjs from
   OpenStreetMap): toilets, drinking water, benches, pharmacies, taxi ranks,
   step-free entrances. Exposes window.AurumAmenities. */
(function () {
  'use strict';
  let items = null;
  let meta = null;
  let loadPromise = null;

  const KINDS = {
    toilets: 'toilets',
    drinking_water: 'drinking water',
    benches: 'benches',
    pharmacy: 'pharmacies',
    taxi: 'taxi ranks',
    step_free_entrance: 'step-free entrances'
  };
  const ALIAS = {
    toilet: 'toilets', wc: 'toilets', loo: 'toilets', restroom: 'toilets', bathroom: 'toilets',
    water: 'drinking_water', fountain: 'drinking_water', tap: 'drinking_water',
    bench: 'benches', seat: 'benches', seating: 'benches',
    pharmacies: 'pharmacy', chemist: 'pharmacy', chemist_shop: 'pharmacy',
    taxis: 'taxi', taxi_rank: 'taxi', cab: 'taxi',
    step_free: 'step_free_entrance', entrance: 'step_free_entrance', accessible: 'step_free_entrance'
  };

  function load() {
    if (items) return Promise.resolve(items);
    if (!loadPromise) {
      loadPromise = fetch('/data/amenities.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          meta = j && typeof j === 'object' ? { generated: j.generated, source: j.source, counts: j.counts } : null;
          items = Array.isArray(j?.items) ? j.items : (Array.isArray(j) ? j : []);
          return items;
        })
        .catch(() => { items = []; return items; });
    }
    return loadPromise;
  }
  function ready() { return !!items; }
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
  // Nearest items of a kind to `me`, with distance (m) and compass direction.
  function nearby(me, kind, limit = 3) {
    const k = normKind(kind);
    if (!items || !me || !k) return [];
    return items
      .filter((x) => x.kind === k)
      .map((x) => ({ ...x, distM: Math.round(hav(me, x)), dir: compass(bearing(me, x)) }))
      .sort((a, b) => a.distM - b.distM)
      .slice(0, limit);
  }
  function describe(x) {
    const bits = [];
    if (x.n) bits.push(x.n);
    bits.push(`${x.distM} m ${x.dir}`);
    if (x.wheelchair === 'yes') bits.push('wheelchair accessible');
    else if (x.wheelchair === 'no') bits.push('not wheelchair accessible');
    else if (x.wheelchair === 'limited') bits.push('limited wheelchair access');
    if (x.opening) bits.push(`hours: ${x.opening}`);
    if (x.fee === 'yes') bits.push('fee');
    else if (x.fee === 'no') bits.push('free');
    return bits.join(', ');
  }
  function label(kind) { return KINDS[normKind(kind)] || String(kind || ''); }

  window.AurumAmenities = { load, ready, all, nearby, describe, label, normKind, KINDS, meta: () => meta };
})();
