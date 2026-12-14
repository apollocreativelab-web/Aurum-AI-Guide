# Handover — Hannah (Bath guide PWA)

## Current goal
Hannah voice/chat/map all working in prod; polish from real-phone use. Latest: Live-only call voice + locked token + all-Lite text (v76).

## Status: done / in progress / blocked
- Done: Gemini Live voice (tools, British en-GB voice), single morphing pill, direct road-validated guidance, manual hangup only, unified voice+text memory. v76: Edge TTS removed from call fallback (chime + "Your guide will be with you in a moment" + 4s retry); token setup locked WITH tool declarations (verified show_walk fires); all text calls Lite-first (Flash fallback only). v78: map attribution back at bottom-right — root cause was an unclosed `.top` div in index.html trapping #attrib/#banner/#fabs inside the top bar (bottom:8px anchored to the bar, not the screen); also gave .attrib a CSS bottom + calls layout() on init. v80: walk pill simplified — Talk removed (duplicated top-right call button), Stop uses a cancel (×) icon, Details renamed Route with a route icon. v81: Hannah identity made unmistakable — persona in Live/chat/photo prompts now states Hannah is HER name, the visitor is not Hannah, and greetings must introduce herself in the first person (she was sometimes greeting the visitor as Hannah). v83: pill positions swapped — Hannah pill now bottom-centre above the credit line (horizontal; idle = avatar + green call only, chat icon appears inside during call/ring); walk pill (Start/Stop/Route) now middle-right edge as a vertical stack. v84: get_my_surroundings Live tool — context position is captured once at call start and goes stale; Hannah must now call this tool (live GPS + accuracy + heading, 6 nearest POIs with distance/direction incl. ahead/left/right vs heading, walk progress, local time) before answering any where/what/near/how-far/left-right question. Mirrored in locked token setup; map.js now records GPS heading. v85: routing switched to FOSSGIS foot profile (routing.openstreetmap.de/routed-foot) — router.project-osrm.org ignores the profile segment and always served CAR routes (verified Bath Spa→Roman Baths 798 m car vs ~440–508 m foot); legs serialised at 1.1 s gaps per FOSSGIS 1 req/s policy; "Routing © FOSSGIS / OSRM" added to credit line. v86: whole walk now fetched in ONE multi-waypoint request (osrmRoute splits geometry at snapped waypoints) and guideTo validates via ONE table request (osrmTable) — per-leg calls took 5–10 s at the throttle; now ~0.1–1.2 s. v87: pills more transparent frosted (Hannah 10%, walk 18%, buttons 16%, stronger blur). v88: separate chat button removed — tapping Hannah's profile picture opens chat in every mode; mic button shows a speaker icon while she is speaking, microphone while listening (tap still barges in). v89: satellite basemap toggle (round button above zoom controls) — Esri World Imagery + CARTO light labels, choice remembered in localStorage; credit line gains "Imagery © Esri". v90: satellite button icon replaced (old glyph rendered as a tiny pencil-like mark) and credit line capped (right:64px) so the longer text no longer wraps under the zoom controls. v91: satellite view removed entirely (user judged it unnecessary) — button, Esri/CARTO layers, setSatellite and Imagery credit all gone; plain Positron map only. v79: single credit line moved to bottom-left (includes Leaflet), Leaflet attributionControl off — no more overlap with zoom buttons.
- In progress: none. Awaiting user phone test of v76 (voice quality/consistency).
- Blocked: nothing. Free-tier Live concurrency (~3–5 sessions) is the only ceiling.

## What I found (facts, root causes, evidence)
- Silent Live audio on mobile: forced 24kHz AudioContext stays suspended on iOS-class devices; text arrived, no sound. Measured scheduled PCM peaks 0.43–0.81 in desktop browser (which accepts 24kHz) — desktop tests were misleading.
- Double voice after v72: gain connected to both ctx.destination and <audio> element.
- Woman→man mid-call: Live drop → arrival/photo paths fell back to Edge TTS (different voice).
- Patchy/croaky: 80ms jitter buffer too small for mobile chunk timing.
- Scenic-loop routes: guideTo picked POIs by straight line; road legs looped (375m straight → 2,212m road). Direct OSRM Combe Down→Roman Baths = 4,111m vs 2,133m straight.
- Car-profile routing (root cause of many detours): router.project-osrm.org ignores the profile in the URL and always serves its car profile, so one-way streets applied to pedestrians. Verified Bath Spa→Roman Baths: 798 m by car vs 440 m on foot. Fixed v85 with FOSSGIS routed-foot.
- Live tools initially never fired: locked token setup (bidiGenerateContentSetup) dropped client tool declarations. Google error: `liveConnectConstraints` unknown in REST. RESOLVED v76: lock now includes the tool declarations server-side (mirrored from js/live.js TOOLS) — verified show_walk fires under the lock. System instruction stays client-sent (per-call context/history).
- Mic icon saga (v48–v54): real cause was `.mic{display:flex}` overriding `.cbtn` grid centring + stale SW CSS. Fixed with `#tMic{display:grid!important}` + network-first SW.

## What I tried that did NOT work (and why)
- CSS nudges/viewBox crops for mic icon (v48–v51): wrong layer — layout override + cache, not glyph.
- Full Flash everywhere (v55): smarter but 24–42s replies (queueing + 20s timeouts). Replaced by Lite-first voice routing (v56).
- Locked ephemeral-token constraints WITHOUT tools: broke Live tools. Lock must include the function declarations (fixed v76).
- Silence auto-hangup 3s→10s: still cut users off randomly. Removed entirely (v65); manual hangup only.
- Straight-line corridor for guideTo (even tightened): road detours invisible to geometry. Road-validation required.

## Next steps (ordered, specific)
1. User tests v76 on phone: British voice? smooth? same voice throughout (no Edge fallback now)?
2. If voice still patchy on mobile data: raise jitter buffer to 400ms or add adaptive buffer in js/live.js playPcm.
3. Optional: menu redesign inside hamburger (user flagged for later); settings entry already there.
4. Optional: photos for 167 newer POIs (currently illustrations).
5. Before real customers: paid Gemini key (free-tier data use + session caps).

## Files touched this session
- index.html (closed unclosed .top div; credit text incl. Leaflet + FOSSGIS routing; walk pill: Talk removed, Stop cancel icon, Details→Route), styles.css (.attrib bottom-left; #pillTalk rule removed; v82/v83 pill positions; v87 frosted transparency; v88 avatar-as-chat-button + mic/speaker swap), js/map.js (attributionControl off; v85 FOSSGIS foot routing + 1.1 s queue; v86 single-request osrmRoute/osrmTable; v89 satellite toggle added, v91 removed), js/app.js (layout() on init + null guard; pillTalk listener removed; layout() simplified; v88 pillAvatar opens chat), sw.js (v77–v91)
- js/call.js (liveOnlySay: chime + banner + 4s Live retry; speakThen removed; retry timer cleared on hangup; v81 identity wording in liveSystemInstruction + all greeting prompts; v84 get_my_surroundings instruction)
- js/live.js (v84 get_my_surroundings tool + surroundings()), js/map.js (v84 gpsHeading), api/live-token.js (v84 mirrored tool declaration)
- api/chat.js, api/photo.js (v81 identity wording in prompts)
- api/live-token.js (bidiGenerateContentSetup lock incl. tool declarations)
- api/_lib.js (geminiText Lite-first for all modes)
- sw.js (v76)
- Earlier (v56–v75): js/live.js, js/map.js, js/app.js, index.html, styles.css, api/chat.js, api/photo.js

## Open questions for Mac
- v76 voice quality on your phone — British enough? smooth? same voice throughout?
- Menu redesign inside hamburger: when ready, describe desired layout.
- Photos for newer POIs: provide images or leave illustrations?
