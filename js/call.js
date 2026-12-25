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

  // Openers (19 Dec brief, Part A): Hannah introduces herself only on the very
  // first call on this phone ('hannah.introduced'). Every later call opens
  // with a short name-free line, rotated so it doesn't sound canned.
  const INTRO_KEY = 'hannah.introduced';
  function introduced() { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; } }
  function markIntroduced() { try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) {} }
  // Existing users (chat history or a past visit stored) never hear an intro again.
  // Runs before app.js sets store.onboarded, so a fresh install is not marked.
  (function migrateIntroduced() {
    try {
      if (introduced()) return;
      const mem = JSON.parse(localStorage.getItem('aurum-memory') || 'null');
      const used = Array.isArray(mem) && mem.length > 1;
      const st = JSON.parse(localStorage.getItem('aurum') || '{}');
      if (used || st.onboarded) markIntroduced();
    } catch (e) {}
  })();
  let introPending = false;
  const GREETS = {
    en: {
      intro: ["Hello, I'm Hannah, your guide to Bath. What would you like to know?", "Hi, I'm Hannah — your guide to Bath. Ask me anything."],
      again: ["Hi! What can I do for you?", "Hello again. Where to?", "Hi — what are you after?", "Hello! What can I help with?"],
      walk: ["Hi! {stop} is your next stop — what can I do for you?", "Hello again. You're heading for {stop} — anything you need?", "Hi. Next up is {stop}. What can I help with?"]
    },
    de: {
      intro: ["Hallo, ich bin Hannah, Ihre Reiseführerin in Bath. Was möchten Sie wissen?"],
      again: ["Hallo! Was kann ich für Sie tun?", "Hallo wieder. Wohin soll es gehen?", "Hallo — was brauchen Sie?"],
      walk: ["Hallo! {stop} ist Ihr nächster Halt — was kann ich für Sie tun?", "Hallo wieder. Sie gehen zu {stop} — brauchen Sie etwas?", "Hallo. Als Nächstes kommt {stop}. Womit kann ich helfen?"]
    },
    fr: {
      intro: ["Bonjour, je suis Hannah, votre guide à Bath. Que souhaitez-vous savoir ?"],
      again: ["Bonjour ! Que puis-je faire pour vous ?", "Rebonjour. Où allez-vous ?", "Bonjour — qu'est-ce qu'il vous faut ?"],
      walk: ["Bonjour ! {stop} est votre prochain arrêt — que puis-je faire pour vous ?", "Rebonjour. Vous allez vers {stop} — besoin de quelque chose ?", "Bonjour. Ensuite, c'est {stop}. Comment puis-je aider ?"]
    },
    es: {
      intro: ["Hola, soy Hannah, tu guía en Bath. ¿Qué te gustaría saber?"],
      again: ["¡Hola! ¿Qué puedo hacer por ti?", "Hola de nuevo. ¿Adónde vamos?", "Hola — ¿qué necesitas?"],
      walk: ["¡Hola! {stop} es tu próxima parada — ¿qué puedo hacer por ti?", "Hola de nuevo. Vas hacia {stop} — ¿necesitas algo?", "Hola. Lo siguiente es {stop}. ¿En qué puedo ayudar?"]
    },
    it: {
      intro: ["Buongiorno, sono Hannah, la tua guida a Bath. Cosa desideri sapere?"],
      again: ["Ciao! Cosa posso fare per te?", "Ciao di nuovo. Dove andiamo?", "Ciao — di cosa hai bisogno?"],
      walk: ["Ciao! {stop} è la tua prossima tappa — cosa posso fare per te?", "Ciao di nuovo. Stai andando verso {stop} — ti serve qualcosa?", "Ciao. La prossima è {stop}. Come posso aiutare?"]
    },
    nl: {
      intro: ["Hallo, ik ben Hannah, je gids in Bath. Wat wil je weten?"],
      again: ["Hoi! Wat kan ik voor je doen?", "Hallo weer. Waar wil je heen?", "Hoi — wat heb je nodig?"],
      walk: ["Hoi! {stop} is je volgende stop — wat kan ik voor je doen?", "Hallo weer. Je gaat naar {stop} — heb je iets nodig?", "Hoi. Hierna is {stop}. Waarmee kan ik helpen?"]
    },
    pl: {
      intro: ["Dzień dobry, jestem Hannah, twój przewodnik po Bath. Co chcesz wiedzieć?"],
      again: ["Cześć! W czym mogę pomóc?", "Dzień dobry ponownie. Dokąd idziemy?", "Cześć — czego potrzebujesz?"],
      walk: ["Cześć! {stop} to twój następny przystanek — w czym mogę pomóc?", "Dzień dobry ponownie. Idziesz do {stop} — czego potrzebujesz?", "Cześć. Następny jest {stop}. W czym mogę pomóc?"]
    },
    zh: {
      intro: ["你好，我是汉娜，你的巴斯导游。你想了解什么？"],
      again: ["你好！有什么可以帮你的？", "又见面了。想去哪里？", "你好——需要什么？"],
      walk: ["你好！下一站是{stop}——有什么可以帮你的？", "又见面了。你正要去{stop}——需要什么吗？", "你好。接下来是{stop}。有什么可以帮你的？"]
    },
    ja: {
      intro: ["こんにちは、バスのガイドのハンナです。何を知りたいですか？"],
      again: ["こんにちは！何をお手伝いしましょうか？", "またお会いしましたね。どちらへ？", "こんにちは——何が必要ですか？"],
      walk: ["こんにちは！次の停留所は{stop}です——何をお手伝いしましょうか？", "またお会いしましたね。{stop}へ向かわれているんですね——何か必要ですか？", "こんにちは。次は{stop}です。何をお手伝いしましょうか？"]
    },
    ko: {
      intro: ["안녕하세요, 배스 가이드 한나입니다. 무엇을 알고 싶으세요?"],
      again: ["안녕하세요! 무엇을 도와드릴까요?", "다시 만났네요. 어디로 가시나요?", "안녕하세요 — 무엇이 필요하세요?"],
      walk: ["안녕하세요! 다음 정류장은 {stop}입니다 — 무엇을 도와드릴까요?", "다시 만났네요. {stop}으로 가시는 중이군요 — 필요한 게 있으세요?", "안녕하세요. 다음은 {stop}입니다. 무엇을 도와드릴까요?"]
    }
  };
  function nextStopName() {
    const M = window.AurumMap;
    if (!M?.trail || M.walk.leg >= M.trail.stops.length) return '';
    return M.byId?.[M.trail.stops[M.walk.leg]]?.n || '';
  }
  function pickGreet() {
    const g = GREETS[lang()] || GREETS.en;
    const pick = (list) => list[Math.floor(Math.random() * list.length)] || list[0];
    if (!introduced()) return pick(g.intro);
    const stop = nextStopName();
    if (stop) return pick(g.walk).replace('{stop}', stop);
    return pick(g.again);
  }
  // The opening instruction for a call: first call ever = one short intro;
  // every later call = the short name-free opener (with the next stop if a
  // walk is running). The model is told to say it as given.
  function openerPrompt() {
    const line = pickGreet();
    if (!introduced()) {
      introPending = true;
      return `Open the call with one short introduction, in your own words, like: "${line}" Then wait for the visitor.`;
    }
    const stop = nextStopName();
    if (stop) {
      return `Open the call with a short, natural line like: "${line}" You're mid-walk and ${stop} is the next stop — sound like a guide who's walking with them. No name, no "welcome to Bath". Then wait for the visitor.`;
    }
    return `Open the call with a short, natural line like: "${line}" No name, no "welcome to Bath". Then wait for the visitor.`;
  }
  const RECONNECT_TEXT = "Carry on the conversation where it left off. Don't greet or introduce yourself.";
  const RECONNECT_EXTRA = "Carry on the conversation where it left off. Don't greet or introduce yourself.";
  let openingSent = false;
  // The opener is sent once per call. A reconnect mid-call must never re-greet.
  function sendOpener(text) {
    if (openingSent) { sendIntoSession(RECONNECT_TEXT); return; }
    openingSent = true;
    sendIntoSession(text);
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
    // The first greeting has now played (19 Dec brief, Part A): never introduce again.
    if (introPending) { introPending = false; markIntroduced(); }
  });
  // Reconnecting gave up (about a minute of no signal): end the call with a
  // "Couldn't reach Hannah, tap to try again" banner (review A11).
  window.addEventListener('aurum-live-gave-up', (e) => {
    if (!callActive) return;
    e.preventDefault();
    failCall('network', { gaveUp: e.detail?.tries || null });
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
  // Shared rules (data/hannah-rules.json): the same fixed lines for voice and typed chat.
  let RULES = null;
  let rulesPromise = null;
  async function loadRules() {
    if (RULES) return RULES;
    if (!rulesPromise) {
      rulesPromise = fetch('/data/hannah-rules.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          RULES = Array.isArray(j) ? j : (Array.isArray(j?.rules) ? j.rules : []);
          return RULES;
        })
        .catch(() => []);
    }
    return rulesPromise;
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
    const rules = (RULES || []).map((r) => String(r).replace(/\{\{lang\}\}/g, langName));
    // Session 13: planning mode line (not in Bath, or a future day).
    const planLine = window.AurumUI?.planningLine ? window.AurumUI.planningLine() : '';
    return [
      ...rules,
      ctx ? `Context: ${ctx}` : '',
      planLine,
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
      await loadRules();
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
    if (callActive && (await startLive(RECONNECT_EXTRA)).ok) {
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
        // Refused permission and no microphone at all need different help: the
        // permission steps mean nothing when the browser has no microphone.
        const denied = reason === 'mic-denied';
        window.AurumUI?.banner(denied ? 'Hannah needs your microphone' : 'No microphone found', denied ? 'To turn it on: tap the padlock or tune icon in the address bar › Permissions › Microphone. You can still type to her.' : 'This phone or browser has no microphone Hannah can use. You can still type to her.', {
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
      sendOpener(text);
      return;
    }
    if (first.reason === 'mic-denied' || first.reason === 'mic-missing' || first.reason === 'quota') {
      failCall(first.reason, extra);
      return;
    }
    // A session that is connected or connecting is not a failure: send once.
    if (sessionOpen()) {
      sendOpener(text);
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
          sendOpener(text);
          return;
        }
        if (r.reason === 'mic-denied' || r.reason === 'mic-missing' || r.reason === 'quota') {
          failCall(r.reason, extra);
          return;
        }
        if (sessionOpen()) {
          sendOpener(text);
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
    if (st === 'speak') {
      if (callStop) lastStopSpeakAt = Date.now();
      if (introPending) { introPending = false; markIntroduced(); }
    }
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
    const sub = M.distLabel ? M.distLabel(s, { walkMin: mins }) : `About ${mins} min walk`;
    window.AurumUI?.banner?.(`When you're ready, head towards ${s.n}`, sub);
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
    openingSent = false; introPending = false;
    window.AurumLive?.setAnswerTap?.();
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(async () => {
      if (!callActive) return;
      startTimer();
      const open = openerPrompt();
      await liveOnlySay(open, open);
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

  // Later visits (19 Dec brief, Part A): no name, no "welcome to Bath" — just
  // a short natural opener and the one question that starts the planning.
  const INTAKE_AGAIN = {
    en: "Hi! What sort of tour are you after?",
    de: "Hallo! Was für eine Tour wünschen Sie sich?",
    fr: "Bonjour ! Quel genre de visite vous ferait plaisir ?",
    es: "¡Hola! ¿Qué tipo de tour te apetece?",
    it: "Ciao! Che tipo di tour ti piacerebbe?",
    nl: "Hoi! Wat voor tour wil je?",
    pl: "Cześć! Na jaką wycieczkę masz ochotę?",
    zh: "你好！你想来什么样的游览？",
    ja: "こんにちは！どんなツアーがご希望ですか？",
    ko: "안녕하세요! 어떤 투어를 원하시나요?"
  };
  function intakePrompt() {
    const lg = lang();
    if (!introduced()) {
      introPending = true;
      const intro = INTAKE_INTRO[lg] || INTAKE_INTRO.en;
      return `Introduce yourself in the first person as Hannah, their guide, and ask what sort of tour they would like. Say something like: ${intro} Remember: Hannah is your name, not the visitor's.`;
    }
    const line = INTAKE_AGAIN[lg] || INTAKE_AGAIN.en;
    return `Open the call with a short, natural line like: "${line}" No name, no "welcome to Bath". Then ask what sort of tour they would like.`;
  }

  async function startIntake(planOpts) {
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
      const go = await window.AurumPerm.ensure('mic', () => { startIntake(planOpts); });
      if (!go) return;
    }
    if (callActive) return;
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    switchedToText = false;
    openingSent = false; introPending = false;
    window.AurumLive?.setAnswerTap?.();
    intake = { step: 0, theme: '', length: '', mobility: '', children: '', plan: planOpts || null };
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(async () => {
      if (!callActive) return;
      startTimer();
      const planExtra = planOpts ? `\n\n${window.AurumUI?.planningLine?.() || ''}` : '';
      await liveOnlySay(intakePrompt(), 'You are Hannah, planning a walk with the visitor (who is not Hannah). Ask ONE natural question at a time: theme, then length, then mobility (step-free?), then children. Never several questions at once.' + planExtra);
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
    await loadRules();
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
    const spoken = s ? (en ? `${s.n}. ${story} Ask me anything about it.` : story) : '';
    const open = s ? '' : openerPrompt();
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
    openingSent = false; introPending = false;
    await liveOnlySay(
      s ? `Tell the visitor about ${s.n}: ${spoken}${endNote}` : open,
      s ? `The visitor answered your call at ${s.n}. Tell its story, then invite questions.${endNote}` : open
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
  // Session 13: a planned walk was saved or started from the sheet.
  function planNote(walk) {
    if (!walk) return '';
    const when = walk.date ? `${window.AurumSaved?.fmtDay?.(walk.date) || walk.date}${walk.time ? ' at ' + walk.time : ''}` : 'any day';
    const start = walk.start?.label || 'Bath Spa station';
    return `[WALK] The visitor has saved a planned walk "${walk.name || 'Your walk'}" for ${when}, starting at ${start}, ${walk.loop ? 'back to start' : 'one way'}. Stops: ${(walk.stops || []).map((id) => byId[id]?.n || id).join(', ')}. Talk about it as a plan for the day.`;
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
      openingSent = false; introPending = false;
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
    onSignalDrop, refreshCallIcon, signalBack, presetNote, planNote, liveSystemInstruction, loadRules,
    pickGreet, openerPrompt, intakePrompt, introduced, markIntroduced, RECONNECT_TEXT,
    isActive: () => callActive,
    isRinging: () => $('hannahPill')?.dataset.mode === 'ring',
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
