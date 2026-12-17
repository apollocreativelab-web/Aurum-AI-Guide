# Handover — Hannah (Bath guide PWA)

## Session 03 — Stories, facts and content (DONE, v143–v145)
1. **Story errors (v143)** — fixed 33 stories in `js/data.js`, added `checked: '2026-12-16'` to each. Key fixes: 25 Gay Street no longer part of the Jane Austen Centre (Centre at No. 40); Centre story says 25 Gay Street is up the hill; Combe Down is a railway tunnel, 1,829 yards (1,672 m), Two Tunnels Greenway; Claverton is Georgian (c. 1810–1813); Sydney Gardens is the last surviving Georgian pleasure gardens, Austen "often" walked; Stall Street named after St Mary de Stall; Green Park trains to Bristol/Midlands/Bournemouth; Westgate Buildings is the West Gate site; Old Bridge moved to Southgate Street/Churchill Bridge (51.3778, -2.3605) with corrected story; Hot Bath Street unsourced "first bottled" plaque removed; Bath Abbey "Edgar, king of the English"; Sally Lunn's "said to date from about 1482", bun first recorded 1780; Milsom Place wrong 1822 post office removed; Bargates renamed Quiet Street & the Old City Walls; Limpley Stoke cleaned; North Parade built around 1741, Royal Forum, Burke & Goldsmith 1771; Camden Crescent begun 1788 by John Eveleigh, landslide, Persuasion; 4 Sydney Place 1801–1804; St Stephen's 1840–1845; Widcombe Crescent 1808 Thomas Baldwin; Kingsmead 1730s; Somersetshire Buildings; Manvers gasworks; St John's 1861–67; Widcombe/Avon/Smallcombe/Avon Street/Dundas/Bath Uni/American Museum/Lambridge/Bathwick Mill cleaned. Hidden Bath preset distance updated for moved Old Bridge.
2. **Facts layer (v144)** — Jane Austen Festival seasonal month September (8); English stopword list in `search()`; `seasonalTags()` once per `nearby()` query; `live.js` no longer marks all 8 nearby facts told — facts are offered and marked told only when Hannah's transcript uses them (word overlap ≥ 40%). All 214 facts remain `verified:false`; unverified wording kept.
3. **Translations (v145)** — `scripts/translate-stories.mjs` (resumable; Gemini Lite or `--gtx` fallback) pre-translated all 93 stories into 9 languages: `data/stories-i18n.<lang>.json` (lazy-loaded per language, precached by SW) and `data/stories-i18n.json`. `/api/translate` now Lite-first (Flash fallback only). `app.js` `storyTranslation()` checks memory → localStorage (`aurum-tr`, cap 500) → pre-translated file → API; `call.js` uses the same helper. Polish spot-check still needed by Mac.
4. **Photo prompt (v145)** — client sends `lat`/`lng`; `api/photo.js` uses `storiesNear(lat, lng, 20)` (20 nearest POIs) instead of all stories; falls back to full list without a position.
5. **Illustrations (v145)** — added `street`, `museum`, `church`, `canal`, `station`, `seaside`, `town`, `view`, `garden` to `art()`; reassigned all 93 POIs (no more 48× bridge); story photos lazy-load. Real photos for top 40 central POIs NOT done (no image tooling/Commons access in this session).
6. **Product name (v145)** — title and manifest name now "Hannah — your guide to Bath"; location banner "then reopen Hannah"; Polish greeting "jestem Hannah". Code/cache names stay Aurum.
7. **Date-sensitive content (v145)** — `data/events.json` with dated ranges (Christmas Market, Jane Austen Festival, Bath Half, Bath Festival, Children's Literature Festival, Film Festival); `facts.js` uses event date ranges when loaded, falls back to months; `changeable: true` on 86 stories; "Check before you go." appended on story cards and in prompts/tool results.
8. **Dead data (v145)** — removed `STYLES` from `js/data.js`; menu button label now "Settings — language, text size, theme, places".
9. **Sample venues (v145)** — `sample: true` added to the six demo venues in `data.js`; `js/venues.js` already hides them unless `?demo=1`.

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
- Screenshot harness (outside repo): `c:\Users\macbo\.copilot\session-state\b39363fd-3268-4fbc-b555-dd104eb8b865\files\ui05\shots.mjs` — `node shots.mjs <outDir> <filter>`; screenshots in `docs/screens/after` (git-ignored).
- One benign 404 console error remains in the harness (not investigated; likely favicon/manifest asset).
- `AGENTS.md` updated: map button replaces "no location button".
- Pre-existing unrelated working-tree changes left untouched: `.gitignore`, `package-lock.json`, `poi-coordinates-needed.*`, `scripts/venues/report.mjs`.
