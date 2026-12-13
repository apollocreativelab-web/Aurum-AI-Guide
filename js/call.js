/* Aurum phone call — incoming call at stops, hands-free conversation, minimise pill.
   Hands-free loop (like Gemini Live): Aurum speaks -> mic opens automatically ->
   visitor speaks -> Aurum answers -> mic opens again. No button between turns.
   Barge-in: visitor speech while Aurum talks stops playback. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const D = window.AURUM_DATA;
  const byId = window.AurumMap.byId;

  const GREET = {
    en: "Hello, Aurum here. What would you like to know?",
    de: "Hallo, hier ist Aurum. Was möchten Sie wissen?",
    fr: "Bonjour, ici Aurum. Que souhaitez-vous savoir ?",
    es: "Hola, soy Aurum. ¿Qué le gustaría saber?",
    it: "Buongiorno, sono Aurum. Che cosa desidera sapere?",
    nl: "Hallo, met Aurum. Wat wilt u weten?",
    pl: "Dzień dobry, tu Aurum. W czym mogę pomóc?",
    zh: "您好，我是奥鲁姆。您想了解什么？",
    ja: "こんにちは、オーラムです。何を知りたいですか？",
    ko: "안녕하세요, 오럼입니다. 무엇이 궁금하신가요?"
  };

  let callActive = false;
  let callStop = null;
  let callTimer = null, callStart = 0;
  let ringTO = null, ringT = null, actx = null;
  let heard = '', partial = '', silT = null, turnSent = false, talkBusy = false;
  let demoRun = 0;

  function lang() { return window.AurumStore?.lang || 'en'; }
  function tState(st, txt) { $('talk').dataset.state = st; $('tState').textContent = txt; }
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
    const x = Math.floor((Date.now() - callStart) / 1000);
    const t = String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
    $('tSub').textContent = t; $('pillT').textContent = t;
  }
  function startTimer() { callStart = Date.now(); clearInterval(callTimer); callTimer = setInterval(tick, 1000); tick(); }

  function resetCall() {
    heard = ''; partial = '';
    $('tWho').textContent = ''; $('tHeard').textContent = ''; $('tReply').textContent = '';
    $('tCont').hidden = true;
  }
  function showCall(ringing) {
    $('ringCtl').hidden = !ringing; $('callCtl').hidden = ringing; $('callPill').hidden = true;
    window.AurumUI?.openModal('talk');
  }

  let speakGen = 0;
  async function speakThen(text) {
    if (!callActive) return;
    const gen = ++speakGen;
    $('tWho').textContent = 'AURUM'; $('tHeard').textContent = ''; $('tReply').textContent = text;
    tState('speak', 'Aurum is speaking… you can interrupt');
    // Mic stays open during speech so the visitor can barge in (Gemini-style)
    if (window.AurumVoice.hasSTT) window.AurumVoice.startListening();
    await window.AurumVoice.speak(text, lang());
    if (!callActive || gen !== speakGen) return; // interrupted — visitor turn already handled
    yourTurn();
  }

  function yourTurn() {
    if (!callActive) return;
    $('tWho').textContent = '';
    heard = ''; partial = ''; turnSent = false;
    if (window.AurumVoice.hasSTT) {
      tState('listen', 'Listening… just talk');
      window.AurumVoice.startListening();
    } else {
      tState('listen', 'Listening? just talk');
    }
  }

  function contLabel() {
    const M = window.AurumMap;
    if (M.pendingBreak) return 'Continue to a break';
    if (M.trail && M.walk.leg >= M.trail.stops.length) return 'Finish walk';
    return 'Continue walk';
  }
  // Continue walk only makes sense during an active walk (or a pending break).
  function showCont() {
    const M = window.AurumMap;
    const show = !!(M.pendingBreak || (M.trail && (M.walk.run || M.walk.leg > 0 || M.walk.d > 0)));
    $('tCont').hidden = !show;
    if (show) $('tCont').textContent = contLabel();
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

  // "Talk to the Guide" from an attraction card: greet + tell its story, interruptible.
  async function talkAbout(s) {
    window.AurumUI?.beginConversation?.(); // capture position once, at conversation start
    callActive = true; callStop = s; resetCall();
    $('tDemo').hidden = true;
    showCall(false); startTimer();
    showCont();
    tState('think', '');
    const story = await storyFor(s);
    if (!callActive) return;
    const en = lang() === 'en';
    speakThen(en ? `Hey there! You're at ${s.n}. ${story} Ask me anything about it — just talk, you can interrupt me.` : story);
  }

  function startCall() {
    if (callActive) { showCall(false); return; }
    window.AurumUI?.beginConversation?.(); // capture position once, at call start
    callActive = true; callStop = null; resetCall();
    $('tDemo').hidden = false; $('tDemo').textContent = 'Play a sample call';
    showCall(false); $('tSub').textContent = 'Calling…'; tState('think', '');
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
    $('tDemo').hidden = true; $('tSub').textContent = 'is calling you…';
    tState('ringing', 'About ' + s.n);
    showCall(true); startRing();
    clearTimeout(ringTO);
    ringTO = setTimeout(() => {
      if ($('talk').dataset.state !== 'ringing') return;
      stopRing(); window.AurumUI?.closeModal('talk');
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
    showCont();
    tState('think', '');
    const story = s ? await storyFor(s) : '';
    const en = lang() === 'en';
    speakThen(s ? (en ? `Hello, it's Aurum. You've arrived at ${s.n}. ${story} Ask me anything about it, or tap Continue when you're ready.` : story) : (GREET[lang()] || GREET.en));
  }

  function declineCall() {
    const s = callStop;
    stopRing(); clearTimeout(ringTO); callStop = null;
    window.AurumUI?.closeModal('talk');
    if (s) window.AurumUI?.openStop(s, true);
  }

  function arrivalInCall(s) {
    callStop = s;
    window.AurumVoice.stopSpeaking();
    showCont();
    storyFor(s).then((story) => {
      turnSent = true;
      speakThen(((lang() === 'en') ? `We've arrived at ${s.n}. ` : '') + story);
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

  function minimise() {
    if (!callActive) { closeTalk(); return; }
    $('talk').classList.remove('on'); $('callPill').hidden = false;
  }

  function closeTalk() {
    callActive = false; callStop = null;
    stopRing(); clearTimeout(ringTO); clearInterval(callTimer);
    $('callPill').hidden = true; $('tCont').hidden = true;
    demoRun++; clearTimeout(silT);
    window.AurumVoice.stopListening();
    window.AurumVoice.stopSpeaking();
    // Fully close the dialog (End/hang-up must never leave a zombie call screen)
    const talk = $('talk');
    if (talk) { talk.classList.remove('on'); talk.dataset.state = 'idle'; }
    window.AurumUI?.closeModal('talk');
    tState('idle', 'Tap the microphone and speak');
  }

  // ---- Hands-free turn handling (called from voice.js) ----
  // Barge-in: any speech recognised while Aurum talks stops her instantly.
  // The visitor's words so far are kept and sent when they pause.
  function onBargeIn(text) {
    if (!callActive) return;
    speakGen++; // invalidate the pending speakThen continuation
    window.AurumVoice.stopSpeaking();
    $('tWho').textContent = '';
    tState('listen', 'Listening… just talk');
    turnSent = false;
    talkBusy = false;
    partial = text;
    $('tHeard').textContent = (heard + ' ' + text).trim();
    bumpSilence();
  }
  function onPartial(t) {
    if (!callActive) return;
    // Echo filtering happens in voice.js; anything reaching here while
    // Aurum speaks is genuine visitor speech.
    if (window.AurumVoice.isSpeaking() && t.trim().length > 1) { onBargeIn(t); return; }
    partial = t;
    $('tHeard').textContent = (heard + ' ' + t).trim();
    bumpSilence();
  }
  function onFinal(t) {
    if (!callActive) return;
    heard = (heard + ' ' + t).trim(); partial = '';
    $('tHeard').textContent = heard;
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
    tState('listen', 'Microphone not allowed — please allow the mic in browser settings');
  }

  // Voice chat ends when the visitor hangs up (button) or asks to end by voice.
  const END_PHRASES = /^\W*(goodbye|bye|that'?s all|that is all|end (the )?(call|conversation|chat)|stop (the )?(call|conversation|chat)|hang up|i'?m done|thanks,? (that'?s all|bye)|no thanks,? (that'?s all|bye))\b/i;
  async function endConversationByVoice() {
    if (!callActive) return;
    $('tWho').textContent = 'AURUM';
    $('tReply').textContent = 'Goodbye! Enjoy Bath.';
    tState('speak', 'Aurum is speaking…');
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
    $('tWho').textContent = ''; $('tHeard').textContent = '“' + q + '”'; $('tReply').textContent = '';
    tState('think', 'Thinking…');
    window.AurumUI?.pushMsg('u', q);
    const replyIdx = window.AurumUI?.pushMsg('g', '…');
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
    $('tReply').textContent = text;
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
  async function typeOut(el, text, run, ms) {
    el.textContent = '';
    const w = text.split(' ');
    for (let i = 0; i < w.length; i++) {
      if (run !== demoRun) return;
      el.textContent = w.slice(0, i + 1).join(' ');
      await wait(ms);
    }
  }
  async function playDemo() {
    const run = ++demoRun;
    window.AurumVoice.stopSpeaking(); window.AurumVoice.stopListening();
    $('tDemo').hidden = true;
    for (const [who, text] of SCRIPT) {
      if (run !== demoRun) return;
      if (who === 'v') {
        $('tReply').textContent = ''; $('tWho').textContent = 'VISITOR'; tState('listen', 'Listening…');
        await typeOut($('tHeard'), '“' + text + '”', run, 230);
        if (run !== demoRun) return;
        tState('think', 'Thinking…'); await wait(900);
      } else {
        $('tWho').textContent = 'AURUM'; tState('speak', 'Aurum is speaking…');
        const sp = window.AurumVoice.speak(text, 'en');
        await typeOut($('tReply'), text, run, 180);
        await sp;
        await wait(500);
      }
    }
    if (run !== demoRun) return;
    $('tWho').textContent = ''; $('tDemo').hidden = false; $('tDemo').textContent = 'Play it again';
    if (window.AurumVoice.hasSTT) { tState('idle', 'Now try it yourself: just talk'); window.AurumVoice.startListening(); }
    else { tState('listen', 'Now try it yourself: just talk'); }
  }

  // ---- Wire up ----
  $('tMic')?.addEventListener('click', () => {
    const st = $('talk').dataset.state;
    if (st === 'listen') { endTurn(); return; }
    if (st === 'speak') { window.AurumVoice.stopSpeaking(); yourTurn(); return; }
    if (st === 'think') return;
    if (!window.AurumVoice.hasSTT) { tState('listen', 'Voice input is not supported in this browser'); return; }
    yourTurn();
  });
  $('tEnd')?.addEventListener('click', closeTalk);
  $('tDemo')?.addEventListener('click', playDemo);
  $('talk')?.addEventListener('click', (e) => { if (e.target.id === 'talk' && $('talk').dataset.state !== 'ringing') minimise(); });
  $('tMin')?.addEventListener('click', minimise);
  $('callPill')?.addEventListener('click', () => { $('callPill').hidden = true; window.AurumUI?.openModal('talk'); });
  $('tAnswer')?.addEventListener('click', answerCall);
  $('tDecline')?.addEventListener('click', declineCall);
  $('tCont')?.addEventListener('click', continueWalk);
  $('callTop')?.addEventListener('click', startCall);
  $('talkFab')?.addEventListener('click', startCall);
  $('talkCta')?.addEventListener('click', startCall);

  window.AurumCall = {
    startCall, talkAbout, speakPhotoResult, incomingCall, answerCall, declineCall, arrivalInCall, continueWalk, minimise, closeTalk, endConversationByVoice,
    onPartial, onFinal, onBargeIn, onMicDenied,
    isActive: () => callActive,
    get callStop() { return callStop; },
    set callStop(v) { callStop = v; }
  };
})();
