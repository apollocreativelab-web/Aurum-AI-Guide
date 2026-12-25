// Shared server helpers for Aurum API functions (Vercel serverless).
// Env vars (set in Vercel dashboard, never in code):
//   GEMINI_API_KEY  — Google AI Studio key (free tier) — chat, walk builder, photo, translate
//   ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID (optional) — nicer TTS; falls back to Gemini TTS, then browser voice
import { readFileSync } from 'fs';
import { join } from 'path';

let cachedTools = null;
export function loadTools() {
  if (cachedTools) return cachedTools;
  try {
    cachedTools = JSON.parse(readFileSync(join(process.cwd(), 'data', 'hannah-tools.json'), 'utf8'));
    if (!Array.isArray(cachedTools)) cachedTools = [];
  } catch (e) {
    cachedTools = [];
  }
  return cachedTools;
}

let cachedRules = null;
export function loadRules() {
  if (cachedRules) return cachedRules;
  try {
    const j = JSON.parse(readFileSync(join(process.cwd(), 'data', 'hannah-rules.json'), 'utf8'));
    cachedRules = Array.isArray(j) ? j : (Array.isArray(j.rules) ? j.rules : []);
  } catch (e) {
    cachedRules = [];
  }
  return cachedRules;
}

let cachedData = null;
export function loadData() {
  if (cachedData) return cachedData;
  try {
    const raw = readFileSync(join(process.cwd(), 'js', 'data.js'), 'utf8');
    // Strip leading comment/whitespace, the assignment, and trailing semicolon
    const json = raw.trim().replace(/^\/\*[\s\S]*?\*\//, '').trim().replace(/^window\.AURUM_DATA\s*=\s*/, '').replace(/;\s*$/, '');
    cachedData = JSON.parse(json);
    if (!Array.isArray(cachedData.S) || !cachedData.S.length) throw new Error('empty catalog');
  } catch (e) {
    cachedData = { S: [], V: [] };
  }
  return cachedData;
}

export function catalog(nearLatLng = null) {
  const { S } = loadData();
  // Numbered list (s1..s93) — models reliably copy numbers; raw ids like "roman" get invented.
  // Layer: 1=Icons (must-see), 2=Favourites (beloved local), 3=Hidden Bath (connoisseur detail).
  // Centre + edge only (day-trip towns removed); the visitor's 25 nearest come first
  // with walking minutes so the model can plan from where they actually are.
  const hav = (a, b) => { const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  const rows = S.map((s, i) => ({ s, i, d: nearLatLng ? hav(nearLatLng, s) : null }));
  const line = (r) => `s${r.i + 1} = ${r.s.n} [layer ${r.s.layer || 2}; ${r.s.t.join(', ')}${r.s.sf === false ? ', not step-free inside' : ''}${r.s.steep ? ', steep climb' : ''}${r.s.changeable ? ', check before you go' : ''}] ${r.s.m} min at stop${r.d != null ? `, ${Math.max(1, Math.round((r.d * 1.3) / 60))} min walk` : ''}`;
  if (!nearLatLng) return rows.map(line).join('\n');
  const near = rows.slice().sort((a, b) => a.d - b.d).slice(0, 25);
  const nearSet = new Set(near.map((r) => r.i));
  const rest = rows.filter((r) => !nearSet.has(r.i));
  return [...near.map(line), ...rest.map(line)].join('\n');
}
// Map model stop refs (s1..s18, or real ids, or invented names) to real catalog ids.
export function normalizeStops(stops) {
  const { S } = loadData();
  const valid = new Set(S.map((s) => s.id));
  const byName = {};
  for (const s of S) byName[s.n.toLowerCase().replace(/^the /, '')] = s.id;
  // Old names of merged duplicates still resolve.
  const NAME_ALIASES = {
    'bath spa & the hot springs': 'roman', "the beehive & the assembly rooms' cellars": 'assembly',
    'bathwick & the sydney gardens': 'sydney', 'widcombe & the festival fields': 'widcombe',
    'camden place': 'camden', "bath farmers' market": 'greenpark', 'riverside walk & the weir': 'avon',
    'combe down village': 'combedown', 'smallcombe & the garden cemetery': 'smallcombe',
    'avon street heritage trail': 'avonst', 'claverton pumping station engine': 'clavel',
    'avon valley path': 'dundas', 'dundas aqueduct viewpoint': 'dundas', 'limpley stoke': 'limpley',
    'limpley stoke viewpoint': 'limpley', 'limpley stoke lock & aqueduct': 'limpley',
    'limpley stoke & the valley': 'limpley', 'limpley stoke viewpoint & locks': 'limpley',
    'lambridge place & the mill stream': 'lambridge', 'bathwick mill & the leat': 'bathwickmill',
    'claverton down & the university': 'bathuni', 'claverton & the american museum': 'american',
    'quiet street': 'bargates'
  };
  for (const [n, id] of Object.entries(NAME_ALIASES)) byName[n] = id;
  const out = [];
  for (const raw of stops || []) {
    let id = String(raw).trim().toLowerCase();
    const num = id.match(/^s(\d{1,3})$/);
    if (num) {
      const idx = parseInt(num[1], 10) - 1;
      if (S[idx]) id = S[idx].id;
    } else if (ID_ALIASES[id]) id = ID_ALIASES[id];
    else if (!valid.has(id) && byName[id.replace(/_/g, ' ')]) id = byName[id.replace(/_/g, ' ')];
    if (valid.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}
let cachedVenues = null;
export function loadVenues() {
  if (cachedVenues) return cachedVenues;
  try {
    cachedVenues = JSON.parse(readFileSync(join(process.cwd(), 'js', 'venues.json'), 'utf8'));
    if (!Array.isArray(cachedVenues)) cachedVenues = [];
  } catch (e) {
    cachedVenues = [];
  }
  return cachedVenues;
}
// Real venues for prompts: id, name, kinds, band, area, description.
// NEVER include ratings/reviews (see AGENTS.md venue rules).
export function venues() {
  return loadVenues().map((v) => `${v.id}: ${v.n} (${(v.kinds || []).join('/')} ${v.band || ''}${v.partner ? ', Partner' : ''}) – ${v.d}`).join('\n');
}
export function venuesForKind(kind, nearLatLng = null, limit = 10) {
  let list = loadVenues().filter((v) => (v.kinds || []).includes(kind));
  if (nearLatLng) {
    const hav = (a, b) => { const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
    list = list.map((v) => ({ v, d: hav(nearLatLng, v) })).sort((a, b) => a.d - b.d).slice(0, limit).map((x) => x.v);
  }
  return list.slice(0, limit);
}
export function stories() {
  const { S } = loadData();
  return S.map((s) => `${s.n}: ${s.s}`).join('\n');
}
// Stories for the 20 nearest landmarks (photo questions): keeps the prompt small.
export function storiesNear(lat, lng, limit = 20) {
  const { S } = loadData();
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return stories();
  const hav = (a, b) => { const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  return S.map((s) => ({ s, d: hav({ lat, lng }, s) })).sort((a, b) => a.d - b.d).slice(0, limit).map((x) => `${x.s.n}: ${x.s.s}`).join('\n');
}

// Nearest landmarks with stories for the typed-chat prompt (same shape as the voice prompt).
export function nearestStories(lat, lng, limit = 25) {
  const { S } = loadData();
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  const r = Math.PI / 180;
  const hav = (a, b) => { const dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r; const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  const brg = (a, b) => { const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r); const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r); return (Math.atan2(y, x) / r + 360) % 360; };
  const dir = (d) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];
  const me = { lat, lng };
  return S.map((s) => ({ s, d: hav(me, s) })).sort((a, b) => a.d - b.d).slice(0, limit)
    .map(({ s, d }) => `${s.n} (${Math.round(d)} m ${dir(brg(me, s))}): ${s.s}${s.changeable ? ' [check before you go]' : ''}`).join('\n');
}

const KEY_PLACES = ['Roman Baths', 'Bath Abbey', 'The Pump Room', 'Thermae Bath Spa', 'Pulteney Bridge', 'Royal Crescent', 'The Circus', 'Jane Austen Centre', 'Holburne Museum', 'Royal Victoria Park', 'Sydney Gardens', 'Parade Gardens'];
export function allPlaceNames() {
  const { S } = loadData();
  const byName = new Map(S.map((s) => [s.n, s]));
  const out = [];
  for (const n of KEY_PLACES) if (byName.has(n)) out.push(n);
  for (const s of S) if (!out.includes(s.n)) out.push(s.n);
  return out;
}

export function bathTimeOfDay(d = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const h = hh + mm / 60;
    if (h < 11) return 'morning (coffee or breakfast time)';
    if (h < 14.5) return 'lunchtime';
    if (h < 17) return 'afternoon (coffee or afternoon tea time)';
    return 'evening (dinner time)';
  } catch (e) { return ''; }
}

export const LANG_NAMES = {
  en: 'English', de: 'German (Deutsch)', fr: 'French (Français)', es: 'Spanish (Español)',
  it: 'Italian (Italiano)', nl: 'Dutch (Nederlands)', pl: 'Polish (Polski)',
  zh: 'Chinese (中文)', ja: 'Japanese (日本語)', ko: 'Korean (한국어)'
};
export function langName(code) { return LANG_NAMES[code] || 'English'; }

export function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}

// Short public error code — never send Gemini's raw error text to the browser.
export function publicError(e) {
  const m = String(e && e.message || e);
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(m)) return 'quota';
  if (/503|busy|UNAVAILABLE/i.test(m)) return 'busy';
  return 'failed';
}

// Reads a JSON body, refusing anything over maxBytes (review A3): a huge
// body can't be relayed to Gemini or tie up the function.
export async function readJson(req, maxBytes = 16 * 1024) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > maxBytes) { const e = new Error('too_big'); e.code = 'too_big'; throw e; }
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}
export function bodyError(res, e) {
  return e && e.code === 'too_big' ? sendJson(res, 413, { error: 'too_big' }) : sendJson(res, 400, { error: 'bad json' });
}

// ---- Abuse guard for the paid endpoints (review A3) ----
// 1. Only the app's own pages may call them: the browser always sends Origin
//    on a POST; a missing or foreign Origin (curl, another site) gets 403.
//    Allowed: production, this deployment's own URLs (Vercel sets VERCEL_URL
//    and VERCEL_BRANCH_URL, so previews work), localhost, and any origin in
//    the ALLOWED_ORIGINS env var (comma-separated, e.g. a custom domain).
//    Not a name pattern: anyone can make a project called aurum-ai-guide-x.
// 2. A per-IP limit per endpoint in a rolling window. It lives in the
//    function's memory, so it is per instance and resets on a cold start:
//    it stops a loop from one address, not a determined attacker spread
//    over many instances. Limits are loose because a hotel Wi-Fi or a mobile
//    network can put many visitors behind one IP. Over the limit: 429 busy,
//    which the app already shows as "Hannah is very busy, try again".
const PROD_ORIGIN = 'https://aurum-ai-guide.vercel.app';
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export function originAllowed(origin, env = process.env) {
  if (!origin) return false;
  const o = String(origin).replace(/\/+$/, '').toLowerCase();
  if (o === PROD_ORIGIN || LOCAL_ORIGIN.test(o)) return true;
  const own = [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map((h) => 'https://' + String(h).toLowerCase());
  const extra = String(env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  return own.includes(o) || extra.includes(o);
}
function requestOrigin(req) {
  const h = req.headers || {};
  if (h.origin && h.origin !== 'null') return h.origin;
  try { return h.referer ? new URL(h.referer).origin : ''; } catch (e) { return ''; }
}
export function clientIp(req) {
  const h = req.headers || {};
  const fwd = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(h['x-real-ip'] || '') || req.socket?.remoteAddress || 'unknown';
}
export const RATE_LIMITS = {
  'live-token': { limit: 20, windowMs: 10 * 60 * 1000 },
  chat: { limit: 60, windowMs: 10 * 60 * 1000 },
  photo: { limit: 15, windowMs: 10 * 60 * 1000 },
  translate: { limit: 120, windowMs: 10 * 60 * 1000 }
};
const hits = new Map(); // "name|ip" -> timestamps in the window
export function rateAllowed(name, ip, now = Date.now()) {
  const cfg = RATE_LIMITS[name];
  if (!cfg) return true;
  const key = name + '|' + ip;
  const list = (hits.get(key) || []).filter((t) => now - t < cfg.windowMs);
  if (list.length >= cfg.limit) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) { for (const [k, v] of hits) { if (!v.length || now - v[v.length - 1] >= cfg.windowMs) hits.delete(k); } }
  return true;
}
export function resetRateLimits() { hits.clear(); }
// Returns true if the request may go on; otherwise it has already answered.
export function guard(req, res, name) {
  const origin = requestOrigin(req);
  if (!originAllowed(origin)) {
    console.log(`[guard] ${name} refused origin`, JSON.stringify(String(origin).slice(0, 80)));
    sendJson(res, 403, { error: 'forbidden' });
    return false;
  }
  if (!rateAllowed(name, clientIp(req))) {
    console.log(`[guard] ${name} rate limited`);
    res.setHeader('Retry-After', '60');
    sendJson(res, 429, { error: 'busy' });
    return false;
  }
  return true;
}

// Minimal Gemini REST call (no SDK needed). Returns text.
// All text calls use Gemini 3.5 Flash Lite first (much less queued on the
// free tier); full Flash is only a fallback if Lite fails. Per-attempt
// timing is logged so latency is visible in Vercel logs.
export async function geminiText(prompt, { model = null, images = null, jsonMode = false, maxTokens = 1024, fast = false, timeoutMs = 12000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const parts = [{ text: prompt }];
  if (images) {
    for (const img of images) {
      parts.push({ inline_data: { mime_type: img.mime, data: img.data } });
    }
  }
  const body = {
    contents: [{ parts }],
    generationConfig: { temperature: 0.7, maxOutputTokens: maxTokens }
  };
  if (jsonMode) body.generationConfig.responseMimeType = 'application/json';
  const models = model ? [model] : ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let lastErr = null;
  for (const m of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const t0 = Date.now();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal
        });
        clearTimeout(timer);
        const ms = Date.now() - t0;
        if (r.status === 503 || r.status === 429) {
          console.log(`[gemini] ${m} attempt ${attempt + 1} -> ${r.status} in ${ms}ms (busy, retrying)`);
          lastErr = new Error('Gemini ' + r.status + ' (busy, retrying)');
          await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
          continue;
        }
        if (!r.ok) throw new Error('Gemini ' + r.status + ' ' + (await r.text()).slice(0, 300));
        const j = await r.json();
        const text = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (text) {
          console.log(`[gemini] ${m} attempt ${attempt + 1} -> OK in ${ms}ms (${text.trim().length} chars)`);
          return text.trim();
        }
        console.log(`[gemini] ${m} attempt ${attempt + 1} -> empty in ${ms}ms`);
        lastErr = new Error('Gemini empty reply');
      } catch (e) {
        console.log(`[gemini] ${m} attempt ${attempt + 1} -> error in ${Date.now() - t0}ms: ${e.message}`);
        lastErr = e;
        if (attempt < 1) await new Promise((res) => setTimeout(res, 800));
      }
    }
  }
  throw lastErr || new Error('Gemini failed');
}

// Streaming variant for chat replies (session 08 item 9): yields text deltas
// as Gemini produces them so the first words show in ~1s on slow 4G instead
// of waiting for the whole answer. Lite-first, same fallback chain.
export async function* geminiStream(prompt, { maxTokens = 900, timeoutMs = 30000 } = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.7, maxOutputTokens: maxTokens }
  };
  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let lastErr = null;
  for (const m of models) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let yielded = false;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!r.ok || !r.body) throw new Error('Gemini ' + r.status);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const j = JSON.parse(payload);
            const text = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
            if (text) { yielded = true; yield text; }
          } catch (e) { /* partial line; keep buffering */ }
        }
      }
      if (yielded) return;
      lastErr = new Error('Gemini empty stream');
    } catch (e) {
      clearTimeout(timer);
      console.log(`[gemini-stream] ${m} -> error: ${e.message}${yielded ? ' (after output; no fallback)' : ''}`);
      // Once output has gone to the client, a second model would stream a
      // whole new reply on top and could run a tool twice (review A4).
      if (yielded) throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error('Gemini stream failed');
}

// Streaming chat with function calling (session 15): yields text deltas and
// functionCall parts. The caller sends tool events to the client and continues
// the turn with the client's functionResponse parts.
export async function* geminiChatStream({ system, contents, tools, models = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], maxTokens = 900, timeoutMs = 15000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  const body = {
    contents,
    systemInstruction: { parts: [{ text: system }] },
    tools,
    generationConfig: { temperature: 0.7, maxOutputTokens: maxTokens }
  };
  let lastErr = null;
  for (const m of models) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let yielded = false;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!r.ok || !r.body) throw new Error('Gemini ' + r.status);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let pendingSig = null;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const j = JSON.parse(payload);
            const parts = j?.candidates?.[0]?.content?.parts || [];
            for (const p of parts) {
              if (p.thoughtSignature) pendingSig = p.thoughtSignature;
              if (p.text) { yielded = true; yield { type: 'text', text: p.text }; }
              else if (p.functionCall) {
                yielded = true;
                // Gemini 3.x: the thoughtSignature on the functionCall part must
                // be echoed back with the functionResponse or the next round fails.
                yield { type: 'tool', call: p.functionCall, part: p, thoughtSignature: p.thoughtSignature || pendingSig || null };
                pendingSig = null;
              }
            }
          } catch (e) { /* partial line; keep buffering */ }
        }
      }
      if (yielded) return;
      lastErr = new Error('Gemini empty stream');
    } catch (e) {
      clearTimeout(timer);
      console.log(`[gemini-chat] ${m} -> error: ${e.message}${yielded ? ' (after output; no fallback)' : ''}`);
      // Once output has gone to the client, a second model would stream a
      // whole new reply on top and could run a tool twice (review A4).
      if (yielded) throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error('Gemini stream failed');
}

// Map AI-invented stop ids (e.g. bath_abbey) back to real catalog ids (abbey).
const ID_ALIASES = {
  parade_gardens: 'parade', bath_abbey: 'abbey', pulteney_bridge: 'pulteney',
  royal_crescent: 'crescent', the_circus: 'circus', roman_baths: 'roman',
  jane_austen_centre: 'austen', assembly_rooms: 'assembly', thermae_bath_spa: 'thermae',
  guildhall_market: 'market', queen_square: 'queensq', theatre_royal: 'theatre',
  royal_victoria_park: 'park', herschel_museum: 'herschel',
  great_pulteney_street: 'pulteneyst', holburne_museum: 'holburne',
  walcot_street: 'walcot', milsom_street: 'milsom',
  // Merged duplicate ids (session 02 item 3)
  bathspa: 'roman', beehive: 'assembly', bathwick2: 'sydney', widcombe2: 'widcombe',
  camdenplace: 'camden', bathmarket: 'greenpark', riverside: 'avon', combedownv: 'combedown',
  smallcombe2: 'smallcombe', avonst2: 'avonst', clavel2: 'clavel', avonvalley: 'dundas',
  dundas2: 'dundas', limpleystoke: 'limpley', limpleyview: 'limpley', limpley2: 'limpley',
  limpley3: 'limpley', limpleyview2: 'limpley', lambridge2: 'lambridge', bathwickmill2: 'bathwickmill',
  bathuni2: 'bathuni', clavel3: 'american', quietst: 'bargates'
};
