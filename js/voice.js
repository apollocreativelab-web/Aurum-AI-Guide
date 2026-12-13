/* Aurum voice — hands-free Gemini-style loop + browser TTS/STT fallbacks.
   Flow: listen (continuous) -> on final, send to AI -> speak reply -> listen again.
   No button press between turns. Barge-in: speaking while Aurum talks stops TTS. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // ---- Browser speech recognition (Chrome/Android best; Safari partial) ----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recog = null;
  let recogOn = false;
  let recogWanted = false; // true while a hands-free session should keep listening

  function ensureRecog() {
    if (!SR || recog) return recog;
    recog = new SR();
    recog.continuous = true;
    recog.interimResults = true;
    recog.lang = (window.AurumStore?.lang || 'en') + (window.AurumStore?.lang === 'zh' ? '-CN' : '');
    recog.onresult = (e) => {
      let interim = '', finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      // Speaker echo guard: while Aurum talks on loudspeaker, the mic hears
      // her own voice. Ignore anything that matches what she is saying (or
      // just said — speaker tail); only genuine visitor speech (different
      // words) counts as barge-in.
      if (window.AurumCall?.isActive?.() && (isSpeaking() || echoTailActive())) {
        const heardAny = (interim + ' ' + finalText).trim();
        if (heardAny.length > 1) {
          if (looksLikeEcho(heardAny)) return; // her own voice — ignore
          if (isSpeaking() && window.AurumCall?.onBargeIn) {
            window.AurumCall.onBargeIn(heardAny);
            return;
          }
          if (!isSpeaking()) return; // tail window: drop, don't treat as a turn
        }
      }
      if (window.AurumCall?.onPartial) window.AurumCall.onPartial(interim);
      if (finalText.trim() && window.AurumCall?.onFinal) window.AurumCall.onFinal(finalText.trim());
    };
    recog.onend = () => {
      recogOn = false;
      // Auto-restart for hands-free conversation (Gemini-style)
      if (recogWanted && window.AurumCall?.isActive?.()) {
        try { recog.start(); recogOn = true; } catch (e) { /* already starting */ }
      }
    };
    recog.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        recogWanted = false;
        document.body.classList.remove('has-dict');
        window.AurumCall?.onMicDenied?.();
      }
      // 'no-speech' / 'aborted' are normal in continuous mode — onend restarts
    };
    return recog;
  }

  function startListening() {
    if (!SR) return false;
    ensureRecog();
    recogWanted = true;
    try { recog.start(); recogOn = true; } catch (e) { /* already running */ }
    return true;
  }
  function stopListening() {
    recogWanted = false;
    try { recog && recog.stop(); } catch (e) {}
    recogOn = false;
  }
  function setLang(code) {
    if (recog) recog.lang = code + (code === 'zh' ? '-CN' : '');
  }

  // ---- Text-to-speech: server /api/tts (Gemini/ElevenLabs) else browser speechSynthesis ----
  let currentUtter = null;
  let speaking = false;
  let currentAudio = null;
  let speakGen = 0;
  const speakWaiters = [];
  // Words Aurum is currently saying (for speaker-echo filtering)
  let spokenText = '';
  let spokenAt = 0; // when the current utterance started (ms)
  let lastSpokeEnd = 0; // when she last finished speaking (ms)
  function normWords(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  }
  // Longest run of consecutive heard words that also appears consecutively
  // in what Aurum is saying. Echo comes back in her exact word order;
  // a genuine interruption rarely does.
  function longestRun(hay, needle) {
    let best = 0;
    for (let i = 0; i < needle.length; i++) {
      let run = 0;
      for (let j = 0; j < hay.length && i + j < needle.length; j++) {
        if (hay[j] === needle[i + j]) { run++; if (run > best) best = run; }
        else break;
      }
    }
    return best;
  }
  function looksLikeEcho(heard) {
    const h = normWords(heard);
    if (!h.length || !spokenText) return false;
    const s = normWords(spokenText);
    const set = new Set(s);
    const hits = h.filter((w) => set.has(w)).length;
    const overlap = hits / h.length;
    const run = longestRun(s, h);
    // Echo if most words match hers, or a solid phrase of hers comes back verbatim.
    return overlap >= 0.55 || run >= 4;
  }
  // Short window after she stops: loudspeaker tail/reverb can still trigger
  // recognition for a moment. Drop results in this window.
  function echoTailActive() {
    return lastSpokeEnd > 0 && Date.now() - lastSpokeEnd < 900;
  }

  function browserSpeak(text, langCode) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) { resolve(); return; }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = langCode === 'zh' ? 'zh-CN' : langCode;
      u.rate = 0.98;
      currentUtter = u;
      speaking = true;
      u.onend = () => { speaking = false; lastSpokeEnd = Date.now(); resolve(); };
      u.onerror = () => { speaking = false; lastSpokeEnd = Date.now(); resolve(); };
      window.speechSynthesis.speak(u);
    });
  }

  // Fetch one sentence clip via server TTS (no playback). Edge TTS renders the
  // whole clip before sending much audio, so short sentences return fast.
  async function fetchClip(text, langCode, gen) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch('/api/tts', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, lang: langCode || 'en' }),
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (gen !== speakGen || !r.ok) return null;
      const blob = await r.blob();
      if (blob.size <= 100 || gen !== speakGen) return null;
      return URL.createObjectURL(blob);
    } catch (e) { return null; }
  }

  function playClip(url) {
    return new Promise((res) => {
      const audio = new Audio(url);
      currentAudio = audio;
      speaking = true;
      audio.onended = () => { if (currentAudio === audio) { speaking = false; currentAudio = null; lastSpokeEnd = Date.now(); } URL.revokeObjectURL(url); res(); };
      audio.onerror = () => { if (currentAudio === audio) { speaking = false; currentAudio = null; lastSpokeEnd = Date.now(); } URL.revokeObjectURL(url); res(); };
      audio.play().catch(() => res());
    });
  }

  async function speak(text, langCode) {
    if (!text) return;
    const gen = ++speakGen;
    spokenText = text;
    spokenAt = Date.now();
    // Split into sentences; fetch ALL clips in parallel so the first sentence
    // plays as soon as it arrives and later ones are already buffered.
    const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [text];
    const clips = sentences.map((sentence) => fetchClip(sentence, langCode, gen));
    for (let i = 0; i < sentences.length; i++) {
      if (gen !== speakGen) return;
      const url = await clips[i];
      if (gen !== speakGen) { if (url) URL.revokeObjectURL(url); return; }
      if (url) await playClip(url);
      else await browserSpeak(sentences[i], langCode || 'en');
    }
  }

  function stopSpeaking() {
    speakGen++; // invalidate any in-flight speak() so it cannot restart audio
    spokenText = '';
    lastSpokeEnd = Date.now();
    try { if (currentAudio) { currentAudio.pause(); currentAudio.currentTime = 0; } } catch (e) {}
    currentAudio = null;
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    speaking = false;
    speakWaiters.splice(0).forEach((fn) => fn());
  }
  function isSpeaking() { return speaking; }

  // One-shot dictation for chat boxes / walk builder (non-call)
  let dictTarget = null;
  function dictateTo(inputEl, btnEl) {
    if (!SR) return;
    ensureRecog();
    dictTarget = inputEl;
    const wasOn = btnEl && btnEl.classList.contains('on');
    if (wasOn) { try { recog.stop(); } catch (e) {} btnEl.classList.remove('on'); return; }
    recogWanted = false; // one-shot: don't auto-restart into call loop
    // Temporarily route finals to the input
    const prevFinal = window.AurumCall?.onFinal;
    recog.onresult = (e) => {
      let finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      }
      if (finalText.trim()) {
        inputEl.value = (inputEl.value ? inputEl.value + ' ' : '') + finalText.trim();
        btnEl && btnEl.classList.remove('on');
        try { recog.stop(); } catch (err) {}
      }
    };
    try { recog.start(); btnEl && btnEl.classList.add('on'); } catch (e) {}
    setTimeout(() => { btnEl && btnEl.classList.remove('on'); }, 20000);
  }

  if (SR) document.body.classList.add('has-dict');
  if ('speechSynthesis' in window) document.body.classList.add('has-tts');

  window.AurumVoice = {
    hasSTT: !!SR,
    hasTTS: 'speechSynthesis' in window,
    startListening, stopListening, setLang,
    speak, stopSpeaking, isSpeaking,
    dictateTo,
    get listening() { return recogOn; }
  };
})();
