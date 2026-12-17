# Hannah — AI guide to Bath (project notes)

Read this + HANDOVER.md first every session. Don't scan the whole project.

## What the app is
Installable PWA: AI walking-tour guide "Hannah" for Bath, UK. Real map (Leaflet +
MapLibre/OSM), GPS-triggered stop notifications, hands-free voice calls (Gemini
Live), typed chat sharing one memory, photo Q&A, 93 layered POIs, 20 preset
walks + AI-built walks, 4 styles / 3 text sizes / 10 guide languages.
Audience: older + international tourists. Minimal icon-only UI over full-screen map.

## Run / build / deploy
- Local: `npm run dev` (serves :3000). No build step — static files + Vercel functions.
- Deploy: `git push origin main` → Vercel auto-deploys (~60–90s). Repo:
  `apollocreativelab-web/Aurum-AI-Guide`, prod `aurum-ai-guide.vercel.app`.
- **Every deploy: run `node scripts/bump.mjs`** — bumps `CACHE` in sw.js, every `?v=` in index.html/sw.js/live.js and `window.AurumVersion` in app.js together (shown at bottom of Settings).
- Verify live by fetching `/sw.js` + changed asset; edge cache for `/index.html` can lag minutes.
- Syntax-check changed JS: `node --check <file>`.

## Environment variables (names only — values live in Vercel only)
- `GEMINI_API_KEY` (required). (`ELEVENLABS_*` / `GEMINI_TTS_VOICE` are no longer used — `api/tts.js` removed in session 04.)

## Architecture (data flow)
- GPS watch → arrival (radius clamp(accuracy×1.2, 30, 60)m; any later stop counts, passed ones marked skipped) → ringing pill → answer → Gemini Live session speaks story. Arrival keeps `walk.run=true` on real GPS (pause is user-only; demo `?demo=1` pauses at stops). Walk persists in `localStorage 'aurum-walk'` (<8h) and restores on load. Location denied/unavailable → next-stop card shows "I'm at [stop]" manual arrival; simulation only with `?demo=1`. >5 km from Bath Abbey → preview planned from Bath Spa station. GPS starts after the start-page tap (or at once if already granted).
- Voice: browser mic (AudioWorklet, 16kHz PCM) → Live API → 24kHz PCM → hidden `<audio>` element.
- Text chat + walk building + photos: `/api/chat`, `/api/photo` (Gemini text models).
- Live tools (function calling): `show_walk`, `guide_to_place`, `open_place`, `clear_walk`,
  `get_my_surroundings`, `search_facts`, `set_theme`, `find_food`, `open_in_maps`, `end_call`, `walk_control`, `find_nearby`
  executed client-side against `AurumMap`/`AurumUI`/`AurumFacts`/`AurumVenues`/`AurumAmenities`; results returned to model.
  Tool declarations MUST be mirrored in `api/live-token.js` (locked setup) — see Gotchas.
  `open_place` falls back to a venue lookup; `open_in_maps` opens a Google Maps search for places not in the guide.
  `end_call` closes the call after the goodbye audio finishes; `walk_control` (pause/resume/skip_next/reroute_from_here/end_walk/next_stop_info) drives `AurumMap`.
  `find_nearby(kind)` returns the nearest 3 toilets/drinking_water/benches/pharmacy/taxi/step_free_entrance from `data/amenities.json` (session 06 item 2). `guide_to_place` with "Bath Spa station" routes to the synthetic `byId.bathspa` target (the walk start, not one of the 93 POIs).
- End-of-walk card (v155, session 06 item 1): `walk.startedAt` (persisted in `aurum-walk`) + `AurumMap.walkSummary()` + `AurumMap.walkThumb()` (canvas route thumbnail, offline). Modal `#walkEnd` shows walk name, stops visited/skipped, distance, time, thumbnail, "Hannah's favourite fact from your walk" (`AurumFacts.favouriteFor(visitedIds, {theme})`), Share (Web Share API image → text → download+copy), Rate the walk (1–5 stars + optional comment → telemetry `walk_rated`, comment GDPR-SENSITIVE), Plan another walk. Shown once per trail when the last stop is done (closing the last story card, Finish walk, `walk_control skip_next` to the end, call `continueWalk`, or a call ending after the last stop). In a call at the last stop, `endOfWalkNote()` in `call.js` asks Hannah to say a short goodbye with the same content and call `end_call`. Milestones `walk-complete`, `walk-shared`.
- Practical help (v156, session 06 item 2): `data/amenities.json` built by `scripts/amenities/fetch.mjs` (Overpass API, Bath centre bbox; toilets, drinking water, benches, pharmacies, taxi ranks, step-free entrances; OSM ODbL) → `js/amenities.js` (`window.AurumAmenities`: lazy load, `nearby(me, kind, limit)` with distance + compass, `describe`, `label`, `normKind`), precached by SW. Offline chat `offlinePractical()` in app.js answers toilets/water/benches/pharmacy/taxi/step-free/cafés/way back to the station; `findPlace`/`findPlaceByName` map station/train/railway queries to `byId.bathspa`.
- Voice call reliability (v153, session 04): `resumeHandle` is cleared on `stop()`/`resetCall()` so a new call never resumes the old conversation (only reconnects inside the same call use it). `AurumLive.start()` returns `{ok, reason}` (`mic-denied`/`mic-missing`/`token`/`network`/`quota`); `call.js` stops retrying on mic/quota with a clear banner, retries network with backoff 2/4/8/16/30 s max 6 ("Weak signal — still trying… Try N of 6"), then "Couldn't reach Hannah". `scheduleReconnect` uses the same backoff. Mic button in Live mode calls `AurumLive.interrupt()` (drops the rest of the answer, clears buffer, listens). Idle check: 45 s quiet → Hannah asks "Are you still there?"; 5 s after her question finishes with no visitor speech → she says "I'll let you explore — I'll call you at the next stop" and calls `end_call`; 45-minute hard cap. `IDLE_ASK_MS`/`IDLE_ANSWER_MS`/`CALL_MAX_MS` at top of `call.js`; milestones `call-idle-hangup`, `call-ended` (reason idle/cap), `call-failed`. After a stop call ends, `afterStopCall()` resumes the walk and shows "When you're ready, head towards X — About N min walk". `show_walk` takes `end_with` (coffee/food/wine/null) and the prompt asks duration first. `/api/live-token` accepts `{lang}` and locks the matching BCP-47 `languageCode` (en-GB, de-DE, fr-FR, es-ES, it-IT, nl-NL, pl-PL, zh-CN, ja-JP, ko-KR); the client sends `store.lang` and reuses a prefetched token only for the same language. If the model ignores `languageCode`, the prompt line "Always reply in X" still applies. Under Live, chat shows only transcripts (no canned text pushed). The Live prompt lists the 25 nearest landmarks with distance and compass direction, refreshed at each stop. Mic worklet posts 40 ms packets (640 samples at 16 kHz), averages samples before decimating, and keeps a fractional index across quanta (~25 messages/s). `scripts/check-text.mjs` (`npm run check-text`, pre-commit hook) fails on `??` or ` ? ` inside JS string literals.
- One shared conversation memory (`localStorage 'aurum-memory'`, last 60 msgs);
  voice transcriptions + typed chat both feed it. Position captured once per conversation.
- Routing: OSRM foot profile per leg via FOSSGIS (`routing.openstreetmap.de/routed-foot`, serialised ≤1 req/s — the public demo server ignores the profile and serves car routes); walks always start at current GPS (`walkStart()`). 8s fetch timeout → straight-line fallback flagged `trail.approx`.
- Offline design (v112–v113, weak-signal session): map/GPS/walks/arrivals/stories are fully local. Chat/build/intake/voice-turn/translate: `navigator.onLine` pre-check → instant `local()`/`offline()` fallbacks; online build/intake/voice/translate cap at 25s (server Lite+Flash can take ~24s), build button shows "Still planning…" at 8s; `ask()` stream has an 8s idle timeout (keeps streamed text + "connection dropped" note). Arrival offline shows the story card + "Hannah will join when you have signal" (no ringing wait). Live retries cap at ~20s → "No signal here. Tap to try again". Call icon greys out offline with tooltip "No signal — wait for network to call Hannah"; pill shows "Weak signal" chip on drops/downlink<0.6. `?debug=1` shows a pending-request overlay (app.js fetch wrapper). New SW taking control reloads quietly when idle, else banner "Hannah has been updated — Tap to refresh".
- Weak-signal voice (v113, field log v2 item 1): before a call, `net.checkSignal()` (last ping <30s old, else a 2.5s ping) — weak = failed or >2s → banner "The signal here is too weak for a call" with [Type] / [Try again], no token request. During a call, `live.js` rate watch (audio-seconds received / seconds elapsed < 0.6 over 6s while an answer is expected) → `switchToText()`: banner "The signal's too weak for my voice here, so I'll write instead.", call closes, chat opens, last question re-asked as text. `signalBack()` on 2 fast pings → "Signal's back. Call Hannah?" banner (tap calls). Token fetch has a 6s timeout and is shared between prefetch and connect.
- Noisy places / strangers (v113, item 2): `liveSystemInstruction` LANGUAGE RULES (stay in the guide language; don't switch for background languages; ask before switching) and STRANGERS AND FRAGMENTS (ignore background voices; stray 1–2 words get no answer). `live.js` `flushUser()` reports ≤2-word transcripts without `?` via `onFragmentCb`; 2 fragments → banner suggesting Settings → "Noisy place: hold to talk". `store.ptt` (Settings toggle) → `pttMode`: mic packets sent only while the mic button is held; release sends `audioStreamEnd`. VAD threshold = `max(vadFloor*(speaking?6:3.5), vadBg*(speaking?2.2:1.8))` with `vadBg` a slow EMA of non-speech RMS.
- Places not in the guide (v113, item 3): prompt rule → offer `open_in_maps` (Google Maps search) instead of stopping at "not in my guide". Reviews/ratings: never read out or invent; offer the venue card (`open_place`). `find_food` ranks open-now > hours unknown > closed, says "about N min walk", and adds a far note when the nearest is >12 min. `AurumFacts.search` drops hits below min score (3 for 2+ tokens, 2 for one).
- Diagnostics (v113, item 5): every event carries `appVersion` (from `window.AurumVersion`); `firstAudioMs` = first audio chunk actually played − answer tap; `turn` events (userSpeechEndMs, firstReplyAudioMs, toolMs, audioSecondsReceived, secondsElapsed); `resumed` = resume handle was used; errors include file/line/column/stack; pings have a 5s timeout and are skipped while `document.hidden`; milestones `app-hidden`/`app-visible` (hiddenSec), `arrival` (via gps/manual/demo), `weak-signal-chip`, `no-signal-shown`, `offline-arrival-card`, `call-retry-gave-up`, `switched-to-text`; failed tile requests log host+path (no query); GPS logged on ≥15 m movement or every 60s when still; export defaults to the last 2 hours, whole lines only, refuses >150k chars ("use Download log"). `underruns` = playback buffer ran dry (fade-out + rebuffer); `rebuffers` = the same event counted for the rate watch — they now increment together, so the two numbers agree.
- Call lifecycle (v113, item 4): `AurumLive.start()` called mid-call (from `liveSay`/`liveOnlySay` retry) reconnects the existing session instead of resetting counters or logging a second `call-connected`; `resetCall()` clears a failed ringing preconnect. A transient GPS timeout no longer flips a working GPS to `unavailable` (which showed the "I'm at …" button and caused a false arrival); arrivals only fire within the accuracy radius (≤60 m) or via `manualArrive()` (`via: 'manual'`).
- Walk accuracy (v124–v129, session 09): `show_walk` takes `break_venue`/`break_after`/`break_minutes` (+ `duration_minutes`, `step_free`, `with_children`); venue names in `stops` become the break venue; unknown/closed venue or missing stops → `ok:false` with reason; result includes `itinerary[]`, totals, `endsAt`, `break {name, arrives, minutes, hoursToday}`. `find_food` supports `near:'on_walk'` (least detour), arrival-time hours, `afternoon_tea` kind. `applyTrail` accepts `venueId`, `requireOpen`, break minutes by kind (cafe 20, lunch 45, afternoon tea 60, dinner 75), stores `arrivals`/`brArrive`/`brHoursText`, `lastApplyError`. `M.itinerary()` is the single source for the walk details sheet, tool result and `walk_built` log; recomputes from progress (done stops "Visited"); Europe/London times; `?demo=1&now=…` fake clock. `AurumVenues.hoursAt/openAt/findByName`. Break venue gets a gold kind-icon pin; other venue pins hide below zoom 17 during an active walk (revealed by `find_food`). Chat chips sit above the composer (`.chatfoot`). `walk_built` telemetry `{source, requestedVenue, chosenVenue, mismatch, totalMinutes, endsAt, itinerary, warnings}`. Prompts: ask which place if several offered; find_food first then `break_venue`; never claim a place is on the walk unless returned; never state opening times — "check before you go". **Deferred:** landmark opening hours (item 4) — future `js/poi-hours.json` + weekly agent.

## Key files
- `index.html` — app shell: Start page, map, `#hannahPill` (idle/call/ring modes), modals (chat/menu/story/settings/walkInfo), scripts.
- `styles.css` — 4 themes, frosted glass, pill/mode styles, layer pin styles.
- `js/data.js` — `window.AURUM_DATA`: 93 POIs (id,n,lat,lng,t,m,p,a,s,layer; 18 with photos; `checked` date on verified stories; `changeable` flag), 6 sample venues (sample:true, demo only), START, 20 PRE walks, EX/GX, LANGS, LAYERS.
- `js/facts.json` — sourced Bath "nuggets" (id,lat,lng,title,fact,themes,kind,era,stop?,source,sourceUrl?,confidence,visible). Built by `scripts/facts/`; loaded lazily by `js/facts.js`, cached by SW for offline. Never put all facts in a prompt — retrieve via `AurumFacts.nearby/search` (max ~8–15).
- `js/facts.js` — facts layer: lazy load, ~150 m grid index, token search, session told-list. Exposes `window.AurumFacts`.
- `js/telemetry.js` — local-only field diagnostics (Mac testing): IndexedDB queue (cap 5000, probes dropped first), fetch wrapper in app.js (category/duration/status, 10% success sample), 30s `/api/ping` probes, call summaries from live.js, milestones/errors. Export via Settings → Copy/Download log (JSONL) to paste into the coding agent. Nothing uploaded. See "GDPR-sensitive logging" below.
- `js/venues.json` — real venues (id,n,kinds[],band,priceNote,cuisine,area,addr,lat,lng,d,goodFor[],stepFree,booking,web,ta,taId,hours,partner,zone,near). Built by `scripts/venues/import.mjs` from `venues-input.csv`; loaded by `js/venues.js` (`window.AurumVenues`, hours parsing/open-now). Demo venues from data.js V only with `?demo=1` (`sample:true`). Monthly refresh: `scripts/venues/check.mjs`.
- `data/amenities.json` — practical amenities from OpenStreetMap (toilets, drinking water, benches, pharmacies, taxi ranks, step-free entrances) for the Bath centre bbox; built by `scripts/amenities/fetch.mjs` (Overpass API, mirror fallback; re-run to refresh). Loaded by `js/amenities.js` (`window.AurumAmenities`), precached by SW.
- `scripts/facts/` — laptop pipeline (not in app): `collect.mjs` (OSM/Wikidata/NHLE/Wikipedia), `ingest.mjs` (Mac-provided `facts-input.csv/.json` in repo root — PRIMARY source), `merge.mjs`, `write.mjs` (Gemini from source only; provided facts pass through), `check.mjs`, `build.mjs` (→ `js/facts.json` + coverage), `review.mjs` (→ `out/review.html`). Needs `GEMINI_API_KEY` in shell env for write/check.
- `js/map.js` — Leaflet+MapLibre map, OSRM legs, `applyTrail/guideTo/fillGaps/nnOrder`, GPS, walk simulation (demo-only). Exposes `window.AurumMap` (incl. `manualArrive`, `rerouteFromHere`, `addToWalk`, `restoreWalk`, `gpsPerm`, `skipped`, `demo`).
- `js/live.js` — Gemini Live client: token connect, mic capture, PCM playback via `<audio>`, barge-in, tools executor, reconnect/resumption. Exposes `window.AurumLive`.
- `js/call.js` — call state machine (pill modes, intake, arrivals, photo-in-call, idle check, 45-min cap), Live-only. Exposes `window.AurumCall`.
- `js/voice.js` — one-shot dictation for the chat box and walk builder only (SpeechRecognition). Exposes `window.AurumVoice` (`dictateTo`, `setLang`).
- `js/app.js` — UI glue: settings store, chat+memory, walk builder UI, photo Q&A, cards. Exposes `window.AurumUI`.
- `api/_lib.js` — server data loader (parses js/data.js), catalog s1..s93, `geminiText()` model routing + timing logs, walk JSON extraction/normalisation.
- `api/chat.js` — modes build/chat/voice/intake; returns `{text, set_walk?, guide_to?}`.
- `api/live-token.js` — mints ephemeral Live tokens (REST v1beta, single-use, 30-min expiry, 10-min new-session window for prefetch). Accepts `{lang}` and locks the matching BCP-47 `languageCode`. Setup LOCKED via `bidiGenerateContentSetup` (model, Kore voice, AUDIO, resumption) INCLUDING the tool declarations (mirrored from js/live.js TOOLS — a lock without tools silently drops them). System instruction stays client-sent (per-call context). Tools: show_walk, guide_to_place, open_place, clear_walk, get_my_surroundings, search_facts, find_food, set_theme, open_in_maps, end_call, walk_control, find_nearby.
- `api/ping.js` — tiny no-store probe for signal RTT (session 08 item 0); client pings every 30s during walks, never during calls. Functions run in `lhr1` (vercel.json regions).
- `api/photo.js` — vision Q&A with nearby places; never invents ratings/prices/hours.
- `api/translate.js` — story translation for non-English guide languages.
- `sw.js` — PWA cache `aurum-vNN` (bump via `scripts/bump.mjs` every deploy); offline-first: navigation network-first with 3s timeout then cache (query-insensitive shell match), static stale-while-revalidate, tiles/photos cache-first, never cache `/api/*`. Precaches shell (with `?v=`) + vendored libs + 18 Wikimedia photos. Persistent caches `aurum-tiles-v1` (cap 3000, trims oldest 10%) and `aurum-photos-v1` survive deploys.
- `vendor/` — vendored libs: `genai.js` (`@google/genai@1.52.0` ESM, 285KB), `leaflet/` (1.9.4 js+css+images+LICENSE), `maplibre-gl.js/.css` (4.7.1 + LICENSE), `leaflet-maplibre-gl.js` (0.1.3 + LICENSE). All loaded locally with `?v=` and precached by the SW — no CDN download on weak signal.
- `scripts/bump.mjs` — one-step version bump (`node scripts/bump.mjs [NN]`): CACHE, SHELL `?v=`, index.html `?v=`, live.js import, `window.AurumVersion`.
- `manifest.webmanifest`, `icons/`, `img/guide*.jpg`, `img/logo.png` — branding (user-provided logo + guide photo).
- `poi-coordinates-needed.md/.csv` — POI coordinate checklist (done; user-verified coords already in data.js).

## GDPR-sensitive logging (remove before launch)
Local diagnostics (`js/telemetry.js`) run in FULL mode while only Mac tests. Every sensitive capture is marked `// GDPR-SENSITIVE:` and kept in the event's separate `sensitive` field. `grep -rn "GDPR-SENSITIVE" js/` lists them all:
- `js/telemetry.js` — coarse location (~100m) on failures/probes/calls; precise GPS every 5s; full device detail (UA, screen, standalone).
- `js/live.js` — visitor + Hannah transcripts; tool name/args/result.
- `js/app.js` — typed chat message + reply; photo question text (never the photo).
Before public launch: delete every marked block (grep must return nothing), keep only timings/statuses/probes/milestones, add the privacy notice + opt-out toggle (brief section 6), and re-test. When Mac says "check the field logs": ask him to paste the Settings export, summarise failures/calls/probes first, then propose fixes ranked by sessions affected.

## Conventions
- Plain JS, no framework/build. Internal identifiers keep `Aurum*` names (user-facing = "Hannah").
- Never name a loop variable `L` in map.js (shadows Leaflet global).
- Guard DOM listeners with `?.` (cached HTML safety).
- Minimal comments; comment only non-obvious code.
- Commits end with `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`.
- Run `npm run check-text` (also a pre-commit hook) before committing JS; it fails on mojibake `??` / ` ? ` in string literals.
- Free tiers only — no billing. API key only in Vercel env, never in browser/repo.

## Working rules (token economy)
- Start of session: read AGENTS.md + HANDOVER.md. Don't scan the whole project.
- Find things with grep/search; open only needed files/line ranges. Don't re-read unchanged files.
- Summarise command output; don't paste long logs.
- Concise replies: what changed and why.
- On finish or "handover": overwrite HANDOVER.md, update AGENTS.md if durable facts changed, confirm safe to start fresh.
- Suggest handover when the session gets long. Quality first: read more when diagnosis truly needs it.

## Known issues / gotchas
- **Mobile audio:** never force AudioContext sampleRate (24kHz forced = silent on iOS). Play Live only via hidden `<audio playsinline>` fed by MediaStreamDestination; unlock on pointerdown capture. Two paths = double voice.
- **Echo on loudspeaker:** inherent in browsers; headphones recommended.
- **Free-tier Live:** ~3–5 concurrent sessions/project; busy → "Hannah is very busy right now — try again in a minute." Daily quotas per model.
- **Model chain:** ALL text calls Lite-first (`gemini-3.5-flash-lite` → `gemini-3.8-flash` fallback). Per-attempt 12s timeout; timing logged `[gemini] ...` in Vercel logs.
- **Token constraints:** `liveConnectConstraints` is SDK-only; REST needs `bidiGenerateContentSetup`. A lock WITHOUT tool declarations silently drops client tools — always include them (mirrored in api/live-token.js).
- **Live tools:** must be `behavior: BLOCKING` + response `scheduling: INTERRUPT` or the model may not call them.
- **guideTo:** POIs validated against real OSRM road route (≤ direct×1.15+150m); straight-line-only selection caused 3.8× detour loops.
- **SW cache:** stale shell is the #1 cause of "fix didn't apply" reports. Network-first since v54.
- New POIs (167) have no photos — cards use themed SVG illustrations; original 18 have Wikimedia photos.
- Day-trip POIs (Wells, Bristol…) are at real far locations — pins correct, not walkable.
- **Deployment hygiene (v123):** `vercel.json` rewrite only matches extension-less paths (missing assets return 404, not the app page). `.vercelignore` keeps AGENTS/HANDOVER/README/scripts/CSV out of the deployment. Gemini key is sent in the `x-goog-api-key` header (never `?key=`); API errors return short codes (`busy`/`quota`/`failed`) and log detail server-side.
- **Offline chat (v123):** opening-times/prices questions never return the story; "how long is the rest of my route?" answers from `trail.legs`; a running walk is never replaced offline; offline replies carry an "Offline answer" tag.
- **API abuse protection (deferred):** `/api/live-token`, `/api/chat`, `/api/photo`, `/api/translate` have no origin check or rate limit yet — see HANDOVER "Future actions" (item 5).

## Decisions made (don't re-debate)
- Gemini Live for voice (instant, interruptible, one voice) over STT→LLM→TTS chain.
- One consistent voice per call: calls are Live-only. If Live can't connect, chime + "Your guide will be with you in a moment" banner + retry with backoff 2/4/8/16/30 s max 6 (`liveOnlySay` in call.js); mic-denied/quota stop at once with a clear banner. No Edge TTS path remains.
- Ephemeral tokens; API key never in browser. Token setup locked server-side WITH tool declarations included.
- British female voice: Kore + `languageCode` from the visitor's guide language (en-GB default; pl-PL, de-DE, fr-FR, es-ES, it-IT, nl-NL, zh-CN, ja-JP, ko-KR).
- Facts must be TRUE and SOURCED: Hannah uses only tool-returned nuggets for specifics (dates/names/numbers); if nothing covers it she says so. Legend-confidence nuggets are told as stories. Visitor themes (6 + Surprise-me default): roman-waters, georgian, austen, famous, hidden, legends-screen; internal tags also include medieval, spa-water, ww2, victorian-industrial, gardens-river, film-tv, food. One shared theme setting (`store.theme`): Settings picker, voice intake, `set_theme` tool, map chip. Chatty asides: off/occasional(default)/chatty, only during an active walk, never while speaking.
- All-Lite text routing (Flash only as fallback): free-tier queueing made Flash-first replies take 24–42s.
- Single persistent pill (idle/call/ring modes); settings inside hamburger menu; one small round map button above the zoom control (centre on me / show whole walk, hidden when no GPS fix and no walk).
- Idle check (Mac, 15 Dec, replaces "No silence auto-hangup"): after 45 s with nobody speaking, Hannah asks "Are you still there?"; no answer within 5 s of her question finishing → she says "I'll let you explore — I'll call you at the next stop" and hangs up. Hard cap 45 minutes per call. Hangup is also manual or by voice goodbye (`end_call`).
- Direct guidance (`guideTo`) must be direct: road-validated on-path POIs only.
- PWA + Vercel Hobby (free) over native app; Leaflet/MapLibre + FOSSGIS/OSRM public servers (self-host at scale).
- No pre-recorded story audio for now — Hannah's stories are spoken live (Mac, 15 Dec). On slow 4G the fixes are connect-while-rings buffering + story-card text fallback, never a second voice.
- Real venues (cafés/lunch/dinner, 3 price bands) from `venues-input.csv` → `js/venues.json` via `scripts/venues/import.mjs`; the 6 made-up venues survive only behind `?demo=1` (`sample:true`). Venue rules (Mac, 15 Dec):
  1. No copied reviews or scores: never put Tripadvisor/Google review text, star/bubble ratings, rankings or review counts in the CSV, venues.json, code, or Hannah's prompt. Tripadvisor's Content API only allows LIVE display with branding; only `location_id` may be stored. Hannah must not read Tripadvisor reviews/ratings aloud unless Mac signs an agreement allowing it.
  2. Linking is fine: venue cards may link “Reviews on Tripadvisor ↗” to the venue's page.
  3. Never invent reviews, ratings or “visitors love it” claims (illegal in the UK under DMCC Act 2024). Hannah describes venues only from description/cuisine/price/good_for in venues.json.
  4. Paid partners labelled: `partner=yes` → app + Hannah say “Partner” (e.g. “a Hannah partner”). Partners may list first in a price level, never as “best”.
  5. Opening hours can be wrong: when shown/spoken add “check before you go”; when blank say “hours not known”.
