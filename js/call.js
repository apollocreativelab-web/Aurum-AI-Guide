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

  const GREET = {
    en: "Hello, Aurum here. What would you like to know?",
    de: "Hallo, hier ist Aurum. Was m?chten Sie wissen?",
    fr: "Bonjour, ici Aurum. Que souhaitez-vous savoir ?",
    es: "Hola, soy Aurum. ?Qu? le gustar?a saber?",
    it: "Buongiorno, sono Aurum. Che cosa desidera sapere?",
    nl: "Hallo, met Aurum. Wat wilt u weten?",
    pl: "Dzie? dobry, tu Aurum. W czym mog? pom?c?",
    zh: "????????????????",
    ja: "???????????????????????",
    ko: "?????, ?????. ??? ???????"
  };

  let callActive = false;
  let callStop = null;
  let callTimer = null, callStart = 0;
  let ringTO = null, ringT = null, actx = null;
  let heard = '', partial = '', silT = null, turnSent = false, talkBusy = false;
  let demoRun = 0;

  function lang() { return window.AurumStore?.lang || 'en'; }
  function tState(st) { const b = $('callBar'); if (b) b.dataset.state = st; }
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

  function tick() { /* timer kept for internal use; pill shows no text */ }
  function startTimer() { callStart = Date.now(); clearInterval(callTimer); callTimer = setInterval(tick, 1000); }

  function resetCall() { heard = ''; partial = ''; }
  function showCall(ringing) {
    const cb = $('callBar'), rb = $('ringBar');
    if (cb) cb.hidden = ringing;
    if (rb) rb.hidden = !ringing;
  }

  let speakGen = 0;
  async function speakThen(text) {
    if (!callActive) return;
    const gen = ++speakGen;
    tState('speak');
    // Mic stays open during speech so the visitor can barge in (Gemini-style)
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
    await window.AurumVoice.speak(text, lang());
    if (!callActive || gen !== speakGen) return; // interrupted ? visitor turn already handled
    yourTurn();
  }

  function yourTurn() {
    if (!callActive) return;
    heard = ''; partial = ''; turnSent = false;
    tState('listen');
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
  }

  async function storyFor(s) {
    const lg = lang();
    if (lg === 'en') return s.s;
    const key = lg + s.id;
    if (window.AurumUI?.trCache?.[key]) return window.AurumUI.trCache[key];
    try {
      const r = await fetch('/api/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: s.s, lang: lg, name: s.n })
      });
      if (r.ok) {
        const j = await r.json();
        if (j.text) { window.AurumUI.trCache[key] = j.text; return j.text; }
      }
    } catch (e) {}
    return s.s;
  }

  // "Talk to the Guide" from an attraction card: tell its story, interruptible.
  // Neutral wording ? never assumes the visitor is at the place.
  async function talkAbout(s) {
    window.AurumUI?.beginConversation?.(); // capture position once, at conversation start
    callActive = true; callStop = s; resetCall();
    showCall(false); startTimer();
    tState('think');
    const story = await storyFor(s);
    if (!callActive) return;
    const en = lang() === 'en';
    speakThen(en ? `${s.n}. ${story} Ask me anything about it ? just talk, you can interrupt me.` : story);
  }

  function startCall() {
    if (callActive) { showCall(false); return; }
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    showCall(false); tState('think');
    tone(0.4, 0.2, 2, 400, 450, 0.08);
    setTimeout(() => {
      if (!callActive) return;
      startTimer();
      speakThen(GREET[lang()] || GREET.en);
    }, 1500);
  }

  function incomingCall(s) {
    if (callActive) { arrivalInCall(s); return; }
    callStop = s; resetCall();
    showCall(true); startRing();
    clearTimeout(ringTO);
    ringTO = setTimeout(() => {
      const rb = $('ringBar');
      if (!rb || rb.hidden) return;
      stopRing(); showCall(false);
      window.AurumUI?.banner('Missed call from Aurum', 'Tap to read about ' + s.n);
      window.AurumUI?.openStop(s, true);
    }, 25000);
  }

  async function answerCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO);
    window.AurumUI?.beginConversation?.(); // capture position once, at answer
    callActive = true;
    showCall(false); startTimer();
    tState('think');
    const story = s ? await storyFor(s) : '';
    const en = lang() === 'en';
    speakThen(s ? (en ? `${s.n}. ${story} Ask me anything about it.` : story) : (GREET[lang()] || GREET.en));
  }

  function declineCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO); callStop = null;
    showCall(false);
    if (s) window.AurumUI?.openStop(s, true);
  }

  function arrivalInCall(s) {
    callStop = s;
    window.AurumVoice.stopSpeaking();
    storyFor(s).then((story) => {
      turnSent = true;
      speakThen(((lang() === 'en') ? `${s.n}. ` : '') + story);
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
      window.AurumUI?.banner('Walk complete', 'Thank you for walking with Aurum');
      window.AurumUI?.status(); M.fitTrail(); return;
    }
    M.continueWalk();
  }

  function minimise() { /* pill is already minimal ? nothing to minimise */ }

  function closeTalk() {
    callActive = false; callStop = null;
    stopRing(); clearTimeout(ringTO); clearInterval(callTimer);
    demoRun++; clearTimeout(silT);
    window.AurumVoice.stopListening();
    window.AurumVoice.stopSpeaking();
    showCall(false);
    const cb = $('callBar'); if (cb) cb.hidden = true;
    tState('idle');
  }

  // ---- Hands-free turn handling (called from voice.js) ----
  // Barge-in: any speech recognised while Aurum talks stops her instantly.
  // The visitor's words so far are kept and sent when they pause.
  function onBargeIn(text) {
    if (!callActive) return;
    speakGen++; // invalidate the pending speakThen continuation
    window.AurumVoice.stopSpeaking();
    tState('listen');
    turnSent = false;
    talkBusy = false;
    partial = text;
    bumpSilence();
  }
  function onPartial(t) {
    if (!callActive) return;
    // Echo filtering happens in voice.js; anything reaching here while
    // Aurum speaks is genuine visitor speech.
    if (window.AurumVoice.isSpeaking() && t.trim().length > 1) { onBargeIn(t); return; }
    partial = t;
    bumpSilence();
  }
  function onFinal(t) {
    if (!callActive) return;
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
    try { await window.AurumVoice.speak('Goodbye! Enjoy Bath.', lang()); } catch (e) {}
    closeTalk();
  }

  // Photo taken mid-call: Aurum describes it aloud and asks what you'd like to know.
  async function speakPhotoResult(text) {
    if (!callActive) return;
    window.AurumVoice.stopSpeaking();
    const en = lang() === 'en';
    const spoken = en ? `${text} What would you like to know about it?` : text;
    await speakThen(spoken);
  }

  async function sendTurn(q) {
    if (turnSent || talkBusy) return;
    turnSent = true; talkBusy = true; clearTimeout(silT);
    if (END_PHRASES.test(q)) {
      talkBusy = false;
      endConversationByVoice();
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
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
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
        if (j.set_walk) {
          await window.AurumMap.applyTrail({ title: j.set_walk.title, stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br }, true);
        }
      }
    } catch (e) {}
    if (!text) text = window.AurumUI?.offline(q) || 'Sorry, I missed that. Could you say it again?';
    window.AurumUI?.setMsg(replyIdx, text);
    talkBusy = false;
    if (!callActive) return;
    await speakThen(text);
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
  $('tMic')?.addEventListener('click', () => {
    const st = $('callBar')?.dataset.state;
    if (st === 'listen') { endTurn(); return; }
    if (st === 'speak') { window.AurumVoice.stopSpeaking(); yourTurn(); return; }
    if (st === 'think') return;
    if (!window.AurumVoice.hasSTT) { window.AurumUI?.banner('Voice input not supported', 'This browser does not support speech recognition'); return; }
    yourTurn();
  });
  $('tEnd')?.addEventListener('click', closeTalk);
  $('tAnswer')?.addEventListener('click', answerCall);
  $('tDecline')?.addEventListener('click', declineCall);
  $('talkFab')?.addEventListener('click', startCall);
  $('talkCta')?.addEventListener('click', startCall);

  window.AurumCall = {
    startCall, talkAbout, speakPhotoResult, incomingCall, answerCall, declineCall, arrivalInCall, continueWalk, minimise, closeTalk, endConversationByVoice, playDemo,
    onPartial, onFinal, onBargeIn, onMicDenied,
    isActive: () => callActive,
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
