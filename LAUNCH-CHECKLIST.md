# Launch checklist — free services and licences to review before commercial launch

Hannah (Aurum) currently runs on free tiers, community servers and open data. Before the app goes
commercial, every item below needs a decision: keep (and pay), self-host, or replace. Tick each one
off and record the decision and date.

**Standing rule (AGENTS.md):** whenever you add or rely on a free, community or trial service, add it
to this file in the same commit.

---

## 1. Walking routes — FOSSGIS OSRM (free community server)

- **What it is:** The public OSRM foot-routing demo at `routing.openstreetmap.de/routed-foot` (run by
  FOSSGIS e.V., a German non-profit). Used for every walk leg, the distance table and direct guidance.
- **Where used:** `js/map.js` — `osrmFetch()` (line ~222), `osrmLeg()` (~248), `osrmRoute()` (~267),
  `osrmTable()` (~305), called from `applyTrail()`, `guideTo()`, `fillGaps()` and `nnOrder()`.
- **Why review:** It is a free demo server with no commercial SLA. Its usage policy asks heavy users
  to move to their own instance; a commercial app with many walkers will exceed fair use and could be
  blocked without notice. Requests are already serialised to ≤1/s.
- **Likely paid / self-hosted option:** Self-host OSRM (open source, BSD-2) on a small VPS with the
  Geofabrik UK OSM extract, or a commercial routing API (e.g. OpenRouteService, Mapbox, GraphHopper).
  Budget: one small VPS (~£5–15/month) covers a launch-scale app.

## 2. Map tiles — CARTO basemaps

- **What it is:** CARTO Positron GL style (`basemaps.cartocdn.com/gl/positron-gl-style/style.json`)
  rendered through MapLibre, plus the OSM raster fallback (`tile.openstreetmap.org`).
- **Where used:** `js/map.js` — `addGlLayer()` (line ~64, CARTO style URL) and `osmTiles` (line ~46,
  OSM raster fallback).
- **Why review:** CARTO's free basemap tier is intended for non-commercial / low-volume use and its
  terms and usage limits must be checked for a commercial app. The OSM tile server
  (`tile.openstreetmap.org`) explicitly forbids heavy or commercial use.
- **Likely paid / self-hosted option:** CARTO paid plan, MapTiler / Mapbox / Stadia Maps paid tier, or
  self-hosted tiles (e.g. OpenMapTiles + a tile server). Budget: ~£15–50/month at launch scale.

## 3. Map data attribution — OpenStreetMap

- **What it is:** The `© OpenStreetMap contributors` credit (ODbL licence).
- **Where used:** `js/map.js` line ~47 (Leaflet attribution) and the `.attrib` element in
  `index.html` / `styles.css`; also the OSM-derived `data/amenities.json` and `js/facts.json`.
- **Why review:** The credit **must stay visible** on the map screen in every theme and in pocket
  mode's underlying map. ODbL also requires share-alike for derived databases — check how that applies
  to `amenities.json` and `facts.json` if they are redistributed.
- **Likely paid / self-hosted option:** No payment needed — keep the credit visible and document the
  ODbL obligations. If tiles are self-hosted, the credit still stays.

## 4. Gemini API — tier and data use

- **What it is:** Google Gemini text models (`gemini-3.5-flash-lite` → `gemini-3.8-flash` fallback)
  and Gemini Live (`gemini-4-live`) for voice, chat, walk building, photo Q&A and translation.
- **Where used:** `api/_lib.js` (`geminiText()`), `api/chat.js`, `api/live-token.js`, `api/photo.js`,
  `api/translate.js`. Key lives only in Vercel env (`GEMINI_API_KEY`).
- **Why review:** Check which tier the key is on. Free-tier terms on data use and rate limits may not
  suit a commercial app that records visitors' voices and sends photos. Free-tier Live concurrency is
  only ~3–5 sessions per project.
- **Likely paid / self-hosted option:** Move the key to the paid Gemini API tier (pay-as-you-go)
  before launch; review Google's data-processing terms and add a privacy notice for voice/photo data.

## 5. Hosting — Vercel

- **What it is:** Vercel Hobby (free) plan hosting the static PWA and the `/api/*` serverless
  functions (region `lhr1`).
- **Where used:** `vercel.json`, `api/*.js`, the whole static site.
- **Why review:** The Vercel Hobby plan is for non-commercial use. A commercial launch needs a paid
  plan (Pro) and a check of function duration/bandwidth limits.
- **Likely paid / self-hosted option:** Vercel Pro (~$20/user/month) or another host (Netlify,
  Cloudflare Pages + Workers, a VPS).

## 6. Photos and images — licences and credits

- **What it is:** 18 Wikimedia Commons photos of Bath landmarks (in `js/data.js` `p` fields and
  precached in `sw.js`), the user-provided logo (`img/logo.png`), the guide photo (`img/guide*.jpg`),
  and the app icons (`icons/`).
- **Where used:** `js/data.js` (photo URLs), `sw.js` (precache list), `index.html` (logo/guide),
  `manifest.webmanifest` (icons).
- **Why review:** Each Wikimedia photo has its own licence (CC BY-SA, CC BY, public domain) and
  requires the author credit and licence link. Check each one and add credits to the story card or an
  "About / Credits" screen. Confirm the logo and guide photo are owned or licensed for commercial use.
- **Likely paid / self-hosted option:** Keep the free photos with correct credits, or commission /
  license replacement photography. Self-host the images (already precached) to avoid hotlinking.

## 7. Diagnostics — GDPR-SENSITIVE logging

- **What it is:** Local-only field diagnostics (`js/telemetry.js`) currently in FULL mode while only
  Mac tests. Every sensitive capture is marked `// GDPR-SENSITIVE:`.
- **Where used:** `js/telemetry.js` (coarse location, precise GPS every 5 s, device detail),
  `js/live.js` (visitor + Hannah transcripts, tool args/results), `js/app.js` (typed chat, photo
  question text). Run `grep -rn "GDPR-SENSITIVE" js/` to list them all.
- **Why review:** Before public launch, delete every marked block (the grep must return nothing), keep
  only timings/statuses/probes/milestones, add the privacy notice + opt-out toggle, and re-test. Any
  stats kept must move to the server behind a "Help improve Hannah?" opt-in pop-up that sends only the
  place and the question — nothing personal.
- **Likely paid / self-hosted option:** No payment — a code-removal task plus a privacy notice. If
  server-side stats are wanted, a small self-hosted endpoint or privacy-friendly analytics.

## 8. Fonts and libraries

- **What it is:** Inter and Outfit web fonts (Google Fonts CDN), Leaflet 1.9.4, MapLibre GL 4.7.1,
  leaflet-maplibre-gl 0.1.3, `@google/genai` 1.52.0, Cupertino Pane 1.5.4 (MIT, bottom sheet ? session 12) (vendored in `vendor/`).
- **Where used:** `index.html` lines 16–24 (Google Fonts links); `vendor/` (all libraries vendored
  locally and precached by `sw.js`).
- **Why review:** Confirm the licences (Leaflet BSD-2, MapLibre BSD-3, leaflet-maplibre-gl MIT, Cupertino Pane MIT,
  `@google/genai` Apache-2.0, Inter SIL OFL, Outfit SIL OFL) — these are usually fine with credit.
  Google Fonts is a free CDN; for a commercial app, self-host the fonts to avoid a third-party request
  and any GDPR question about Google Fonts.
- **Likely paid / self-hosted option:** Self-host the two font families (free, OFL) in `vendor/fonts/`
  and add a `LICENSES` / credits note. No payment needed.

## 9. Other free services found in the code

- **Overpass API** (`overpass-api.de`, `overpass.kumi.systems`, `overpass.private.coffee`) — used only
  by the laptop build script `scripts/amenities/fetch.mjs` to build `data/amenities.json`; not called
  by the app at runtime. Check each mirror's usage policy if the script is run often; the built JSON is
  OSM data (ODbL, see item 3).
- **Google Maps links** (`www.google.com/maps/search/...`) — opened by the `open_in_maps` tool and
  venue cards. Free deep links; no API key. Check Google's terms for linking from a commercial app.
- **Wikimedia upload/thumb hosts** (`upload.wikimedia.org`, `thumb.wikimedia.org`) — photo hotlinks
  (see item 6); self-host to avoid hotlinking.
- **OpenStreetMap website** (`www.openstreetmap.org`) — attribution link only.

## 10. Session 14 data ? toilets, nearby places, venue diet/dogs/toilets

- **js/toilets.json** ? built by `scripts/build-toilets.mjs` from `toilets-input.csv` (council list + Mac's local knowledge) and OpenStreetMap (Nominatim/Overpass, ODbL). Re-run by hand; phones never call Overpass or Nominatim.
- **js/nearby-places.json** ? built by `scripts/import-osm-nearby.mjs` from OpenStreetMap (Overpass/Nominatim, ODbL) plus fixed places (Bath Spa station, bus station, RUH A&E, police station). Re-run by hand.
- **Venue columns** `diet`, `dogs`, `toilets` ? from each venue's own site/menu; blank means unknown, never yes. `checked_date` updated when a row changes.
- **OSM credit** ? already on the map and in Settings; keep it visible.

## 11. Nominatim address search (session 13)
- "Search an address (hotel)" in the Plan a walk for later sheet calls `https://nominatim.openstreetmap.org/search` (OpenStreetMap Nominatim, ODbL data, usage policy: max 1 request/second, proper User-Agent/Referer, attribution line shown in the sheet).
- Free public service with a usage policy; no key. Review before commercial launch: rate limits, caching rules, or switch to a paid geocoder (e.g. Mapbox/Google) if volume grows.
- Only that a search happened is logged (never the text).
