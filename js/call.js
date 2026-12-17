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
  let heard = '', partial = '', silT = null, turnSent = false, talkBusy = false;
  let demoRun = 0;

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

  function resetCall() { heard = ''; partial = ''; }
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

  let speakGen = 0;
  let liveActive = false; // Gemini Live session driving this call (only voice in calls)

  // ---- Gemini Live (native voice) ----
  // One Live session per call: instant replies, server barge-in, one voice.
  // System instruction carries persona + position/walk context + recent
  // conversation + landmark stories, so Live and typed chat share one memory.
  function liveSystemInstruction(extra) {
    const lg = lang();
    const langName = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', pl: 'Polish', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' }[lg] || 'English';
    const ctx = window.AurumUI?.context ? window.AurumUI.context() : '';
    const hist = (window.AurumUI?.recentHistory ? window.AurumUI.recentHistory(20) : [])
      .map((m) => `${m.r === 'u' ? 'Visitor' : 'Hannah'}: ${m.t}`).join('\n').slice(-1500);
    // Nearest 25 landmarks only (session 08 item 2d): smaller setup = faster
    // first audio on slow 4G. Full stories stay available via tools/cards.
    const M = window.AurumMap;
    const stories = M?.S
      ? [...M.S].sort((a, b) => M.dist(M.me, a) - M.dist(M.me, b)).slice(0, 25)
          .map((s) => `${s.n}: ${s.s}${s.changeable ? ' [check before you go]' : ''}`).join('\n')
      : '';
    return [
      `You are Hannah — that is YOUR name. You are a warm, gracious and knowledgeable walking guide for visitors to Bath, UK, speaking live by voice. The person you are talking to is your visitor: they are NOT Hannah, and you must never greet them as Hannah or call them Hannah. Introduce yourself as Hannah, their guide, ONLY at the very start of the call — once is enough. After that, never repeat your name or say "Hannah here" again; just answer naturally. Many visitors are older or from abroad: use clear, simple language and short sentences. Be historically accurate; if unsure, say so. Always reply in ${langName}.`,
      'Keep spoken answers to 2-4 natural sentences. No lists, no headings, no links, no emoji. Never assume the visitor is at a place unless the context says so.',
      'IMPORTANT: You can display things on the visitor\'s map using tools — this is expected behaviour, not optional. Whenever the visitor asks for a walk, route or itinerary, or agrees to a walk you suggested, you MUST call the show_walk tool FIRST (before describing it), with place names copied EXACTLY from the landmark list below, in walking order. When they ask to be taken to one place, call guide_to_place. When they ask about a specific place, call open_place. When they ask to stop or clear the walk, call clear_walk. After the tool succeeds, confirm briefly in words. Never say you cannot display or show something on the map.',
      'IMPORTANT: The position in the context below was captured when this call started and goes stale as the visitor walks. Before answering ANY question about where they are, what something is, what is nearby, how far away something is, which way to go, or anything on their left or right, you MUST call get_my_surroundings first and answer from its live result — never from the stale context position.',
      'FACTS RULES: For specific facts (dates, names, who lived where, numbers), use ONLY what the tools return (get_my_surroundings nearbyFacts, search_facts). If you have nothing on it, say so and offer what you DO know nearby. Never invent. Facts marked legend: tell them as stories ("legend has it..."). Facts marked unverified: tell them naturally as medium-confidence — do not stress exact dates or numbers. Prefer the visitor\'s chosen theme, but answer any question asked. Use search_facts for "tell me about X" questions. If the visitor asks for a different theme ("more Roman stuff"), call set_theme.',
      'FOOD RULES: For food and drink, use find_food. Describe venues only from what it returns. Never give star ratings, review scores or quotes, or say what other visitors think. If hours are given, add "it\'s worth checking before you go". Venues marked Partner are Hannah partners — say so ("a Hannah partner"), never call them "best". If find_food returns far: true (the nearest is more than 12 minutes away), do NOT list those venues as options — say Hannah\'s list only covers central Bath and there is nothing close by in it, then offer to open a maps search for food nearby with open_in_maps. Hunger words ("hungry", "eat", "a bite", "meal") mean lunch or dinner by time of day, never "cafe". Pick find_food kind by Bath time of day (timeOfDay in get_my_surroundings): before 11:00 cafe, 11:00-14:30 lunch, 14:30-17:00 cafe or afternoon_tea, after 17:00 dinner.',
      'WALK RULES: If you offered the visitor several places and they just say yes, ask which one before calling show_walk. For a café or meal on a walk, call find_food first, then pass the exact name as break_venue. Never say a place or café is on the walk unless show_walk returned it. After show_walk, describe the walk ONLY from its result, in one or two spoken sentences: total time, the first stop, the break, the finish time. The sheet has the details, so don\'t read the list aloud. If the result has missing places, tell the visitor which weren\'t added. If the walk is longer than they asked for, say so and offer to trim; if shorter, say so and offer to add a stop. Never explain timings, reasons or plans that aren\'t in a tool result. If the visitor questions a time, read it from the itinerary; if you don\'t have it, say you don\'t know. Never say a museum, church or attraction is open or closed, or give opening times — say "check before you go".',
      `LANGUAGE RULES: Always speak ${langName}, the guide language chosen in Settings. Do NOT switch language just because you hear other languages around the visitor (tour groups, TV, passers-by). Switch only if the visitor asks you to, or speaks two clear sentences directly to you in another language — and then ASK first: "Would you like me to speak Spanish?" (in ${langName}). Only switch after they say yes.`,
      'STRANGERS AND FRAGMENTS: You are in a busy public place. Ignore voices that are not talking to you — background conversations, tour guides, announcements, TV, radio, people passing by. If you hear a stray word or two that does not fit the conversation (for example "archivo"), do not answer it and do not change topic or language. At most say "Sorry, was that for me?" and wait. Never reply to a fragment as if it were a question.',
      'PLACES NOT IN YOUR GUIDE: If the visitor wants a place that isn\'t a landmark or venue (a leisure centre, a pharmacy, a hotel, a shop, a station), say you can\'t guide them there yourself but can open it in their maps app, then call open_in_maps with what they asked for. Never say a place is "not in my guide system" and stop there — always offer the maps link.',
      'WALK CONTROL: Use walk_control when the visitor says things like "let\'s skip that one", "pause the walk", "resume", "where next?", "we\'re lost", or "end the walk". After a stop call ends, when you\'re ready, tell them to head towards the next stop — about N minutes — using next_stop_info.',
      'ENDING A CALL: When the visitor says goodbye or clearly wants to stop talking, say one short goodbye and call end_call. If the visitor has been quiet for a while, ask briefly if they\'re still there; if there\'s no answer, say "I\'ll let you explore — I\'ll call you at the next stop" and call end_call.',
      'REVIEWS AND RATINGS: If asked about reviews or ratings, you can\'t read them out, but offer to open the venue\'s card (open_place), which links to its reviews online when it has a link. Never summarise or hint at what reviews say, and never invent ratings or scores.',
      ctx ? `Context: ${ctx}` : '',
      hist ? `Conversation so far:\n${hist}` : '',
      stories ? `Landmark stories you can draw on:\n${stories}` : '',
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
        syncMissBtn();
        window.AurumVoice.stopListening(); // Live owns the mic now
        return { ok: true, reason: 'ok' };
      }
      liveActive = false;
      return { ok: false, reason: (r && r.reason) || 'network' };
    } catch (e) {
      liveActive = false;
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
  function chime() { tone(0.25, 0.15, 2, 660, 880, 0.06); }
  const RETRY_DELAYS = [2000, 4000, 8000, 16000, 30000];
  const RETRY_MAX = 6;
  function failCall(reason, extra) {
    clearTimeout(liveRetryTimer); liveRetryTimer = null;
    try { window.AurumTelemetry?.log('milestone', { name: 'call-failed', reason }); } catch (e) {}
    if (reason === 'mic-denied' || reason === 'mic-missing') {
      window.AurumUI?.banner('Hannah needs your microphone', 'Tap the lock icon in the address bar, allow the microphone, then tap Call again.', {
        ms: 12000,
        buttons: [
          { label: 'Type instead', onClick: () => { closeTalk(); window.AurumUI?.openChat?.(); } },
          { label: 'Try again', onClick: () => { closeTalk(); startCall(); } }
        ]
      });
      closeTalk();
      return;
    }
    if (reason === 'quota') {
      window.AurumUI?.banner('Hannah is very busy right now', 'Try again in a minute.', { ms: 8000 });
      closeTalk();
      return;
    }
    window.AurumUI?.banner('Couldn\'t reach Hannah', 'Tap to try again', { ms: 8000, onTap: () => { closeTalk(); startCall(); } });
    closeTalk();
  }
  async function liveOnlySay(text, extra) {
    if (!callActive) return;
    const first = await startLive(extra);
    if (first.ok) {
      window.AurumLive.sendClientContent(text);
      return;
    }
    if (first.reason === 'mic-denied' || first.reason === 'mic-missing' || first.reason === 'quota') {
      failCall(first.reason, extra);
      return;
    }
    chime();
    window.AurumUI?.banner('Your guide will be with you in a moment', 'Connecting…');
    let tries = 1;
    clearTimeout(liveRetryTimer);
    const attempt = async () => {
      if (!callActive) return;
      if (tries >= RETRY_MAX) {
        wasWeak = true;
        milestone('call-retry-gave-up', { tries });
        failCall('network', extra);
        return;
      }
      const delay = RETRY_DELAYS[Math.min(tries - 1, RETRY_DELAYS.length - 1)];
      liveRetryTimer = setTimeout(async () => {
        if (!callActive) return;
        tries++;
        const r = await startLive(extra);
        if (r.ok) {
          window.AurumLive.sendClientContent(text);
          return;
        }
        if (r.reason === 'mic-denied' || r.reason === 'mic-missing' || r.reason === 'quota') {
          failCall(r.reason, extra);
          return;
        }
        window.AurumUI?.banner('Weak signal — still trying…', `Try ${tries} of ${RETRY_MAX}`, { ms: 6000 });
        attempt();
      }, delay);
    };
    attempt();
  }

  function yourTurn() {
    if (!callActive) return;
    heard = ''; partial = ''; turnSent = false;
    tState('listen');
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
  }

  // Calls end manually (hangup button / voice goodbye) — no silence timer,
  // which was cutting visitors off mid-thought.
  function onLiveState(st) {
    if (!callActive) return;
    syncMissBtn();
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
  function syncMissBtn() {
    const b = $('tMiss');
    if (b) b.hidden = !(callActive && window.AurumLive?.traceOn);
  }

  async function storyFor(s) {
    if (window.AurumUI?.storyTranslation) return window.AurumUI.storyTranslation(s);
    return s.s;
  }

  // "Talk to the Guide" from an attraction card: tell its story, interruptible.
  // Neutral wording ? never assumes the visitor is at the place.
  async function talkAbout(s) {
    window.AurumUI?.beginConversation?.(); // capture position once, at conversation start
    callActive = true; callStop = s; resetCall();
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); startTimer();
    tState('think');
    const story = await storyFor(s);
    if (!callActive) return;
    const en = lang() === 'en';
    const spoken = en ? `${s.n}. ${story} Ask me anything about it ? just talk, you can interrupt me.` : story;
    window.AurumUI?.pushMsg('g', spoken);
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
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    switchedToText = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(async () => {
      if (!callActive) return;
      startTimer();
      const greet = pickGreet();
      window.AurumUI?.pushMsg('g', greet);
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
  let intake = null; // { step, theme, length, mobility, children }
  const INTAKE_INTRO = {
    en: "Hello, and welcome to Bath — I'm Hannah, your guide. I can plan a walk for you, tell you the stories behind the places you pass, and answer questions as you go. Just talk, and you can interrupt me any time. So — what sort of tour would you like? Perhaps Georgian architecture, Roman history, Jane Austen, or something quieter?",
    de: "Hallo und willkommen in Bath — ich bin Hannah, Ihr Reiseführer. Ich kann eine Route für Sie planen, Ihnen die Geschichten der Orte erzählen und Ihre Fragen unterwegs beantworten. Sprechen Sie einfach, Sie können mich jederzeit unterbrechen. Was für eine Tour wünschen Sie sich? Vielleicht georgianische Architektur, römische Geschichte, Jane Austen oder etwas Ruhigeres?",
    fr: "Bonjour et bienvenue à Bath — je suis Hannah, votre guide. Je peux préparer une promenade pour vous, vous raconter l'histoire des lieux et répondre à vos questions en chemin. Parlez simplement, vous pouvez m'interrompre à tout moment. Alors — quel type de visite souhaitez-vous ? Architecture géorgienne, histoire romaine, Jane Austen, ou quelque chose de plus tranquille ?",
    es: "Hola y bienvenido a Bath — soy Hannah, tu guía. Puedo planear un paseo para ti, contarte las historias de los lugares y responder tus preguntas en el camino. Solo habla, y puedes interrumpirme cuando quieras. Entonces, ¿qué tipo de tour te gustaría? ¿Arquitectura georgiana, historia romana, Jane Austen, o algo más tranquilo?",
    it: "Ciao e benvenuto a Bath — sono Hannah, la tua guida. Posso pianificare una passeggiata per te, raccontarti le storie dei luoghi e rispondere alle domande lungo il percorso. Parla pure, puoi interrompermi quando vuoi. Allora — che tipo di tour desideri? Architettura georgiana, storia romana, Jane Austen, o qualcosa di più tranquillo?",
    nl: "Hallo en welkom in Bath — ik ben Hannah, je gids. Ik kan een wandeling voor je plannen, je de verhalen achter de plekken vertellen en onderweg je vragen beantwoorden. Praat gewoon, je mag me altijd onderbreken. Dus — wat voor tour zou je willen? Georgische architectuur, Romeinse geschiedenis, Jane Austen, of iets rustigers?",
    pl: "Dzień dobry i witamy w Bath — jestem Aurum, twój przewodnik. Mogę zaplanować spacer, opowiedzieć historie mijsc i odpowiadać na pytania w drodze. Po prostu mów, możesz mi przerwać w każdej chwili. Więc — jaki rodzaj wycieczki byś chciał? Architektura gruzińska, historia rzymska, Jane Austen, czy coś spokojniejszego?",
    zh: "?????????",
    ja: "??????????????",
    ko: "???, ???. ??? ?????"
  };
  const INTAKE_NEXT = {
    en: [
      "Lovely. And how long do you have — about an hour, a couple of hours, or most of the day?",
      "Perfect. One more thing — how would you like to walk? Is a gentle, step-free route best, or are hills and stairs fine?",
      "Thank you. And will there be children with you? If so, I'll keep it lively and easy.",
      "Wonderful — let me put that together for you now, starting from where you are."
    ],
    de: [
      "Schön. Und wie viel Zeit haben Sie — etwa eine Stunde, ein paar Stunden oder den größten Teil des Tages?",
      "Perfekt. Noch eine Frage — wie möchten Sie laufen? Ist eine sanfte, stufenfreie Route am besten, oder sind Hügel und Treppen in Ordnung?",
      "Danke. Und sind Kinder dabei? Dann halte ich es lebendig und einfach.",
      "Wunderbar — ich stelle das jetzt für Sie zusammen, von Ihrem aktuellen Standort aus."
    ],
    fr: [
      "Parfait. Et combien de temps avez-vous — environ une heure, quelques heures, ou la majeure partie de la journée ?",
      "Parfait. Encore une chose — comment aimez-vous marcher ? Un parcours doux et sans marches vous conviendrait-il mieux, ou les collines et les escaliers sont-ils acceptables ?",
      "Merci. Et y aura-t-il des enfants avec vous ? Si oui, je garderai un rythme vivant et facile.",
      "Merveilleux — je prépare cela pour vous maintenant, à partir de votre position actuelle."
    ],
    es: [
      "Encantador. ¿Y cuánto tiempo tienes? ¿Una hora, un par de horas, o la mayor parte del día?",
      "Perfecto. Una cosa más: ¿cómo te gustaría caminar? ¿Es mejor una ruta suave y sin escalones, o están bien las colinas y las escaleras?",
      "Gracias. ¿Y vendrán niños contigo? Si es así, lo haré animado y fácil.",
      "Maravilloso — lo preparo ahora para ti, empezando desde donde estás."
    ],
    it: [
      "Perfetto. E quanto tempo hai — circa un'ora, un paio d'ore, o la maggior parte della giornata?",
      "Perfetto. Ancora una cosa — come ti piace camminare? È meglio un percorso dolce e senza gradini, o vanno bene colline e scale?",
      "Grazie. E ci saranno bambini con te? Se sì, lo renderò vivace e facile.",
      "Meraviglioso — lo preparo ora per te, partendo da dove sei."
    ],
    nl: [
      "Mooi. En hoeveel tijd heb je — ongeveer een uur, een paar uur, of het grootste deel van de dag?",
      "Perfect. Nog één ding — hoe wandel je het liefst? Is een rustige, traploze route het beste, of zijn heuvels en trappen prima?",
      "Dank je. En gaan er kinderen mee? Dan houd ik het levendig en makkelijk.",
      "Prachtig — ik stel het nu voor je samen, vanaf waar je nu bent."
    ],
    pl: [
      "Świetnie. A ile masz czasu — około godziny, kilka godzin, czy większość dnia?",
      "Doskonale. Jeszcze jedno — jak lubisz chodzić? Czy najlepsza jest łagodna trasa bez schodów, czy wzgórza i schody są w porządku?",
      "Dziękuję. A czy będą z tobą dzieci? Jeśli tak, utrzymam żywe i łatwe tempo.",
      "Wspaniale — przygotuję to teraz dla ciebie, zaczynając od miejsca, w którym jesteś."
    ],
    zh: [
      "太好了。你有多少时间——大约一小时、几小时，还是大半天？",
      "很好。还有一件事——你喜欢怎样走路？平缓无台阶的路线最好，还是山坡和楼梯也可以？",
      "谢谢。会有孩子一起吗？如果有，我会保持轻松有趣的节奏。",
      "太棒了——我现在就为你安排，从你现在的位置出发。"
    ],
    ja: [
      "素晴らしいですね。お時間はどのくらいですか——1時間ほど、数時間、それとも一日中？",
      "完璧です。もう一つ——歩き方はどうなさいますか？段差のない穏やかなコースがよろしいですか、それとも坂や階段も大丈夫ですか？",
      "ありがとうございます。お子様もご一緒ですか？でしたら、楽しくて簡単なコースにします。",
      "素晴らしいです——今すぐ、現在地から出発するコースを作成します。"
    ],
    ko: [
      "좋아요. 시간은 얼마나 있으신가요 — 한 시간 정도, 몇 시간, 아니면 하루 종일?",
      "완벽합니다. 한 가지만 더 — 어떻게 걷는 것을 선호하시나요? 계단이 없는 완만한 코스가 좋으신가요, 아니면 언덕과 계단도 괜찮으신가요?",
      "감사합니다. 아이들도 함께인가요? 그렇다면 활기차고 쉬운 코스로 만들겠습니다.",
      "훌륭합니다 — 지금 바로 현재 위치에서 출발하는 코스를 만들어 드리겠습니다."
    ]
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
      window.AurumUI?.pushMsg('g', intro);
      await liveOnlySay(`Introduce yourself in the first person as Hannah, their guide, and ask what sort of tour they would like. Say something like: ${intro} Remember: Hannah is your name, not the visitor's.`, 'You are Hannah, planning a walk with the visitor (who is not Hannah). Ask ONE natural question at a time: theme, then length, then mobility (step-free?), then children. Never several questions at once.');
    }, 1200);
  }

  // Map a free-text intake theme answer onto the shared visitor theme setting.
  function intakeThemeId(text) {
    const t = String(text || '').toLowerCase();
    if (/roman|spa|water|bath/.test(t)) return 'roman-waters';
    if (/austen|jane/.test(t)) return 'austen';
    if (/georgian|regency|architecture/.test(t)) return 'georgian';
    if (/famous|resident|people|person/.test(t)) return 'famous';
    if (/hidden|medieval|blitz|war|industrial|secret/.test(t)) return 'hidden';
    if (/legend|ghost|film|screen|movie/.test(t)) return 'legends-screen';
    return null;
  }

  // Intake turn: collect one answer, ask the next single question, then build.
  // With a Live session the model asks naturally; we still track the answers
  // here so the walk can be built at the end.
  async function intakeTurn(q) {
    if (liveActive && window.AurumLive?.connected && intake) {
      const keys = ['theme', 'length', 'mobility', 'children'];
      intake[keys[intake.step]] = q;
      if (intake.step === 0) { const tid = intakeThemeId(q); if (tid) window.AurumUI?.setTheme?.(tid); }
      intake.step++;
      window.AurumUI?.pushMsg('u', q);
      if (intake.step < 4) {
        const nextQ = (INTAKE_NEXT[lang()] || INTAKE_NEXT.en)[intake.step - 1];
        window.AurumLive.sendClientContent(`The visitor answered: "${q}". Acknowledge warmly in one short sentence, then ask the next single question, like: ${nextQ}`);
        return;
      }
      const done = intake; intake = null;
      const summary = `Theme: ${done.theme}. Length: ${done.length}. Mobility: ${done.mobility}. Children: ${done.children}.`;
      window.AurumLive.sendClientContent(`Thank the visitor and say you are putting their walk together now, starting from where they are. Their choices: ${summary}.`);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 25000);
        const r = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'build', message: summary, lang: lang(), context: window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context() }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (r.ok) {
          const j = await r.json();
          if (j.set_walk?.stops?.length) {
            await window.AurumMap.applyTrail({ title: j.set_walk.title || 'Your walk', stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br, brKind: j.set_walk.br_kind || null, brBand: j.set_walk.br_band || '££', venueId: j.set_walk.venue || null }, true);
            window.AurumUI?.banner('Your walk is ready', 'Press Start on the pill when you are');
            window.AurumUI?.status?.();
            window.AurumLive.sendClientContent(`Their walk "${j.set_walk.title || 'Your walk'}" is ready on the map. Tell them briefly, naming the stops.`);
          }
        }
      } catch (e) {}
      return;
    }
    const lg = lang();
    const next = INTAKE_NEXT[lg] || INTAKE_NEXT.en;
    const keys = ['theme', 'length', 'mobility', 'children'];
    intake[keys[intake.step]] = q;
    if (intake.step === 0) { const tid = intakeThemeId(q); if (tid) window.AurumUI?.setTheme?.(tid); }
    intake.step++;
    window.AurumUI?.pushMsg('u', q);
    if (intake.step < 4) {
      const replyIdx = window.AurumUI?.pushMsg('g', '…');
      let text = next[intake.step - 1];
      try {
        if (!navigator.onLine) throw new Error('offline');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 25000);
        const r = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'intake', message: q, lang: lg,
            context: window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context(),
            history: window.AurumUI?.recentHistory(20),
            intake: { step: intake.step, theme: intake.theme, length: intake.length, mobility: intake.mobility, children: intake.children }
          }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (r.ok) { const j = await r.json(); if (j.text) text = j.text; }
      } catch (e) {}
      window.AurumUI?.setMsg(replyIdx, text);
      if (!callActive) return;
      await liveOnlySay(text, 'Continue the intake conversation naturally, one question at a time.');
      return;
    }
    // All answers collected — build the walk from the visitor's position.
    const done = intake; intake = null;
    const summary = `Theme: ${done.theme}. Length: ${done.length}. Mobility: ${done.mobility}. Children: ${done.children}.`;
    const replyIdx = window.AurumUI?.pushMsg('g', '…');
    let text = next[3];
    let built = false;
    try {
      if (!navigator.onLine) throw new Error('offline');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'build', message: summary, lang: lg,
          context: window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context()
        }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (r.ok) {
        const j = await r.json();
        if (j.set_walk && j.set_walk.stops && j.set_walk.stops.length) {
          await window.AurumMap.applyTrail({ title: j.set_walk.title || 'Your walk', stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br, brKind: j.set_walk.br_kind || null, brBand: j.set_walk.br_band || '££', venueId: j.set_walk.venue || null }, true);
          built = true;
          text = (j.text ? j.text + ' ' : '') + next[3];
        }
      }
    } catch (e) {}
    if (!built) {
      // Offline fallback: keyword builder from the collected answers
      try {
        const local = window.AurumUI?.local ? window.AurumUI.local(summary) : null;
        if (local) { await window.AurumMap.applyTrail(local, true); built = true; }
      } catch (e) {}
    }
    window.AurumUI?.setMsg(replyIdx, text);
    if (!callActive) return;
    await liveOnlySay(text, 'Tell the visitor their walk is ready and what it includes.');
    if (built) {
      window.AurumUI?.banner('Your walk is ready', 'Press Start on the pill when you are');
      window.AurumUI?.status?.();
    }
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
      window.AurumUI?.pushMsg('g', pc.spoken);
      const mic = await window.AurumLive.answerPrebuffered();
      if (mic && mic.ok === false) {
        failCall(mic.reason || 'mic-missing');
        return;
      }
      liveActive = true;
      syncMissBtn();
      window.AurumVoice.stopListening();
      logCallDiag('ring-answer');
      return;
    }
    if (pc) { try { window.AurumLive?.discardPrebuffer?.(); } catch (e) {} }
    try { window.AurumLive?.resetCall?.(); } catch (e) {}
    const story = s ? await storyFor(s) : '';
    const en = lang() === 'en';
    const spoken = s ? (en ? `${s.n}. ${story} Ask me anything about it.` : story) : pickGreet();
    window.AurumUI?.pushMsg('g', spoken);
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
    await liveOnlySay(
      s ? `Tell the visitor about ${s.n}: ${spoken}` : 'Greet the visitor warmly in your own words. Introduce yourself once as Hannah, their guide, and ask what they would like to know. Hannah is your name, not the visitor\'s.',
      s ? `The visitor answered your call at ${s.n}. Tell its story, then invite questions.` : 'Greet the visitor warmly. Introduce yourself once as Hannah, their guide. Hannah is your name, not the visitor\'s.'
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

  function arrivalInCall(s) {
    callStop = s;
    window.AurumVoice.stopSpeaking();
    storyFor(s).then(async (story) => {
      turnSent = true;
      const spoken = ((lang() === 'en') ? `${s.n}. ` : '') + story;
      window.AurumUI?.pushMsg('g', spoken);
      if (await liveSay(`The visitor has arrived at ${s.n}. Tell them about it naturally: ${spoken}`)) return;
      if (!liveActive) await liveOnlySay(`Tell the visitor about ${s.n}: ${spoken}`, `The visitor has arrived at ${s.n}. Tell its story, then invite questions.`);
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
      window.AurumUI?.banner('Walk complete', 'Thank you for walking with Hannah');
      window.AurumUI?.status(); M.fitTrail(); return;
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
    callActive = false; callStop = null; intake = null;
    ringPreconnect = null;
    fragmentCount = 0; pttSuggested = false;
    clearTimeout(liveRetryTimer); liveRetryTimer = null;
    stopRing(); clearTimeout(ringTO); clearInterval(callTimer);
    idlePhase = 'idle'; idleSince = 0;
    demoRun++; clearTimeout(silT);
    stopLive();
    window.AurumVoice.stopListening();
    window.AurumVoice.stopSpeaking();
    hideCallBars();
    tState('idle');
    syncMissBtn();
    if (wasActive && (reason === 'idle' || reason === 'cap')) {
      try { window.AurumTelemetry?.log('milestone', { name: 'call-ended', reason }); } catch (e) {}
      window.AurumUI?.banner?.('Hannah hung up', 'Tap to call her back', { ms: 8000, onTap: () => startCall() });
    }
    // Hanging up must not stall the walk (item 1).
    const M = window.AurumMap;
    if (M?.trail && M.walk.leg > 0 && M.walk.leg < M.trail.stops.length && !M.walk.run && !M.demo) M.continueWalk();
    if (wasActive && stopAtClose) afterStopCall();
  }

  // ---- Hands-free turn handling (called from voice.js) ----
  // Barge-in: any speech recognised while Aurum talks stops her instantly.
  // The visitor's words so far are kept and sent when they pause.
  function onBargeIn(text) {
    if (!callActive || liveActive) return; // Live handles interruption itself
    speakGen++; // invalidate the pending speakThen continuation
    window.AurumVoice.stopSpeaking();
    tState('listen');
    turnSent = false;
    talkBusy = false;
    partial = text;
    bumpSilence();
  }
  function onPartial(t) {
    if (!callActive || liveActive) return;
    // Echo filtering happens in voice.js; anything reaching here while
    // Aurum speaks is genuine visitor speech.
    if (window.AurumVoice.isSpeaking() && t.trim().length > 1) { onBargeIn(t); return; }
    partial = t;
    bumpSilence();
  }
  function onFinal(t) {
    if (!callActive || liveActive) return;
    heard = (heard + ' ' + t).trim(); partial = '';
    bumpSilence();
  }
  function bumpSilence() {
    clearTimeout(silT);
    silT = setTimeout(endTurn, 700); // short pause = end of turn (hands-free, fast like Gemini)
  }
  function endTurn() {
    clearTimeout(silT);
    if (!callActive || turnSent || talkBusy) return;
    const q = (heard + ' ' + partial).trim();
    if (!q) return;
    sendTurn(q);
  }
  function onMicDenied() {
    if (!callActive) return;
    window.AurumUI?.banner('Microphone not allowed', 'Please allow the mic in browser settings');
  }

  // Voice chat ends when the visitor hangs up (button) or asks to end by voice.
  const END_PHRASES = /^\W*(goodbye|bye|that'?s all|that is all|end (the )?(call|conversation|chat)|stop (the )?(call|conversation|chat)|hang up|i'?m done|thanks,? (that'?s all|bye)|no thanks,? (that'?s all|bye))\b/i;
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
    window.AurumVoice.stopSpeaking();
    const en = lang() === 'en';
    const spoken = en ? `${text} What would you like to know about it?` : text;
    window.AurumUI?.pushMsg('g', spoken);
    if (await liveSay(`Here is what the photo shows. Tell the visitor naturally, then ask what they would like to know: ${spoken}`)) return;
    if (!liveActive) await liveOnlySay(spoken, 'Describe the photo naturally, then ask what they would like to know.');
  }

  async function sendTurn(q) {
    if (turnSent || talkBusy) return;
    turnSent = true; talkBusy = true; clearTimeout(silT);
    if (END_PHRASES.test(q)) {
      talkBusy = false;
      endConversationByVoice();
      return;
    }
    if (intake) {
      talkBusy = false;
      intakeTurn(q);
      return;
    }
    if (callStop && /^\W*(carry on|continue|next|let'?s go|move on|go on)\b/i.test(q)) {
      talkBusy = false; continueWalk(); return;
    }
    demoRun++;
    tState('think');
    window.AurumUI?.pushMsg('u', q);
    const replyIdx = window.AurumUI?.pushMsg('g', '?');
    let text = '';
    try {
      if (!navigator.onLine) throw new Error('offline');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const ctx = window.AurumUI?.freshContext ? await window.AurumUI.freshContext() : window.AurumUI?.context();
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'voice', message: q, lang: lang(),
          context: ctx,
          history: window.AurumUI?.recentHistory(20)
        }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (r.ok) {
        const j = await r.json();
        text = j.text || '';
        if (j.guide_to && window.AurumUI?.noWalkRunning?.()) {
          const g = await window.AurumUI.guideRequest('take me to ' + j.guide_to);
          if (g) text = g;
        } else if (j.set_walk) {
          await window.AurumMap.applyTrail({ title: j.set_walk.title || 'Your walk', stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br, brKind: j.set_walk.br_kind || null, brBand: j.set_walk.br_band || '££', venueId: j.set_walk.venue || null }, true);
        }
      }
    } catch (e) {}
    if (!text) {
      const g = window.AurumUI?.guideRequest ? await window.AurumUI.guideRequest(q) : null;
      text = g || window.AurumUI?.offline(q) || 'Sorry, I missed that. Could you say it again?';
    }
    window.AurumUI?.setMsg(replyIdx, text);
    talkBusy = false;
    if (!callActive) return;
    await liveOnlySay(text, 'Answer the visitor naturally in your own words.');
  }

  // ---- Scripted sample call (works anywhere, no mic needed) ----
  const SCRIPT = [
    ['v', "Hello! What's this big curved building in front of me?"],
    ['s', "You're standing at the Royal Crescent. John Wood the Younger built these thirty houses between 1767 and 1774. Here's a fun detail: buyers paid only for the grand front, then built whatever they liked behind it, so the back is a real jumble."],
    ['v', "How lovely. Is there somewhere nearby for a coffee?"],
    ['s', "Yes, Brock and Bun is two minutes away, back along Brock Street towards the Circus. They do warm buns and a very good flat white. It's a sample venue in this demo."],
    ['v', "Perfect. And what should I see after that?"],
    ['s', "Carry on to the Circus, a perfect ring of Georgian houses. Look up at the carvings above the columns: there are hundreds of little symbols to spot. Shall I add it to your walk?"]
  ];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function playDemo() {
    const run = ++demoRun;
    window.AurumVoice.stopSpeaking(); window.AurumVoice.stopListening();
    for (const [who, text] of SCRIPT) {
      if (run !== demoRun) return;
      if (who === 'v') {
        tState('listen');
        await wait(900);
      } else {
        tState('speak');
        const sp = window.AurumVoice.speak(text, 'en');
        await wait(text.length * 55);
        await sp;
        await wait(500);
      }
    }
    if (run !== demoRun) return;
    if (window.AurumVoice.hasSTT) { tState('idle'); window.AurumVoice.startListening(); }
    else { tState('listen'); }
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
    if (liveActive) { window.AurumLive?.interrupt?.(); tState('listen'); return; }
    const st = $('hannahPill')?.dataset.state;
    if (st === 'listen') { endTurn(); return; }
    if (st === 'speak') { window.AurumVoice.stopSpeaking(); yourTurn(); return; }
    if (st === 'think') return;
    if (!window.AurumVoice.hasSTT) { window.AurumUI?.banner('Voice input not supported', 'This browser does not support speech recognition'); return; }
    yourTurn();
  });
  $('tEnd')?.addEventListener('click', () => closeTalk('hangup'));
  $('tMiss')?.addEventListener('click', () => {
    if (window.AurumLive?.mark?.('missed')) {
      const b = $('tMiss');
      if (b) { b.textContent = 'Marked'; setTimeout(() => { b.textContent = 'Missed'; }, 1200); }
    }
  });
  $('tAnswer')?.addEventListener('click', answerCall);
  $('tDecline')?.addEventListener('click', declineCall);
  $('pillCall')?.addEventListener('click', startCall);
  $('talkCta')?.addEventListener('click', startCall);
  $('startCall')?.addEventListener('click', () => {
    const sp = $('startPage'); if (sp) sp.hidden = true;
    window.AurumUIEnsureGps?.(); // location prompt after the explanation (item 6)
    startIntake();
  });
  $('startSkip')?.addEventListener('click', () => {
    const sp = $('startPage'); if (sp) sp.hidden = true;
    window.AurumUIEnsureGps?.();
  });

  window.AurumCall = {
    startCall, startIntake, talkAbout, speakPhotoResult, incomingCall, answerCall, declineCall, arrivalInCall, continueWalk, minimise, closeTalk, endConversationByVoice, playDemo,
    onPartial, onFinal, onBargeIn, onMicDenied, onSignalDrop, refreshCallIcon, signalBack,
    isActive: () => callActive,
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
