# Aurum — AI guide to Bath (PWA)

A walking-tour guide PWA for Bath, turned from the Sulis demo into a real phone app you can install from the browser (no app store).

## What it does

- **Walks** — 4 ready-made walks (Georgian Bath, Roman & medieval Bath, Jane Austen's Bath, Quieter corners) or describe your own and the AI builds it from 18 real landmarks. Each walk shows time, distance, stops and step-free status.
- **Real map** — Leaflet + CARTO Voyager tiles (free, professional, Google-Maps-like) over OpenStreetMap data. Drag, pinch, zoom; street names appear as you zoom. Walking routes follow real streets via OSRM foot routing (free, no key) — you can only cross the river at real bridges.
- **GPS + simulated walk** — On your phone it uses real GPS (`watchPosition`) and rings you within 35 m of each stop. If GPS is unavailable/denied it falls back to a simulated walk along the route (same as the demo).
- **Phone calls** — At each stop Aurum rings you (Answer/Decline, UK-style ringtone + vibration, missed-call fallback after 25 s). **Hands-free voice like Gemini Live**: Aurum speaks, the mic opens automatically, you talk, Aurum answers, mic opens again — no button between turns. You can interrupt (barge-in), say "carry on" to continue the walk, minimise the call to a pill and keep using the app.
- **Chat** — Typed chat with the guide; it can redraw your walk on the map (`set_walk`).
- **Photos** — Take a picture of a building/carving/café and ask what it is. Your position + nearby places are sent to the AI; it is told never to invent ratings, prices or opening hours.
- **Read aloud + voice** — Stories read aloud (server TTS if configured, else browser voice). Speak questions in chat/walk builder, or just talk hands-free in a call.
- **Sponsored stops** — Sample cafés/bars clearly labelled "Sponsored", appearing on the map and as a break during walks.
- **Settings** — 4 styles (Modern, Georgian, Roman, Victorian), 3 text sizes, 10 guide languages, calls on/off — remembered on the phone.

## Run it locally

```powershell
npm install
npm run dev   # http://localhost:3000
```

Open `http://localhost:3000` on your phone (same Wi-Fi, use your PC's IP) or in Chrome desktop. The map, walks, simulated walk, calls UI, chat offline fallback and settings all work without any API key. AI chat/photo/translate/voice need the server functions below.

> Note: `serve` only serves static files. The `/api/*` functions run on Vercel (below). Locally without them, chat falls back to offline answers (landmark stories + keyword walk builder) — exactly like the demo.

## Put it on your phone (free hosting)

1. Push this folder to a GitHub repo.
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import the repo. Framework preset: **Other**. No build command needed.
3. Deploy. You get `https://aurum-xxx.vercel.app`.
4. Add your AI key (next section) in **Settings → Environment Variables**, then redeploy.
5. On your phone open the URL in Chrome/Safari → **Add to Home Screen** / **Install app**. It opens full-screen like a native app and the shell works offline.

## AI backend (your own key — free tier)

The demo used your Claude account (`window.claude`), which only works for you. Aurum instead calls AI from its own serverless functions with **your** key, so it works for anyone who opens the app:

| Function | What it does | Needs |
|---|---|---|
| `api/chat.js` | Chat, voice answers, walk builder (`set_walk`) | `GEMINI_API_KEY` |
| `api/photo.js` | Photo identification with location context | `GEMINI_API_KEY` |
| `api/translate.js` | Story translation into guide language | `GEMINI_API_KEY` |
| `api/tts.js` | Read-aloud voice (ElevenLabs → Gemini TTS → browser voice) | `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID` (optional) |

Get a free Gemini key at [aistudio.google.com](https://aistudio.google.com/apikey) → Vercel → Settings → Environment Variables → `GEMINI_API_KEY`. Never put the key in client code.

Voice input uses the browser's built-in speech recognition (Chrome/Android best; iPhone Safari supports it in recent versions). If the mic is denied, the call screen falls back to typing.

## Map & routing (free)

- Tiles: CARTO Voyager (`basemaps.cartocdn.com`) — free for this use, attribution required (already in the footer/map).
- Routing: OSRM public demo server, foot profile (`router.project-osrm.org`) — free, no key. If offline, routes fall back to straight lines so walks still work.
- For heavy production use, self-host OSRM or switch to a paid router; the code isolates this in `osrmLeg()` in `js/map.js`.

## Project layout

```
index.html            App shell (map, sheet, modals, call screen, settings)
styles.css            4 themes, 3 text sizes, call/chat/sheet styles
manifest.webmanifest  PWA install manifest
sw.js                 Service worker (offline shell, tile cache)
js/data.js            18 landmarks, 6 venues, 4 preset walks, languages, styles
js/map.js             Leaflet map, OSRM routing, GPS + simulated walk, pins
js/voice.js           Hands-free STT loop + TTS (server → browser fallback)
js/call.js            Phone-call UI, ringtone, minimise pill, sample call
js/app.js             Walks UI, chat, photo, settings, story cards
api/chat.js           AI chat / voice / walk builder
api/photo.js          Photo Q&A
api/tts.js            Text-to-speech
api/translate.js      Story translation
api/_lib.js           Shared prompts, catalog, Gemini helper
icons/                PWA icons (192 / 512 / maskable)
```

## Demo shortcuts still in place

- Venues are made-up sample partners (clearly labelled Sponsored).
- No ticket/QR or weekly-pass system yet.
- Menus stay in English; only stories/answers change language.
- Simulated walk remains as the GPS fallback/demo mode.
