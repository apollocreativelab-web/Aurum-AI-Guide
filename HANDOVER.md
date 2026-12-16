# Handover — Hannah (Bath guide PWA)

## Session 05 — UI polish and accessibility (DONE, v131–v141)
All 12 items from the brief committed one per commit, each with a version bump:
1. Light-only colour scheme (v131) — `:root{color-scheme:light}`, plain light values, `<meta name="color-scheme" content="light">`, solid white modal/story backgrounds, stone illustration colour fixed.
2. Top bar row (v132) — `#hannahPill` moved to body; `.bar` = menu button + `.topmid`; `#status` and `#banner` live inside `.topmid` so the next-stop card never covers the menu button; status text ellipsised; malformed SVG path fixed.
3. Theme chips (v133) — `#themeOpt` is a wrapping chip row with icon + short label (full name in `title`); selected chips/options use brand background + white text + tick.
4. Chat modal (v134) — sticky header and composer, only `#chatBody` scrolls; smart scroll (top-aligns tall messages); placeholder "Ask Hannah…"; 48px input/button.
5. Story card (v135) — photo credit removed on image error; walk-card fallback listener attached after render; solid navy 48px close X; phone icon + "Talk to Hannah" on `#sTalk`; phone icon on `#tAnswer`.
6. Start page (v136) — green "Call your guide" button; mic+location hint line; compact "©" map credit button (opens Settings); credits in Settings.
7. Map clutter (v137) — during a walk other layer-1 POIs render small (16px), layers 2/3 hidden below zoom 17; invisible 44px hit areas on `.pin-dot` and `.pin-venue`.
8. Map button (v138) — `#mapBtn` above the zoom control: centre on me / show whole walk (icon + aria-label switch); hidden when no GPS fix and no walk; dead `#overview` listener removed; Leaflet zoom buttons 44px with aria-labels.
9. Older iPhones (v139) — plain rgba/rgb fallback before every `color-mix()` (19 rules); no `light-dark()` remains; `100vh` fallback before `100svh` on body.
10. Text/fonts/weight (v140) — only Inter + Outfit loaded; `img/logo-256.webp` (28 KB) via `<picture>` + precached; darker gold `--gold-ink:#8a6a1c` for `.kick` text and focus ring; **smaller sleek text** (Mac's instruction): base `--fs` 16px, text sizes Standard 15 / Large 16 / Extra large 19, headings reduced (start h1 2.1rem, modal titles 1.25–1.35rem, story h2 1.5rem, body 1rem).
11. Accessibility (v141) — modals: focus moves into panel on open, returns to opener on close, Esc closes all, `#mapwrap` gets `aria-hidden` + `inert` while a modal is open; `#pillLive` aria-live="polite" announces Listening / Hannah is speaking / thinking / calling; zoom buttons labelled.
12. Dead CSS removed (v141) — `.brand`, `.callbtn`, `.fabs`, `.actions`, `.listen`, `.styles`, `.sty` (21 rules).

## Notes / gotchas
- **Encoding:** never rewrite index.html/styles.css/js/app.js/sw.js with PowerShell `Set-Content` (it mangles UTF-8 em dashes into mojibake). Use Node `fs.readFileSync/writeFileSync(..., 'utf8')`.
- Screenshot harness (outside repo): `c:\Users\macbo\.copilot\session-state\b39363fd-3268-4fbc-b555-dd104eb8b865\files\ui05\shots.mjs` — `node shots.mjs <outDir> <filter>`; screenshots in `docs/screens/after` (git-ignored).
- One benign 404 console error remains in the harness (not investigated; likely favicon/manifest asset).
- `AGENTS.md` updated: map button replaces "no location button".
- Pre-existing unrelated working-tree changes left untouched: `.gitignore`, `package-lock.json`, `poi-coordinates-needed.*`, `scripts/venues/report.mjs`.
