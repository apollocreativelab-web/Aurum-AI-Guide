## Session 19 — reorder stops in a walk (v194)

Brief: `19 Session - reorder stops in a walk.txt`. Bumped to v194. `node --check` clean; `npm run check-text` clean; `npm test` 99/99 (11 new tests in `scripts/test-session19.mjs`).

### Part A — stop list
- `js/app.js` `stopListHtml()`: each stop row has a `≡` drag handle on the left (`data-act="drag-handle"`, `data-i`); locked rows get a hidden handle. Header has `Reorder` (toggles ▲▼ on every unlocked row, including the break) and `Best order` buttons. Break row is movable (`data-break="1"`, `data-i = brAfter`). Detours and the return row have no handle.
- `bindStopDrag(body)`: pointer events on the handle only (list scroll and sheet drag untouched); row lifts (`translateY`), other rows shift aside, haptic tick (`navigator.vibrate(8)`), auto-scroll near the sheet edges, drop index from row rects.
- `js/map.js`: `isLockedRow(i)` (detour, or started && i <= walk.leg; before start nothing is locked), `reorderStop(from,to)`, `applyOrder(stops)` (whole order in one go, locked rows must keep their stop), `moveBreak(to)`, `bestOrder()` (locks fixed, free stops ordered with `AurumSaved.twoOptOrder` anchored at the last locked stop or origin, logs `decision` `{what:'best_order', stops, kmBefore, kmAfter}`), `walkWarnings()` (sunset, 4-hour max, break venue closed at arrival). `editTrail` now honours `opts.venueId/brAfter/brMinutes` (needed for `moveBreak`).
- `js/app.js` `doReorder(from,to,via)` debounces 400 ms (`reorderPending`, `flushReorder` → `M.applyOrder`), shows the new order at once with `…` times, logs `walk_edit` `{action:'reorder', via, fromIndex, toIndex, minutesBefore, minutesAfter, kmBefore, kmAfter, warnings}`, toast `Moved <name>` with Undo (`M.undoEdit`, logs `action:'undo'`), `tellHannahWalk('reordered', …)`. `doBestOrder(via)` logs `walk_edit` `best_order`, banner shorter/already good, toast Undo.
- `js/map.js` `straightLeg` now ×1.3; `osrmRoute` catch logs `routing` `{action:'fallback', reason, legs}`. `applyTrail` preset reverse guard skips edited walks (`noReverse`).
- `styles.css`: `.sl-tools`, `.sl-warn`, `.sl-warnrow`, `.sl-handle`, `.sl-arrows`, `.sl-arrow`, `.sl-row.dragging`, `.sl-row.locked`.

### Part C — tools
- `data/hannah-tools.json`: `move_stop({name, before|after|position})` and `reorder_stops({order:[names]})` → **22 tools** (mirrored automatically via `loadTools()`).
- `js/live.js`: both handled before `save_walk`; `findIdx` resolves stops, aliases and the break (`the café`/`the break`/venue name → `brAfter`); `move_stop` on the break calls `M.moveBreak`; `reorder_stops` reorders named stops among their own positions via `M.editTrail`; both log `walk_edit` and return `{ok, moved/order, position, totalMinutes, km, warnings, note}`.
- `data/hannah-rules.json`: `REORDERING:` appended to the EDITING THE WALK rule. `scripts/fixtures/si-baseline.txt` hash now `8d165c8e`; `scripts/test-live.mjs` (22 tools, new hash) and `scripts/test-session15.mjs` (22) updated.

### Verified in browser (demo, 360×732)
- Georgian Bath loop from Bath Spa: header `6 stops · about 1 hr 45 min · 3.6 km`; drag The Circus above Assembly Rooms → order, times, totals (1 hr 51 / 3.9 km) and pins update; ▲▼ same; Best order returns 1 hr 45 / 3.6 km; Undo restores; 5 quick moves → 1 routing request; offline → `approx: true` (×1.3); late start shows `⚠ Finishes after dark — sunset 16:03`; started walk locks stop 1 (no handle, no arrows); `move_stop` "the Circus before Assembly Rooms" and "the café to the end" work; `reorder_stops` works.

### Known gaps
- Landmark opening hours are still not in `js/data.js` (0 of 93 POIs have hours), so the "closed when you'd arrive" warning only covers the break venue; `walkWarnings()` is ready for POI hours when they exist.
- `js/venues.json` has hours for 60 of 78 venues (OSM format) — Mac can update those later.
## Session 20 — remove suggestion chips from chat (v187)

Brief: `20 Session - remove suggestion chips in chat.txt`. Bumped to v187. `node --check` clean; `npm run check-text` clean; `npm test` 88/88.

- Removed the chat suggestion chips completely: `#gx` markup in `index.html`, `GX` array in `js/data.js`, `GX` import and `#gx` build/click handlers in `js/app.js`, `.chatfoot` grid gap in `styles.css`. Input row unchanged (camera, input, mic, send).
- Chat fills the freed space: `#chat .box` `max-height:92%` (falls back to `92svh`), `.chatfoot` no longer a grid.
- Keyboard: viewport meta adds `interactive-widget=resizes-content` (Android Chrome resizes the layout viewport); `visualViewport` resize/scroll listener in `js/app.js` sets `#chat` top/height to the visual viewport (iOS Safari) and re-scrolls to the newest message.
- `setMsg` now scrolls to the bottom when the answer is short (≤ viewport − 24 px) so the newest message is never hidden behind the input row; long answers keep the start in view.
- Verified in browser (360×732 and 412×915): no chips before or after sending, message list fills to the input row, latest message fully visible, simulated keyboard (visualViewport 500 px) keeps input row and latest message visible, camera button still opens the photo picker, no new console errors (only local dev 404s for `/api/*`).

## Session 18 — ending a walk clears everything (v186)

Brief: `18 Session - ending a walk clears everything.txt`. Bumped to v186. `node --check` clean; `npm run check-text` clean; `npm test` 88/88 (8 new tests in `scripts/test-session18.mjs`).

### One end path
- `js/app.js` `endWalkAndClear(reason, opts)` (exported on `AurumUI`): returns false if no trail; captures stopsTotal/stopsVisited; calls `M.stopWalk()` first; exits pocket; closes the walk-related sheet (`stops`/`toilet`/`detour`) with `S.close('walk_end')`; unless `opts.keepEndCard` closes `#walkEnd` and clears `endSummary`/thumbnails; closes `pocketIntro`; `AurumDialog.cancelConfirm()`; `hideToast()`; stops voice/speechSynthesis; hides `#pocketHint`; `stopBatteryLog()`; resets `endShownFor`; sends `[WALK] The visitor has ended the walk…` when `!opts.silent && !opts.noNote && AurumCall.isActive() && AurumLive.connected`; logs `walk` `{action:'end', reason, stopsVisited, stopsTotal}`; unless silent shows banner "Walk ended" with a single "Choose another walk" button (opens menu).
- Reasons: `button`, `voice`/`chat` (`clear_walk`, `walk_control end_walk`, `go_to_nearby end_walk`), `last_stop_removed` (skip/remove last stop via stop list, `toggleStopOnWalk`, `skip_stop`, `remove_stop`, `walk_control skip_next`), `finished` (end-of-walk card), `replaced` (new walk via `applyTrail(..., {replace:true})` from build, `pickPreset`, offline walk, `guideTo`, `show_walk`).
- `endWalk()` (button) calls `endWalkAndClear('button', { noNote: true })` then `AurumCall.closeTalk('endwalk')` — order matters so `closeTalk` sees no trail and skips `afterStopCall`/`showEndCard`.
- `showEndCard()` captures summary + thumbnails, logs `walk-complete`, then `endWalkAndClear('finished', { silent: true, keepEndCard: true })`, hides `#status`, opens `#walkEnd`. `closeEndCard()` clears any remaining trail.
- `js/map.js`: `applyTrail(t, quiet, opts)` clears the old walk with `endWalkAndClear('replaced', { silent: true })` only when `opts.replace` is true (internal rebuilds — `editTrail`, `addToWalk`, `rerouteFromHere`, `addVenueBreak`, detour, `restoreWalk`, `replanFromHere` — do not pass it). `stopWalk()` now only clears trail/state/storage/detour/nav and redraws (no banner, no sheet close). `removeStop` returns `{ last: true }` for the last stop. `guideTo` passes `{ replace: true }`.
- `js/live.js`: `clear_walk`, `walk_control end_walk`, `go_to_nearby end_walk` call `endWalkAndClear`; `remove_stop`/`skip_stop`/`walk_control skip_next` on the last stop end the walk and return `{ ended: true, stopsNow: '' }`. No `M.stopWalk()` left in live.js.
- `js/dialogs.js`: `cancelConfirm()` exported on `AurumDialog`.
- `js/app.js`: `banner()` supports a single button; stop list shows the ✕ remove button on the last stop too (removed "A walk needs at least one stop").
- Place cards opened from the map stay open when a walk ends; only walk-related UI closes.

## Session 18 — venues update from attached venues.json (v185)

Attached `C:\Users\macbo\Downloads\venues.json` (78 venues) merged into `js/venues.json`: 27 new venues added (bakeries, cafés, pubs, restaurants, 9 outside Bath), 9 existing venues updated (addresses/hours). 4 new venues had no coordinates — geocoded via Nominatim: Society Café (The Corridor) 51.38225,-2.35933; Coffever 51.38237,-2.35990; Sonder 51.38335,-2.36039; Blaax Coffee Co 51.38537,-2.38025. Zones recomputed (centre ≤900 m, edge ≤3 km, outside >3 km): 61 centre, 8 edge, 9 outside. `near` (3 nearest POIs) filled for all new venues. No review/rating fields; no partners; none unverified.

`js/venues.js` `parseHours` now handles comma-separated split ranges (e.g. `Tu-Sa 12:00-15:00,17:30-21:00`) — 14 venues use them, 6 were previously unparseable (Noya's Kitchen, Chez Dominique, La Terra, Upstairs Landrace, Sotto Sotto, Oak). Verified: Noya's Wed 13:00 open until 15:00, 16:00 opens 17:30, 19:00 open until 21:00; La Terra Mon closed.

Tests: `scripts/test-session14.mjs` updated for 78 venues and dogs-set venues. `npm test` 80/80; `npm run check-text` clean. Bumped to v185.
## Session 17 — place card opens straight to the large view (v184)

Brief: `17 Session - place card opens straight to the large view.txt`. Bumped to v184. `node --check` clean; `npm run check-text` clean; `npm test` 80/80.

### Part A — place cards open at half, no peek
- `js/sheet.js`: `heights(noPeek)` sets the bottom break to 0 for `kind === 'place'` (peek stays 150 for other sheets); `bottomClose: noPeek` so dragging down from the middle closes the card; `clickBottomOpen: !noPeek`; `onDidDismiss` closes the sheet with reason `drag`; `onBack`/`onMapTap` close place cards from half (`back`/`map_tap`); `open()` defaults place cards to `half`.
- `js/app.js`: `openStop`/`openVenue`/`openToiletCard`/`openDetourCard` open at `half`; removed `.pc-peek` markup from `placeCardHtml`/`venueCardHtml` and the toilet/detour cards (one card layout); `styles.css` removed `.pc-peek*` and the `#sheet[data-h="peek"]` hiding rules.
- Tapping another pin while a card is open swaps content in place at the same height (`AurumSheet.open` already updates in place).
- `via` passed from pins (`pin`), `open_place` (`voice`/`chat`), lists (`list`).

### Part B — distance when far from Bath
- `js/map.js` `distLabel(o, opts)`: >15 km from Bath Abbey — `o.area` or `In Bath city centre`; >5 km — `N km away`; under 5 km — `N min walk · X m` (or `N min` with `{short:true}`). Exported on `AurumMap` with `FAR_WALK_M`/`FAR_BATH_M`.
- Used in place cards (`distLine`), Nearby rows, toilet/detour cards, walk card before start, `call.js` after-stop banner, `live.js` briefs/results (`guide_to_place`, `find_food`, `find_nearby`, `go_to_nearby`, refresh summary, `next_stop_info`), `amenities.js` `describe`, offline station line.

### Part C — logging
- `place_card` open `{action:'open', via, kind, height}` logged in `js/sheet.js` (`logPlaceOpen`); close `{action:'close', how:'x'|'drag'|'map_tap', secondsOpen}` logged in `js/app.js` `sheetOpen` onClose.

### Not done / for Mac
- `DESIGN FOR TROUBLESHOOTING` is not in AGENTS.md; followed the existing telemetry pattern.
- Assumption: toilet/detour cards are place cards (`kind:'place'`) so they also open at half and close on drag down.
## Session 18 — place card fixes (v182)

Tester report: `docs/test-reports/2026-12-21-poi-place-card.md` (4 UI change requests; B2 withdrawn by Mac). Bumped to v182. `node --check` clean; `npm run check-text` clean; `npm test` 80/80.

### UI change requests
1. **B1 peek tap â†’ half card** â€” `js/sheet.js` `onTransitionEnd` now calls `syncHeight()` and defers it again with `setTimeout(syncHeight, 60)`, because Cupertino Pane emits `onTransitionEnd` before it updates `currentBreakpoint`. `open()` also applies the initial height before `present()` so the present event cannot log a duplicate. Verified in browser (iPhone 393Ã—659): tapping the peek body sets `data-h="half"`, pane top 329, `.pc-hero` and `.pc-actions` visible.
2. **B3 close (Ã—) button** â€” `index.html` adds `#sheetX` inside `#sheet` (outside `#sheetScroll`); `styles.css` `.sheet-x` is a 44Ã—44 px navy `#172d50` circle with white Ã—, top-right, `#sheet{position:relative}`. `js/sheet.js` `syncCloseButton(kind)` shows it only for `kind === 'place'` (place cards, toilet/detour cards, cluster list) and wires click to `window.AurumSheet.close('x')`. `.pc-peek` gets 52 px right padding at peek and `.sl-head` gets 52 px right padding at half so the Ã— never covers text. Verified visible at peek/half/full and closes the sheet.
3. **B4 half-height action row on iPhone** â€” `styles.css` `#sheet[data-h="half"]` sets `.pc-hero{height:104px;margin-bottom:8px}`, `.pc-sub{margin-bottom:6px}`, `.pc-actions{margin:6px 0}`. Verified in browser at 393Ã—659: half pane top 329, hero 344â€“448, "Hear the story" 533â€“581, Directions/Website/Break row 587â€“635 (â‰¤650).
4. **B5 bigger pin tap targets / declutter** â€” `js/map.js` `drawPins()` wraps every pin (POIs, venues, trail stops, break venue, detour, clusters) in `.pin-hit` 44Ã—44 px with `iconSize:[44,44]` and adjusted anchors; visual dot sizes unchanged. Visible POIs and venues are greedily clustered at 46 px (priority layer 1 â†’ 2 â†’ 3 â†’ venues); cluster pins show a count and tap zooms in (+2, max 18), then at zoom â‰¥18 opens `AurumUI.openCluster(items)` â€” a "Places here" list sheet in `js/app.js` (new `openCluster`, `sheetOpen` optional `forceHeight`). Selected pins, trail stops, break venue and detour stay separate. `styles.css` adds `.pin-hit`, `.pin-cluster`, `.pin-dot.sel::after{inset:-7px}`. Verified in browser at default zoom: 64 pins, all 44Ã—44, 0 pairs within 44 px (min 45.8 px), 16 clusters; cluster tap zooms to 17, then 18, then lists places; picking a place opens its card.

### Not done / for Mac
- **B2 withdrawn** â€” did not touch `#hannahPill` z-index or `#sheetScroll` padding.
- Assumptions: Ã— shows only on place cards (not stop list/nearby); cluster click zooms in below zoom 18 and lists places at zoom 18+; hero is 104 px at half height; cluster radius 46 px.

## Session 17 follow-up — typed chat tool round-trip fix (v181)

- **Bug found live (v180):** typed chat fell back to "Offline answer" for every tool request ("Take me to the nearest coffee shop", "Where is the nearest toilet?"). First round returned the tool call; the second round (functionResponse back to Gemini) returned `{"error":"failed"}` (502). Text-only follow-ups worked.
- **Cause:** Gemini 3.x attaches a `thoughtSignature` to the `functionCall` part and requires it echoed back on the model part of the next request; `api/_lib.js` `geminiChatStream` dropped it.
- **Fix:** `geminiChatStream` yields `thoughtSignature` with the tool event (also picks up a signature that arrives on a preceding part); `api/chat.js` sends it in the `event: tool` payload and the non-stream `toolCalls`; `js/app.js` `ask()` echoes it on the model `functionCall` part (`{ functionCall, thoughtSignature }`). Verified live: second round now answers "M&S Bath, one minute. Customer toilets, free."
- **Live checks (v181, typed chat):** "Take me to the nearest coffee shop" â†’ "Three close by: Jane's Espresso Bar, eleven minutes; Swoon, twelve minutes; The Wild CafÃ©, thirteen. Which one?"; "Somewhere for lunch" â†’ "Three close by: Oak, 7 min; Noya's Kitchen, 7 min; Thai Balcony, 12 min. Which one?"; "Tell me about the Royal Crescent" â†’ full rich story; "Who are you?" â†’ "I am Hannah, your walking guide for Bathâ€¦". Chat bubble on a returning visit shows "Hi! What can I do for you?â€¦".
- **Note:** "Where is the nearest toilet?" in the browser returned "I couldn't find a public toilet right near hereâ€¦" because the simulated GPS position had no toilets within range (`find_nearby` returned `noneOpen`); not a bug in the fix.
- **Gotcha:** Gemini 3.x `generateContent` tool round-trips need the `thoughtSignature` echoed on the `functionCall` part. Any future change to the typed-chat contents must keep it.
- Bumped to v181. `npm test` 80/80 (new test in `scripts/test-session15.mjs`), `npm run check-text` clean.

## Session 17 — no self-introductions, short practical answers (v180)

Brief: `Hannah - no introductions and short practical answers 19 Dec.txt`. Bumped to v180. `node --check` clean; `npm run check-text` clean; `npm test` 79/79 (7 new tests in `scripts/test-live.mjs`).

### Part A — no self-introduction
- **`js/call.js`:** `INTRO_KEY = 'hannah.introduced'`; `introduced()`/`markIntroduced()`; `migrateIntroduced()` marks existing users (chat history >1 message or `aurum.onboarded`) on load, before app.js sets onboarded. `GREETS` per language now has `intro` (first call only), `again` (no walk) and `walk` (with `{stop}`), rotated at random. `pickGreet()`/`openerPrompt()`/`intakePrompt()`; `INTAKE_AGAIN` name-free opener for later visits. `startCall`, `startIntake`, `answerCall` (no-stop) use `openerPrompt()`/`intakePrompt()`; stop-story calls (`talkAbout`, `answerCall` with a stop, `preconnectRing`, `arrivalInCall`) start straight with the place. `introPending` is marked introduced when the greeting actually plays (`onLiveState('speak')` or `aurum-live-connected`). `openingSent` + `sendOpener()`: the opener is sent once per call; a reconnect mid-call sends `RECONNECT_TEXT` ("Carry on the conversation where it left off. Don't greet or introduce yourself.") instead. `liveSay` reconnect uses `RECONNECT_EXTRA`. `closeTalk` resets `openingSent`/`introPending`.
- **`data/hannah-rules.json` rule 1:** "Don't say your name or introduce yourself unless the visitor asks who you are, or the opening instruction tells you to (first call only). Don't start answers with a greeting."
- **`js/app.js`:** `GREETING_FULL` (first time) / `GREETING_AGAIN` (name-free opener); `greetingMsg()` picks by `hannah.introduced`; `openChat()` marks introduced once the full bubble has been seen; `clearMemory()` resets to `greetingMsg()`.
- **Mac's feedback (19 Dec):** the brief's example "Hi. Next stop's Pulteney Bridge. What do you need?" sounded canned. `GREETS.walk` rewritten to natural guide lines ("Hi! {stop} is your next stop â€” what can I do for you?", "Hello again. You're heading for {stop} â€” anything you need?", "Hi. Next up is {stop}. What can I help with?") in all 10 languages; `openerPrompt()` tells the model to sound like a guide walking with them.

### Part B — two ways of talking
- **`data/hannah-rules.json` new rule 3 "HOW TO TALK":** practical requests (toilet, cafÃ©, coffee, restaurant, pub, food, shop, cash machine, pharmacy, station, taxi, "take me toâ€¦", "where's the nearestâ€¦", "I needâ€¦") â€” call the tool first, no filler, then 1â€“2 short sentences â‰¤25 words (name, walking minutes, one note), no adjectives/history/"Anything else?"; choosing food: at most 3 options, a few words each, then ask which one; opening-hours caveat only when closing within 30 minutes, "last time I checked"; when a tool result has `style:"brief"`, answer in that style. Attractions/stories stay rich; directions unchanged. FOOD RULES "it's worth checking before you go" line removed.
- **`js/live.js` `runTool`:** `guide_to_place`, `find_food` (both paths), `find_nearby` (all paths), `open_in_maps`, `go_to_nearby` return `style:'brief'` + a ready `brief` line (e.g. `"Bath Abbey, 4 min walk"`, `"Three close by: A, 2 min; B, 3 min; C, 4 min. Which one?"`); `open_place` returns `style:'story'`.

### Part C — logging
- **`js/live.js`:** `turnStyle`/`turnTool` track the last tool that set the style; at `turnComplete` logs `reply_len {callId, style, tool, words}` from the output transcript, with `long_brief: true` when a brief reply is over 30 words. Reset on each new turn. `js/telemetry.js` `exportLastCall()` keeps `reply_len`.
- **`scripts/fixtures/si-baseline.txt`** regenerated; hash in `test-live.mjs` now `541aec6c`.

### Not done / for Mac
- Nothing refused. Assumption: the chat bubble's full intro counts as "seen" when the chat is opened (not when the app loads), so a visitor who never opens chat still hears the intro on their first call.

## Session 16 — welcome screen and first walk (v179)

Brief: `docs/test-reports/2026-12-20-welcome-and-first-walk.md` (Tester report, 5 UI change requests + bugs B1, B2, B3, B5). Bumped to v179. `node --check` clean; `npm run check-text` clean; `npm test` 72/72 (new `scripts/test-session16.mjs`, 8 tests).

### UI change requests
1. **Welcome chips tappable** â€” `index.html` chips are now `<button type="button" class="start-chip" id="chipWalk|chipAsk|chipFood">`; `js/app.js` handlers: Plan a walk â†’ `hideWelcome(); openModal('menu')`; Ask me anything â†’ `hideWelcome(); openChat()`; Find food & coffee â†’ `hideWelcome(); openNearby('food')`. `styles.css` `.start-chip` min-height 44 px + `:active` press state.
2. **Start green, End quiet** â€” `status()` `playCls = (!started || paused || detPaused) — 'turn-btn go' : 'turn-btn'` (Start/Resume/Continue walk filled `#22a55a` white text; Pause stays outline); End walk `turn-btn end` (red `#e5484d` outline). CSS `#status .turn-btn.go` / `.end`.
3. **Walk card wording** â€” dropped "Not started"; `hm12()` formats 12-hour times (`9:08 pm`) via `M.londonDate`; before start the sub is two lines: `Roman Baths Â· stop 1 of 5` / `About 9 min walk`; running: `stop N of M Â· arrive 9:08 pm` (+ ` Â· Paused`). Main turn line kept.
4. **EN opens a language sheet** â€” new `#langSheet` modal (z-index 1300, solid white box) with `#langList` (role listbox) of the 10 `LANGS`, 48 px rows, current one bold navy with gold `âœ“`; `renderLangSheet()`; choosing sets `store.lang`, `save()`, `applyPrefs()`, closes. Full Settings sheet still has the `#lang` select.
5. **Nearby findable** â€” `#menuNearby` button (navy outline, pin icon, 44 px) in the Walks sheet header row; bottom `#openNearby` kept; its text fixed to `Nearby â€” toilets, food, cash, pharmacy, help` (B4).

### Bugs
- **B1** (walk planned from Bath Spa stays there): `js/map.js` `onGpsFix` now calls `replanFromHere()` when `walk.leg === 0 && !trail.preview && trail.origin` is within 5 m of `START`, the visitor is >50 m from `START` and â‰¤5 km from `BATH_ABBEY`. `replanFromHere()` re-runs `applyTrail` with the same stops/params, restores `walk.run`/`walk.startedAt`, refreshes UI, saves, and checks arrival if running. Guarded by `replanning` flag.
- **B2** (iPhone "Location is off" banner covers the walk card): `#banner` is `pointer-events:none` when hidden; `#status:not([hidden]) ~ #banner{top:calc(100% + 8px)}` puts the banner just below the card. Verified in browser: card bottom 193 px, banner top 201 px.
- **B3** (iPhone Settings sheet see-through): `#settings.overStart .box, #langSheet .box { background:#fff; backdrop-filter:none }`.
- **B5** (walk card stale after arrival): `checkArrival()` extracted from `onGpsFix`; `toggleWalk()` (Start), `continueWalk()` and `replanFromHere()` call it immediately when `gpsFixed`. Verified in browser: starting at Bath Abbey moves the card to stop 3 of 5 (The Pump Room) at once. Note: the navy banner in the Tester's screenshot was the chatty-aside fact banner (`banner(g.title, g.fact)` in `chattyTick`), not a story banner â€” it now sits below the card.

### Not done / for Mac
- Nothing in the report was refused. Assumptions: Resume/Continue walk also use the green fill (primary action); the walk card keeps the turn instruction as its main line above the two short lines; `#menuNearby` uses a pin icon.

## Session 15 — same Hannah in typed chat and voice (v178)

Brief: `15 Session - same Hannah in typed chat and voice.txt`. Bumped to v178. `node --check` clean; `npm run check-text` clean; `npm test` 64/64 (live 16, nav 7, pocket 8, session12 8, session14 18, session15 7).

### Step 1 — one tool list, one set of rules
- **`data/hannah-tools.json`** (new): the 19 function declarations, extracted from the two identical copies (diffed first: identical). `api/live-token.js` loads it via `loadTools()` in `api/_lib.js`; `js/live.js` fetches it (`loadTools()`, cached) and sends it at session setup. Old copies deleted. `toolsHash`/`toolsCount` logged at connect (`connectSetup` + call summary) and returned by `/api/live-token`.
- **`data/hannah-rules.json`** (new): the 18 fixed rule lines (persona + FACTS, FOOD, WALK, LANGUAGE, STRANGERS, PLACES NOT IN YOUR GUIDE, READY-MADE WALKS, ONE QUESTION OR THE WALK, WALK CONTROL, EDITING THE WALK, DIRECTIONS, PRACTICAL HELP, ENDING A CALL, REVIEWS AND RATINGS). `{{lang}}` placeholder for the guide language. `js/call.js` `liveSystemInstruction()` builds the voice prompt from it; dynamic parts (context, history, 25 nearest stories, ALL PLACES, extra) stay in `call.js`. Verified byte-identical to the pre-refactor baseline (`siHash 25b55261`, fixture `scripts/fixtures/si-baseline.txt`).
- **`runTool(name, args, {via})`** in `js/live.js` (was `executeTool`): `via` is `'voice'` or `'chat'`, added to every tool log event (`tool`, `nearby`, `walk_edit`, `walk_built` source). `handleToolCall()` loops and sends responses as before. `AurumLive.executeTool` kept as an alias for tests.
- Both JSON files precached in `sw.js`.

### Step 2 — typed chat uses the same rules and tools
- **`api/chat.js` (mode `chat`):** prompt = shared rules + TYPED CHAT line + server-side context/time of day + nearest-25 stories + ALL PLACES from `catalog()`/`allPlaceNames()`; ignores any client system prompt. Calls Gemini (`gemini-3.8-flash` first, Lite fallback) with the shared tools via `geminiChatStream()` in `api/_lib.js`. Streams text deltas and `event: tool` calls; accepts `contents` back (stateless). Old JSON walk path removed (`extractWalk`, `stripWalkBlock`, ask-once-more). `mode: 'build'` unchanged.
- **`js/app.js` `ask()`:** tool loop (max 5 rounds, 20 s total, 8 s idle; on limit "Sorry, that took too long. Could you ask again?"), runs `AurumLive.runTool(name, args, {via:'chat'})`, posts `functionCall`/`functionResponse` parts back. During a call, typed messages go into the Live session (`sendClientContent`), shown in chat once (echo dedupe `consumeTypedEcho`). Offline fallbacks (`offlinePractical`, `local`, `offline`) untouched.
- **`?debug=1` overlay:** lists the last 10 tool calls (time, via, name, short args, ok/error) from `window.AurumToolTrace`.
- **Logging:** `chat_turn {toolRounds, tools, ms, ok}`; every tool event carries `via`; GDPR-SENSITIVE message text/positions as before.
- **Tests:** `scripts/test-session15.mjs` (7 tests) added to `npm test`; mirror tests in session12/session14 now check the shared list.

### Mac's test (pending)
1. Typed chat (no call): "take me to the Roman Baths", "I need the loo", "somewhere vegan for lunch" — each should DO it in the app.
2. Start a voice call and type "what walks do you have?" — she answers in the call.
3. One normal voice call: connects, greets, "take me to the Roman Baths", "I need the loo", "what walks do you have?".
4. Settings — Download all, send it.

## Session 14 polish 3 — taxi rank names as the row title (v177)

- **`js/amenities.js` `placeRows`:** for `getting_back` taxi rows the row name is the rank's own name (e.g. "Abbey Taxi's") instead of "the way back"; the sublabel still says "Taxi rank".
- Bumped to v177. `node --check` clean; `npm run check-text` clean; `npm test` 54/54.

## Session 14 polish 2 — taxi names in the Nearby sheet (v176)

- **`js/amenities.js` `placeRows`:** rows carry `sublabel`; `getting_back` rows show the taxi rank's own name (e.g. "Abbey Taxi's") or "Bus station" / "Station" instead of the generic "the way back".
- **`js/app.js` `nearbyResultRow`:** renders `sublabel` under the hours line.
- Bumped to v176. `node --check` clean; `npm run check-text` clean; `npm test` 54/54.

## Session 14 polish — Nearby sheet mojibake + place labels (v175)

Found while testing v174 in a headless browser on prod:
- **`js/app.js` Nearby sheet:** the tile icons and the price-band chip were mojibake `?` (Coffee, Cash machine, Pharmacy, Out of the rain, band chip, the "?" on need chips, and `f.band = '?'`). Replaced with `\u2615`, `\u00A3`, `+`, `\u2602`, `\u00D7`, `\u00A3`.
- **`js/app.js` venue card:** "Customer toilets (caf?)" — "Customer toilets (caf?)".
- **`js/amenities.js` `placeRows`:** rows now carry `subkind` (taxi / bus_station / station / police / hospital / cash / pharmacy / water); the Nearby sheet shows friendly labels ("Taxi rank", "Bus station", "Police station", "Hospital (A&E)") instead of raw tags.
- Bumped to v175. `node --check` clean; `npm run check-text` clean; `npm test` 54/54.

## Session 14 hotfix — detour crash + Hannah's picture in a call (v174)

Found in Mac's prod test (20 Dec, 17:31): "I want you to take me to Roman Baths" — `guide_to_place` returned `ok:false, error:"detPaused is not defined"`.

- **`js/app.js` `status()`:** `detPaused` was used in the walk card (Continue walk / Skip toilet stop) but never defined — `const detPaused = !!M.detourPaused;` added next to `const det = M.detour`. This threw on every walk status render, so `guide_to_place` failed and the walk card could not draw.
- **`styles.css`:** removed `#hannahPill[data-mode=call] .cavatar{display:none!important}` (added in v166) so Hannah's picture stays in the pill during a call. Tapping it during a call no longer opens chat (`pillAvatar` handler checks `AurumCall.isActive()`).
- Bumped to v174. `node --check` clean; `npm run check-text` clean; `npm test` 54/54.

## Session 14 follow-up — missing landmarks, ready-made walks, logging (v173)

Brief: `Hannah missing landmarks - updated 20 Dec.txt` + late-night toilet follow-up. Bumped to v173. `node --check` clean; `npm run check-text` clean; `npm test` 54/54 (live 13, nav 7, pocket 8, session12 8, session14 18).

### What changed
- **Every place in the prompt (`js/call.js`):** `nearestLandmarks(M, 25)` stays as it was; one extra line `ALL PLACES IN THE GUIDE (names only): ?` lists all 93 names (~1.5 KB), key places first (Roman Baths, Bath Abbey, The Pump Room, Thermae Bath Spa, Pulteney Bridge, Royal Crescent, The Circus, Jane Austen Centre, Holburne Museum, Royal Victoria Park, Sydney Gardens, Parade Gardens — only those in `M.S`, exact names). Arrival refresh still sends only the 25 nearest. `placesInPrompt` logged at connect next to `siHash`/`siLen` (and in the call summary).
- **Forgiving place match (`js/live.js`):** `findPlaceMatch` / `findPlaceByName` — exact, aliases (Abbey — Bath Abbey, Crescent — Royal Crescent, Baths — Roman Baths, Circus — The Circus, Pump Room — The Pump Room), includes, then word overlap with edit-distance tolerance (so "Royal Cresent" resolves). Misses return `ok:false` with the 3 closest names and log `place-miss {tool, query, closest}`; used by `guide_to_place`, `open_place`, `show_walk`, `remove_stop`.
- **Prompt rules:** "PLACES NOT IN YOUR GUIDE" rewritten (try `guide_to_place`/`open_place` first; `open_in_maps` only for things clearly not in the guide); new "READY-MADE WALKS" and "ONE QUESTION OR THE WALK" rules.
- **Ready-made walks:** new `list_walks` tool (title, stops, minutes) in `js/live.js` + mirrored in `api/live-token.js` (19 tools). Starting a preset during a call sends `[WALK] The visitor has started the ready-made walk "?": ?` (`AurumCall.presetNote`, `pickPreset` in `js/app.js`); Hannah must not replace it unless asked.
- **Logging:** Settings — **Download all** (`#diagDownloadAll`) exports the whole stored log (`exportText(0)`, up to 5,000 events) and shows the range in the banner ("Log from 19 Dec 14:02 to 20 Dec 16:08", `AurumTelemetry.exportRange`). `stopBatteryLog()` now logs only when a timer was actually running (no duplicate battery events on app open).
- **Late-night toilets (`js/amenities.js`):** venue caf?s with no hours are only offered when the arrival time is 08:00?17:00; public toilets and stations with no hours keep the old rule; if only unknown-hours places are left the result is empty — `noneOpen` with the pub suggestion.

### Tests added
- `scripts/test-live.mjs`: all place names in the prompt + key places first + `placesInPrompt` logged; `findPlaceByName` aliases/typos + 3 closest on a miss; `guide_to_place` from Combe Down, Twerton and Claverton Down; `place-miss` log; `list_walks`; preset note; battery/Download all source checks.
- `scripts/test-session14.mjs`: Abbey Mon 23:30 — no rows (noneOpen); unknown-hours caf? offered at 11:00 and dropped at 23:30.

### Mac's test (pending)
1. Call from home: "take me to the Roman Baths", then "the Abbey", then "the Royal Crescent".
2. "What walks do you have?"
3. Pick a ready-made walk in the app — she talks about that walk.
4. Settings — Download all, send it.

## Session 14 — find nearby, toilets and food filters (v171)

Brief: `14 Session - find nearby, toilets and food filters.txt` + `S14 01 toilets-updated.csv`; corrections review `Session 14 corrections - v171 review 20 Dec.txt`. Bumped to v171. `node --check` clean; `npm run check-text` clean; `npm test` 45/45 (live 6, nav 7, pocket 8, session12 8, session14 16).

### What changed
- **Engine (`js/amenities.js`, extended — no second module):** `js/toilets.json` is the source for kind `toilets` (OSM toilets it replaces dropped, `access` private/no dropped). New kinds: `cash`, `pharmacy`, `water`, `benches`, `taxi`, `step_free`, `changing_places`, `getting_back`, `help` (from `js/nearby-places.json` + `data/amenities.json`). `find(kind, filters, from, atTime)` and `findFood(kind, filters, from, atTime)`; legacy `nearby(me, kind, limit)` kept. `ready(kind)` waits only for that kind's file (Fix 7b). Toilet ranking: pre-filter closed / closing within 10 min at straight-line arrival, take 6 nearest, OSRM table (2 s cap), re-check hours (Fix 2); unknown hours rank after known-open unless 3+ min nearer; ties: no-detour/break/next-stop, smaller detour, free. `toiletCandidates()` merges a toilets.json row with a venue within 40 m when the names match (token match, generic words ignored), keeping toilet details + venue hours if missing and setting `venueId` (Fix 3). `toiletNote()` says "It's inside <name>. No ticket needed for the toilets." for public attraction toilets.
- **Food filters:** `find_food` keeps its name and gains `filters` (vegan, vegetarian, gluten_free, dogs, kids, step_free, outdoor, quick, open_now, band) via `AurumAmenities.findFood`; missing-one-filter fallback + `needs`. Food/coffee removed from `find_nearby` kinds and description (Fix 4). `js/venues.js` handles `24/7` and `Mo-Su 00:00-24:00` as always open with no closing time (Fix 6).
- **Live tools (`js/live.js` + mirrored `api/live-token.js`, 18 tools):** `find_nearby` extended (kinds, filters, max, autoGo), `go_to_nearby`, `set_needs`, `clear_needs`. `nearbyCache` Map keeps the last results by id so `go_to_nearby` looks up first and only searches straight-line if missing (Fix 5). Results carry `status`; note says "For status to_check say 'should have', not 'has'" (Fix 7c). Prompt rule PRACTICAL HELP in `js/call.js` updated (detour wording, allergy, needs).
- **Detour (temporary toilet stop, `js/map.js`):** synthetic `__detour__` stop in `byId`; `trail.detour`; `startDetour/skipDetour/resumeDetour/arriveDetour/checkDetourProximity`; navy dotted leg (`dashArray: '2 10'`), `pin-detour`; pauses within 25 m, resumes on Continue or 60 m away; excluded from progress/summary/thumbnail; persisted in `aurum-walk`. Reuses `removeStop`/`skipCurrent`/`undoEdit` (session 12).
- **UI (`js/app.js`, `index.html`, `styles.css`):** menu — Nearby sheet (`#openNearby`): needs chips, 9 tiles, toilet list + Go to nearest, food/coffee filter chips, Help 999/111. Needs store `localStorage 'aurum-needs'` (`setNeeds`/`clearNeeds`, logged GDPR-SENSITIVE). Detour UI: walk card sub-line, Skip toilet stop, paused card, stop-list row, cards; dog warning; venue card diet/dogs/toilets; `offlinePractical()` extended.
- **Data + scripts:** `scripts/build-toilets.mjs` (toilets-input.csv — toilets-geocoded.csv, js/toilets.json, toilets-osm-candidates.csv); `scripts/import-osm-nearby.mjs` (Overpass/Nominatim — js/nearby-places.json); `scripts/venues/import.mjs` now requires an explicit CSV arg and maps diet/dogs/toilets. `js/venues.json` restored to the v170 set (51 venues, 0 unverified) with diet/dogs/toilets migrated (Fix 1). `sw.js` precaches toilets.json + nearby-places.json. `LAUNCH-CHECKLIST.md` item 10 (Overpass/Nominatim).
- **Toilet data (20 Dec confirmations):** Bath Abbey, Victoria Art Gallery, Holburne Museum and Roman Baths / Pump Room — verified, public, free, checked 2026-12-20, hours kept; Pump Room hours come from The Pump Room Restaurant via the Fix 3 merge. M&S SouthGate stays verified; no Stall Street M&S reference remains.

### Known gaps
- Re-run `node scripts/import-osm-nearby.mjs` when Overpass is back (mirrors were down; cash/pharmacy/water/taxi came from data/amenities.json + Nominatim).
- `dogs` is blank on every venue (no data yet) — `find_food` with dogs returns the missing-one list.
- `toilets-osm-candidates.csv` rows still to add or ignore; Guildhall Market still `to_check`.

### Mac's test (pending)
1. Food with Vegan on — Boston Tea Party and Comptoir Libanais appear.
2. In a call by the Abbey after 5 pm: "I need the loo" — an open place, not unknown hours.
3. "a caf?" — same place not offered twice.
4. Toilet, then "take me to the other one" — switches within a couple of seconds.
5. Send the field log (Download log).

## Session 12 — pop-ups, place cards and editing a walk (v170)

Brief: `12 Session - pop-ups, place cards and editing a walk.txt` + mockups `S12 01 Place card.png`, `S12 02 Stop list - remove and skip.png`, `S12 03 Confirmation pop-up.png`. Bumped to v170. `node --check` clean; `npm run check-text` clean; `npm test` 29/29 (live 6, nav 7, pocket 8, session12 8).

### Confirmations in the app before session 12 (Part A1)
- `#endWalk` custom modal ("End the walk?" / "You've visited N of M stops?" / [End walk] [Keep going]) — the only confirmation in the app. No native `confirm()`/`alert()`/`prompt()` calls existed (only `ev.prompt()` for the PWA install event).
- Hang-up stays instant; removing a stop uses Undo, not a pop-up.

### What changed
- **Part A — shared dialogs (`js/dialogs.js` new, replaces `js/popup.js`):** `window.AurumDialog.showConfirm({id,title,message,confirmText,cancelText,destructive}) -> Promise<boolean>` renders `#confirm` (mockup S12 03: centred 300 px white card, 18 px corners, 18 px bold title, 15 px grey message, two 52 px buttons split by hairlines, safe choice bold left, destructive red `#d93a3f` right, dim `rgba(0,0,0,.35)` backdrop = cancel). Focus moves into the card, Esc / backdrop / Android back cancel, focus returns to the opener, only one pop-up at a time (a second cancels the first). `#endWalk` modal removed; `askEndWalk()` now awaits `showConfirm` and calls `endWalk()` on confirm. The bottom card (`AurumPopup`, install pop-up) and the permission explainer (`#permCard`) stay as the second shared style. `window.AurumBack` (history pushState/popstate stack) backs the back gesture for the confirm, the bottom card and the sheet. Undo toast `#toast` (6 s, `showToast(text, 'Undo', fn)`).
- **Part B — bottom sheet (`js/sheet.js` new, `vendor/cupertino-pane.min.js` 1.5.4 MIT + `vendor/cupertino-pane.LICENSE`):** one shared `window.AurumSheet` (`open({kind,html,height,onClose,onHeight})`, `close`, `moveTo('peek'|'half'|'full')`, `stepDown`, `onMapTap`, `setHtml`) wrapping Cupertino Pane with three heights: peek 150 px, half 50%, full = innerHeight — 90 px. Drag/flick between heights, scroll inside at full without dragging down, Android back steps down (full — half — peek — close), tapping the map goes to peek then closes, map pan/zoom unaffected at peek. Place cards for POIs and venues moved from the `#story` modal into the sheet (`openStop`/`openVenue` in `js/app.js`): peek = small photo/icon tile, name, walking distance + minutes, one-line hook; half = bigger photo, [Hear the story] primary, [Add to walk]/[Remove from walk], [Directions], [Website], hours/ticket line ("Hours not in our guide yet" for POIs — no hours/tickets exist in POI data; venues show `AurumVenues.hoursAt` + `priceNote`/band); full = story, nearby curated facts (`AurumFacts.nearby`), good-to-know. Selected pin is bigger and navy-filled while its card is open (`AurumMap.setSelected`). `#story` modal removed; closing a place card after an arrival still resumes the walk / opens the break venue / shows the end card.
- **Part C — stop list (`openWalkInfo` — sheet at half height):** header walk title + "(edited)" after a preset has changed + "N stops + break — about X"; rows: done stops ticked greyed (no ?), current stop "Now" + [Skip], upcoming stops + caf? break with arrival time and — (44 px targets); "Add a stop" row opens nearby/search list. Remove — removes at once (no pop-up), toast "Removed X — Undo" for 6 s, Undo restores stops, break, progress and skipped exactly. Recalculates route, leg times, turn-by-turn steps (`AurumNav.buildLeg`), arrivals, walk card, stop numbers and progress via `AurumMap.editTrail/removeStop/skipCurrent/undoEdit` (preserves `walk.leg`, `run`, `startedAt`, `skipped`, break). Last remaining stop can't be removed (? hidden, hint "A walk needs at least one stop"); caf? break can be removed. Skip marks the current stop skipped, routes on, keeps it in the list, toast "Skipped X — Undo". During a call a `[WALK] The visitor removed X. Stops now: ?` clientContent note is sent (`tellHannahWalk`). Voice tools `remove_stop({name})` and `skip_stop()` added to `js/live.js` TOOLS + `executeTool` and mirrored in `api/live-token.js`; forgiving name match (exact, venue/break, `findPlaceByName`, includes); prompt rule in `js/call.js` ("EDITING THE WALK"). `AurumLive.executeTool` exposed for tests.
- **Part D — logging:** `confirm {id, result}`, `sheet {kind, height}`, `walk_edit {action, stop, via, stopsLeft}`.
- **SW:** `SHELL` now has `/vendor/cupertino-pane.min.js`, `/js/dialogs.js`, `/js/sheet.js` (popup.js removed). `LAUNCH-CHECKLIST.md` item 8 lists Cupertino Pane 1.5.4 (MIT).

### Verified in the browser (localhost:3000, headless Chrome 390?844, `?demo=1&now=2026-12-19T12:00:00`)
- Confirm: cancel/OK/Esc/backdrop/back all behave; destructive red on End walk, safe bold on Keep going; End walk — Keep going keeps the trail, End walk — End walk clears it.
- Sheet: peek top 694 (150 px), half top 422, full top 90; touch drag up peek?half, flick?full, scroll at full stays open, back steps full?half?peek?closed; map pans and zooms at peek; map tap at peek closes, at half goes to peek.
- Place card: Roman Baths peek shows photo, name, "8 min walk — 350 m", hook; half shows hero, buttons, "Hours not in our guide yet"; Add to walk — "Remove from walk" (7 stops), Remove — "Add to walk" + toast "Removed Roman Baths".
- Stop list (Georgian Bath): remove Milsom Street — 5 stops, "(edited)", times recalculated, toast; Undo restores 6 stops; Skip Pulteney Bridge — leg 1, skipped [0], "Skipped Pulteney Bridge"; remove break — venue null; last stop — no — and hint.
- Voice tools via `AurumLive.executeTool`: `remove_stop {name:'the Circus'}` — removed The Circus, stops list returned; `skip_stop` — skipped Pulteney Bridge, next Milsom Street; `remove_stop {name:'Brock & Bun'}` — break removed.
- No horizontal overflow at 360/390 px — Standard/Large/Extra large. Screenshots in `docs/screens/s12-*.png` (gitignored).

### Prod test (v170, commit `8cba636`)
- Live at `https://aurum-ai-guide.vercel.app`: `/sw.js` CACHE `aurum-v170` with `/vendor/cupertino-pane.min.js?v=170`, `/js/dialogs.js?v=170`, `/js/sheet.js?v=170`.
- Headless Chrome 390?844 (`?demo=1&now=2026-12-19T12:00:00`): `AurumVersion` 170, `AurumSheet`/`AurumDialog`/`AurumPopup`/`CupertinoPane` present, SW controlling, no page errors.
- Confirm pop-up opens and cancels; stop list opens at half ("Georgian Bath — 6 stops + break — about 1 hr 51 min"), remove Milsom Street — 5 stops + "(edited)" + toast "Removed Milsom Street", Undo restores 6; place card peek shows Roman Baths + "8 min walk — 350 m" + hook, full top 90 px, selected pin set; `AurumLive.executeTool('remove_stop', {name:'the Circus'})` — removed The Circus, 5 stops.

### Not yet done / Mac's device test
- Real Android back gesture on the confirm, sheet and bottom card; real touch drag feel; voice call `remove_stop`/"take the Circus off the walk" end-to-end with Gemini Live; `[WALK]` note during a call.
- No voice-clip system exists for nav cues (brief C2c) — cues are rebuilt by `AurumNav.buildLeg` and spoken via Live `[NAV]` / fixed phrases.


## Session 11 â€” welcome screen, permission explainers, Android install pop-up (v169)

Brief: `11 Session - welcome screen and Android install.txt` + mockups `S11 01 Welcome screen.png`, `S11 02 Microphone explainer.png`, `S11 03 Install pop-up _Android only_.png`. Bumped to v169. `node --check` clean on changed JS; `npm run check-text` clean; `npm test` 21/21 pass.

### What changed
- **Part A â€” welcome screen (`index.html`, `styles.css`, `js/app.js`):** solid navy `#172d50` (no gradient), scrollable, safe-area padding. Logo 84 px (`img/logo.png`, alt "Bath City Guide"), `#startLang` 44 px pill top-right (globe + `EN`, opens Settings with `overStart` class so it sits above the welcome and scrolls to the language picker; label follows `store.lang`). Hannah photo 132 px with gold ring `#c9a032` + green live dot. `h1` "Hi, I'm Hannah", sub "Your local guide to Bath. Just talk to me.", three non-interactive chips (Plan a walk / Ask me anything / Find food & coffee). Buttons full width, 24 px side margins, â‰¥52 px: primary `#startPrimary` green `#22a55a` with phone icon "Call Hannah"; secondary `#startSecondary` white outline "Pick a ready-made walk" (opens the preset walk list modal); text link `#startMap` "Explore the map"; `#startCardCode` slot hidden behind `FEATURES.cardCode = false`; footer 13 px `#b9c5d8` "Headphones work best. Hannah asks for your microphone and location only when she needs them." Returning visitor with a walk in progress (`hasWalkInProgress()`: `aurum-walk` saved <12 h, `leg < stops.length`, and `run || startedAt || leg > 0`) â†’ primary "Continue your walk", secondary "Call Hannah". `restoreWalk()` keeps the welcome visible and calls `renderWelcome()`. Under 700 px height the photo shrinks to 112 px so nothing is cut off at 360Ã—640 even at Extra large text.
- **Part B â€” permission explainers (`js/app.js` `AurumPerm`, `#permCard` modal, `js/call.js`, `js/map.js`):** `ensurePerm(kind, cb)` checks `navigator.permissions.query` (falls back to `localStorage 'aurum-perm-<kind>'`); if `granted`/`denied` or already `asked`, runs `cb` straight away. Otherwise shows `#permCard`: mic "Hannah needs your microphone" / "So you can talk to her. Your phone will ask you next."; location "Hannah needs your location" / "So she can guide you and tell you about what's around you."; [Not now] [Continue]. Continue sets `aurum-perm-<kind> = asked`, runs the real request, and `watchPromptResult` polls the permission state for 12 s to log `granted`/`denied`. Gates: `call.js` `startCall`/`startIntake`/`talkAbout` (mic); `window.AurumUIEnsureGpsExplained` in `app.js` used by `map.js` `toggleWalk`/`continueWalk`/`centreOnMe`/`toggleLock`, `pickPreset`/`build`, and the welcome buttons (location). Denied banners now say "Tap the padlock (or tune icon) â€º Permissions â€º Microphone/Location" and note that typing / the map still work.
- **Part C â€” install pop-up, Android only (`js/popup.js` new, `js/app.js` `AurumInstall`, `index.html` `#appPopup`, Settings `#setInstall`):** `beforeinstallprompt` is `preventDefault()`ed and kept in `deferredInstall` (old `#installBar` removed). `canShowInstall()` requires the saved event, not standalone, `(pointer: coarse)`, not `aurum-install-asked`, not already shown this session. Triggers: first walk start (`updateWalkPill`, guarded by `window.__restoringWalk` and `window.__installWalkOffered`) or a call ending after >60 s (`closeTalk` â†’ `AurumInstall.callEnded()`); never in the first 30 s (`scheduleInstallCheck`), in pocket mode, or while Hannah is speaking. Pop-up: logo icon, "Add Hannah to your home screen?", "Opens full screen with her own icon, and pocket mode works best.", [Continue in browser] [Install]. Install calls `prompt()` and logs the outcome; Continue in browser sets `aurum-install-asked = 1` and never asks again. Settings shows "Install Hannah" only while `deferredInstall` exists; `appinstalled` logs, closes the pop-up and hides the item. `js/popup.js` is the reusable bottom card (`window.AurumPopup.open/close/isOpen`) for session 12.
- **Part D â€” logging (`js/telemetry.js` events):** `welcome {choice: call|walks|map|continue|language, ms}`; `perm {kind: mic|location, step: explainer|prompt, result: continue|notnow|granted|denied}`; `install {step: available|shown|accepted|dismissed|installed|outcome, trigger: walk|call|settings, outcome?}`.
- **SW:** `SHELL` includes `/js/popup.js?v=169`.

### Verified in the browser (localhost:3000, headless Chrome, 360Ã—640 and 390Ã—844)
- Welcome matches the mockup at 360Ã—640 and 390Ã—844; Standard/Large/Extra large all fit with no horizontal overflow and nothing below the fold (photo shrinks under 700 px height).
- Mic explainer (permissions mocked to `prompt`): Call Hannah â†’ "Hannah needs your microphone" / "So you can talk to her. Your phone will ask you next." / [Not now] [Continue]; Not now closes without a call; Continue sets `aurum-perm-mic = asked` and starts the call.
- Location explainer (geolocation mocked to `prompt`): Explore the map â†’ "Hannah needs your location" / "So she can guide you and tell you about what's around you."; Not now closes, no flag set, map still opens.
- Install pop-up: `beforeinstallprompt` prevented, Settings item shown; `AurumInstall.show('walk')` opens the card with the mockup text and buttons; Continue in browser sets `aurum-install-asked = 1` and it never shows again; 30 s gate holds; Install calls `prompt()` once and hides the Settings item.
- Returning walk (`aurum-walk` with real ids `roman`, `abbey`, `leg: 1`, `run: true`): welcome stays visible with "Continue your walk" / "Call Hannah"; tapping it hides the welcome and keeps the restored trail running.

### Not yet done / Mac's device test
- Real Android Chrome: install pop-up appears at first walk start or after a >1 min call, Install opens Chrome's own box, Continue in browser never asks again, Settings keeps "Install Hannah" until installed.
- Real iPhone: no install pop-up ever; mic/location explainers appear once before the system prompt.

### Prod test (v169, commit `ac0c46d`)
- Live at `https://aurum-ai-guide.vercel.app`: `/sw.js` CACHE `aurum-v169` with `/js/popup.js?v=169`; `app.js` `AurumVersion = '169'`; `index.html` has `#startPrimary`/`#permCard`/`#appPopup`/`#setInstall` and no `#installBar`.
- Headless Chrome 390Ã—844: welcome renders navy `rgb(23,45,80)`, "Call Hannah" / "Pick a ready-made walk", card code hidden, `AurumPopup`/`AurumPerm`/`AurumInstall` present, SW controlling, no page errors.

## Session 10 â€” walking directions and pocket mode (v159â€“v163)

## Session 10 follow-up â€” walk screen layout and pocket mode (v166) (DONE in code; Mac's device test pending)
Brief: `Session 10 follow-up - three fixes 19 Dec.txt` (version 2, replaces the earlier three-fixes version). Commit `2765790`, bumped to v166. `npm test` 21/21 (live 6, nav 7, pocket 8); `node --check` and `npm run check-text` clean.

### What changed
- **Part 1 â€” new walk screen layout:** removed the right-hand rail (`#walkPill` markup and CSS) and the duplicate route button; `#mapBtn` is now always visible and always "Centre on me" (`syncMapBtn` in `map.js` no longer switches to "Show the whole walk"; `centreOnMe()` recentres during walks). Top card `#status` is now sat-nav style: left icon = next turn from `AurumNav.nextTurn()` (icons: left, right, slight/sharp left/right, straight, uturn, keep-left/right, roundabout, arrive), big distance to the turn (`80 m`, `150 m`, `Now` under 15 m), main line = short instruction (`Turn right onto Mulberry Street`, `Turn left by the Abbey`, `Head towards X` for straight-line fallback), second line = `Next stop: X Â· 1 of 6 Â· arrive 12:25` (adds `Â· Paused` when paused), chevron, then `[Pause]/[Resume]` and `[End walk]` outline buttons, progress bar and stop dots. Tapping the card body opens the stop list (`openWalkInfo`, the old Route button content). At a stop (paused, `leg > 0`, `d = 0`) the card shows a pin icon and `At X Â· 2 of 6`. `End walk` opens `#endWalk` confirm ("End the walk?" / "You've visited N of M stops. You can start it again later from Walks." / [End walk] [Keep going]); `endWalk()` closes pocket mode, closes any call, calls `M.stopWalk()` and clears everything. `stopWalk()` banner is now "Walk ended".
- **Bottom bar:** `#pillPocket` moved into `#hannahPill` (navy circle with phone icon + "Pocket" label), shown only during a walk (hidden at the end). In a call the Hannah photo is hidden so 5 buttons fit on 360 px (`#hannahPill[data-mode=call] .cavatar{display:none}`); under 380 px buttons shrink to 48 px. `#pocketHint` one-line hint ("Tap Pocket to walk hands-free") shows for 6 s above the bottom bar when no call is running; in a call Hannah offers pocket mode by voice (`[NAV]`-style clientContent) and the Pocket button pulses 3 times (`pulsePocket`). The big pocket-offer banner is gone. First-time `#pocketIntro` pop-up unchanged (appears when Pocket is tapped).
- **Part 2 â€” pocket mode fullscreen:** `js/pocket.js` calls `document.documentElement.requestFullscreen({ navigationUI: 'hide' })` on entry (from the tap gesture), `document.exitFullscreen()` on exit, listens for `fullscreenchange` and stays in pocket mode if Android drops fullscreen (logs `fullscreen-lost`), re-requests fullscreen only on the next deliberate tap of the unlock button (`beginHold`), never in a loop. Logs `pocket` `fullscreen-on` / `fullscreen-off` / `fullscreen-fail` / `fullscreen-lost`. Wake lock unchanged. `?debug=1` overlay (`renderDebug` in `app.js`) now shows `insetB <px> Â· innerH <n> Â· screenH <n> Â· Chrome/<version>`.
- **Tests:** `scripts/test-pocket.mjs` adds fullscreen request/exit/drop/failure tests (8 pocket tests total). Screenshots in `docs/screens/followup-{walk-360-std,walk-360-xl,walk-360-call,pocket}.png` (gitignored).

### Verified in the browser (localhost:3000, `?demo=1`, 360Ã—800)
- Top card shows `80 m / Turn right onto Mulberry Way / Next stop: Bath Abbey Â· 1 of 3 Â· arrive 13:50` with the turn arrow; Pause â†’ Resume toggles and adds `Â· Paused`; End walk â†’ confirm â†’ Keep going leaves the walk; End walk â†’ End walk clears trail, card and Pocket button; tapping the card opens the stop list.
- Straight-line fallback card: `Head towards Bath Abbey`; at-stop card: `At Pulteney Bridge Â· 1 of 3`.
- Pocket button in the bottom bar (idle and call modes), hint shows for 6 s and pulses the button; pocket overlay pure black with dim next-stop line and hold button.
- Chrome version in this environment: Chrome/150.0.7871.250 (headless, no safe-area insets simulated).

### Not yet done / Mac's device test
- Not pushed to prod yet. Push with `git push origin main`.
- Mac's test: reinstall the app; start a walk (turn arrow changes, Pause/End walk in card, Pocket next to call, centre-on-me back); pocket mode fully black with no white strip at the bottom; hold to unlock, end the walk, everything clears.

### Prod test (19 Dec, v166 â†’ v168)
- Tested live at `https://aurum-ai-guide.vercel.app/?demo=1` (Chrome 150 headless, 390Ã—844): v166 loaded, card showed `90 m / Turn right onto Mulberry Way / Next stop: Bath Abbey Â· 1 of 3 Â· arrive 14:11`, Pause/End walk present, Pocket in the bottom bar, no `#walkPill`, centre-on-me visible, 21/2/10 OSRM steps.
- **Bug found and fixed (v167, `4f3e337`):** pausing before moving hid the card â€” the "started" check in `status()`/`updateWalkPill()` didn't count `walk.startedAt`, so Pause before any movement made the card disappear and the button never flipped to Resume. Now `started = run || leg > 0 || d > 0 || !!startedAt`. Verified live on v167: Pause â†’ `Resume` + `Â· Paused`, card stays; Resume â†’ `Pause`.
- **Bug found and fixed (v168, `f437faf`):** on a real phone the card never appeared after picking a walk â€” it only showed once a walk was *started*, but the Start button lived in the removed right-hand rail. Now the card shows as soon as a walk is selected, with a **Start** button and `Â· Not started` in the second line; Start â†’ `Pause` + Pocket button appears; Pause â†’ `Resume` + `Â· Paused`. Verified live on v168.
- Also verified live on v166: tap card â†’ stop list; End walk â†’ confirm â†’ Keep going leaves the walk; End walk â†’ End walk clears trail, card, Pocket button; Pocket â†’ first-time pop-up â†’ black overlay (`#000000`), next-stop line, 3 s hold exits and restores `#f6f6f5`; wake-lock-fail warning shown in headless Chrome (no wake lock).

## Session 10 â€” walking directions and pocket mode (v159â€“v165) (DONE in code; Mac's device test pending)
Brief: `10 Session - walking directions and pocket mode.txt`. Five commits, each bumped: `3ec18ee` Part A (v159), `1c7ebe0` Part B (v160), `8f02109` Part C (v161), `2e60082` Part D (v162), `8c19994` Part E (v163), plus `708f516` (v164, singular "1 minute" wording), `41a2d94` (v165, end-of-walk card after the last stop when ringing is off), `e605837` (pocket tests in `npm test`, `docs/screens/` gitignored). `npm test` 19/19 pass (live 6, nav 7, pocket 6); `node --check` and `npm run check-text` clean; TOOLS mirror in `api/live-token.js` verified identical to `js/live.js`.

### What changed
- **Part A (screen edges):** `manifest.webmanifest` `theme_color`/`background_color` â†’ `#f6f6f5`; `#startPage` padding uses safe-area top/bottom; `.leaflet-bottom.leaflet-right{bottom:env(safe-area-inset-bottom)}` so zoom buttons clear the gesture handle; `setBarColour(hex)` / `syncBarColour()` in `app.js` (`window.AurumSetBarColour`/`AurumSyncBarColour`) â€” welcome `#172d50`, map `#f6f6f5`, pocket `#000000`; called at start-up, on restore, and from `#startCall`/`#startSkip` in `call.js`.
- **Part B (turn-by-turn):** `osrmLeg`/`osrmRoute` add `&steps=true` and attach `rawSteps` per leg; `applyTrail` calls `AurumNav.buildLeg(leg, rawSteps, {stop, origin, S})` which stores `leg.steps[]` (`at, cueAt, type, modifier, name, lat, lng, cue, reminder, cueSource, cueDist, verb, landmark, street`) and `leg.startCue`; steps + start cues are saved in `aurum-walk` and restored offline. Cue preference: POI within 30 m â†’ street name â†’ OSRM feature â†’ distance fallback. Junction clusters within 40 m collapse to the exit manoeuvre; turns closer than 70 m get a pulled-back `cueAt`; a turn within 70 m of the leg start is announced at leg start. `nav.js` `onFix` runs from `onGpsFix` (real GPS) and `step()` (demo, accuracy 5): snaps to the route, leg-start, cue 60â€“80 m (earlier when accuracy > 25 m), reminder ~15 m, confirm "That's it, keep going." after the turn, off-route >40 m for 15 s (ignores accuracy > 50 m) â†’ "Looks like we've taken a different way, let me re-route." + `rerouteFromHere()` once (60 s cooldown). `say()` chimes + vibrates, sends `[NAV] Say now, briefly: â€¦` to Live (interrupting her if mid-story, adding "Then carry on with what you were saying."), else `speechSynthesis` + banner. New Live tool `next_direction` in `js/live.js` TOOLS + `executeTool` and mirrored in `api/live-token.js`; `call.js` system instruction adds the DIRECTIONS rule. Straight-line fallback (`approx`) â†’ "I can't give turn-by-turn right now, so head towards X, about N minutes." Old 120 m/60 s off-route banner removed from `map.js`.
- **Part C (pocket mode):** `#pillPocket` button in `#walkPill` (shown once a walk is running, hidden at the end); Hannah offers pocket mode once per walk via banner 4 s after start. `#pocket` overlay (pure black, `z-index:1400`, safe-area padding), dim `#pocketNext` line, `#pocketUnlock` 132 px dim button with conic-gradient ring filling over 3 s; all other touches/swipes/multi-touch swallowed. `#pocketIntro` modal (first time, "Don't show again" â†’ `store.pocketIntro`). Wake lock requested on entry, on every `visibilitychange`, and every 60 s; failure â†’ banner "Your phone may lock itself, so keep it unlocked." + `pocket` `wakelock-fail`; release while on â†’ `wakelock-lost` + re-request. Exit restores bar colour, refreshes position, and `catchUp()` says "You've just passed X. Want the story, or shall we keep going?" (banner with Hear the story / Keep going, or `[NAV]` in a call).
- **Part D (logging):** `nav` events (`leg-start`, `turn-cue`, `turn-reminder`, `turn-confirm`, `off-route`, `reroute`, `arrive` with `distM`, `accuracyM`, `cueSource`); `pocket` events (`on`, `off`, `wakelock-fail`, `wakelock-lost`); `battery` events (`level`, `charging`, `pocket`, `call`) at walk start, every 5 min while running, and at walk end (`window.AurumBattery` in `app.js`, driven from `updateWalkPill`).
- **Part E:** `LAUNCH-CHECKLIST.md` (OSRM, CARTO, OSM attribution, Gemini tier, Vercel plan, photos, GDPR-SENSITIVE logging, fonts/libraries, Overpass, Google Maps links, Wikimedia hotlinks); AGENTS.md standing rule + top mention; HANDOVER.md top mention.
- **Also:** `package.json` `test` runs `test-live.mjs test-nav.mjs test-pocket.mjs`; `.gitignore` adds `docs/screens/`; screenshots saved to `docs/screens/session10-{welcome,map,walk,pocket}.png` (gitignored).

### Verified in the browser (localhost:3000, `?demo=1`, 390Ã—844)
- Centre walk Abbey â†’ Pulteney Bridge â†’ Circus builds with real OSRM steps (leg 1: 2 turns, leg 2: 10 turns, street names Broad Street / George Street / Bartlett Street / Miles's Buildings / St Andrew's Terrace / Bennett Street / The Circus, landmark cue "When you reach The Circus, turn right.").
- Simulated leg walk: leg-start â†’ cue 69 m â†’ reminder 15 m â†’ confirm 15 m â†’ cue 69 m â†’ reminder 15 m â†’ confirm 15 m, chime/vibrate each time.
- Pocket mode: pop-up first time, bar `#f6f6f5` â†’ `#000000` â†’ `#f6f6f5`, 1 s hold stays on, 3 s hold exits, wake-lock-fail warning shown in headless Chrome (no wake lock).
- `[NAV]` during a story: interrupts and sends "â€¦Then carry on with what you were saying."; `next_direction` returns the next turn.
- OSRM forced to fail: `approx: true`, 0 steps, "I can't give turn-by-turn right now, so head towards Bath Abbey, about 37 minutes."

### Not yet done / Mac's device test
- Not pushed to prod yet (commits are local on `main`). Push when ready: `git push origin main`.
- Mac's test plan from the brief: reinstall the PWA (new colours), check welcome/map for navy strips, start a centre walk, pocket mode, walk by voice only, go wrong once, talk to Hannah, note battery % and download diagnostics.
- Screenshots in `docs/screens/session10-*.png` are headless Chrome at 390Ã—844 (no safe-area insets simulated); real-device check still needed for gesture bar / 3-button nav.

## Session 07 â€” v156 regression fix (17 Dec night) (DONE in code, v157; Mac's device test pending)
Brief: `Hannah v156 regression fix 17 Dec night.txt`. One commit (`37e791f`), bumped to v157, pushed, prod verified (`/sw.js` CACHE `aurum-v157`, `app.js` `AurumVersion = '157'`, `live.js` has `serverInterrupt` + `silenceDurationMs: 1000`, `call.js` has `logRetry`). `node --check` passed on all changed JS; `npm run check-text` clean; `npm test` 6/6 pass.

### Cause of item 1a (startLive reported failure while the session was open)
`startLive()` in `call.js` called `window.AurumVoice.stopListening()` **after** `AurumLive.start()` had succeeded, inside a try/catch that returned `{ok:false, reason:'network'}` on any throw. `stopListening` was removed from `voice.js` in v152 (`9935b70`, dead classic voice path), so it threw a TypeError every time. The session was open and healthy (wsOpenMs 203), but `liveOnlySay` saw a failure â†’ chime + "Your guide will be with you in a moment" + retry loop. Each retry hit `AurumLive.start()`'s `if (connecting) return {ok:false, reason:'network'}` (or `connect()`'s `if (connected || connecting) return {ok: connected, reason: connected — 'ok' : 'network'}`) â†’ 6 tries (2+4+8+16+30 s) â†’ `call-retry-gave-up` â†’ `failCall('network')` at 61.3 s. The greeting text was never sent. `closeTalk()` also threw at `stopListening`, leaving the call UI stuck so the call button did nothing until reload.

### What changed (all in `37e791f`)
- **Item 1 (retry loop):** `connect()` shares one in-flight `connectPromise`; `start()` awaits it when `connecting` instead of returning `network`; `sendClientContent` holds text while connecting/until `setupComplete`; `liveOnlySay` sends once into a connected/connecting session (no retry, no banner), retries only when no session exists, resets tries per call, clears the timer on `aurum-live-connected`; `failCall` suppresses failure when connected and `msSinceServer < 15000` (milestone `call-fail-suppressed`); every retry logs `call-retry {try, delayMs, error:{message,code}, connected, msSinceServer}`; greeting is sent first on `setupComplete` (item 1f); stall watch armed only after `inputTranscription` or `toolResponse` (item 1g).
- **Item 2 (barge-in):** removed the local trigger in `handleMicPacket`; only the server's `interrupted` message (`serverInterrupt()`) stops playback and flushes the queue; mic audio keeps streaming during her speech; `turn` event adds `replyAudioDroppedSec` (0 unless interrupted or the mic button was tapped). Ducking was not added (optional).
- **Item 3 (closeTalk crash):** `stopListening`/`stopSpeaking` restored in `voice.js`; all calls in `call.js` go through guarded `stopDictation()`/`stopSpeech()`; `closeTalk` and `failCall` cleanup wrapped in try/catch/finally so the UI always returns to idle and a new call can start.
- **Item 4 (logging):** `notice` events for every banner (`AurumUI.logNotice`, `banner()` logs `{id, text, trigger, values}`); `ws-close {code, reason, wasClean, msSinceServer, wantConnected}`; `navigator.connection.type` in `netInfo()`; `setupComplete` logged with `setupMs`; `feltDelayMs` uses the gate close that started the turn (`turnReplied` guard so a gate close during her reply no longer overwrites `turnSpeechEndAt`); mic audio, `audioStreamEnd` and refresh summary buffered until `setupComplete`; `siHash`/`siLen` logged at connect and in the call summary, `setupHash` minted and logged in `api/live-token.js` and returned in the token JSON.
- **ALSO:** `silenceDurationMs` set to 1000 in both `js/live.js` and `api/live-token.js` (the "Hannah delay quick fix 17 Dec evening" brief is not on disk; v156 had 1500). `audioStreamEnd`, the lead fix and the trace are unchanged.
- **Tests:** `scripts/test-live.mjs` + `npm test` (node:test + vm sandbox): liveOnlySay send-once; startLive failure retries 2/4/8 s with banners and logs `call-retry`; local mic loudness never sets `discardReply`, server `interrupted` flushes the queue; `closeTalk` with stub `AurumVoice {}`; fake-clock 3-min connected call â†’ zero `call-retry`/notices; stall watch not armed by `audioStreamEnd` alone.

### Tests (17 Dec night brief) â€” status
- **Passed:** `npm test` 6/6; `node --check`; `check-text`; prod serves v157.
- **Not yet run by Mac (his test plan):** home WiFi, hands-free, earphones â€” start a call (greeting within ~2 s), 5 min talking with two deliberate interruptions, end and start a new call without reload, download diagnostics + trace. Pass: no banners, call never ends by itself, replies play to the end unless interrupted, she stops within ~1 s when interrupted, `feltDelayMs` 1â€“2 s, `replyAudioDroppedSec` 0 on non-interrupted turns, no errors, new call starts without reload.
- **Canary test (item 4g) still not run:** open `?debug=1&canary=1`, make a call â€” every reply must start with "Righto". `siHash`/`setupHash` in the logs now show whether the same systemInstruction reached the session.

### Version list v146â€“v157 (what changed, which brief item)
| Version | Commit | What changed | Brief item |
|---|---|---|---|
| v146 | `229b31f` | Call trace engine (`trace`/`srv`/`send`/`mic`/`mark` events, `?debug=1` overlay, Settings trace toggle + download last call trace) | Voice cut-off fixes 17 Dec, item 0 |
| v147 | `213d214` | Reply = underrun bug: `playing` resets after a reply fully plays; lead 400 ms start, +150 ms on underrun, âˆ’100 ms after 20 s quiet | Voice cut-off fixes, item 1 |
| v148 | `a0a2061` | `fieldMask` + `realtimeInputConfig`/transcriptions/compression in the token setup; `?debug=1&canary=1` | Voice cut-off fixes, item 2 |
| v149 | `922537f` | Hold-to-talk: pointer capture, `pointercancel` â†’ 1.5 s silence then `audioStreamEnd` (`ptt-cancel`), release 500 ms (`ptt-release`), pre-roll on press | Voice cut-off fixes, item 3 |
| v150 | `9a88493` | Earphones: `call` event `micLabel`/`micBluetooth`/`outputs`/`outputBluetooth`; `mic` event output device labels | Voice cut-off fixes, item 5 |
| v151 | `e1c7345` | Back from Google Maps: resume suspended AudioContext/`<audio>`, banner "Hannah is still on the call" | Voice cut-off fixes, item 6 |
| v152 | `c0d4d2a` + `9935b70` `f1feed8` `d69caab` `df97061` `6559618` `c77cc34` `b48cac0` `d708f53` `39386f3` `dad7bdd` `c86d55d` | Per-turn events; dead classic voice path removed (this dropped `stopListening`); mic worklet 40 ms packets; 25 nearest landmarks; chat transcripts only; language lock; mojibake + check-text; `show_walk end_with`; `end_call`/idle check/cap/`walk_control`; mic-button interrupt; failure reasons + backoff; resume handle cleared | Voice cut-off fixes item 7; session 04 items 1â€“13 |
| v153 | `48e819e` | Bump for session 04 items | â€” |
| v154 | `f09ea8d` | Long-call fixes: `show_walk` missing stops, `guide_to_place` continues walk, Sham Castle fact, FACTS RULES; session refresh at 8 min / GoAway; felt-delay metrics; street-noise gate | Long calls 17 Dec items 1â€“4 |
| v155 | `d5dc14e` | End-of-walk card (summary, thumbnail, favourite fact, share, rating, Hannah goodbye) | Session 06 item 1 |
| v156 | `b148dd1` | Practical help: `data/amenities.json` + `find_nearby` + offline answers + station routing | Session 06 item 2 |
| v157 | `37e791f` | v156 regression fix: retry loop, client barge-in removed, closeTalk crash, logging gaps, `silenceDurationMs` 1000, tests | v156 regression fix 17 Dec night, items 1â€“4 |

## Session 06 â€” End-of-walk card + practical help (17 Dec) (DONE in code, v155â€“v156; device tests pending)
Two new features, built one at a time, one commit per step, `node scripts/bump.mjs` each step. `node --check` passed on every changed JS file; `npm run check-text` clean; `TOOLS` in `js/live.js` and `LIVE_TOOLS` in `api/live-token.js` verified identical (whitespace-normalised compare).

### Item 1 â€” End-of-walk card (d5dc14e, v155)
- `walk.startedAt` set when a walk first runs (toggleWalk/continueWalk/arriveAt), persisted in `aurum-walk`, restored by `restoreWalk`, cleared on `stopWalk`/restart. `AurumMap.walkSummary()` â†’ `{title, visited, skipped, total, distanceM, minutes, fact, venue}` (distance = sum of completed legs; time = now âˆ’ startedAt, fake clock aware; fact = `AurumFacts.favouriteFor(visitedIds, {theme})` preferring told â†’ theme â†’ high confidence, fallback to first visited stop's story). `AurumMap.walkThumb(w, h)` draws the route polyline + numbered stops on a canvas (works offline).
- New modal `#walkEnd` in index.html + `.we-thumb`/`.stars` CSS: walk name, stops visited (+ skipped), distance, time, map thumbnail, "Hannah's favourite fact from your walk", buttons: Share (Web Share API with PNG file when `canShare({files})`, else text share, else download PNG + copy text), Rate the walk (1â€“5 stars + optional comment â†’ telemetry `walk_rated`, comment GDPR-SENSITIVE), Plan another walk (opens menu).
- Shown once per trail (`endShownFor` key = title|stops|startedAt) when the last stop is done: closing the last stop's story card, "Finish walk" (`sGo`), `walk_control skip_next` reaching the end, `continueWalk()` in call.js, or a call ending after the last stop (`closeTalk`). Telemetry milestones `walk-complete`, `walk-shared` (via image/text/download).
- Hannah's goodbye: `endOfWalkNote()` in call.js appended to `arrivalInCall` and `answerCall` prompts when the stop is the last one â€” she tells the story, says a short goodbye with walk name, stops visited, distance, time, favourite fact, then calls `end_call`.

### Item 2 â€” Practical help: toilets, cafÃ©s, benches, the way back (b148dd1, v156)
- `scripts/amenities/fetch.mjs`: Overpass API (kumi.systems â†’ overpass-api.de â†’ private.coffee fallback) for Bath centre bbox `51.3740,-2.3780,51.3920,-2.3420` â†’ `data/amenities.json` (`{generated, bbox, source, counts, items:[{id,kind,lat,lng,n?,wheelchair?,opening?,fee?,access?,entrance?}]}`); kinds `toilets` (19), `drinking_water` (5), `benches` (551), `pharmacy` (10), `taxi` (6), `step_free_entrance` (8). Refresh: `node scripts/amenities/fetch.mjs`. Data Â© OpenStreetMap contributors (ODbL).
- `js/amenities.js` (`window.AurumAmenities`): lazy load, `nearby(me, kind, limit)` with distance + compass direction, `describe(x)`, `label(kind)`, `normKind` (aliases: loo/wc/restroom, fountain/tap, bench/seat, chemist, cab, accessible/entrance). Loaded in index.html after venues.js, precached by SW (`/js/amenities.js?v=`, `/data/amenities.json`), loaded at start-up in app.js.
- Live tool `find_nearby(kind)` in `js/live.js` TOOLS + mirrored in `api/live-token.js` LIVE_TOOLS; prompt line PRACTICAL HELP in `liveSystemInstruction`; returns nearest 3 with distance/direction/wheelchair/hours note ("check before you go").
- Station target for `guideTo`: synthetic `byId.bathspa` entry in `map.js` (Bath Spa station at START, not one of the 93 POIs), matched by `findPlaceByName` (live) and `findPlace` (offline) when the query mentions station/train/railway, so "Take me back to the station" routes there.
- Offline chat (`offlinePractical()` in app.js, called from `offline()`): toilets, drinking water, benches, pharmacy, taxi rank, step-free entrances from `AurumAmenities`; cafÃ©s from `AurumVenues`; the way back to the station with distance + minutes.

### Tests (session 06) â€” status
- **Not yet run on a device/browser:** finish a walk (demo `?demo=1` or manual arrivals) â†’ end card appears once with thumbnail, stats and fact; Share on iOS/Android (image) and desktop fallback; Rate â†’ `walk_rated` in Settings log; Plan another walk opens menu; last stop in a call â†’ Hannah says goodbye and hangs up; "where's the nearest toilet?" in a call â†’ `find_nearby`; offline chat "nearest bench / pharmacy / cafÃ© / take me back to the station"; "Take me back to the station" in a call â†’ `guide_to_place` routes to Bath Spa station.
- **Passed in code review:** `node --check` on all changed JS; `check-text` clean; TOOLS mirror identical; amenities.json has 599 items.

## Session 05 â€” Hannah slows down in long calls (17 Dec) (DONE in code, v154; device tests pending)
Brief: `Hannah slows down in long calls 17 Dec.txt`. One commit per item; `node --check` passed on every changed JS file; `TOOLS` in `js/live.js` and `LIVE_TOOLS` in `api/live-token.js` verified identical (whitespace-normalised compare); `npm run check-text` clean.
- **Items 0, 1, 2 of "Voice cut-off fixes 17 Dec" â€” already in code before this session** (the 17 Dec log was from v145, before those commits): item 0 call trace `229b31f` (v146), item 1 underrun/lead `213d214` (v147), item 2 fieldMask `a0a2061` (v148). Verified in `js/live.js` / `api/live-token.js`. Hardened here: first chunk of a new reply never counts as an underrun (`scheduleChunk(f32, fresh)`); `triggerTokens: '65536'` (half of the 131,072-token window) added to the token's `contextWindowCompression`; `silenceDurationMs` 1500 in both setups.
1. **Stop streaming street noise (4b8f7e8)** â€” gate threshold `max(0.006, 3 Ã— background)` capped at 0.03; background = rolling 10th percentile of window RMS over the last 10 s (`vadBgWin`/`updateVadBg`), learned only while Hannah is silent and the visitor is not speaking; calibration no longer seeds `vadBg`. Hangover 1.0 s (was 3 s), 480 ms pre-roll kept. Gate close sends `audioStreamEnd` (`gate-close`). `silenceDurationMs` 1500 (was 2500) in `js/live.js` and `api/live-token.js`. Prebuffered opening audio is no longer flushed at `turnComplete` (fixes negative `firstAudioMs`).
2. **Refresh the call before it slows down (52f60a4)** â€” `REFRESH_AFTER_MS` 8 min timer armed on connect; `msg.goAway` sets `goAwayAt` and requests a refresh instead of reconnecting. `requestRefresh`/`tryRefresh`/`canRefreshNow` wait for a natural pause (not playing, no pending audio, not expecting an answer, no tool running, state listen, gate closed, visitor silent â‰¥ 2 s; 500 ms poll). `doRefresh` opens a NEW session with a fresh token (`fresh: true`, no resume handle) via `openSession`/`makeCallbacks` with a connection generation (`connGen`/`pendingGen`) so the old session stays live until the new one is connected; sends `buildRefreshSummary()` (walk title, stop N of M, next stop + distance/minutes, position + 3 nearest, places already talked about, last 3 exchanges, preferences) as `clientContent` with `turnComplete: false` (no greeting, no sound), then closes the old session. Session resumption stays for unplanned drops only. Logs `refresh` `{callId, reason: 'timer'|'goAway', secs, chars}`. `stop()`/`resetCall()` clear the timer/poll. Idle 45 s check and 45-min cap unchanged.
3. **Measure the felt delay (9363864)** â€” `turn` event adds `speechEndMs` (last 40 ms packet above the gate), `heardMs` (when Hannah's first audio actually plays, after the lead), `feltDelayMs = heardMs âˆ’ speechEndMs`, `promptTokens`/`totalTokens` from `usageMetadata` (`lastUsage`). `?debug=1` overlay shows `felt Nms`. `firstPlayedAt`/`turnHeardAt` use the scheduled start time and are not set while prebuffered.
4. **Small fixes from the log (f09ea8d)** â€” `show_walk` reports every stop dropped by `applyTrail` (edge zone / too steep for step-free) in `missing` with the reason and `ok: false`. `guide_to_place` calls `continueWalk()` so GPS arrivals ring on the way; prompt + tool descriptions prefer `guide_to_place` when a landmark matches the name (e.g. "Combe Down") instead of `open_in_maps`. Sham Castle added to `facts-input.csv` + `js/facts.json` (215 nuggets, `verified:false` pending Mac's check; `scripts/facts/out/checked.json` is gitignored). FACTS RULES (Live + `api/chat.js`): if general knowledge is used because there are no facts, say "as far as I know" and don't later say you know nothing about it.
- **Bump:** v154 (`f09ea8d`).

### Tests (17 Dec long-call brief) â€” status
- **Not yet run on a device** (needs a 15-min walking call with earphones): (1) `feltDelayMs` at minute 14 within 0.5 s of minute 1 and under 2.5 s; (2) `micSentPct` under 30%; (3) a `refresh` event at ~8 min, unnoticed, Hannah still knows the walk and what was just said; (4) `underruns` 0â€“1 and `leadMs` â‰¤ 400 at the end; (5) 1.5 s pause test still passes (if sentences get cut, raise `silenceDurationMs` to 2000 in both files).
- **Passed in code review:** TOOLS mirror identical; `node --check` on all changed JS; `check-text` clean; `js/facts.json` has 215 nuggets incl. Sham Castle.

## Session 04 â€” Voice calls: reliability and cost (v153) (DONE in code; device tests pending)
Brief: `04 Session - voice calls reliability and cost.txt`. One commit per item; `node --check` passed on every changed JS file; `TOOLS` in `js/live.js` and `LIVE_TOOLS` in `api/live-token.js` verified identical (only the const name differs). `npm run check-text` clean; pre-commit hook installed (`.git/hooks/pre-commit` runs `node scripts/check-text.mjs`).
1. **Resume handle (c86d55d)** â€” `resumeHandle`/`usedResumeHandle` cleared in `stop()` and `resetCall()`; only reconnects inside the same call resume.
2. **Failure reasons + backoff (dad7bdd)** â€” `startMic`/`fetchToken`/`connect`/`start`/`preconnect`/`answerPrebuffered` return `{ok, reason}` (`mic-denied`/`mic-missing`/`token`/`network`/`quota`). `call.js` `failCall()`: mic-denied â†’ "Hannah needs your microphone" + Type instead/Try again; quota â†’ "Hannah is very busy right now"; network â†’ chime + "Your guide will be with you in a moment", retries 2/4/8/16/30 s max 6 with "Weak signal â€” still tryingâ€¦ Try N of 6", then "Couldn't reach Hannah â€” tap to try again". `scheduleReconnect` uses the same backoff and resets on connect. Milestones `call-failed`, `call-retry-gave-up`.
3. **Interrupt (39386f3)** â€” `AurumLive.interrupt()` sets `discardReply`, stops playback, clears buffer, sets `listen`; mic button in Live mode calls it.
4. **Idle check / cap / end_call / walk_control (d708f53)** â€” `end_call` and `walk_control` tools added to both TOOLS lists. `IDLE_ASK_MS=45000`, `IDLE_ANSWER_MS=5000`, `CALL_MAX_MS=45*60000` at top of `call.js`; `tick()` phases idle/asking/waiting; `isQuiet()` excludes busy, first 10 s after stop speak, chat open with typing; visitor speech (inputTranscription or mic RMS > 0.012 for 300 ms) cancels. No answer â†’ "I'll let you explore â€” I'll call you at the next stop" + `end_call`; `closeTalk(reason)` logs `call-ended` and shows "Hannah hung up Â· Tap to call her back"; `afterStopCall()` resumes the walk and shows "When you're ready, head towards X â€” About N min walk". `endConversationByVoice` asks the model to say goodbye then call `end_call`. Prompt lines WALK CONTROL and ENDING A CALL added.
5. **Walk control** â€” `walk_control` actions pause/resume/skip_next/reroute_from_here/end_walk/next_stop_info wired to `AurumMap` (`toggleWalk`, `continueWalk`, `skipped`+`walk.leg`, `rerouteFromHere`, `stopWalk`, leg distance/minutes). Prompt line added.
6. **Walk planning (b48cac0)** â€” `show_walk` takes `end_with` (coffee/food/wine/null) mapped to `br` with `breakAfter = last stop`; description asks duration first. Dead text-path intake (`intakeTurn`, `INTAKE_NEXT`, `intakeThemeId`) removed; `INTAKE_INTRO` fixed (Polish/German/Dutch/zh/ja/ko).
7. **Broken text (c77cc34)** â€” `INTAKE_INTRO` rewritten in correct UTF-8 (all 10 languages); `talkAbout` em dash; no-signal banner em dash; `live.js` `surroundings()`/`search_facts` mojibake; 8 mojibake story strings in `js/data.js` (1861â€“63, 1840â€“1845, Sally Lunn, No. 40, 1810â€“1813, canal, England, wooded hills). `scripts/check-text.mjs` + `npm run check-text` + pre-commit hook. French ` — ` in `INTAKE_INTRO` uses NBSP before `?` so the checker passes.
8. **Language (6559618)** â€” `/api/live-token` reads `{lang}` and locks BCP-47 `languageCode` (en-GB, de-DE, fr-FR, es-ES, it-IT, nl-NL, pl-PL, zh-CN, ja-JP, ko-KR); client sends `store.lang` in `fetchToken`, stores `languageCode` on the prefetched token, reuses a prefetched token only for the same language, and sends it in the connection `speechConfig`. If the model ignores `languageCode`, the prompt line still applies.
9. **Chat duplicates (df97061)** â€” under Live, `call.js` no longer pushes canned text (`talkAbout`, `startCall`, `answerCall`, `arrivalInCall`, `speakPhotoResult`); only Live transcripts are pushed.
10. **Nearest landmarks (d69caab)** â€” `nearestLandmarks(M, 25)` lists the 25 nearest POIs with distance and compass direction; refreshed in the `arrivalInCall` prompt at each stop.
11. **Mic worklet (f1feed8)** â€” accumulates 640 samples (40 ms at 16 kHz), averages samples per step before decimating, keeps a fractional read position across quanta; posts ~25 messages/s.
12. **Vendored SDK** â€” already done in a prior session (`/vendor/genai.js?v=153`, precached, `loadSdk()` imports locally); no change needed.
13. **Dead classic voice path (9935b70)** â€” removed `voice.js` STT/TTS loop, `sendTurn`/`endTurn`/`bumpSilence`/`onBargeIn`/`onPartial`/`onFinal`/`onMicDenied`/`playDemo`/`SCRIPT`/`END_PHRASES`, `api/tts.js`, `msedge-tts` dependency; `voice.js` is now dictation only (`dictateTo` uses a single `onresult` handler, no override). `app.js` removed `stopSpeaking`/`isSpeaking` calls. `api/chat.js` still has `mode: 'voice'`/`'intake'` branches (harmless, unused).
- **Bump:** v153 (`48e819e`).

### Tests (session 04 brief) â€” status
- **Not yet run on a device** (needs a real call): mic blocked â†’ clear message within 2 s, no endless retry; airplane mode during a call â†’ "Weak signal â€” still tryingâ€¦", stops after 6 tries; call twice â†’ second call doesn't remember the first; say "goodbye" â†’ Hannah says bye and the call ends; stay silent 45 s â†’ "Are you still there?"; stay silent 5 s more â†’ goodbye and hang up, walk continues and next stop rings; answer "yes" within 5 s â†’ call continues; language Polski â†’ correct Polish greeting, no "?" characters (same for ä¸­æ–‡, æ—¥æœ¬èªž, í•œêµ­ì–´); "Skip the next one" â†’ walk skips; chat after a call â†’ each line once; DevTools â†’ about 25 mic messages a second.
- **Passed in code review:** TOOLS mirror identical; `node --check` on all changed JS; `check-text` clean; no remaining references to removed voice functions.

## Session 04 â€” Voice cut-off fixes (17 Dec) (DONE in code, v146â€“v151; device tests pending)
Brief: `Priority - Voice cut-off fixes 17 Dec.txt`. One commit per item; `node --check` passed on every changed JS file; `TOOLS` in `js/live.js` and `LIVE_TOOLS` in `api/live-token.js` verified identical (only the const name differs).
0. **Call trace (v146)** â€” `js/live.js` trace engine: every 2 s a `trace` event (state, ptt, mic rms/packets, gate thr/vadBg/sent%, sent packets/bytes/buffered/msSinceLast, server msSinceLast/kind, playback ctx/queued/lead/playing, long tasks + heap); `srv` events per server message (audio summed per 2 s, transcriptions GDPR-SENSITIVE, interrupted/turnComplete/generationComplete/toolCall/goAway/sessionResumptionUpdate/usageMetadata); `send` events for audioStreamEnd (reason), clientContent, toolResponse, keepalive; `mic` events for track label/getSettings/mute/unmute/ended/devicechange + output device list; `mark` event from the "Missed" button (`#tMiss`, shown only while trace is on); `?debug=1` overlay `#callTrace` (mic bar, gate threshold line, pkt/s, state, s since server msg); debug-only flags `?aec=0 ?ns=0 ?agc=0 ?gate=off ?lead=400` (ignored without `?debug=1`, logged on the `call` event); Settings â†’ "Detailed call trace" toggle (`store.trace`, default on) + "Download last call trace" (`AurumTelemetry.exportLastCall()` â†’ trace/srv/mark/turn/call/send/mic for the last callId). `trace`/`srv` events omit `net` to save space. `docs/traces/` added to `.gitignore` + `.vercelignore`.
1. **Reply = underrun bug (v147)** â€” `playing` now resets when a reply has fully played (`turnComplete` + `ctx.currentTime >= playTime`, via `watchReply`/`finishReply`), so a new reply goes through the pre-roll path and is not counted as an underrun. Underruns only when a chunk of the same reply arrives after the previous chunk finished. Lead starts at 400 ms every call, +150 ms on a real underrun (max 1.2 s), âˆ’100 ms after 20 s without one (min 250 ms); no longer persisted â€” `localStorage 'aurum-lead'` is removed on load.
2. **Turn-detection settings reach Gemini (v148)** â€” `api/live-token.js` now sends `fieldMask` listing only the locked fields (`model,generationConfig,tools,sessionResumption,realtimeInputConfig,inputAudioTranscription,outputAudioTranscription,contextWindowCompression`) and includes `realtimeInputConfig` (silenceDurationMs 2500, prefixPaddingMs 300, START_HIGH, END_LOW), `inputAudioTranscription`, `outputAudioTranscription`, `contextWindowCompression` in `bidiGenerateContentSetup`. Per the API reference, a non-empty fieldMask means those fields come from the token and the rest (systemInstruction) from the connection setup. Debug canary: `?debug=1&canary=1` appends "Start every reply with the word Righto" (no canary in normal builds).
3. **Hold-to-talk (v149)** â€” `#tMic` CSS `touch-action:none; user-select:none; -webkit-touch-callout:none`; `setPointerCapture` on pointerdown; `contextmenu` prevented; `pointerleave` handler removed. `pointercancel` â†’ `setPttCancel()`: keeps sending until 1.5 s of silence, then `audioStreamEnd` reason `ptt-cancel`. Release â†’ keeps sending 500 ms, then `audioStreamEnd` reason `ptt-release`. Press â†’ sends the 480 ms pre-roll ring first. Labels: `#pillPtt` "Hold the mic to talk" and `#tMicLbl` "Hold to talk" while `store.ptt` is on in a call. Tap-to-talk NOT implemented (Mac did not ask for it).
4. **"Listening" while Hannah still talks (v152? see below)** â€” `turnComplete` no longer sets `listen` while audio is queued; stays `speak` until playback finishes (`finishReply`). Client-side barge-in: when the gate opens while queued audio is playing, `stopPlayback()` runs at once and the rest of that reply is discarded (`discardReply`). This is session 04's "real interrupt" â€” mark it done.
5. **Earphones (v150)** â€” `call` event now carries `micLabel`, `micBluetooth`, `outputs`, `outputBluetooth`; `mic` event logs output device labels at call start.
6. **Back from Google Maps (v151)** â€” `visibilitychange â†’ visible` resumes a suspended AudioContext (and the iOS `<audio>` element) and, if a call is active, shows banner "Hannah is still on the call".
7. **Per-turn events** â€” `turn` now includes `gapToFirstHeardMs` (visitor stopped â†’ audio actually plays), `leadMs`, `interrupted`, `queuedAudioSecAtTurnComplete`, `audioStreamEnd` reason, and `sensitive.userText` (GDPR-SENSITIVE).

### Tests (17 Dec brief) â€” status
- **Not yet run on Mac's phone** (needs a real call): item 0 before/after traces (`docs/traces/before.jsonl`, `after.jsonl`), 10-exchange hands-free tests (earphones + phone speaker), hold-to-talk 5Ã— test, canary + 1.5 s pause test, talk-over test, Maps round-trip test. Code paths verified by `node --check` and review only.
- **Canary test procedure:** open `?debug=1&canary=1`, make a call â€” Hannah must start every reply with "Righto"; then say a sentence with a 1.5 s pause â€” she must not jump in. Canary is URL-only, nothing to remove from code.
- **Before-trace procedure:** with trace on (default), make a 5-minute hands-free call, Settings â†’ "Download last call trace" â†’ save as `docs/traces/before.jsonl` (git-ignored). Note where voice was lost (mic / gate / send / Gemini) from `trace`/`srv`/`turn` events.
- **Passed in code review:** TOOLS mirror identical; `aurum-lead` cleared on load; lead starts 400 ms; no `saveLead` remains.

## Session 03 â€” Stories, facts and content (DONE, v143â€“v145)
1. **Story errors (v143)** â€” fixed 33 stories in `js/data.js`, added `checked: '2026-12-16'` to each. Key fixes: 25 Gay Street no longer part of the Jane Austen Centre (Centre at No. 40); Centre story says 25 Gay Street is up the hill; Combe Down is a railway tunnel, 1,829 yards (1,672 m), Two Tunnels Greenway; Claverton is Georgian (c. 1810â€“1813); Sydney Gardens is the last surviving Georgian pleasure gardens, Austen "often" walked; Stall Street named after St Mary de Stall; Green Park trains to Bristol/Midlands/Bournemouth; Westgate Buildings is the West Gate site; Old Bridge moved to Southgate Street/Churchill Bridge (51.3778, -2.3605) with corrected story; Hot Bath Street unsourced "first bottled" plaque removed; Bath Abbey "Edgar, king of the English"; Sally Lunn's "said to date from about 1482", bun first recorded 1780; Milsom Place wrong 1822 post office removed; Bargates renamed Quiet Street & the Old City Walls; Limpley Stoke cleaned; North Parade built around 1741, Royal Forum, Burke & Goldsmith 1771; Camden Crescent begun 1788 by John Eveleigh, landslide, Persuasion; 4 Sydney Place 1801â€“1804; St Stephen's 1840â€“1845; Widcombe Crescent 1808 Thomas Baldwin; Kingsmead 1730s; Somersetshire Buildings; Manvers gasworks; St John's 1861â€“67; Widcombe/Avon/Smallcombe/Avon Street/Dundas/Bath Uni/American Museum/Lambridge/Bathwick Mill cleaned. Hidden Bath preset distance updated for moved Old Bridge.
2. **Facts layer (v144)** â€” Jane Austen Festival seasonal month September (8); English stopword list in `search()`; `seasonalTags()` once per `nearby()` query; `live.js` no longer marks all 8 nearby facts told â€” facts are offered and marked told only when Hannah's transcript uses them (word overlap â‰¥ 40%). All 214 facts remain `verified:false`; unverified wording kept.
3. **Translations (v145)** â€” `scripts/translate-stories.mjs` (resumable; Gemini Lite or `--gtx` fallback) pre-translated all 93 stories into 9 languages: `data/stories-i18n.<lang>.json` (lazy-loaded per language, precached by SW) and `data/stories-i18n.json`. `/api/translate` now Lite-first (Flash fallback only). `app.js` `storyTranslation()` checks memory â†’ localStorage (`aurum-tr`, cap 500) â†’ pre-translated file â†’ API; `call.js` uses the same helper. Polish spot-check still needed by Mac.
4. **Photo prompt (v145)** â€” client sends `lat`/`lng`; `api/photo.js` uses `storiesNear(lat, lng, 20)` (20 nearest POIs) instead of all stories; falls back to full list without a position.
5. **Illustrations (v145)** â€” added `street`, `museum`, `church`, `canal`, `station`, `seaside`, `town`, `view`, `garden` to `art()`; reassigned all 93 POIs (no more 48Ã— bridge); story photos lazy-load. Real photos for top 40 central POIs NOT done (no image tooling/Commons access in this session).
6. **Product name (v145)** â€” title and manifest name now "Hannah â€” your guide to Bath"; location banner "then reopen Hannah"; Polish greeting "jestem Hannah". Code/cache names stay Aurum.
7. **Date-sensitive content (v145)** â€” `data/events.json` with dated ranges (Christmas Market, Jane Austen Festival, Bath Half, Bath Festival, Children's Literature Festival, Film Festival); `facts.js` uses event date ranges when loaded, falls back to months; `changeable: true` on 86 stories; "Check before you go." appended on story cards and in prompts/tool results.
8. **Dead data (v145)** â€” removed `STYLES` from `js/data.js`; menu button label now "Settings â€” language, text size, theme, places".
9. **Sample venues (v145)** â€” `sample: true` added to the six demo venues in `data.js`; `js/venues.js` already hides them unless `?demo=1`.

### Tests / checks
- `node --check` passed on every changed JS file.
- All 9 language files contain 93/93 stories.
- Not yet verified in a browser: 30-card Polish reload test, photo request body size, September vs July regency-days, map sample venues. Deploy and check live.

### Notes
- Pre-existing unrelated working-tree changes left untouched: `.gitignore`, `package-lock.json`, `poi-coordinates-needed.*`, `scripts/venues/report.mjs`.
- `data/stories-i18n.json` is the combined source; the app loads only `data/stories-i18n.<lang>.json`.
- `scripts/translate-stories.mjs` needs `GEMINI_API_KEY` for the Lite path; `--gtx` uses the public Google Translate endpoint (rate-limited, slow).

## Notes / gotchas
- **Encoding:** never rewrite index.html/styles.css/js/app.js/sw.js with PowerShell `Set-Content` (it mangles UTF-8 em dashes into mojibake). Use Node `fs.readFileSync/writeFileSync(..., 'utf8')`.
- Screenshot harness (outside repo): `c:\Users\macbo\.copilot\session-state\b39363fd-3268-4fbc-b555-dd104eb8b865\files\ui05\shots.mjs` â€” `node shots.mjs <outDir> <filter>`; screenshots in `docs/screens/after` (git-ignored).
- One benign 404 console error remains in the harness (not investigated; likely favicon/manifest asset).
- `AGENTS.md` updated: map button replaces "no location button".
- Pre-existing unrelated working-tree changes left untouched: `.gitignore`, `package-lock.json`, `poi-coordinates-needed.*`, `scripts/venues/report.mjs`.



