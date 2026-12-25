// POST /api/chat  { mode: 'chat'|'build', message, lang, context, history, contents? }
// Typed chat (session 15): same rules and tools as a voice call. The server
// streams text deltas and tool calls; the client runs the tools and posts the
// turn back with `contents` (stateless server).
import { catalog, venuesForKind, langName, sendJson, readJson, geminiText, geminiChatStream, normalizeStops, publicError, loadTools, loadRules, allPlaceNames, nearestStories, bathTimeOfDay, guard, bodyError } from './_lib.js';

const TYPED_CHAT_LINE = "This is typed chat. Same rules and tools as a call. Reply in short plain text; a short list is fine when giving options. Don't say 'tap Continue when you're ready' unless the app shows that button.";

function buildTypedSystem(lang, context, nearPos) {
  const langNameStr = langName(lang);
  const rules = loadRules().map((r) => String(r).replace(/\{\{lang\}\}/g, langNameStr));
  const ctx = String(context || '').slice(0, 4000);
  const stories = nearPos ? nearestStories(nearPos.lat, nearPos.lng, 25) : '';
  const names = allPlaceNames();
  const tod = bathTimeOfDay();
  return [
    ...rules,
    TYPED_CHAT_LINE,
    ctx ? `Context: ${ctx}` : '',
    tod ? `Bath time of day: ${tod}.` : '',
    stories ? `Landmark stories you can draw on:\n${stories}` : '',
    names.length ? `ALL PLACES IN THE GUIDE (names only): ${names.join(', ')}` : ''
  ].filter(Boolean).join('\n\n');
}

// The app sends at most 20 history turns plus 5 tool rounds; these caps are
// well above that and stop the endpoint being used as a free Gemini relay.
export const CHAT_CAPS = { message: 2000, context: 8000, history: 40, contents: 60 };
export function checkChatBody(b) {
  if (!b || typeof b !== 'object') return { status: 400, error: 'bad body' };
  if (b.message != null && typeof b.message !== 'string') return { status: 400, error: 'message must be text' };
  if (b.mode != null && b.mode !== 'chat' && b.mode !== 'build') return { status: 400, error: 'bad mode' };
  if (b.lang != null && (typeof b.lang !== 'string' || b.lang.length > 5)) return { status: 400, error: 'bad lang' };
  if (b.context != null && typeof b.context !== 'string') return { status: 400, error: 'bad context' };
  if ((b.message || '').length > CHAT_CAPS.message || (b.context || '').length > CHAT_CAPS.context) return { status: 413, error: 'too_big' };
  if (b.history != null && (!Array.isArray(b.history) || b.history.length > CHAT_CAPS.history)) return { status: 413, error: 'too_big' };
  if (b.contents != null) {
    if (!Array.isArray(b.contents) || b.contents.length > CHAT_CAPS.contents) return { status: 413, error: 'too_big' };
    for (const t of b.contents) {
      if (!t || (t.role !== 'user' && t.role !== 'model') || !Array.isArray(t.parts)) return { status: 400, error: 'bad contents' };
    }
  }
  return null;
}

function sse(res, event, data) {
  if (event) res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  if (!guard(req, res, 'chat')) return;
  let body;
  try { body = await readJson(req, 256 * 1024); } catch (e) { return bodyError(res, e); }
  const { mode = 'chat', message = '', lang = 'en', context = '', history = [], contents = null } = body;
  // Check types and sizes before anything reaches Gemini (review A3, A3b):
  // a non-string message used to throw a raw 500.
  const bad = checkChatBody(body);
  if (bad) return sendJson(res, bad.status, { error: bad.error });
  if (!message.trim() && !Array.isArray(contents)) return sendJson(res, 400, { error: 'message required' });

  const nearMatch = String(context || '').match(/LIVE GPS position:\s*([\d.]+),\s*([-\d.]+)/);
  const nearPos = nearMatch ? { lat: parseFloat(nearMatch[1]), lng: parseFloat(nearMatch[2]) } : null;

  try {
    if (mode === 'build') {
      // Break venues: give the model the nearest venues of the requested kind
      // (parsed from the request) with band, and require picking by id.
      const wantKind = /afternoon tea/.test(message.toLowerCase()) ? 'cafe'
        : /coffee|cake|caf/.test(message.toLowerCase()) ? 'cafe'
        : /dinner|supper|wine|evening/.test(message.toLowerCase()) ? 'dinner'
        : /lunch|eat|food|brunch|hungry|bite|meal/.test(message.toLowerCase()) ? 'lunch' : null;
      const wantBand = /cheap|budget/.test(message.toLowerCase()) ? '£' : /fancy|posh|expensive|special/.test(message.toLowerCase()) ? '£££' : '££';
      const breakVenues = wantKind ? venuesForKind(wantKind, nearPos, 10) : [];
      const breakList = breakVenues.length
        ? `\nBreak venues (${wantKind}, nearest first — pick ONE by id for "venue", or null):\n${breakVenues.map((v) => `${v.id}: ${v.n} (${v.band}${v.partner ? ', Partner' : ''}) – ${v.d}`).join('\n')}\n`
        : '';
      const prompt = `You plan walks for Hannah, a walking-tour guide app for visitors to Bath, UK. Choose stops ONLY from this numbered list (use the s-numbers, e.g. "s3"):\n${catalog(nearPos)}\n${breakList}\nWalking between neighbouring central stops takes 4–8 minutes; every walk starts at the visitor's CURRENT position (see context below — never assume Bath Spa station unless the context says so). Order the stops sensibly from where the visitor is now. Fit the visitor's time — no walk longer than 4 hours (240 minutes) in total, including walking, minutes at each stop and any break. If they mention a pushchair, wheelchair, walking difficulties or step-free needs, avoid stops marked not step-free inside or steep climb and keep the walk short. If they want a break, set "br_kind" to cafe/lunch/dinner and "br_band" to £/££/£££ (default ££), and pick "venue" by id from the break venues list above (or null). Never mention ratings or reviews. Write title and intro in ${langName(lang)}.\n${context ? '\nVisitor context (current position etc.): ' + context + '\n' : ''}\nVisitor request: "${message}"\n\nReply with JSON only: {"title":"short walk name, max 4 words","intro":"one friendly sentence","stops":["s1","s3",...],"br_kind":"cafe"|"lunch"|"dinner"|null,"br_band":"£"|"££"|"£££","venue":"venue-id or null","budget_minutes":120}. The "stops" array MUST contain 3 to 8 s-numbers copied exactly from the list above — never empty, never invent numbers. "budget_minutes" is the visitor's time in minutes (max 240).`;
      let j = null;
      for (let attempt = 0; attempt < 2 && !j; attempt++) {
        const text = await geminiText(prompt, { jsonMode: true, maxTokens: 4096 });
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) continue;
        try { j = JSON.parse(m[0]); }
        catch (e) {
          const stopsM = m[0].match(/"stops"\s*:\s*\[([^\]]*)\]/);
          const stops = stopsM ? [...stopsM[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
          const titleM = m[0].match(/"title"\s*:\s*"([^"]+)"/);
          const introM = m[0].match(/"intro"\s*:\s*"([^"]+)"/);
          const brM = m[0].match(/"br"\s*:\s*"(wine|coffee|food)"/);
          if (stops.length) j = { title: titleM ? titleM[1] : 'Your walk', intro: introM ? introM[1] : '', stops, br: brM ? brM[1] : null };
        }
        if (j) {
          j.stops = normalizeStops(j.stops);
          if (!j.stops.length) j = null;
        }
      }
      if (!j) {
        try {
          const text = await geminiText(prompt, { jsonMode: true, maxTokens: 4096 });
          const ids = [...text.matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
          const stops = normalizeStops(ids);
          if (stops.length) {
            const tm = text.match(/"title"\s*:\s*"([^"]+)"/);
            const im = text.match(/"intro"\s*:\s*"([^"]+)"/);
            const bm = text.match(/"br"\s*:\s*"(wine|coffee|food)"/);
            j = { title: tm ? tm[1] : 'Your walk', intro: im ? im[1] : '', stops, br: bm ? bm[1] : null };
          }
        } catch (e) { /* fall through to 502 */ }
      }
      if (!j || !j.stops.length) return sendJson(res, 502, { error: 'walk builder returned no valid stops' });
      const brKind = ['cafe', 'lunch', 'dinner', 'afternoon_tea'].includes(j.br_kind) ? j.br_kind : ({ wine: 'dinner', coffee: 'cafe', food: 'lunch' }[j.br] || null);
      const brBand = ['£', '££', '£££'].includes(j.br_band) ? j.br_band : '££';
      const budget = Math.min(240, Math.max(30, parseInt(j.budget_minutes, 10) || 120));
      return sendJson(res, 200, { text: j.intro || '', set_walk: { title: j.title, stops: j.stops, br: brKind ? ({ cafe: 'coffee', lunch: 'food', dinner: 'wine', afternoon_tea: 'coffee' }[brKind]) : 'none', br_kind: brKind, br_band: brBand, venue: j.venue || null, budget_minutes: budget } });
    }

    // Typed chat: shared rules + shared tools, function calling on.
    const tools = loadTools();
    if (!tools.length) return sendJson(res, 502, { error: 'failed' });
    const system = buildTypedSystem(lang, context, nearPos);
    let turns;
    if (Array.isArray(contents) && contents.length) {
      turns = contents;
    } else {
      turns = [];
      for (const m of (history || []).slice(-20)) {
        turns.push({ role: m.r === 'u' ? 'user' : 'model', parts: [{ text: String(m.t || '') }] });
      }
      turns.push({ role: 'user', parts: [{ text: message }] });
    }

    const wantStream = new URL(req.url, 'http://x').searchParams.get('stream') === '1';
    if (!wantStream) {
      let text = '';
      const calls = [];
      for await (const ev of geminiChatStream({ system, contents: turns, tools, maxTokens: 900 })) {
        if (ev.type === 'text') text += ev.text;
        else if (ev.type === 'tool') calls.push({ name: ev.call.name, args: ev.call.args || {}, id: ev.call.id || null, thoughtSignature: ev.thoughtSignature || null });
      }
      return sendJson(res, 200, { text, toolCalls: calls });
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Connection', 'keep-alive');
    let full = '';
    const calls = [];
    try {
      for await (const ev of geminiChatStream({ system, contents: turns, tools, maxTokens: 900 })) {
        if (ev.type === 'text') {
          full += ev.text;
          sse(res, null, { delta: ev.text });
        } else if (ev.type === 'tool') {
          const call = { name: ev.call.name, args: ev.call.args || {}, id: ev.call.id || null };
          if (ev.thoughtSignature) call.thoughtSignature = ev.thoughtSignature;
          calls.push(call);
          sse(res, 'tool', call);
        }
      }
    } catch (e) {
      console.log('[chat] stream error:', e.message);
      sse(res, null, { error: publicError(e) });
      res.end();
      return;
    }
    sse(res, null, { done: true, text: full, toolCalls: calls });
    res.end();
  } catch (e) {
    console.log('[chat] error:', e.message);
    return sendJson(res, 502, { error: publicError(e) });
  }
}
