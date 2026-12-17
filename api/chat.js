// POST /api/chat  { mode: 'chat'|'voice'|'build', message, lang, context, history }
// Returns { text, set_walk? } — set_walk redraws the walk on the map.
import { catalog, venues, venuesForKind, langName, sendJson, readJson, geminiText, geminiStream, extractWalk, stripWalkBlock, normalizeStops, publicError } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'bad json' }); }
  const { mode = 'chat', message = '', lang = 'en', context = '', history = [], intake = null } = body;
  if (!message.trim()) return sendJson(res, 400, { error: 'message required' });

  const hist = (history || []).slice(-20).map((m) => `${m.r === 'u' ? 'Visitor' : 'Hannah'}: ${m.t}`).join('\n');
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
          if (!j.stops.length) j = null; // retry once with a fresh generation
        }
      }
      // Last resort: salvage any quoted ids from the raw reply that match the catalog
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

    const voiceRules = mode === 'voice'
      ? 'This is a spoken conversation through headphones: answer in 2–4 natural spoken sentences (about 50–80 words) — enough detail to be interesting, still easy to listen to. No lists, no headings, no links, no emoji.'
      : mode === 'intake'
        ? 'This is the START of a spoken conversation: Hannah is planning a walk with the visitor. Ask ONE natural follow-up question at a time — never a list, never several questions in one go. Keep it to 1–2 short spoken sentences (about 25–40 words). Acknowledge what they just said warmly, then ask the next single thing. The flow is: theme -> length -> mobility (step-free?) -> children. Use the intake state in the context to know which question comes next. No lists, no headings, no links, no emoji.'
        : 'Keep answers to 3–5 short sentences unless asked for more. Plain text only, no markdown.';

    const prompt = `You are Hannah — that is YOUR name. You are a warm, gracious and knowledgeable walking guide for visitors to Bath, UK, inside a phone app. The person you are talking to is your visitor: they are NOT Hannah, and you must never greet them as Hannah or call them Hannah. When you introduce yourself, say clearly that you are Hannah, their guide. Many visitors are older or from abroad: use clear, simple language and short sentences. Be historically accurate; if you are not sure of a fact, say so. Always reply in ${langName(lang)}. ${voiceRules}
FACTS RULES: For specific facts (dates, names, who lived where, numbers), use ONLY the "Nearby facts" in the context below (sourced nuggets selected for the visitor's position and theme). If you have nothing on it, say so and offer what you DO know nearby. Never invent. If you use general knowledge because there are no facts, say so ("as far as I know..."), and do not later say you know nothing about it. Facts marked legend: tell them as stories ("legend has it..."). Facts marked unverified: tell them naturally as medium-confidence — do not stress exact dates or numbers. Prefer the visitor's chosen theme, but answer any question asked.
For food and drink, use ONLY these real venues. Describe them only from this list (name, kind, price band, description). Never give star ratings, review scores or quotes, or say what other visitors think. Venues marked Partner are Hannah partners — say so ("a Hannah partner"). If hours are given, add "it's worth checking before you go"; if hours are not known, say "hours not known". Never say a museum, church or attraction is open or closed, or give opening times — say "check before you go". Never say a place or café is on the walk unless the walk JSON includes it.
${venues()}
Landmarks (use these s-numbers for walks): ${catalog(nearPos).replace(/\n/g, '; ')}
If the visitor asks for a walk or route, append a fenced JSON block at the end like this (and describe the walk briefly before it):
\`\`\`json
{"title":"Short walk name","stops":["s1","s3",...],"br":"wine"|"coffee"|"food"|"none"}
\`\`\`
When describing a walk, use ONLY the stops and break in the JSON block — never say a place or café is on the walk unless it is in the JSON. If the walk is longer than they asked for, say so and offer to trim; if shorter, say so and offer to add a stop. Never explain timings, reasons or plans that aren't in the walk JSON; if you don't have a time, say you don't know.
If the visitor asks to be taken/guided to ONE specific place (e.g. "take me to the Roman Baths", "guide me to the Crescent") and no walk is currently running, append instead:
\`\`\`json
{"guide_to":"s-number of that place"}
\`\`\`
and say briefly that you'll guide them straight there from where they are, mentioning anything interesting on the way.
${context ? context + '\n' : ''}${intake ? `Intake state: step ${intake.step} of 4 (theme="${intake.theme || ''}", length="${intake.length || ''}", mobility="${intake.mobility || ''}", children="${intake.children || ''}"). Ask about the NEXT missing item only.\n` : ''}${hist ? 'Conversation so far:\n' + hist + '\n\n' : ''}Visitor: ${message}`;

    // Streaming chat (session 08 item 9): ?stream=1 sends SSE deltas so the
    // first words appear in ~1s on slow 4G. Walk/guide JSON is still parsed
    // from the full text at the end and sent as the final event.
    const wantStream = new URL(req.url, 'http://x').searchParams.get('stream') === '1' && mode === 'chat';
    if (wantStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Connection', 'keep-alive');
      let full = '';
      try {
        for await (const delta of geminiStream(prompt, { maxTokens: 900 })) {
          full += delta;
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      } catch (e) {
        console.log('[chat] stream error:', e.message);
        res.write(`data: ${JSON.stringify({ error: publicError(e) })}\n\n`);
        res.end();
        return;
      }
      const walkS = extractWalk(full);
      const textS = stripWalkBlock(full) || full;
      const gmS = full.match(/"guide_to"\s*:\s*"(s\d{1,3}|[a-z_]+)"/i);
      let guideToS = null;
      if (gmS) { const n = normalizeStops([gmS[1]]); if (n.length) guideToS = n[0]; }
      res.write(`data: ${JSON.stringify({ done: true, text: textS, set_walk: walkS ? { title: walkS.title, stops: walkS.stops, br: walkS.br || 'none' } : null, guide_to: guideToS })}\n\n`);
      res.end();
      return;
    }

    const raw = await geminiText(prompt, { maxTokens: mode === 'voice' ? 450 : 900, fast: true });
    let walk = extractWalk(raw);
    const text = stripWalkBlock(raw) || raw;
    // "Take me to X" (no walk running): guide straight there with on-path POIs.
    const guideMatch = raw.match(/"guide_to"\s*:\s*"(s\d{1,3}|[a-z_]+)"/i);
    let guideTo = null;
    if (guideMatch) {
      const norm = normalizeStops([guideMatch[1]]);
      if (norm.length) guideTo = norm[0];
    }
    if (guideTo) return sendJson(res, 200, { text, guide_to: guideTo, set_walk: null });
    // If the visitor asked for a walk but the model forgot the JSON block, ask once more (short).
    const wantsWalk = /\b(walk|route|trail|itinerary|plan me|show me a)\b/i.test(message);
    if (!walk && wantsWalk && mode !== 'voice') {
      try {
        const fix = await geminiText(
          `From this reply, extract a walking route in Bath using ONLY these s-numbers: ${catalog(nearPos).replace(/\n/g, '; ')}\nReply with JSON only: {"title":"short name","stops":["s1","s3",...],"br":"wine"|"coffee"|"food"|"none"}\nReply: "${text.slice(0, 600)}"`,
          { jsonMode: true, maxTokens: 600 }
        );
        const fm = fix.match(/\{[\s\S]*\}/);
        if (fm) {
          const fj = JSON.parse(fm[0]);
          fj.stops = normalizeStops(fj.stops);
          if (fj.stops.length) walk = fj;
        }
      } catch (e) { /* keep prose-only reply */ }
    }
    return sendJson(res, 200, { text, set_walk: walk ? { title: walk.title, stops: walk.stops, br: walk.br || 'none' } : null });
  } catch (e) {
    console.log('[chat] error:', e.message);
    return sendJson(res, 502, { error: publicError(e) });
  }
}
