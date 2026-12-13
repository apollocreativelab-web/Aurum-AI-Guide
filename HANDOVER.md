# Handover — Hannah (Bath guide PWA)

## Current goal
Hannah voice/chat/map all working in prod; polish from real-phone use. Latest: British voice + audio fixes (v75).

## Status: done / in progress / blocked
- Done: Gemini Live voice (tools, British en-GB voice), single morphing pill, direct road-validated guidance, manual hangup only, Lite/Flash routing with timing logs, unified voice+text memory.
- In progress: none. Awaiting user phone test of v75 (voice quality/consistency).
- Blocked: nothing. Free-tier Live concurrency (~3–5 sessions) is the only ceiling.

## What I found (facts, root causes, evidence)
- Silent Live audio on mobile: forced 24kHz AudioContext stays suspended on iOS-class devices; text arrived, no sound. Measured scheduled PCM peaks 0.43–0.81 in desktop browser (which accepts 24kHz) — desktop tests were misleading.
- Double voice after v72: gain connected to both ctx.destination and <audio> element.
- Woman→man mid-call: Live drop → arrival/photo paths fell back to Edge TTS (different voice).
- Patchy/croaky: 80ms jitter buffer too small for mobile chunk timing.
- Scenic-loop routes: guideTo picked POIs by straight line; road legs looped (375m straight → 2,212m road). Direct OSRM Combe Down→Roman Baths = 4,111m vs 2,133m straight.
- Live tools initially never fired: locked token setup (bidiGenerateContentSetup) dropped client tool declarations. Google error: `liveConnectConstraints` unknown in REST.
- Mic icon saga (v48–v54): real cause was `.mic{display:flex}` overriding `.cbtn` grid centring + stale SW CSS. Fixed with `#tMic{display:grid!important}` + network-first SW.

## What I tried that did NOT work (and why)
- CSS nudges/viewBox crops for mic icon (v48–v51): wrong layer — layout override + cache, not glyph.
- Full Flash everywhere (v55): smarter but 24–42s replies (queueing + 20s timeouts). Replaced by Lite-first voice routing (v56).
- Locked ephemeral-token constraints: broke Live tools. Mint unlocked single-use tokens.
- Silence auto-hangup 3s→10s: still cut users off randomly. Removed entirely (v65); manual hangup only.
- Straight-line corridor for guideTo (even tightened): road detours invisible to geometry. Road-validation required.

## Next steps (ordered, specific)
1. User tests v75 on phone: British voice? smooth? consistent through arrivals/photos?
2. If voice still patchy on mobile data: raise jitter buffer to 400ms or add adaptive buffer in js/live.js playPcm.
3. Optional: menu redesign inside hamburger (user flagged for later); settings entry already there.
4. Optional: photos for 167 newer POIs (currently illustrations).
5. Before real customers: paid Gemini key (free-tier data use + session caps).

## Files touched this session
- js/live.js (audio element routing, en-GB voice, jitter buffer, gesture unlock)
- js/call.js (pill modes, liveSay no-fallback, manual hangup)
- js/map.js (road-validated guideTo, tightened fillGaps)
- js/app.js (pillChat/openSetMenu handlers, openStop guard)
- index.html (single #hannahPill markup, settings-in-menu button)
- styles.css (pill modes, transparency 16%)
- api/_lib.js (fast routing + timing logs), api/chat.js (history 20), api/photo.js (timeout, Hannah name)
- api/live-token.js (new; unlocked ephemeral tokens)
- sw.js (cache bumps v56→v75)

## Open questions for Mac
- v75 voice quality on your phone — British enough? smooth? same voice throughout?
- Menu redesign inside hamburger: when ready, describe desired layout.
- Photos for newer POIs: provide images or leave illustrations?
