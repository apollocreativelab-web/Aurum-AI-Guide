// POST /api/live-token -> { token, model } ephemeral token for Gemini Live.
// The real GEMINI_API_KEY never leaves the server; the browser connects
// directly to the Live API with this short-lived token. The setup is LOCKED
// server-side (model, voice, tools) via bidiGenerateContentSetup — the REST
// name for liveConnectConstraints — so the browser cannot change them.
// System instruction stays client-sent: it carries per-call context/history.
import { sendJson, readJson } from './_lib.js';

export const LIVE_MODEL = 'gemini-4-live';
const LIVE_VOICE = 'Kore';
const LANG_CODES = {
  en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT',
  nl: 'nl-NL', pl: 'pl-PL', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR'
};

// Must mirror TOOLS in js/live.js — included here so the locked setup
// carries the function declarations and tools keep working.
const LIVE_TOOLS = [{
  functionDeclarations: [
    {
      name: 'show_walk',
      behavior: 'BLOCKING',
      description: 'REQUIRED whenever the visitor wants a walk, route or itinerary shown, or agrees to a walk you suggested. Always ask how long they have before calling show_walk. Call this tool first, then describe the walk ONLY from its result. Pass place names exactly as they appear in the landmark list, in walking order. For a café or meal on the walk, call find_food first, then pass the exact venue name as break_venue. If you offered several places and the visitor just said yes, ask which one before calling this tool.',
      parameters: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: 'Short walk name, max 4 words' },
          stops: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Place names in walking order, copied exactly from the landmark list' },
          br: { type: 'STRING', description: 'Optional break type: wine, coffee or food; omit for none' },
          break_venue: { type: 'STRING', description: 'Exact venue name as returned by find_food, e.g. "Sally Lunn\'s Historic Eating House"' },
          break_after: { type: 'STRING', description: 'Stop name the break comes after, or "end"' },
          break_minutes: { type: 'NUMBER', description: 'Optional minutes for the break (defaults: coffee 20, lunch 45, afternoon tea 60, dinner 75)' },
          duration_minutes: { type: 'NUMBER', description: 'Optional total time the visitor asked for, in minutes (max 240)' },
          step_free: { type: 'BOOLEAN', description: 'True if the visitor needs step-free or gentle walking' },
          with_children: { type: 'BOOLEAN', description: 'True if the visitor has children with them' },
          end_with: { type: 'STRING', description: 'Optional: coffee, food, wine or null — what the visitor wants to end with' }
        },
        required: ['title', 'stops']
      }
    },
    {
      name: 'guide_to_place',
      behavior: 'BLOCKING',
      description: 'Guide the visitor straight to one place from their current position, adding interesting places directly on the path. Use when they ask to be taken or guided to a specific place. If the place they name matches a landmark in the list even partially (e.g. "Combe Down" matches "Combe Down & the Tunnels"), use this tool — not open_in_maps.',
      parameters: {
        type: 'OBJECT',
        properties: {
          place: { type: 'STRING', description: 'Place name copied exactly from the landmark list' }
        },
        required: ['place']
      }
    },
    {
      name: 'open_place',
      behavior: 'BLOCKING',
      description: 'Open the card for a place on screen (photo, story, buttons). Use when the visitor asks about a specific place and it would help to show it.',
      parameters: {
        type: 'OBJECT',
        properties: {
          place: { type: 'STRING', description: 'Place name copied exactly from the landmark list' }
        },
        required: ['place']
      }
    },
    {
      name: 'clear_walk',
      behavior: 'BLOCKING',
      description: 'Remove the current walk/route from the map. Use when the visitor asks to stop, cancel or clear the walk.',
      parameters: { type: 'OBJECT', properties: {} }
    },
    {
      name: 'get_my_surroundings',
      behavior: 'BLOCKING',
      description: 'Get the visitor\'s LIVE position right now: GPS coordinates, accuracy, heading, the 6 nearest places with distance and direction, the 8 best nearby facts (within ~120 m, preferring their chosen theme), walk progress, and local time. REQUIRED before answering any "where am I", "what\'s this / that building", "what\'s near me", "how far", "which way" or "on my left/right" question — the position in the context was captured when the call started and goes stale as they walk. Call it first, then answer from its result.',
      parameters: { type: 'OBJECT', properties: {} }
    },
    {
      name: 'search_facts',
      behavior: 'BLOCKING',
      description: 'Search Hannah\'s sourced Bath facts database. Use for "tell me about Beau Nash", "where did Austen live?", "anything about the Blitz here?", "what\'s that building?" when surroundings are not enough. Returns the top 5 facts with distance. For specific facts (dates, names, who lived where, numbers) use ONLY what tools return — if nothing covers it, say so and offer what you DO know nearby. Never invent. Facts marked legend must be told as stories ("legend has it...").',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'What to look up, e.g. "Beau Nash", "Jane Austen home", "Bath Blitz"' },
          near_me: { type: 'BOOLEAN', description: 'True to prefer facts near the visitor\'s current position' }
        },
        required: ['query']
      }
    },
    {
      name: 'find_food',
      behavior: 'BLOCKING',
      description: 'Find real cafés, lunch and dinner places in Bath. Use whenever the visitor asks for food, coffee, lunch, dinner, afternoon tea or a break. Returns up to 3 venues with exact name, price band, walking minutes or detour, description, hours at the expected arrival time and partner flag. Describe venues ONLY from what this returns. Never give star ratings, review scores or quotes, or say what other visitors think. Mention hours only when the place closes within 30 minutes, with "last time I checked".',
      parameters: {
        type: 'OBJECT',
        properties: {
          kind: { type: 'STRING', description: 'cafe, lunch, dinner or afternoon_tea. Pick by Bath time of day (see timeOfDay in get_my_surroundings): before 11:00 cafe, 11:00-14:30 lunch, 14:30-17:00 cafe or afternoon_tea, after 17:00 dinner. Hunger words ("hungry", "eat", "a bite", "meal") mean lunch or dinner by time of day, never cafe.' },
          band: { type: 'STRING', description: 'Optional price band: £, ££ or £££ (default ££)' },
          near: { type: 'STRING', description: 'here (visitor position), next_stop, end_of_walk, or on_walk (least detour on the current/planned route)' },
          open_now: { type: 'BOOLEAN', description: 'True to only return venues open now (when hours known)' },
          good_for: { type: 'STRING', description: 'Optional need, e.g. kids, veggie, vegan, quick, rainy_day, outdoor' },
          filters: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optional filters: vegan, vegetarian, gluten_free, dogs, kids, step_free, outdoor, quick, band, open_now' }
        },
        required: ['kind']
      }
    },
    {
      name: 'set_theme',
      behavior: 'BLOCKING',
      description: 'Set the visitor\'s theme preference (used for facts and walks). Use when they say things like "more Roman stuff", "I love Austen", "surprise me", "Christmas things", "spooky stuff". Valid themes: surprise, roman-waters, georgian, austen, famous, hidden, legends-screen, christmas, halloween, regency-days, festivals.',
      parameters: {
        type: 'OBJECT',
        properties: {
          theme: { type: 'STRING', description: 'One of: surprise, roman-waters, georgian, austen, famous, hidden, legends-screen, christmas, halloween, regency-days, festivals' }
        },
        required: ['theme']
      }
    },
    {
      name: 'open_in_maps',
      behavior: 'BLOCKING',
      description: 'Open a place in the visitor\'s maps app (Google Maps in a new tab). Use ONLY when the visitor wants a place that is NOT a landmark or venue in Hannah\'s guide — a leisure centre, a pharmacy, a hotel, a shop, a train station, a specific street address. If a landmark in the list matches what they asked for, use guide_to_place instead. Say you can\'t guide them there yourself, but you can open it in their maps app, then call this tool.',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'What to search for, e.g. "leisure centre", "Boots pharmacy", "Royal Hotel"' }
        },
        required: ['query']
      }
    },
    {
      name: 'end_call',
      behavior: 'BLOCKING',
      description: 'Call when the visitor says goodbye or clearly wants to stop talking, or after the idle check gets no answer. Say one short goodbye first.',
      parameters: { type: 'OBJECT', properties: {} }
    },
    {
      name: 'walk_control',
      behavior: 'BLOCKING',
      description: 'Control the visitor\'s walk. Use when the visitor says things like "let\'s skip that one", "pause the walk", "resume", "where next?", "we\'re lost", or "end the walk".',
      parameters: {
        type: 'OBJECT',
        properties: {
          action: { type: 'STRING', description: 'One of: pause, resume, skip_next, reroute_from_here, end_walk, next_stop_info' }
        },
        required: ['action']
      }
    },
    {
      name: 'find_nearby',
      behavior: 'BLOCKING',
      description: 'Find practical help near the visitor: toilets, cash machines, pharmacies, drinking water, places out of the rain, getting back (station/bus/taxi) or help (police/A&E). Use whenever the visitor asks for a toilet/loo/restroom/bathroom, a cash machine, pharmacy, water refill, shelter from rain, the way back to the station, or help. For food and coffee use find_food. Returns ranked results with name, walking minutes, open/closed at arrival, fee, access and one useful note. For kind "toilet" pass autoGo:true: the detour to the top result starts at once and the rest come back as alternatives. Filters (only when asked): accessible, baby_change, changing_places, free, vegan, vegetarian, gluten_free, dogs, kids, step_free, outdoor, quick, open_now, band. Say "last time I checked" for hours, fees, dog and diet details. Never invent a place, opening time or fee. If nothing is open, say so plainly and suggest the nearest pub as advice only (no route).',
      parameters: {
        type: 'OBJECT',
        properties: {
          kind: { type: 'STRING', description: 'One of: toilet, cash, pharmacy, water, shelter, getting_back, help' },
          filters: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optional filters: accessible, baby_change, changing_places, free, vegan, vegetarian, gluten_free, dogs, kids, step_free, outdoor, quick, open_now, band' },
          max: { type: 'NUMBER', description: 'Maximum results (default 3)' },
          autoGo: { type: 'BOOLEAN', description: 'For kind toilet: true starts the detour to the top result at once' }
        },
        required: ['kind']
      }
    },
    {
      name: 'go_to_nearby',
      behavior: 'BLOCKING',
      description: 'Switch to another nearby option returned by find_nearby, or add a food/coffee stop to the walk. mode: detour (temporary stop before the next stop), replace_next (replace the next stop), end_walk (end the walk and route to the place).',
      parameters: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING', description: 'The id of the place from find_nearby' },
          mode: { type: 'STRING', description: 'detour, replace_next or end_walk' }
        },
        required: ['id']
      }
    },
    {
      name: 'set_needs',
      behavior: 'BLOCKING',
      description: 'Remember the visitor\'s needs for this visit: vegan, vegetarian, coeliac, gluten_free, dog, buggy, wheelchair, baby, halal. Use when they say "I\'m vegan", "we\'ve got the dog", "I\'m coeliac", "with a buggy" or "I use a wheelchair".',
      parameters: {
        type: 'OBJECT',
        properties: {
          needs: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Needs to remember' }
        },
        required: ['needs']
      }
    },
    {
      name: 'clear_needs',
      behavior: 'BLOCKING',
      description: 'Forget the visitor\'s remembered needs.',
      parameters: { type: 'OBJECT', properties: {} }
    },
    {
      name: 'next_direction',
      behavior: 'BLOCKING',
      description: 'Get the visitor\'s next turn-by-turn walking direction on the active walk (the next turn, landmark or street, and metres to it). Use whenever the visitor asks "which way now?", "where do I turn?", "what\'s next?" or seems unsure of the route. Never make up directions yourself — always call this tool and read its instruction.',
      parameters: {
        type: 'OBJECT',
        properties: {}
      }
    },
    {
      name: 'remove_stop',
      behavior: 'BLOCKING',
      description: 'Take a stop off the visitor\'s current walk (or the café/meal break). Use when the visitor says things like "take the Circus off the walk", "remove the Roman Baths", "drop the coffee stop". The name can be partial. After it succeeds, say the change in one short line, e.g. "Done, I\'ve taken the Circus off the walk." Never mention the removed stop again.',
      parameters: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING', description: 'Name of the stop or break to remove, as the visitor said it' }
        },
        required: ['name']
      }
    },
    {
      name: 'skip_stop',
      behavior: 'BLOCKING',
      description: 'Skip the stop the visitor is heading to now (the current stop). Use when the visitor says "skip this one", "skip the next stop", "we\'ll miss this one". The stop stays in the list marked skipped and the route goes on to the next stop. After it succeeds, say the change in one short line.',
      parameters: {
        type: 'OBJECT',
        properties: {}
      }
    },
    {
      name: 'list_walks',
      behavior: 'BLOCKING',
      description: 'List the ready-made walks in the app (title, stops and minutes). Use when the visitor asks "what walks do you have?", "what ready-made walks are there?" or "suggest a walk". Read out a few titles with their stops and minutes.',
      parameters: {
        type: 'OBJECT',
        properties: {}
      }
    }
  ]
}];

// Short non-reversible hash of the locked setup (17 Dec night item 4g): the
// client logs it at connect so the logs show the same setup reached the session.
function shortHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return sendJson(res, 500, { error: 'GEMINI_API_KEY not set' });
  let lang = 'en';
  try { lang = String((await readJson(req)).lang || 'en').toLowerCase(); } catch (e) {}
  const languageCode = LANG_CODES[lang] || LANG_CODES.en;
  const now = Date.now();
  // fieldMask lists ONLY the locked fields: those come from this token's
  // setup, and everything else (systemInstruction, per-call context) is
  // taken from the browser's Live connection setup. Without a mask the
  // connection setup is ignored entirely, which silently dropped the
  // client's turn-detection settings (17 Dec item 2).
  const body = {
    uses: 1,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 10 * 60 * 1000).toISOString(),
    fieldMask: 'model,generationConfig,tools,sessionResumption,realtimeInputConfig,inputAudioTranscription,outputAudioTranscription,contextWindowCompression',
    bidiGenerateContentSetup: {
      model: 'models/' + LIVE_MODEL,
      sessionResumption: {},
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: LIVE_VOICE } },
          languageCode
        }
      },
      tools: LIVE_TOOLS,
      realtimeInputConfig: {
        automaticActivityDetection: {
          silenceDurationMs: 1000,
          prefixPaddingMs: 300,
          startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
          endOfSpeechSensitivity: 'END_SENSITIVITY_LOW'
        }
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {}, triggerTokens: '65536' }
    }
  };
  const setupHash = shortHash(JSON.stringify(body.bidiGenerateContentSetup));
  console.log('[live-token] mint', JSON.stringify({ lang, languageCode, model: LIVE_MODEL, voice: LIVE_VOICE, tools: LIVE_TOOLS[0].functionDeclarations.length, setupHash }));
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.name) {
      console.log('[live-token] failed', r.status, JSON.stringify(j).slice(0, 500));
      return sendJson(res, 502, { error: r.status === 429 || r.status === 503 ? 'busy' : 'failed' });
    }
    return sendJson(res, 200, { token: j.name, model: LIVE_MODEL, languageCode, setupHash });
  } catch (e) {
    console.log('[live-token] error:', e.message);
    return sendJson(res, 502, { error: 'failed' });
  }
}
