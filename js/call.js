/* Aurum phone call ? minimal pill UI (avatar + photo/mic/end), hands-free conversation.
   Hands-free loop (like Gemini Live): Aurum speaks -> mic opens automatically ->
   visitor speaks -> Aurum answers -> mic opens again. No button between turns.
   Barge-in: visitor speech while Aurum talks stops playback.
   No transcript text on screen; greetings never assume the visitor's location. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const D = window.AURUM_DATA;
  const byId = window.AurumMap.byId;

  // Greeting variants: picked at random so Hannah doesn't open every call
  // with the same sentence. The first one is the plain fallback.
  const GREETS = {
    en: [
      "Hello, I'm Hannah, your guide to Bath. What would you like to know?",
      "Hi, Hannah here — your guide to Bath. Ask me anything.",
      "Hello! Hannah, your Bath guide. What can I tell you?",
      "Hi there, I'm Hannah. What would you like to know about Bath?"
    ],
    de: ["Hallo, ich bin Hannah, Ihre Reiseführerin in Bath. Was möchten Sie wissen?", "Hallo, hier Hannah — Ihre Guide für Bath. Fragen Sie mich einfach."],
    fr: ["Bonjour, je suis Hannah, votre guide à Bath. Que souhaitez-vous savoir ?", "Bonjour, ici Hannah — votre guide pour Bath. Posez-moi vos questions."],
    es: ["Hola, soy Hannah, tu guía en Bath. ¿Qué te gustaría saber?", "Hola, aquí Hannah — tu guía de Bath. Pregúntame lo que quieras."],
    it: ["Buongiorno, sono Hannah, la tua guida a Bath. Cosa desideri sapere?", "Ciao, qui Hannah — la tua guida per Bath. Chiedimi pure."],
    nl: ["Hallo, ik ben Hannah, je gids in Bath. Wat wil je weten?", "Hoi, hier Hannah — je gids voor Bath. Vraag maar raak."],
    pl: ["Dzień dobry, jestem Hannah, twój przewodnik po Bath. Co chcesz wiedzieć?", "Cześć, tu Hannah — twój przewodnik po Bath. Pytaj śmiało."],
    zh: ["你好，我是汉娜，你的巴斯导游。你想了解什么？"],
    ja: ["こんにちは、バスのガイドのハンナです。何を知りたいですか？"],
    ko: ["안녕하세요, 배스 가이드 한나입니다. 무엇을 알고 싶으세요?"]
  };
  function pickGreet() {
    const list = GREETS[lang()] || GREETS.en;
    return list[Math.floor(Math.random() * list.length)] || GREETS.en[0];
  }

  // Idle check (Mac, 15 Dec): after 45 s with nobody speaking Hannah asks
  // "Are you still there?"; no answer within 5 s -> she says goodbye and hangs up.
  const IDLE_ASK_MS = 45000;
  const IDLE_ANSWER_MS = 5000;
  const CALL_MAX_MS = 45 * 60000;
  let idlePhase = 'idle'; // idle | asking | waiting
  let idleSince = 0;
  let idleAskAt = 0;
  let idleWaitStart = 0;
  let idleSpoke = false;
  let lastStopSpeakAt = 0;
  let callEndReason = null;

  let callActive = false;
  let callStop = null;
  let callTimer = null, callStart = 0;
  let ringTO = null, ringT = null, actx = null;

  function lang() { return window.AurumStore?.lang || 'en'; }
  function tState(st) {
    const p = $('hannahPill'); if (p) p.dataset.state = st;
    const live = $('pillLive');
    if (live) live.textContent = ({ listen: 'Listening', speak: 'Hannah is speaking', think: 'Hannah is thinking', idle: '' })[st] || '';
    const ptt = $('pillPtt');
    if (ptt) ptt.hidden = !(callActive && window.AurumStore?.ptt);
    const lbl = $('tMicLbl');
    if (lbl) lbl.hidden = !(callActive && window.AurumStore?.ptt);
  }
  function vib(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }

  document.addEventListener('pointerdown', () => {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) {}
  }, { capture: true });

  function tone(on, gap, reps, f1, f2, vol) {
    if (!actx) return;
    const t = actx.currentTime, g = actx.createGain();
    g.gain.value = 0; g.connect(actx.destination);
    for (let r = 0; r < reps; r++) { const o = t + r * (on + gap); g.gain.setValueAtTime(vol, o); g.gain.setValueAtTime(0, o + on); }
    for (const f of [f1, f2]) {
      const os = actx.createOscillator(); os.frequency.value = f; os.connect(g);
      os.start(t); os.stop(t + reps * (on + gap) + 0.05);
    }
  }
  function startRing() {
    stopRing();
    const r = () => { tone(0.4, 0.2, 2, 400, 450, 0.16); vib([400, 200, 400]); };
    r(); ringT = setInterval(r, 3000);
  }
  function stopRing() { clearInterval(ringT); ringT = null; vib(0); }

  function tick() {
    if (!callActive) return;
    const now = Date.now();
    if (callStart && now - callStart >= CALL_MAX_MS && !callEndReason) {
      callEndReason = 'cap';
      milestone('call-cap', { minutes: 45 });
      window.AurumLive?.sendClientContent?.('Say briefly: "Let me hang up and call you back at the next stop." Then call end_call.');
      setTimeout(() => { if (callActive) closeTalk('cap'); }, 9000);
      return;
    }
    if (!liveActive || !window.AurumLive?.connected) return;
    if (idlePhase === 'idle') {
      if (isQuiet(now)) {
        if (!idleSince) idleSince = now;
        if (now - idleSince >= IDLE_ASK_MS) {
          idlePhase = 'asking'; idleAskAt = now; idleSpoke = false;
          window.AurumLive.sendClientContent('The visitor has been quiet for a while. Ask briefly, in their language, if they\'re still there.');
        }
      } else idleSince = 0;
      return;
    }
    if (idlePhase === 'asking') {
      const st = window.AurumLive?.state;
      if (st === 'speak') idleSpoke = true;
      if (idleSpoke && st === 'listen' && !window.AurumLive?.busy) {
        idlePhase = 'waiting'; idleWaitStart = now;
      } else if (now - idleAskAt > 20000) {
        idlePhase = 'waiting'; idleWaitStart = now;
      }
      return;
    }
    if (idlePhase === 'waiting') {
      if (visitorSpokeSince(idleAskAt)) { idlePhase = 'idle'; idleSince = 0; return; }
      if (now - idleWaitStart >= IDLE_ANSWER_MS) {
        idlePhase = 'idle'; idleSince = 0;
        callEndReason = 'idle';
        milestone('call-idle-hangup', { askMs: IDLE_ASK_MS, answerMs: IDLE_ANSWER_MS });
        window.AurumLive.sendClientContent('The visitor did not answer. Say exactly: "I\'ll let you explore — I\'ll call you at the next stop." Then call end_call.');
        setTimeout(() => { if (callActive) closeTalk('idle'); }, 9000);
      }
    }
  }
  function isQuiet(now) {
    if (!liveActive || !window.AurumLive?.connected) return false;
    if (window.AurumLive.busy) return false;
    if (now - lastStopSpeakAt < 10000) return false;
    const chat = $('chat');
    if (chat?.classList.contains('on')) {
      const inp = $('gin');
      if (inp && (document.activeElement === inp || inp.value.trim())) return false;
    }
    return true;
  }
  function visitorSpokeSince(t) {
    const L = window.AurumLive;
    if (!L) return false;
    if ((L.lastVisitorAt || 0) > t) return true;
    return false;
  }
  function startTimer() {
    callStart = Date.now(); callEndReason = null;
    idlePhase = 'idle'; idleSince = 0; idleAskAt = 0; idleWaitStart = 0; idleSpoke = false;
    clearInterval(callTimer); callTimer = setInterval(tick, 1000);
  }

  function resetCall() { liveRetryTries = 0; }
  // Clear the retry loop as soon as any session connects (17 Dec night item 1c).
  window.addEventListener('aurum-live-connected', () => {
    clearTimeout(liveRetryTimer); liveRetryTimer = null;
    liveRetryTries = 0;
  });
  // One pill, three modes: idle (chat/call) / call (photo/mic/hangup) / ring (decline/answer)
  function setPillMode(mode) {
    const p = $('hannahPill');
    if (p) p.dataset.mode = mode;
    const live = $('pillLive');
    if (live) live.textContent = mode === 'ring' ? 'Hannah is calling you' : mode === 'call' ? 'Call with Hannah' : '';
    const ptt = $('pillPtt');
    if (ptt) ptt.hidden = !(mode === 'call' && window.AurumStore?.ptt);
    const lbl = $('tMicLbl');
    if (lbl) lbl.hidden = !(mode === 'call' && window.AurumStore?.ptt);
  }
  function showCall(ringing) { setPillMode(ringing ? 'ring' : 'call'); }
  function hideCallBars() { setPillMode('idle'); }

  let liveActive = false; // Gemini Live session driving this call (only voice in calls)

  // ---- Gemini Live (native voice) ----
  // One Live session per call: instant replies, server barge-in, one voice.
  // System instruction carries persona + position/walk context + recent
  // conversation + landmark stories, so Live and typed chat share one memory.
  function nearestLandmarks(M, limit) {
    const me = M.me || { lat: 0, lng: 0 };
    const r = Math.PI / 180;
    const brg = (a, b) => {
      const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
      const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
      return (Math.atan2(y, x) / r + 360) % 360;
    };
    const dir = (d) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];
    return [...M.S]
      .sort((a, b) => M.dist(me, a) - M.dist(me, b))
      .slice(0, limit)
      .map((s) => `${s.n} (${Math.round(M.dist(me, s))} m ${dir(brg(me, s))}): ${s.s}${s.changeable ? ' [check before you go]' : ''}`)
      .join('\n');
  }
  // Every place name in the guide (names only, ~1.5 KB) so Hannah can answer
  // about any landmark wherever the call starts (session 14 follow-up).
  const KEY_PLACES = ['Roman Baths', 'Bath Abbey', 'The Pump Room', 'Thermae Bath Spa', 'Pulteney Bridge', 'Royal Crescent', 'The Circus', 'Jane Austen Centre', 'Holburne Museum', 'Royal Victoria Park', 'Sydney Gardens', 'Parade Gardens'];
  function allPlaceNames(M) {
    const all = M?.S || [];
    const byName = new Map(all.map((s) => [s.n, s]));
    const out = [];
    for (const n of KEY_PLACES) if (byName.has(n)) out.push(n);
    for (const s of all) if (!out.includes(s.n)) out.push(s.n);
    return out;
  }
  function liveSystemInstruction(extra) {
    const lg = lang();
    const langName = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', pl: 'Polish', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' }[lg] || 'English';
    const ctx = window.AurumUI?.context ? window.AurumUI.context() : '';
    const hist = (window.AurumUI?.recentHistory ? window.AurumUI.recentHistory(20) : [])
      .map((m) => `${m.r === 'u' ? 'Visitor' : 'Hannah'}: ${m.t}`).join('\n').slice(-1500);
    // Nearest 25 landmarks only (session 08 item 2d): smaller setup = faster
    // first audio on slow 4G. Full stories stay available via tools/cards.
    const M = window.AurumMap;
    const stories = M?.S ? nearestLandmarks(M, 25) : '';
    const allNames = M?.S ? allPlaceNames(M) : [];
    return [
      `You are Hannah — that is YOUR name. You are a warm, gracious and knowledgeable walking guide for visitors to Bath, UK, speaking live by voice. The person you are talking to is your visitor: they are NOT Hannah, and you must never greet them as Hannah or call them Hannah. Introduce yourself as Hannah, their guide, ONLY at the very start of the call — once is enough. After that, never repeat your name or say "Hannah here" again; just answer naturally. Many visitors are older or from abroad: use clear, simple language and short sentences. Be historically accurate; if unsure, say so. Always reply in ${langName}.`,
      'Keep spoken answers to 2-4 natural sentences. No lists, no headings, no links, no emoji. Never assume the visitor is at a place unless the context says so.',
      'IMPORTANT: You can display things on the visitor\'s map using tools — this is expected behaviour, not optional. Whenever the visitor asks for a walk, route or itinerary, or agrees to a walk you suggested, you MUST call the show_walk tool FIRST (before describing it), with place names copied EXACTLY from the landmark list below, in walking order. When they ask to be taken to one place, call guide_to_place. When they ask about a specific place, call open_place. When they ask to stop or clear the walk, call clear_walk. After the tool succeeds, confirm briefly in words. Never say you cannot display or show something on the map.',
      'IMPORTANT: The position in the context below was captured when this call started and goes stale as the visitor walks. Before answering ANY question about where they are, what something is, what is nearby, how far away something is, which way to go, or anything on their left or right, you MUST call get_my_surroundings first and answer from its live result — never from the stale context position.',
      'FACTS RULES: For specific facts (dates, names, who lived where, numbers), use ONLY what the tools return (get_my_surroundings nearbyFacts, search_facts). If you have nothing on it, say so and offer what you DO know nearby. Never invent. If you use general knowledge because there are no facts, say so ("as far as I know..."), and do not later say you know nothing about it. Facts marked legend: tell them as stories ("legend has it..."). Facts marked unverified: tell them naturally as medium-confidence — do not stress exact dates or numbers. Prefer the visitor\'s chosen theme, but answer any question asked. Use search_facts for "tell me about X" questions. If the visitor asks for a different theme ("more Roman stuff"), call set_theme.',
      'FOOD RULES: For food and drink, use find_food. Describe venues only from what it returns. Never give star ratings, review scores or quotes, or say what other visitors think. If hours are given, add "it\'s worth checking before you go". Venues marked Partner are Hannah partners — say so ("a Hannah partner"), never call them "best". If find_food returns far: true (the nearest is more than 12 minutes away), do NOT list those venues as options — say Hannah\'s list only covers central Bath and there is nothing close by in it, then offer to open a maps search for food nearby with open_in_maps. Hunger words ("hungry", "eat", "a bite", "meal") mean lunch or dinner by time of day, never "cafe". Pick find_food kind by Bath time of day (timeOfDay in get_my_surroundings): before 11:00 cafe, 11:00-14:30 lunch, 14:30-17:00 cafe or afternoon_tea, after 17:00 dinner.',
      'WALK RULES: If you offered the visitor several places and they just say yes, ask which one before calling show_walk. For a café or meal on a walk, call find_food first, then pass the exact name as break_venue. Never say a place or café is on the walk unless show_walk returned it. After show_walk, describe the walk ONLY from its result, in one or two spoken sentences: total time, the first stop, the break, the finish time. The sheet has the details, so don\'t read the list aloud. If the result has missing places, tell the visitor which weren\'t added. If the walk is longer than they asked for, say so and offer to trim; if shorter, say so and offer to add a stop. Never explain timings, reasons or plans that aren\'t in a tool result. If the visitor questions a time, read it from the itinerary; if you don\'t have it, say you don\'t know. Never say a museum, church or attraction is open or closed, or give opening times — say "check before you go".',
      `LANGUAGE RULES: Always speak ${langName}, the guide language chosen in Settings. Do NOT switch language just because you hear other languages around the visitor (tour groups, TV, passers-by). Switch only if the visitor asks you to, or speaks two clear sentences directly to you in another language — and then ASK first: "Would you like me to speak Spanish?" (in ${langName}). Only switch after they say yes.`,
      'STRANGERS AND FRAGMENTS: You are in a busy public place. Ignore voices that are not talking to you — background conversations, tour guides, announcements, TV, radio, people passing by. If you hear a stray word or two that does not fit the conversation (for example "archivo"), do not answer it and do not change topic or language. At most say "Sorry, was that for me?" and wait. Never reply to a fragment as if it were a question.',
      'PLACES NOT IN YOUR GUIDE: If the visitor names a place, first call guide_to_place (or open_place) with it. The tools search every place in the guide, not just the nearby list. Only if the tool says it\'s not recognised, offer the closest names it returns. Use open_in_maps only for things that are clearly not in the guide (a hotel, a shop, a street address). Never say a place isn\'t in your guide without trying the tool first.',
      'READY-MADE WALKS: When the visitor asks what walks you have, call list_walks and read out a few titles with their stops and minutes. If the visitor has already picked a walk (a message starting with [WALK] says so), talk about THAT walk and do not replace it with show_walk unless they ask to change it.',
      'ONE QUESTION OR THE WALK: When the visitor asks for a walk, either ask how long they have, or build the walk with show_walk — never both in one reply.',
      'WALK CONTROL: Use walk_control when the visitor says things like "let\'s skip that one", "pause the walk", "resume", "where next?", "we\'re lost", or "end the walk". After a stop call ends, when you\'re ready, tell them to head towards the next stop — about N minutes — using next_stop_info.',
      'EDITING THE WALK: When the visitor asks to take a stop off the walk ("take the Circus off the walk", "remove the Roman Baths", "drop the coffee stop"), call remove_stop with the name they said. When they want to skip the stop they are heading to now, call skip_stop. After either succeeds, say the change in ONE short line (e.g. "Done, I\'ve taken the Circus off the walk.") and never mention a removed stop again. Messages starting with [WALK] are notes from the app that the visitor changed the walk themselves: acknowledge briefly if it fits, and do not talk about removed stops afterwards.',
      'DIRECTIONS: Never invent or guess walking directions. If the visitor asks which way to go, where to turn, or what\'s next on the route, call next_direction and read its instruction in natural words, keeping the landmark and street names. Messages starting with [NAV] are live turn-by-turn cues from the app: say the direction at once, briefly and naturally, then carry on with whatever you were saying.',
      'PRACTICAL HELP: Practical help is always on-topic. For toilets (toilet, loo, WC, restroom, bathroom, washroom, ladies, gents, "need to go", "spend a penny", and the same in other languages), food, coffee, cash machines, pharmacies, drinking water, places out of the rain, getting back or help, call find_nearby with the kind. For kind "toilet" pass autoGo:true: the detour to the top result starts at once and the rest come back as alternatives. Answer in 1 or 2 sentences: the name, the minutes, one useful note. Use only what the tool returns for places, hours, fees, dog and diet details, and say "last time I checked". Never invent a place, an opening time or a fee. For allergies and coeliac disease never say a place or a dish is safe: "They list gluten-free options. Tell the staff you\'re coeliac and ask about cross-contamination." If the visitor says "I\'m vegan", "we\'ve got the dog", "I\'m coeliac", "with a buggy" or "I use a wheelchair", call set_needs. If nothing is open, say so plainly and suggest the nearest pub as advice only (no route). If the visitor asks to go back to the station or to Bath Spa station, call guide_to_place with "Bath Spa station". When a detour starts, name the next option in one short sentence. When the visitor arrives at a detour stop, say: "Here we are. Your walk\'s paused, so take your time. Tap Continue when you\'re ready."',
      'ENDING A CALL: When the visitor says goodbye or clearly wants to stop talking, say one short goodbye and call end_call. If the visitor has been quiet for a while, ask briefly if they\'re still there; if there\'s no answer, say "I\'ll let you explore — I\'ll call you at the next stop" and call end_call.',
      'REVIEWS AND RATINGS: If asked about reviews or ratings, you can\'t read them out, but offer to open the venue\'s card (open_place), which links to its reviews online when it has a link. Never summarise or hint at what reviews say, and never invent ratings or scores.',
      ctx ? `Context: ${ctx}` : '',
      hist ? `Conversation so far:\n${hist}` : '',
      stories ? `Landmark stories you can draw on:\n${stories}` : '',
      allNames.length ? `ALL PLACES IN THE GUIDE (names only): ${allNames.join(', ')}` : '',
      extra || ''
    ].filter(Boolean).join('\n\n');
  }
  // Debug-only canary (?debug=1&canary=1): if Hannah does not start her
  // reply with "Righto", the client setup is being ignored (17 Dec item 2).
  function withCanary(si) {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('debug') === '1' && q.get('canary') === '1') return si + '\n\nStart every reply with the word "Righto".';
    } catch (e) {}
    return si;
  }

  let fragmentCount = 0;
  let pttSuggested = false;
  function onFragment() {
    if (!callActive) return;
    fragmentCount++;
    if (fragmentCount >= 2 && !pttSuggested && !window.AurumStore?.ptt) {
      pttSuggested = true;
      window.AurumUI?.banner('Noisy place?', 'Settings → "Noisy place: hold to talk" — Hannah only listens while you hold the mic', { ms: 7000 });
    }
  }

  // Dictation/speech helpers (17 Dec night item 3): the old TTS path was
  // removed in v152, so these may be missing — never let that throw.
  function stopDictation() {
    try { if (typeof window.AurumVoice?.stopListening === 'function') window.AurumVoice.stopListening(); } catch (e) {}
  }
  function stopSpeech() {
    try { if (typeof window.AurumVoice?.stopSpeaking === 'function') window.AurumVoice.stopSpeaking(); } catch (e) {}
  }
  function logErr(where, e) {
    try { window.AurumTelemetry?.log('error', { message: where + ': ' + String(e && e.message || e).slice(0, 240), stack: String(e && e.stack || '').slice(0, 800) }); } catch (e2) {}
  }

  async function startLive(extra) {
    if (!window.AurumLive?.available) return { ok: false, reason: 'mic-missing' };
    try {
      const r = await window.AurumLive.start(withCanary(liveSystemInstruction(extra)), {
        onState: (st) => { if (callActive) onLiveState(st); },
        onWeakAudio: (info) => switchToText(info),
        onFragment: () => onFragment(),
        onEndCall: () => { if (callActive) closeTalk(callEndReason || 'goodbye'); }
      });
      if (r && r.ok) {
        liveActive = true;
        stopDictation(); // Live owns the mic now
        return { ok: true, reason: 'ok' };
      }
      liveActive = false;
      return { ok: false, reason: (r && r.reason) || 'network' };
    } catch (e) {
      liveActive = false;
      logErr('startLive', e);
      return { ok: false, reason: 'network' };
    }
  }

  function stopLive() {
    liveActive = false;
    try { window.AurumLive?.stop(); } catch (e) {}
  }

  // Speak via Live if this call is Live-driven. Once Live owns a call we NEVER
  // fall back to Edge TTS mid-call (different voice = woman-to-man switch);
  // instead wait briefly for reconnect, then retry starting Live.
  async function liveSay(text) {
    if (!liveActive) return false;
    if (window.AurumLive?.connected) { window.AurumLive.sendClientContent(text); return true; }
    for (let i = 0; i < 6 && callActive; i++) {
      await new Promise((r) => setTimeout(r, 700));
      if (window.AurumLive?.connected) { window.AurumLive.sendClientContent(text); return true; }
    }
    if (callActive && (await startLive('Continue the conversation naturally.')).ok) {
      window.AurumLive.sendClientContent(text);
      return true;
    }
    return false;
  }

  // Live-only speech for call entry points: the tourist must only ever hear
  // the Live voice. If Live cannot connect, play a soft chime (no speech),
  // show a friendly banner, and retry with backoff (2, 4, 8, 16, 30 s; max 6).
  let liveRetryTimer = null;
  let liveRetryTries = 0;
  function chime() { tone(0.25, 0.15, 2, 660, 880, 0.06); }
  const RETRY_DELAYS = [2000, 4000, 8000, 16000, 30000];
  const RETRY_MAX = 6;
  function failCall(reason, extra) {
    clearTimeout(liveRetryTimer); liveRetryTimer = null;
    // Never fail a call that is connected and has heard from the server in
    // the last 15 s (17 Dec night item 1d): the session is working.
    const L = window.AurumLive;
    if (reason !== 'mic-denied' && reason !== 'mic-missing' && reason !== 'quota' && L?.connected && (L.msSinceServer ?? Infinity) < 15000) {
      try { window.AurumTelemetry?.log('milestone', { name: 'call-fail-suppressed', reason, msSinceServer: L.msSinceServer }); } catch (e) {}
      return;
    }
    try { window.AurumTelemetry?.log('milestone', { name: 'call-failed', reason }); } catch (e) {}
    try {
      if (reason === 'mic-denied' || reason === 'mic-missing') {
        window.AurumUI?.banner('Hannah needs your microphone', 'To turn it on: tap the padlock or tune icon in the address bar › Permissions › Microphone. You can still type to her.', {
          ms: 12000,
          buttons: [
            { label: 'Type instead', onClick: () => { closeTalk(); window.AurumUI?.openChat?.(); } },
            { label: 'Try again', onClick: () => { closeTalk(); startCall(); } }
          ]
        });
        return;
      }
      if (reason === 'quota') {
        window.AurumUI?.banner('Hannah is very busy right now', 'Try again in a minute.', { ms: 8000 });
        return;
      }
      window.AurumUI?.banner('Couldn\'t reach Hannah', 'Tap to try again', { ms: 8000, onTap: () => { closeTalk(); startCall(); } });
    } catch (e) { logErr('failCall', e); }
    finally { closeTalk(); }
  }
  // A session is open or opening: send the text once into it and stop. No
  // retry, no banner (17 Dec night item 1b).
  function sessionOpen() {
    const L = window.AurumLive;
    return !!(L && (L.connected || L.connecting));
  }
  function sendIntoSession(text) {
    const L = window.AurumLive;
    if (!L) return false;
    // sendClientContent holds the text until setupComplete when still connecting.
    return L.sendClientContent(text);
  }
  // Every retry is logged (17 Dec night item 1e) so a background loop is
  // visible in the diagnostics.
  function logRetry(tryNo, delayMs) {
    try {
      const L = window.AurumLive;
      const err = L?.lastError || null;
      window.AurumTelemetry?.log('call-retry', {
        try: tryNo,
        delayMs,
        error: err ? { message: err.message || '', code: err.code ?? null } : null,
        connected: !!L?.connected,
        msSinceServer: L?.msSinceServer ?? null
      });
    } catch (e) {}
  }
  async function liveOnlySay(text, extra) {
    if (!callActive) return;
    clearTimeout(liveRetryTimer); liveRetryTimer = null;
    liveRetryTries = 0;
    const first = await startLive(extra);
    if (first.ok) {
      sendIntoSession(text);
      return;
    }
    if (first.reason === 'mic-denied' || first.reason === 'mic-missing' || first.reason === 'quota') {
      failCall(first.reason, extra);
      return;
    }
    // A session that is connected or connecting is not a failure: send once.
    if (sessionOpen()) {
      sendIntoSession(text);
      return;
    }
    chime();
    window.AurumUI?.banner('Your guide will be with you in a moment', 'Connecting…', { id: 'call-connecting', trigger: 'liveOnlySay' });
    liveRetryTries = 1;
    const attempt = async () => {
      if (!callActive) return;
      if (liveRetryTries >= RETRY_MAX) {
        wasWeak = true;
        milestone('call-retry-gave-up', { tries: liveRetryTries });
        failCall('network', extra);
        return;
      }
      const delay = RETRY_DELAYS[Math.min(liveRetryTries - 1, RETRY_DELAYS.length - 1)];
      logRetry(liveRetryTries, delay);
      liveRetryTimer = setTimeout(async () => {
        liveRetryTimer = null;
        if (!callActive) return;
        liveRetryTries++;
        const r = await startLive(extra);
        if (r.ok) {
          sendIntoSession(text);
          return;
        }
        if (r.reason === 'mic-denied' || r.reason === 'mic-missing' || r.reason === 'quota') {
          failCall(r.reason, extra);
          return;
        }
        if (sessionOpen()) {
          sendIntoSession(text);
          return;
        }
        window.AurumUI?.banner('Weak signal — still trying…', `Try ${liveRetryTries} of ${RETRY_MAX}`, { ms: 6000, id: 'call-retrying', trigger: 'liveOnlySay', values: { try: liveRetryTries, max: RETRY_MAX } });
        attempt();
      }, delay);
    };
    attempt();
  }

  function onLiveState(st) {
    if (!callActive) return;
    if (st === 'user-speaking') return;
    if (st === 'speak' && callStop) lastStopSpeakAt = Date.now();
    tState(st);
  }
  // After a stop call ends, make sure the walk is running and Hannah says
  // "When you're ready, head towards X — about N minutes".
  function afterStopCall() {
    const M = window.AurumMap;
    if (!M?.trail || M.walk.leg >= M.trail.stops.length) return;
    if (!M.walk.run && !M.demo) M.continueWalk();
    const s = M.byId[M.trail.stops[M.walk.leg]];
    if (!s) return;
    const L = M.trail.legs?.[M.walk.leg];
    const left = L ? Math.max(0, Math.round(L.len - (M.walk.d || 0))) : Math.round(M.dist(M.me, s));
    const mins = Math.max(1, Math.round(M.walkMin(left) * (s.steep ? 1.25 : 1)));
    window.AurumUI?.banner?.(`When you're ready, head towards ${s.n}`, `About ${mins} min walk`);
  }
  async function storyFor(s) {
    if (window.AurumUI?.storyTranslation) return window.AurumUI.storyTranslation(s);
    return s.s;
  }

  // "Talk to the Guide" from an attraction card: tell its story, interruptible.
  // Neutral wording ? never assumes the visitor is at the place.
  async function talkAbout(s) {
    if (window.AurumPerm?.ensure) {
      const go = await window.AurumPerm.ensure('mic', () => { talkAbout(s); });
      if (!go) return;
    }
    window.AurumUI?.beginConversation?.(); // capture position once, at conversation start
    callActive = true; callStop = s; resetCall();
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); startTimer();
    tState('think');
    const story = await storyFor(s);
    if (!callActive) return;
    const en = lang() === 'en';
    const spoken = en ? `${s.n}. ${story} Ask me anything about it — just talk, you can interrupt me.` : story;
    await liveOnlySay(`Tell the visitor about ${s.n}: ${spoken}`, `The visitor has tapped to hear about ${s.n}. Begin by telling its story naturally, then invite questions.`);
  }

  // Offline or weak signal (from pings): grey the call icon; tapping it
  // explains instead of hanging.
  function refreshCallIcon() {
    const btn = $('pillCall');
    if (!btn) return;
    const net = window.AurumNet;
    const off = !navigator.onLine;
    const weak = !off && !!net && (net.pingFailStreak >= 2 || net.pingSlowStreak >= 2);
    const msg = off ? 'No signal — wait for network to call Hannah' : weak ? 'Signal too weak to call — wait for network' : '';
    btn.classList.toggle('offline', off || weak);
    btn.title = msg;
    btn.setAttribute('aria-label', msg || 'Call Hannah');
  }
  function milestone(name, fields) {
    try { window.AurumTelemetry?.log('milestone', { name, ...(fields || {}) }); } catch (e) {}
  }
  window.addEventListener('online', refreshCallIcon);
  window.addEventListener('offline', refreshCallIcon);
  refreshCallIcon();

  let wasWeak = false;
  let switchedToText = false;

  // Pre-call signal check (item 1A): last ping if <30 s old, else ping with
  // a 2.5 s timeout. Weak = failed or slower than 2 s.
  async function signalOk() {
    if (!navigator.onLine) return false;
    const net = window.AurumNet;
    if (!net?.checkSignal) return true;
    const r = await net.checkSignal();
    return !!r.ok;
  }
  function weakChoice(where) {
    wasWeak = true;
    milestone('weak-signal-chip', { where: where || 'call' });
    window.AurumUI?.banner('The signal here is too weak for a call', 'Type to Hannah instead?', {
      ms: 12000,
      buttons: [
        { label: 'Type', onClick: () => window.AurumUI?.openChat?.() },
        { label: 'Try again', onClick: () => { if (where === 'intake') startIntake(); else startCall(); } }
      ]
    });
  }

  async function startCall() {
    if (callActive) { showCall(false); return; }
    if (!navigator.onLine) {
      milestone('no-signal-shown', { where: 'call' });
      window.AurumUI?.banner('No signal here', 'Wait for network to call Hannah — the map and walks still work');
      return;
    }
    if (!(await signalOk())) { weakChoice('call'); return; }
    if (callActive) return;
    // Session 11, Part B: explain the microphone first, once, before the browser prompt.
    if (window.AurumPerm?.ensure) {
      const go = await window.AurumPerm.ensure('mic', () => { startCall(); });
      if (!go) return;
    }
    if (callActive) return;
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(async () => {
      if (!callActive) return;
      startTimer();
      await liveOnlySay('Greet the visitor warmly in your own words. Introduce yourself once as Hannah, their guide to Bath, and ask what they would like to know. Do not use a stock phrase. Remember: Hannah is your name, not the visitor\'s.', 'Greet the visitor warmly. Introduce yourself once as Hannah, their guide, and ask what they would like to know. Hannah is your name, not the visitor\'s.');
    }, 1500);
  }

  // Weak audio mid-call (item 1B): end Live cleanly, open chat with the
  // transcript so far, and send the visitor's last question to /api/chat as
  // text. One voice only — no browser speech voice.
  function switchToText(info) {
    if (!callActive || switchedToText) return;
    switchedToText = true;
    // Only treat this as a weak-signal spell if the network actually looks
    // weak; a slow Gemini reply on a healthy link must not later trigger the
    // "Signal's back" banner.
    const net = window.AurumNet;
    if (net?.lastPingFailed || (net?.lastRttMs ?? 0) > 2000) wasWeak = true;
    milestone('switched-to-text', info || {});
    window.AurumUI?.banner("The signal's too weak for my voice here, so I'll write instead.", '', { ms: 6000 });
    const hist = window.AurumUI?.recentHistory ? window.AurumUI.recentHistory(20) : [];
    let lastQ = '';
    for (let i = hist.length - 1; i >= 0; i--) { if (hist[i].r === 'u') { lastQ = hist[i].t; break; } }
    closeTalk();
    window.AurumUI?.openChat?.();
    if (lastQ) window.AurumUI?.ask?.(lastQ, { noPush: true });
  }

  // Two fast pings in a row after a weak spell: offer to call again.
  function signalBack() {
    if (callActive || !wasWeak) return;
    wasWeak = false;
    window.AurumUI?.banner("Signal's back. Call Hannah?", 'Tap to call', { ms: 8000, onTap: () => startCall() });
  }

  // ---- Start-page intake: a short, natural chat that plans your walk ----
  // One question at a time (theme -> length -> mobility -> children), then
  // builds the walk from the visitor's current position. Never a form.
  // The old text-path intake (intakeTurn) is dead under Live and removed;
  // INTAKE_INTRO stays as the spoken opener.
  let intake = null;
  const INTAKE_INTRO = {
    en: "Hello, and welcome to Bath — I'm Hannah, your guide. I can plan a walk for you, tell you the stories behind the places you pass, and answer questions as you go. Just talk, and you can interrupt me any time. So — what sort of tour would you like? Perhaps Georgian architecture, Roman history, Jane Austen, or something quieter?",
    de: "Hallo und willkommen in Bath — ich bin Hannah, Ihre Reiseführerin. Ich kann eine Route für Sie planen, Ihnen die Geschichten der Orte erzählen und Ihre Fragen unterwegs beantworten. Sprechen Sie einfach, Sie können mich jederzeit unterbrechen. Was für eine Tour wünschen Sie sich? Vielleicht georgianische Architektur, römische Geschichte, Jane Austen oder etwas Ruhigeres?",
    fr: "Bonjour et bienvenue à Bath — je suis Hannah, votre guide. Je peux préparer une promenade pour vous, vous raconter l'histoire des lieux et répondre à vos questions en chemin. Parlez simplement, vous pouvez m'interrompre à tout moment. Alors — quel type de visite souhaitez-vous\u00A0?\u00A0Architecture géorgienne, histoire romaine, Jane Austen, ou quelque chose de plus tranquille\u00A0?",
    es: "Hola y bienvenido a Bath — soy Hannah, tu guía. Puedo planear un paseo para ti, contarte las historias de los lugares y responder tus preguntas en el camino. Solo habla, y puedes interrumpirme cuando quieras. Entonces, ¿qué tipo de tour te gustaría? ¿Arquitectura georgiana, historia romana, Jane Austen, o algo más tranquilo?",
    it: "Ciao e benvenuto a Bath — sono Hannah, la tua guida. Posso pianificare una passeggiata per te, raccontarti le storie dei luoghi e rispondere alle domande lungo il percorso. Parla pure, puoi interrompermi quando vuoi. Allora — che tipo di tour desideri? Architettura georgiana, storia romana, Jane Austen, o qualcosa di più tranquillo?",
    nl: "Hallo en welkom in Bath — ik ben Hannah, je gids. Ik kan een wandeling voor je plannen, je de verhalen achter de plekken vertellen en onderweg je vragen beantwoorden. Praat gewoon, je mag me altijd onderbreken. Dus — wat voor tour zou je willen? Georgiaanse architectuur, Romeinse geschiedenis, Jane Austen, of iets rustigers?",
    pl: "Dzień dobry i witamy w Bath — jestem Hannah, twoja przewodniczka. Mogę zaplanować spacer, opowiedzieć historie miejsc i odpowiadać na pytania w drodze. Po prostu mów, możesz mi przerwać w każdej chwili. Więc — na jaką wycieczkę masz ochotę? Architektura georgiańska, historia rzymska, Jane Austen, czy coś spokojniejszego?",
    zh: "你好，欢迎来到巴斯——我是汉娜，你的导游。我可以为你规划一条步行路线，讲述你路过之处的故事，并一路回答你的问题。尽管说，你随时可以打断我。那么——你想来什么样的游览？也许是乔治亚式建筑、罗马历史、简·奥斯汀，或者更安静一些的地方？",
    ja: "こんにちは、バスへようこそ——ガイドのハンナです。散策コースを計画したり、通りがかりの場所の物語を話したり、途中で質問にお答えしたりできます。話しかけてください。いつでも途中で止めてもらって大丈夫です。さて——どんなツアーがご希望ですか？ジョージアン建築、ローマの歴史、ジェーン・オースティン、あるいはもっと静かな場所でしょうか？",
    ko: "안녕하세요, 배스에 오신 것을 환영합니다 — 가이드 한나입니다. 산책 코스를 계획하고, 지나가는 장소의 이야기를 들려드리며, 길에서 질문에 답해 드릴 수 있어요. 그냥 말씀하세요. 언제든지 저를 끊으셔도 괜찮습니다. 그럼 — 어떤 투어를 원하시나요? 조지아 건축, 로마 역사, 제인 오스틴, 아니면 좀 더 조용한 곳일까요?"
  };

  async function startIntake() {
    if (callActive) { showCall(false); return; }
    if (!navigator.onLine) {
      milestone('no-signal-shown', { where: 'intake' });
      window.AurumUI?.banner('No signal here', 'Wait for network to call Hannah — the map and walks still work');
      return;
    }
    if (!(await signalOk())) { weakChoice('intake'); return; }
    if (callActive) return;
    // Session 11, Part B: explain the microphone first, once, before the browser prompt.
    if (window.AurumPerm?.ensure) {
      const go = await window.AurumPerm.ensure('mic', () => { startIntake(); });
      if (!go) return;
    }
    if (callActive) return;
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    intake = { step: 0, theme: '', length: '', mobility: '', children: '' };
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(async () => {
      if (!callActive) return;
      startTimer();
      const intro = INTAKE_INTRO[lang()] || INTAKE_INTRO.en;
      await liveOnlySay(`Introduce yourself in the first person as Hannah, their guide, and ask what sort of tour they would like. Say something like: ${intro} Remember: Hannah is your name, not the visitor's.`, 'You are Hannah, planning a walk with the visitor (who is not Hannah). Ask ONE natural question at a time: theme, then length, then mobility (step-free?), then children. Never several questions at once.');
    }, 1200);
  }

  // ---- Connect while it rings (session 08 item 2b) ----
  // Open the Live session and buffer the opening audio before Answer, so
  // first audio is instant. No mic until answered. Decline/no-answer closes.
  let ringPreconnect = null; // { stop, spoken, promise }
  let ringStoryCardShown = false;

  async function preconnectRing(s) {
    if (!window.AurumLive?.available || !window.AurumLive?.preconnect) return null;
    const story = await storyFor(s);
    const en = lang() === 'en';
    const spoken = en ? `${s.n}. ${story} Ask me anything about it.` : story;
    const prompt = `Tell the visitor about ${s.n}: ${spoken}`;
    const extra = `The visitor has arrived at ${s.n} and their phone is ringing. Tell its story now, then invite questions.`;
    const promise = window.AurumLive.preconnect(withCanary(liveSystemInstruction(extra)), prompt, {
      onState: (st) => { if (callActive) onLiveState(st); },
      onWeakAudio: (info) => switchToText(info),
      onFragment: () => onFragment(),
      onEndCall: () => { if (callActive) closeTalk(callEndReason || 'goodbye'); }
    }).catch(() => false);
    return { stop: s, spoken, promise };
  }

  async function incomingCall(s) {
    if (callActive) { arrivalInCall(s); return; }
    callStop = s; resetCall();
    // No signal: don't leave the visitor waiting on a ringing pill. Show
    // the story card at once; the walk carries on (Step 4).
    if (!navigator.onLine) {
      milestone('offline-arrival-card', { stop: s.n });
      window.AurumUI?.openStop(s, true);
      window.AurumUI?.banner('Hannah will join when you have signal', 'Read the story here — your walk carries on');
      return;
    }
    // Weak signal (item 1A): same offline arrival path — story card now.
    if (!(await signalOk())) {
      if (callStop !== s) return;
      wasWeak = true;
      milestone('offline-arrival-card', { stop: s.n, weak: true });
      window.AurumUI?.openStop(s, true);
      window.AurumUI?.banner('Hannah will join when you have signal', 'Read the story here — your walk carries on');
      return;
    }
    if (callStop !== s) return;
    showCall(true); startRing();
    ringStoryCardShown = false;
    ringPreconnect = null;
    preconnectRing(s).then((pc) => { if (pc && callStop === s) ringPreconnect = pc; }).catch(() => {});
    clearTimeout(ringTO);
    ringTO = setTimeout(() => {
      if ($('hannahPill')?.dataset.mode !== 'ring') return;
      stopRing(); hideCallBars();
      try { window.AurumLive?.discardPrebuffer?.(); } catch (e) {}
      ringPreconnect = null;
      window.AurumUI?.banner('Missed call from Hannah', 'Tap to read about ' + s.n);
      window.AurumUI?.openStop(s, true);
    }, 25000);
  }

  async function answerCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO);
    window.AurumUI?.beginConversation?.(); // capture position once, at answer
    callActive = true;
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); startTimer();
    tState('think');
    const pc = ringPreconnect;
    ringPreconnect = null;
    if (pc && window.AurumLive?.prebuffered) {
      // Buffered opening plays at once; mic starts now (item 2b).
      const mic = await window.AurumLive.answerPrebuffered();
      if (mic && mic.ok === false) {
        failCall(mic.reason || 'mic-missing');
        return;
      }
      liveActive = true;
      stopDictation();
      logCallDiag('ring-answer');
      return;
    }
    if (pc) { try { window.AurumLive?.discardPrebuffer?.(); } catch (e) {} }
    try { window.AurumLive?.resetCall?.(); } catch (e) {}
    const story = s ? await storyFor(s) : '';
    const en = lang() === 'en';
    const spoken = s ? (en ? `${s.n}. ${story} Ask me anything about it.` : story) : pickGreet();
    // Slow first audio: show the story card text at once (item 6). No other
    // voice — Hannah picks up from the story when she joins. Offline (or
    // still nothing after 5s) the card carries the "will join" note.
    if (s && !ringStoryCardShown) {
      ringStoryCardShown = true;
      setTimeout(() => {
        if (callActive && window.AurumLive?.firstAudioMs == null) {
          window.AurumUI?.openStop(s, true);
          if (!navigator.onLine || !window.AurumLive?.connected) {
            window.AurumUI?.banner('Hannah will join when you have signal', 'Read the story here — your walk carries on');
          }
          tState('think');
        }
      }, navigator.onLine ? 3000 : 5000);
    }
    const endNote = s && isLastStop(s) ? endOfWalkNote() : '';
    await liveOnlySay(
      s ? `Tell the visitor about ${s.n}: ${spoken}${endNote}` : 'Greet the visitor warmly in your own words. Introduce yourself once as Hannah, their guide, and ask what they would like to know. Hannah is your name, not the visitor\'s.',
      s ? `The visitor answered your call at ${s.n}. Tell its story, then invite questions.${endNote}` : 'Greet the visitor warmly. Introduce yourself once as Hannah, their guide. Hannah is your name, not the visitor\'s.'
    );
    logCallDiag('answer');
  }

  function declineCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO); callStop = null;
    try { window.AurumLive?.discardPrebuffer?.(); } catch (e) {}
    ringPreconnect = null;
    hideCallBars();
    // Declining must not stall the walk (item 1): keep arrival detection on.
    const M = window.AurumMap;
    if (M?.trail && M.walk.leg > 0 && M.walk.leg < M.trail.stops.length && !M.walk.run && !M.demo) M.continueWalk();
    if (s) window.AurumUI?.openStop(s, true);
  }

  // End-of-walk goodbye (session 06 item 1): same content as the card.
  function endOfWalkNote() {
    const M = window.AurumMap;
    const sum = M?.walkSummary ? M.walkSummary() : null;
    if (!sum) return '';
    const fact = sum.fact ? ` Hannah's favourite fact from the walk: ${sum.fact.title} — ${sum.fact.fact}` : '';
    return `\n\nThis was the LAST stop of "${sum.title}". After telling its story, say a short warm goodbye: the walk name, ${sum.visited.length} of ${sum.total} stops visited, about ${Math.round(sum.distanceM / 100) * 100} metres (${(sum.distanceM / 1000).toFixed(1)} km), about ${sum.minutes} minutes.${fact} Then call end_call.`;
  }
  // The visitor picked a ready-made walk in the app during a call: tell Hannah
  // which one, so she talks about it and does not replace it (session 14 follow-up).
  function presetNote(title, stops) {
    const names = (stops || []).map((s) => (typeof s === 'string' ? s : s?.n)).filter(Boolean);
    return `[WALK] The visitor has started the ready-made walk "${title}": ${names.join(', ')}. Talk about this walk. Do not replace it with show_walk unless the visitor asks to change it.`;
  }
  function isLastStop(s) {
    const M = window.AurumMap;
    return !!(M?.trail && M.walk.leg >= M.trail.stops.length && s && M.trail.stops[M.trail.stops.length - 1] === s.id);
  }

  function arrivalInCall(s) {
    callStop = s;
    stopSpeech();
    storyFor(s).then(async (story) => {
      const spoken = ((lang() === 'en') ? `${s.n}. ` : '') + story;
      const M = window.AurumMap;
      const near = M?.S ? `\n\nNearest landmarks now:\n${nearestLandmarks(M, 25)}` : '';
      const endNote = isLastStop(s) ? endOfWalkNote() : '';
      if (await liveSay(`The visitor has arrived at ${s.n}. Tell them about it naturally: ${spoken}${near}${endNote}`)) return;
      if (!liveActive) await liveOnlySay(`Tell the visitor about ${s.n}: ${spoken}`, `The visitor has arrived at ${s.n}. Tell its story, then invite questions.${endNote}`);
    });
  }

  function continueWalk() {
    const brk = window.AurumMap.pendingBreak;
    closeTalk();
    if (brk) {
      window.AurumMap.pendingBreak = false;
      window.AurumUI?.openVenue(window.AurumMap.trail.venue, true);
      return;
    }
    const M = window.AurumMap;
    if (M.trail && M.walk.leg >= M.trail.stops.length) {
      window.AurumUI?.status(); M.fitTrail();
      window.AurumUI?.showEndCard?.();
      return;
    }
    M.continueWalk();
  }

  function minimise() { /* pill is already minimal ? nothing to minimise */ }

  // ---- Weak-signal notice (session 08 item 10) ----
  // Said once per walk when the network clearly can't carry voice. Text
  // chat stays available (nothing spoken by another voice).
  let weakSignalTold = false;
  function onSignalDrop(count) {
    const conn = navigator.connection;
    const weakNow = count >= 3 || (conn && conn.downlink != null && conn.downlink < 0.6);
    const pill = $('pillWeak');
    if (pill) {
      if (pill.hidden && weakNow) milestone('weak-signal-chip');
      pill.hidden = !weakNow;
    }
    if (weakSignalTold || !callActive) return;
    if (!weakNow) return;
    weakSignalTold = true;
    if (window.AurumLive?.connected) {
      window.AurumLive.sendClientContent('Briefly tell the visitor, in one short sentence, that the signal is weak here and you may pause now and then. Then carry on.');
    }
    window.AurumUI?.banner('Signal is weak here', 'You may pause now and then — tap Hannah\'s picture to type instead');
  }

  function logCallDiag(kind) {
    try {
      const L = window.AurumLive;
      const c = navigator.connection;
      console.log('[diag] call', kind, JSON.stringify({
        firstAudioMs: L?.firstAudioMs, underruns: L?.underruns, rebuffers: L?.rebuffers,
        reconnects: L?.reconnects, leadMs: L?.leadMs, bufferedSec: L?.bufferedSec,
        bytesUp: L?.bytesUp, bytesDown: L?.bytesDown,
        effectiveType: c?.effectiveType || null, rtt: c?.rtt ?? null, downlink: c?.downlink ?? null
      }));
    } catch (e) {}
  }

  function closeTalk(reason) {
    const wasActive = callActive;
    const stopAtClose = callStop;
    const callMs = callStart ? Date.now() - callStart : 0;
    // Cleanup must always finish (17 Dec night item 3): even if one step
    // throws, the call UI returns to idle, the mic is released and a new
    // call can start.
    try {
      callActive = false; callStop = null; intake = null;
      ringPreconnect = null;
      fragmentCount = 0; pttSuggested = false;
      clearTimeout(liveRetryTimer); liveRetryTimer = null;
      liveRetryTries = 0;
      stopRing(); clearTimeout(ringTO); clearInterval(callTimer);
      idlePhase = 'idle'; idleSince = 0;
      stopLive();
      stopDictation();
      stopSpeech();
    } catch (e) { logErr('closeTalk', e); }
    finally {
      try { hideCallBars(); } catch (e) {}
      try { tState('idle'); } catch (e) {}
      if (wasActive && (reason === 'idle' || reason === 'cap')) {
        try { window.AurumTelemetry?.log('milestone', { name: 'call-ended', reason }); } catch (e) {}
        window.AurumUI?.banner?.('Hannah hung up', 'Tap to call her back', { ms: 8000, onTap: () => startCall() });
      }
      // Session 11, Part C2: first call over a minute is a good moment to offer install.
      if (wasActive && callMs > 60000) { try { window.AurumInstall?.callEnded?.(); } catch (e) {} }
      // Hanging up must not stall the walk (item 1).
      try {
        const M = window.AurumMap;
        if (M?.trail && M.walk.leg > 0 && M.walk.leg < M.trail.stops.length && !M.walk.run && !M.demo) M.continueWalk();
        if (wasActive && stopAtClose) {
          if (M?.trail && M.walk.leg >= M.trail.stops.length) setTimeout(() => window.AurumUI?.showEndCard?.(), 600);
          else afterStopCall();
        }
      } catch (e) { logErr('closeTalk-after', e); }
    }
  }

  // Voice chat ends when the visitor hangs up (button) or asks to end by voice.
  async function endConversationByVoice() {
    if (!callActive) return;
    tState('speak');
    if (liveActive && window.AurumLive?.connected) {
      window.AurumLive.sendClientContent('Say a warm goodbye and wish them well in Bath, then call end_call.');
      return;
    }
    closeTalk('goodbye');
  }

  // Photo taken mid-call: Aurum describes it aloud and asks what you'd like to know.
  async function speakPhotoResult(text) {
    if (!callActive) return;
    stopSpeech();
    const en = lang() === 'en';
    const spoken = en ? `${text} What would you like to know about it?` : text;
    if (await liveSay(`Here is what the photo shows. Tell the visitor naturally, then ask what they would like to know: ${spoken}`)) return;
    if (!liveActive) await liveOnlySay(spoken, 'Describe the photo naturally, then ask what they would like to know.');
  }

  // ---- Wire up ----
  // Hold-to-talk (noisy place): mic sends while the button is held, with a
  // 480 ms pre-roll on press and 500 ms tail on release (17 Dec item 3).
  // Pointer capture + touch-action:none stop Android cancelling the pointer
  // on a tiny thumb movement; pointercancel keeps sending until 1.5 s quiet.
  const pttDown = (e) => {
    if (!window.AurumStore?.ptt || !liveActive) return;
    e.preventDefault();
    try { e.currentTarget?.setPointerCapture?.(e.pointerId); } catch (err) {}
    window.AurumLive?.setPttHeld?.(true);
    tState('listen');
  };
  const pttUp = () => { if (window.AurumStore?.ptt) window.AurumLive?.setPttHeld?.(false); };
  const pttCancel = () => { if (window.AurumStore?.ptt) window.AurumLive?.setPttCancel?.(); };
  $('tMic')?.addEventListener('pointerdown', pttDown);
  $('tMic')?.addEventListener('pointerup', pttUp);
  $('tMic')?.addEventListener('pointercancel', pttCancel);
  $('tMic')?.addEventListener('contextmenu', (e) => e.preventDefault());
  $('tMic')?.addEventListener('click', () => {
    if (window.AurumStore?.ptt && liveActive) return; // hold-to-talk handles it
    if (liveActive) { window.AurumLive?.interrupt?.(); tState('listen'); }
  });
  $('tEnd')?.addEventListener('click', () => closeTalk('hangup'));
  $('tAnswer')?.addEventListener('click', answerCall);
  $('tDecline')?.addEventListener('click', declineCall);
  $('pillCall')?.addEventListener('click', startCall);
  $('talkCta')?.addEventListener('click', startCall);

  window.AurumCall = {
    startCall, startIntake, talkAbout, speakPhotoResult, incomingCall, answerCall, declineCall, arrivalInCall, continueWalk, minimise, closeTalk, endConversationByVoice,
    onSignalDrop, refreshCallIcon, signalBack, presetNote, liveSystemInstruction,
    isActive: () => callActive,
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
