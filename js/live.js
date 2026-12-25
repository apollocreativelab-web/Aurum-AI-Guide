/* Hannah — Gemini Live voice client.
   Native-audio Live session: mic PCM 16kHz in, 24kHz PCM out, server-side
   barge-in (interrupted), transcriptions fed into the shared conversation
   memory so voice and typed chat stay one thread. Falls back silently:
   callers check `available` and use the classic pipeline when false. */
(() => {
  const LIVE_MODEL_FALLBACK = 'gemini-4-live';
  const VOICE = 'Kore'; // warm female prebuilt voice; change in one place

  let session = null;
  let ai = null;
  let connGen = 0; // connection generation: callbacks from an old session are ignored after a swap
  let pendingGen = 0; // generation of a refresh session still connecting (old session stays live until swap)
  let audioCtx = null;
  let micStream = null;
  let micSource = null;
  let workletNode = null;
  let connected = false;
  let connecting = false;
  let connectPromise = null; // in-flight connect() so a second start() waits instead of failing
  let sessionReady = false;  // setupComplete received for the current session
  let readyGen = 0;          // connection generation of the last setupComplete (review A10)
  let preSetupMic = [];      // mic packets held until setupComplete (17 Dec night item 4f)
  let pendingClientTexts = []; // clientContent held until setupComplete
  let pendingStreamEnd = null; // audioStreamEnd held until setupComplete
  let pendingRefreshSummary = null; // refresh summary held until setupComplete
  let setupMs = null;        // ms from connect start to setupComplete
  let lastConnectError = null; // { message, code } of the last failed connect/token (call-retry log)
  let siHash = null;         // short hash of the systemInstruction sent to the session (item 4g)
  let siLen = null;
  let placesInPrompt = 0;    // count of place names in the ALL PLACES line (session 14 follow-up)
  let wantConnected = false;
  let resumeHandle = null;
  let reconnectTimer = null;
  let userTextBuf = '';
  let guideTextBuf = '';
  let userFlushTimer = null;
  let guideFlushTimer = null;
  let playTime = 0; // next scheduled playback time (AudioContext clock)
  let sources = []; // scheduled AudioBufferSourceNodes (for barge-in stop)
  let lastState = 'idle';
  let onStateCb = null;
  let onTurnCb = null; // (userText, guideText) completed turn -> memory
  let onFragmentCb = null; // short stray utterance (strangers / background voices)
  let onEndCallCb = null; // end_call tool: goodbye audio finished -> close the call
  let pendingEndCall = false;
  let toolRunning = 0;
  let lastVisitorAt = 0; // last visitor speech activity (transcript or mic level)
  let speechAboveSince = 0;
  let sdkPromise = null;

  // ---- Call trace (17 Dec item 0): follow the visitor's voice end to end ----
  // Logged only while the trace is on (Settings toggle, default on while
  // testing; always on with ?debug=1). Debug-only URL flags are ignored
  // without ?debug=1.
  const QS = (() => { try { return new URLSearchParams(location.search); } catch (e) { return new URLSearchParams(''); } })();
  const DEBUG = QS.get('debug') === '1';
  const FLAGS = {
    aec: !(DEBUG && QS.get('aec') === '0'),
    ns: !(DEBUG && QS.get('ns') === '0'),
    agc: !(DEBUG && QS.get('agc') === '0'),
    gateOff: DEBUG && QS.get('gate') === 'off',
    leadMs: DEBUG && QS.get('lead') ? Math.max(100, Math.min(2500, +QS.get('lead') || 0)) : null
  };
  const traceWanted = () => DEBUG || window.AurumStore?.trace !== false;
  let traceOn = false;
  let callId = null;
  let traceTimer = null;
  let traceWin = null;
  let longTasks = [];
  let longTaskObs = null;
  let lastSrvAt = 0, lastSrvKind = '';
  let lastSentAt = 0;
  let srvAudioBytes = 0, srvAudioChunks = 0;
  let traceMicTrack = null;
  let traceMicHandlers = null;
  let traceDevHandler = null;
  let traceOverlay = null;
  let traceOverlayTimer = null;
  let lastTrace = null;
  let lastMicRms = 0;
  let lastOutputs = [];
  const BT_RE = /bluetooth|airpods|buds|headset|wireless|earphone|beats|jabra|sony wh|wf-|freebuds/i;
  let lastAudioStreamEnd = null; // { reason, at } for the turn event
  let turnInterrupted = false;
  let turnFirstHeardAt = 0;
  let userTurnText = '';
  let lastFeltDelayMs = null; // heardMs - speechEndMs for the last turn (overlay)

  function newWin() {
    return { t0: Date.now(), micPkts: 0, micSum: 0, micMax: 0, micN: 0, sentPkts: 0, sentBytes: 0 };
  }
  function logSend(kind, fields) {
    if (!traceOn) return;
    try { window.AurumTelemetry?.log('send', { callId, kind, ...(fields || {}) }); } catch (e) {}
  }
  function logSrv(kind, fields, sensitive, force) {
    if (!traceOn && !force) return;
    lastSrvAt = Date.now(); lastSrvKind = kind;
    try { window.AurumTelemetry?.log('srv', { callId, kind, ...(fields || {}) }, sensitive || null); } catch (e) {}
  }
  function detachMicTrack() {
    if (traceMicTrack && traceMicHandlers) {
      try {
        traceMicTrack.removeEventListener('mute', traceMicHandlers.mute);
        traceMicTrack.removeEventListener('unmute', traceMicHandlers.unmute);
        traceMicTrack.removeEventListener('ended', traceMicHandlers.ended);
      } catch (e) {}
    }
    traceMicTrack = null; traceMicHandlers = null;
  }
  function logMicTrack(reason) {
    if (!traceOn || !micStream) return;
    try {
      const t = micStream.getAudioTracks()[0];
      if (!t) return;
      const s = t.getSettings ? t.getSettings() : {};
      const info = {
        reason, label: t.label || '',
        sampleRate: s.sampleRate ?? null, channelCount: s.channelCount ?? null,
        echoCancellation: s.echoCancellation ?? null, noiseSuppression: s.noiseSuppression ?? null,
        autoGainControl: s.autoGainControl ?? null, deviceId: s.deviceId || null,
        muted: !!t.muted, enabled: t.enabled !== false
      };
      // GDPR-SENSITIVE: mic device label/deviceId (full mode only)
      window.AurumTelemetry?.log('mic', { callId, ...info }, { label: t.label || '', deviceId: s.deviceId || null });
      if (traceMicTrack !== t) {
        detachMicTrack();
        traceMicTrack = t;
        traceMicHandlers = {
          mute: () => logMicTrack('mute'),
          unmute: () => logMicTrack('unmute'),
          ended: () => logMicTrack('ended')
        };
        t.addEventListener('mute', traceMicHandlers.mute);
        t.addEventListener('unmute', traceMicHandlers.unmute);
        t.addEventListener('ended', traceMicHandlers.ended);
      }
    } catch (e) {}
  }
  function logOutputDevices() {
    if (!traceOn) return;
    try {
      navigator.mediaDevices?.enumerateDevices?.().then((list) => {
        const outs = list.filter((d) => d.kind === 'audiooutput').map((d) => d.label || '(unlabelled)');
        lastOutputs = outs;
        // GDPR-SENSITIVE: audio output device labels (full mode only)
        window.AurumTelemetry?.log('mic', { callId, reason: 'outputs', outputs: outs, bluetooth: outs.some((l) => BT_RE.test(l)) }, { outputs: outs });
      }).catch(() => {});
    } catch (e) {}
  }
  function startTrace() {
    stopTrace();
    traceOn = traceWanted();
    if (!traceOn) return;
    callId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    traceWin = newWin();
    lastSrvAt = Date.now(); lastSrvKind = '';
    lastSentAt = 0; srvAudioBytes = 0; srvAudioChunks = 0;
    lastOutputs = [];
    longTasks = [];
    try {
      if (window.PerformanceObserver) {
        longTaskObs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) longTasks.push({ t: Date.now(), d: e.duration });
        });
        longTaskObs.observe({ entryTypes: ['longtask'] });
      }
    } catch (e) {}
    traceTimer = setInterval(traceTick, 2000);
    try {
      traceDevHandler = () => logMicTrack('devicechange');
      navigator.mediaDevices?.addEventListener?.('devicechange', traceDevHandler);
    } catch (e) {}
    if (DEBUG) startTraceOverlay();
  }
  function stopTrace() {
    if (traceTimer) { clearInterval(traceTimer); traceTimer = null; }
    if (longTaskObs) { try { longTaskObs.disconnect(); } catch (e) {} longTaskObs = null; }
    if (traceDevHandler) { try { navigator.mediaDevices?.removeEventListener?.('devicechange', traceDevHandler); } catch (e) {} traceDevHandler = null; }
    detachMicTrack();
    stopTraceOverlay();
    traceOn = false;
  }
  function traceTick() {
    if (!traceOn) return;
    const now = Date.now();
    const w = traceWin || newWin();
    const ctx = audioCtx;
    const queued = ctx ? Math.max(0, playTime - ctx.currentTime) : 0;
    const lt = longTasks.filter((x) => x.t >= w.t0);
    const ltMs = lt.reduce((a, x) => a + x.d, 0);
    let buffered = null;
    try { const n = session?.conn?.bufferedAmount ?? session?._conn?.bufferedAmount; if (typeof n === 'number') buffered = n; } catch (e) {}
    let heapMB = null;
    try { if (performance.memory?.usedJSHeapSize) heapMB = Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10; } catch (e) {}
    const ev = {
      callId,
      state: lastState, pttMode, pttHeld,
      mic: { rmsAvg: w.micN ? Math.round((w.micSum / w.micN) * 10000) / 10000 : null, rmsMax: Math.round(w.micMax * 10000) / 10000, packets: w.micPkts },
      gate: { thr: Math.round(vadThresholdUsed * 10000) / 10000, vadBg: Math.round(vadBg * 10000) / 10000, vadActive, sentPct: w.micPkts ? Math.round((w.sentPkts / w.micPkts) * 100) : null, sent: w.sentPkts, dropped: Math.max(0, w.micPkts - w.sentPkts) },
      sent: { packets: w.sentPkts, bytes: w.sentBytes, buffered, msSinceLast: lastSentAt ? now - lastSentAt : null },
      server: { msSinceLast: lastSrvAt ? now - lastSrvAt : null, lastKind: lastSrvKind || null },
      playback: { ctxState: ctx ? ctx.state : 'none', ctxRate: ctx ? ctx.sampleRate : 0, queuedSec: Math.round(queued * 100) / 100, leadSec: Math.round(leadSec * 1000) / 1000, playing },
      main: { longTasks: lt.length, longTaskMs: Math.round(ltMs), heapMB }
    };
    lastTrace = ev;
    try { window.AurumTelemetry?.log('trace', ev); } catch (e) {}
    if (srvAudioChunks) {
      try { window.AurumTelemetry?.log('srv', { callId, kind: 'audio', chunks: srvAudioChunks, bytes: srvAudioBytes }); } catch (e) {}
      srvAudioChunks = 0; srvAudioBytes = 0;
    }
    traceWin = newWin();
    longTasks = longTasks.filter((x) => x.t >= now - 10000);
  }
  function startTraceOverlay() {
    if (traceOverlay) return;
    const el = document.createElement('div');
    el.id = 'callTrace';
    el.innerHTML = '<div class="ct-row"><span>mic</span><div class="ct-bar"><i id="ctMic"></i><b id="ctThr"></b></div></div><div id="ctTxt"></div>';
    document.body.appendChild(el);
    traceOverlay = el;
    traceOverlayTimer = setInterval(renderTraceOverlay, 250);
  }
  function stopTraceOverlay() {
    if (traceOverlayTimer) { clearInterval(traceOverlayTimer); traceOverlayTimer = null; }
    if (traceOverlay) { try { traceOverlay.remove(); } catch (e) {} traceOverlay = null; }
  }
  function renderTraceOverlay() {
    if (!traceOverlay) return;
    const mic = document.getElementById('ctMic');
    const thr = document.getElementById('ctThr');
    const txt = document.getElementById('ctTxt');
    if (!mic || !thr || !txt) return;
    const scale = 0.02;
    mic.style.width = Math.min(100, (lastMicRms / scale) * 100) + '%';
    thr.style.left = Math.min(100, (vadThresholdUsed / scale) * 100) + '%';
    const open = FLAGS.gateOff || (pttMode ? pttHeld : vadActive);
    const t = lastTrace;
    const pps = t ? Math.round((t.sent.packets / 2) * 10) / 10 : 0;
    const sinceSrv = lastSrvAt ? ((Date.now() - lastSrvAt) / 1000).toFixed(1) : '-';
    txt.textContent = `${lastState} · gate ${open ? 'OPEN' : 'closed'} · ${pps} pkt/s · srv ${sinceSrv}s` + (lastFeltDelayMs != null ? ` · felt ${Math.round(lastFeltDelayMs)}ms` : '') + (pttMode ? ` · ptt ${pttHeld ? 'held' : 'up'}` : '');
  }

  function setState(s) {
    lastState = s;
    try { onStateCb && onStateCb(s); } catch (e) {}
  }

  async function loadSdk() {
    if (window.GoogleGenAI) return window.GoogleGenAI;
    if (!sdkPromise) {
      // Vendored locally (precached by the SW) — no CDN download on weak signal.
      sdkPromise = import('/vendor/genai.js?v=205')
        .then((m) => { window.GoogleGenAI = m.GoogleGenAI; window.Modality = m.Modality; return m.GoogleGenAI; })
        .catch(() => null);
    }
    return sdkPromise;
  }

  let outGain = null;      // master gain -> ONE output route only (see below)
  let outStreamDest = null;
  let outAudioEl = null;
  let outRoute = null;     // 'element' (iOS) | 'direct' (everything else)

  // Output route per platform. iOS Safari needs the hidden <audio> element
  // (media-audio route, not muted by the silent switch). Everywhere else go
  // direct to ctx.destination: Chrome's MediaStream-backed <audio> renderer
  // rate-adjusts playback to hold its buffer level, which made Hannah sound
  // slow + low-pitched at the start of each reply on bursty networks.
  // Debug override: ?out=direct or ?out=element forces either route.
  function pickOutRoute() {
    try {
      const q = new URLSearchParams(location.search).get('out');
      if (q === 'direct' || q === 'element') return q;
    } catch (e) {}
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS 13+
    return isIOS ? 'element' : 'direct';
  }

  function ensureCtx() {
    // NOTE: do NOT force sampleRate 24000 — many phones (iOS especially) only
    // allow 44.1/48kHz and a forced-rate context can stay suspended/silent.
    // Buffers carry their own 24kHz rate; the browser resamples on playback.
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      outRoute = pickOutRoute();
      try {
        outGain = audioCtx.createGain();
        if (outRoute === 'element') {
          // iOS only: hidden <audio> element fed by MediaStreamDestination.
          // NEVER also connect to ctx.destination — that doubles the voice.
          outStreamDest = audioCtx.createMediaStreamDestination();
          outGain.connect(outStreamDest);
          outAudioEl = document.createElement('audio');
          outAudioEl.autoplay = true;
          outAudioEl.setAttribute('playsinline', '');
          outAudioEl.style.display = 'none';
          outAudioEl.srcObject = outStreamDest.stream;
          document.body.appendChild(outAudioEl); // detached elements may not play
          outAudioEl.play().catch(() => {});
        } else {
          // Android Chrome / desktop: direct to destination (single route).
          outGain.connect(audioCtx.destination);
        }
        console.log('[live] audio out route:', outRoute);
      } catch (e) { outGain = null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  // Unlock audio on a user gesture (mobile autoplay policy): resume + play a
  // silent blip so the output route is established before Live audio arrives.
  function unlockAudio() {
    const ctx = ensureCtx();
    try { outAudioEl && outAudioEl.play().catch(() => {}); } catch (e) {}
    try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(outGain || ctx.destination);
      src.start();
    } catch (e) {}
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  }

  // ---- Slow-4G playback (session 08 items 4-5) ----
  // Lead starts at 400 ms every call (17 Dec item 1: no longer persisted —
  // the old localStorage value had ratcheted to 1.2 s on Mac's phone).
  // It grows +150 ms on a real underrun and shrinks -100 ms after 20 s
  // without one, min 250 ms. Never change playbackRate.
  const LEAD_KEY = 'aurum-lead';
  const LEAD_START = 0.4;
  const LEAD_MIN = 0.25;
  const LEAD_MAX = 1.2;
  try { localStorage.removeItem(LEAD_KEY); } catch (e) {}
  let leadSec = LEAD_START;
  let lastUnderrunAt = 0;
  let underruns = 0;
  let rebuffers = 0;
  let bytesDown = 0, bytesUp = 0;
  let lastMsgAt = 0;          // last server message (stall detection)
  let expectAnswer = false;   // an answer is expected (prompt sent, turn not complete)
  let answerStartAt = 0;      // when the current answer's audio started arriving
  let answerAudioSec = 0;     // audio seconds received for the current answer
  let answerPlayedSec = 0;    // audio seconds actually played (for resume wording)
  let guideWords = '';        // output transcript of the current answer
  let stallTimer = null;
  let firstAudioAt = 0;       // first audio chunk received (diagnostics)
  let firstPlayedAt = 0;      // first audio chunk actually played (diagnostics)
  let answerTapAt = 0;        // Call/Answer tap time (diagnostics, set by call.js)
  let turnStartAt = 0;        // when the visitor's speech ended (turn diagnostics)
  let turnFirstAudioAt = 0;   // first reply audio after turnStartAt
  let turnToolMs = 0;         // tool execution time in this turn
  let turnStyle = 'story';    // 'brief' | 'story' for reply_len logging (19 Dec brief, Part C)
  let turnTool = null;        // last tool that set the reply style this turn
  let turnDroppedSec = 0;     // reply audio dropped locally (only after a server interrupt)
  let usedResumeHandle = false;
  // Weak-signal rate watch (item 1B): audio seconds received vs seconds passed
  // over a sliding 8 s window while an answer is active. Under 0.6x for 6 s
  // -> onWeakAudio callback (call.js switches to text).
  let rateWin = [];
  let weakSince = 0;
  let weakFired = false;
  let rateTimer = null;
  let rateActiveSince = 0;
  let onWeakAudioCb = null;
  function startRateWatch() {
    stopRateWatch();
    rateWin = []; weakSince = 0; weakFired = false; rateActiveSince = 0;
    rateTimer = setInterval(() => {
      if (!connected || weakFired) return;
      const now = Date.now();
      rateWin = rateWin.filter((x) => now - x.t <= 8000);
      // Only while an answer is actually expected or being spoken. `playing`
      // stays true after the first answer, so it must not keep this active
      // (it fired "weak signal" 8s after Hannah finished on a healthy link).
      const active = expectAnswer || lastState === 'speak';
      if (!active || !answerStartAt) { weakSince = 0; rateActiveSince = 0; return; }
      // Measure from the first audio chunk of this answer, not from the prompt:
      // generation latency before audio starts must not look like a weak link
      // (it fired "weak signal" on a healthy link during the greeting).
      if (rateActiveSince !== answerStartAt) { rateActiveSince = answerStartAt; weakSince = 0; }
      const span = Math.min(8000, now - answerStartAt);
      if (span < 4000 || answerAudioSec < 1.5) return;
      const sec = rateWin.reduce((a, x) => a + x.sec, 0);
      const ratio = sec / (span / 1000);
      if (ratio < 0.6) {
        if (!weakSince) weakSince = now;
        if (now - weakSince >= 6000) {
          weakFired = true;
          try { onWeakAudioCb && onWeakAudioCb({ ratio: Math.round(ratio * 100) / 100, audioSec: Math.round(sec * 10) / 10, spanSec: Math.round(span / 100) / 10 }); } catch (e) {}
        }
      } else weakSince = 0;
    }, 1000);
  }
  function stopRateWatch() {
    if (rateTimer) { clearInterval(rateTimer); rateTimer = null; }
  }
  let prebuffered = false;    // opening audio buffered while ringing (item 2b)
  let pendingChunks = [];     // chunks held until the pre-roll lead is buffered
  let pendingSec = 0;
  let playing = false;        // playback has started for the current answer
  let fadeTimer = null;
  let turnDone = false;       // turnComplete received for the reply being played
  let discardReply = false;   // drop the rest of this reply (mic button or server interrupt only)
  let replyWatch = null;
  let leadTimer = null;
  let fadedOut = false;

  function finishReply() {
    if (!playing) { turnDone = false; return; }
    playing = false;
    turnDone = false;
    playTime = 0;
    if (connected && !prebuffered) setState('listen');
    if (pendingEndCall) {
      pendingEndCall = false;
      try { onEndCallCb && onEndCallCb(); } catch (e) {}
    }
    tryRefresh();
  }
  function watchReply() {
    if (replyWatch) return;
    replyWatch = setInterval(() => {
      if (!turnDone) { clearInterval(replyWatch); replyWatch = null; return; }
      if (!audioCtx || audioCtx.currentTime >= playTime) {
        clearInterval(replyWatch); replyWatch = null;
        finishReply();
      }
    }, 100);
  }
  function startLeadWatch() {
    stopLeadWatch();
    lastUnderrunAt = Date.now();
    leadTimer = setInterval(() => {
      if (!connected) return;
      if (Date.now() - lastUnderrunAt >= 20000 && leadSec > LEAD_MIN) {
        leadSec = Math.max(LEAD_MIN, Math.round((leadSec - 0.1) * 100) / 100);
        lastUnderrunAt = Date.now();
      }
    }, 1000);
  }
  function stopLeadWatch() {
    if (leadTimer) { clearInterval(leadTimer); leadTimer = null; }
    if (replyWatch) { clearInterval(replyWatch); replyWatch = null; }
  }

  function fadeOutQuick() {
    if (!outGain || !audioCtx) return;
    try {
      const t = audioCtx.currentTime;
      outGain.gain.cancelScheduledValues(t);
      outGain.gain.setValueAtTime(outGain.gain.value, t);
      outGain.gain.linearRampToValueAtTime(0.0001, t + 0.015);
    } catch (e) {}
  }
  function fadeInQuick() {
    if (!outGain || !audioCtx) return;
    try {
      const t = audioCtx.currentTime;
      outGain.gain.cancelScheduledValues(t);
      outGain.gain.setValueAtTime(0.0001, t);
      outGain.gain.linearRampToValueAtTime(1, t + 0.03);
    } catch (e) {}
  }

  function scheduleChunk(f32, fresh) {
    const ctx = ensureCtx();
    const buf = ctx.createBuffer(1, f32.length, 24000);
    buf.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(outGain || ctx.destination);
    const now = ctx.currentTime;
    if (!fresh && playTime < now) {
      // Real underrun: a chunk of the SAME reply arrived after the previous
      // chunk finished playing. (A new reply goes through the pre-roll path
      // in playPcm, so it never lands here.)
      underruns++; rebuffers++;
      lastUnderrunAt = Date.now();
      fadeOutQuick();
      fadedOut = true;
      if (leadSec < LEAD_MAX) leadSec = Math.min(LEAD_MAX, Math.round((leadSec + 0.15) * 100) / 100);
      console.log(`[live] jitter underrun #${underruns}, lead now ${Math.round(leadSec * 1000)}ms`);
    }
    if (playTime < now + leadSec) playTime = now + leadSec;
    const startAt = Date.now() + Math.max(0, (playTime - now) * 1000);
    if (!firstPlayedAt && !prebuffered) firstPlayedAt = startAt;
    if (!turnFirstHeardAt && turnStartAt) { turnFirstHeardAt = startAt; turnHeardAt = startAt; }
    src.start(playTime);
    if (fadedOut && outGain && outGain.gain.value < 0.5) { fadeInQuick(); fadedOut = false; }
    playTime += buf.duration;
    answerPlayedSec += buf.duration;
    sources.push(src);
    src.onended = () => { sources = sources.filter((s) => s !== src); };
    setState('speak');
  }

  function flushPending() {
    const chunks = pendingChunks;
    pendingChunks = []; pendingSec = 0;
    turnDone = false;
    chunks.forEach((f32, i) => scheduleChunk(f32, i === 0));
    if (chunks.length) { playing = true; fadeInQuick(); }
  }

  function playPcm(b64) {
    const ctx = ensureCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const bytes = b64ToBytes(b64);
    bytesDown += bytes.length;
    const n = Math.floor(bytes.length / 2);
    if (!n) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
    const f32 = new Float32Array(n);
    for (let i = 0; i < n; i++) f32[i] = view.getInt16(i * 2, true) / 32768;
    if (!firstAudioAt) firstAudioAt = Date.now();
    if (turnStartAt && !turnFirstAudioAt) { turnFirstAudioAt = Date.now(); turnReplied = true; }
    if (!answerStartAt) { answerStartAt = Date.now(); answerAudioSec = 0; answerPlayedSec = 0; rateWin = []; }
    answerAudioSec += n / 24000;
    rateWin.push({ t: Date.now(), sec: n / 24000 });
    if (discardReply) { turnDroppedSec += n / 24000; return; }
    // Previous reply fully played? Then this is a new reply, not an underrun.
    if (playing && turnDone && ctx.currentTime >= playTime) finishReply();
    // Pre-roll: hold chunks until the lead is buffered, then start. While
    // ringing (prebuffered) hold everything until Answer flushes.
    if (!playing) {
      pendingChunks.push(f32);
      pendingSec += n / 24000;
      const elapsed = (Date.now() - answerStartAt) / 1000;
      const rate = elapsed > 0.2 ? answerAudioSec / elapsed : 99;
      const want = prebuffered ? Infinity : rate >= 1.3 ? 0.25 : rate >= 1.0 ? 0.6 : 2.5;
      // Hold until the larger of the adaptive pre-roll and the learned lead:
      // Math.min capped slow-rate answers at leadSec (0.8s) and caused underruns.
      if (!prebuffered && (pendingSec >= Math.max(want, leadSec) || pendingSec >= 2.5)) flushPending();
      return;
    }
    scheduleChunk(f32);
  }

  function stopPlayback() {
    clearTimeout(fadeTimer);
    for (const s of sources) { try { s.stop(); } catch (e) {} }
    sources = [];
    pendingChunks = []; pendingSec = 0;
    playing = false;
    turnDone = false;
    fadedOut = false;
    playTime = 0;
    try { if (outGain) outGain.gain.value = 1; } catch (e) {}
  }

  // Interrupt button (session 04 item 3): drop the rest of the current answer
  // until the next turnComplete/interrupted, clear buffered audio, listen.
  function interrupt() {
    turnInterrupted = true;
    discardReply = true;
    expectAnswer = false;
    disarmStallWatch();
    stopPlayback();
    if (connected && !prebuffered) setState('listen');
  }

  // Server barge-in (17 Dec night item 2): only the Live API's interrupted
  // message stops playback and flushes the queue. The app never cuts Hannah
  // off on its own — local mic loudness (her own voice leaking back, a
  // breath, a passing car) must not drop her reply.
  function serverInterrupt() {
    turnInterrupted = true;
    discardReply = true;
    expectAnswer = false;
    disarmStallWatch();
    stopPlayback();
    if (connected && !prebuffered) setState('listen');
  }

  // Underrun recovery: fade out, wait until 400ms is buffered, fade back in.
  function rebuffer() {
    if (!playing) return;
    rebuffers++;
    fadeOutQuick();
    playing = false;
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => { if (pendingSec >= 0.4) flushPending(); }, 450);
    console.log(`[live] rebuffer #${rebuffers} (underruns ${underruns})`);
  }

  function flushUser() {
    const t = userTextBuf.trim();
    userTextBuf = '';
    if (t) userTurnText = (userTurnText ? userTurnText + ' ' : '') + t;
    if (t && window.AurumUI?.pushMsg && !window.AurumUI.consumeTypedEcho?.(t)) window.AurumUI.pushMsg('u', t);
    // GDPR-SENSITIVE: visitor speech transcript (full mode only)
    if (t) try { window.AurumTelemetry?.log('transcript', { side: 'user' }, { text: t }); } catch (e) {}
    // Fragment: one or two words that don't fit the conversation (stray
    // background voice). Counted so call.js can suggest hold-to-talk.
    const words = t.split(/\s+/).filter(Boolean);
    if (t && words.length <= 2 && !/[?？]/.test(t)) {
      try { onFragmentCb && onFragmentCb(t); } catch (e) {}
    }
  }
  // Facts returned by tools but not yet spoken: marked told only when Hannah's
  // transcript actually uses them (so the nearby pool does not run dry).
  const offeredFacts = new Map();
  function offerFacts(list) {
    for (const g of list) if (g && g.id && g.fact) offeredFacts.set(g.id, g.fact);
    if (offeredFacts.size > 60) {
      const drop = offeredFacts.size - 60;
      let n = 0;
      for (const k of offeredFacts.keys()) { offeredFacts.delete(k); if (++n >= drop) break; }
    }
  }
  function markUsedFacts(text) {
    const F = window.AurumFacts;
    if (!F?.markTold || !text) return;
    const words = String(text).toLowerCase().match(/[a-z0-9']+/g) || [];
    if (!words.length) return;
    const set = new Set(words);
    for (const [id, fact] of [...offeredFacts]) {
      const fw = (String(fact).toLowerCase().match(/[a-z0-9']+/g) || []).filter((w) => w.length >= 4);
      if (!fw.length) continue;
      let hit = 0;
      for (const w of new Set(fw)) if (set.has(w)) hit++;
      if (hit / new Set(fw).size >= 0.4) { F.markTold(id); offeredFacts.delete(id); }
    }
  }
  function flushGuide() {
    const t = guideTextBuf.trim();
    guideTextBuf = '';
    if (t) markUsedFacts(t);
    if (t && window.AurumUI?.pushMsg) window.AurumUI.pushMsg('g', t);
    // GDPR-SENSITIVE: Hannah speech transcript (full mode only)
    if (t) try { window.AurumTelemetry?.log('transcript', { side: 'guide' }, { text: t }); } catch (e) {}
  }
  function scheduleFlush(which) {
    if (which === 'u') { clearTimeout(userFlushTimer); userFlushTimer = setTimeout(flushUser, 2500); }
    else { clearTimeout(guideFlushTimer); guideFlushTimer = setTimeout(flushGuide, 2500); }
  }

  // ---- Mic with client VAD gating (session 08 item 3) ----
  // Worklet sends 40ms packets with an RMS level. Main thread gates: send
  // only while speech is detected (adaptive noise floor from the first
  // second, 600ms hangover, 300ms pre-roll ring). Hybrid VAD: server auto-VAD
  // stays on; audioStreamEnd finalises the turn when gating stops.
  // Keepalive: the Live API closes sessions after 120s with no client
  // messages, so while gated off we send a silent packet every 20s.
  let vadFloor = 0.004;
  let vadCalibUntil = 0;
  let vadCalibSum = 0, vadCalibN = 0;
  let vadActive = false;
  let vadLastSpeechAt = 0;
  let vadStreamOpen = false;
  let vadPreRoll = [];
  let vadLastSendAt = 0;
  let micPackets = 0, micSent = 0;
  let vadBg = 0;            // background level: 10th percentile of window RMS over the last 10 s
  let vadBgWin = [];        // { t, rms } samples while Hannah is silent and the visitor is not speaking
  let vadThresholdUsed = 0; // last threshold used (logged per call)
  let micRmsSum = 0, micRmsN = 0, micRmsMax = 0; // mic level diagnostics
  let pttHeld = false;      // hold-to-talk: mic sends only while held
  let pttMode = false;      // noisy-place setting (store.ptt)
  let pttReleaseUntil = 0;  // keep sending 500 ms after release (last word)
  let pttCancel = false;    // pointercancel: keep sending until 1.5 s silence
  let pttLastSpeechAt = 0;
  let speechEndAt = 0;      // last 40 ms packet above the gate (visitor's real last word)
  let turnSpeechEndAt = 0;  // speechEndAt captured for the current turn
  let turnReplied = false;  // the model has started replying for this turn (item 4e)
  let turnHeardAt = 0;      // when Hannah's first audio of this turn actually plays
  let lastUsage = null;     // last usageMetadata token counts (context growth)
  let refreshTimer = null;  // planned session refresh (item 3)
  let refreshPending = null; // 'timer' | 'goAway' waiting for a natural pause
  let refreshPoll = null;
  let refreshing = false;
  let refreshReason = null;
  let refreshStartedAt = 0;
  let goAwayAt = 0;
  let lastRefresh = null;
  const REFRESH_AFTER_MS = 8 * 60 * 1000;
  const REFRESH_PAUSE_MS = 2000;

  function vadThreshold() {
    const speaking = lastState === 'speak';
    // Outdoors the old 0.002 floor sat below wind and traffic, so the gate
    // stayed open and Gemini had to find silence in street noise (17 Dec
    // item 2). Threshold = max(0.006, 3 x background), where background is
    // the rolling 10th percentile of window RMS over the last 10 s, learned
    // only while Hannah is silent and the visitor is not speaking.
    const base = Math.max(0.006, vadBg * 3);
    vadThresholdUsed = Math.min(base, 0.03);
    return vadThresholdUsed;
  }
  function updateVadBg(now) {
    vadBgWin = vadBgWin.filter((x) => now - x.t <= 10000);
    if (vadBgWin.length < 5) return;
    const sorted = vadBgWin.map((x) => x.rms).sort((a, b) => a - b);
    vadBg = sorted[Math.floor(sorted.length * 0.1)];
  }

  function sendMicPacket(bytes, keepalive) {
    if (!session || !connected) return;
    if (!sessionReady) {
      // Hold mic audio until setupComplete (17 Dec night item 4f): the first
      // half-second of the call was being sent before the session was ready.
      if (!keepalive) {
        preSetupMic.push(bytes);
        if (preSetupMic.length > 25) preSetupMic.shift();
      }
      return;
    }
    bytesUp += bytes.length;
    micSent++;
    if (traceWin) { traceWin.sentPkts++; traceWin.sentBytes += bytes.length; }
    lastSentAt = Date.now();
    try {
      session.sendRealtimeInput({ audio: { data: bytesToB64(bytes), mimeType: 'audio/pcm;rate=16000' } });
      if (keepalive) logSend('keepalive', { bytes: bytes.length });
    } catch (err) {}
  }

  function sendAudioStreamEnd(reason) {
    if (!session || !connected) return;
    if (!sessionReady) { pendingStreamEnd = reason; return; } // sent once setupComplete arrives
    try {
      session.sendRealtimeInput({ audioStreamEnd: true });
      lastAudioStreamEnd = { reason, at: Date.now() };
      logSend('audioStreamEnd', { reason });
    } catch (e) {}
  }

  function flushPreSetup() {
    if (!session || !connected || !sessionReady) return;
    // Greeting/prompt first so Hannah always speaks first (item 1f), then
    // any mic audio held during setup.
    const texts = pendingClientTexts;
    pendingClientTexts = [];
    for (const t of texts) sendClientContent(t);
    if (pendingRefreshSummary) {
      const summary = pendingRefreshSummary;
      pendingRefreshSummary = null;
      try {
        session.sendClientContent({ turns: [{ role: 'user', parts: [{ text: summary }] }], turnComplete: false });
        logSend('clientContent', { chars: summary.length, refresh: true });
      } catch (e) {}
    }
    const held = preSetupMic;
    preSetupMic = [];
    for (const b of held) sendMicPacket(b);
    if (pendingStreamEnd) {
      const reason = pendingStreamEnd;
      pendingStreamEnd = null;
      sendAudioStreamEnd(reason);
    }
  }

  function handleMicPacket(bytes, rms) {
    micPackets++;
    micRmsSum += rms; micRmsN++; if (rms > micRmsMax) micRmsMax = rms;
    lastMicRms = rms;
    if (traceWin) { traceWin.micPkts++; traceWin.micSum += rms; traceWin.micN++; if (rms > traceWin.micMax) traceWin.micMax = rms; }
    const now = Date.now();
    // Visitor activity for the idle check: mic level above a threshold for
    // 300 ms counts as an answer (a cough or "mm" counts).
    if (rms > 0.012) {
      if (!speechAboveSince) speechAboveSince = now;
      if (now - speechAboveSince >= 300) lastVisitorAt = now;
    } else speechAboveSince = 0;
    if (now < vadCalibUntil && lastState !== 'speak') {
      vadCalibSum += rms; vadCalibN++;
      if (vadCalibN >= 25) {
        // Cap the calibrated floor: a noisy room must not raise the gate
        // above a quiet visitor's voice.
        vadFloor = Math.min(0.003, Math.max(0.0015, vadCalibSum / vadCalibN));
        vadCalibUntil = 0;
      }
    }
    // Hold-to-talk: send while held, plus a 480 ms pre-roll ring on press
    // and 500 ms after release so the first and last words aren't lost.
    if (pttMode) {
      if (pttHeld) {
        if (!vadStreamOpen) {
          vadStreamOpen = true; vadActive = true; pttCancel = false;
          for (const p of vadPreRoll) sendMicPacket(p);
          vadPreRoll = [];
        }
        pttLastSpeechAt = now;
        sendMicPacket(bytes); vadLastSendAt = now;
        return;
      }
      if (pttCancel && vadStreamOpen) {
        // pointercancel (thumb moved / long press): don't stop — keep
        // sending until 1.5 s of silence, then end the turn.
        const thr = vadThreshold();
        if (rms > thr) { pttLastSpeechAt = now; sendMicPacket(bytes); vadLastSendAt = now; return; }
        if (now - pttLastSpeechAt < 1500) { sendMicPacket(bytes); vadLastSendAt = now; return; }
        vadStreamOpen = false; vadActive = false; pttCancel = false;
        sendAudioStreamEnd('ptt-cancel');
        turnStartAt = now; turnSpeechEndAt = speechEndAt || now; turnFirstAudioAt = 0; turnToolMs = 0; turnInterrupted = false; turnFirstHeardAt = 0; turnHeardAt = 0; turnReplied = false; turnStyle = 'story'; turnTool = null;
        return;
      }
      if (vadStreamOpen) {
        if (now < pttReleaseUntil) { sendMicPacket(bytes); vadLastSendAt = now; return; }
        vadStreamOpen = false; vadActive = false;
        sendAudioStreamEnd('ptt-release');
        turnStartAt = now; turnSpeechEndAt = speechEndAt || now; turnFirstAudioAt = 0; turnToolMs = 0; turnInterrupted = false; turnFirstHeardAt = 0; turnHeardAt = 0; turnReplied = false; turnStyle = 'story'; turnTool = null;
        return;
      }
      vadPreRoll.push(bytes);
      if (vadPreRoll.length > 12) vadPreRoll.shift();
      return;
    }
    if (FLAGS.gateOff) {
      // Debug-only: send the mic continuously (no client gate).
      if (!vadStreamOpen) { vadStreamOpen = true; vadActive = true; }
      vadLastSpeechAt = now;
      sendMicPacket(bytes); vadLastSendAt = now;
      return;
    }
    const thr = vadThreshold();
    const isSpeech = rms > thr;
    // Background estimate only while Hannah is silent and the visitor is not
    // speaking: her own voice leaking into the mic must not raise vadBg.
    if (!isSpeech && !vadActive && lastState !== 'speak') {
      vadBgWin.push({ t: now, rms });
      updateVadBg(now);
    }
    if (isSpeech) {
      speechEndAt = now;
      if (!vadActive) {
        vadActive = true;
        for (const p of vadPreRoll) sendMicPacket(p);
        vadPreRoll = [];
        vadStreamOpen = true;
        // No client-side barge-in (17 Dec night item 2): keep sending mic
        // audio while Hannah speaks so Gemini can hear a real interruption.
        // Only the server's interrupted message stops playback.
      }
      vadLastSpeechAt = now;
      sendMicPacket(bytes);
      vadLastSendAt = now;
      return;
    }
    if (vadActive) {
      // 1.0 s hangover (17 Dec item 2): long enough for a natural breath,
      // short enough that the gate closes and audioStreamEnd finalises the
      // turn at once instead of waiting for silence in street noise.
      if (now - vadLastSpeechAt < 1000) { sendMicPacket(bytes); vadLastSendAt = now; return; }
      vadActive = false;
      if (vadStreamOpen && session && connected) {
        vadStreamOpen = false;
        sendAudioStreamEnd('gate-close');
        // A gate close once the model has started replying (her own voice
        // leaking back, a breath) must not overwrite the turn's speech end
        // (17 Dec night item 4e): keep the gate close that started this turn.
        if (!turnReplied && !playing) {
          turnStartAt = now; turnSpeechEndAt = speechEndAt || now;
          turnFirstAudioAt = 0; turnToolMs = 0; turnInterrupted = false; turnFirstHeardAt = 0; turnHeardAt = 0; turnReplied = false; turnStyle = 'story'; turnTool = null;
        }
      }
      return;
    }
    // Not speaking: keep a 480ms pre-roll ring, send nothing (except keepalive).
    vadPreRoll.push(bytes);
    if (vadPreRoll.length > 12) vadPreRoll.shift();
    if (now - vadLastSendAt > 20000 && session && connected) {
      sendMicPacket(new Uint8Array(1280), true); // 40ms of silence
      vadLastSendAt = now;
    }
  }

  async function startMic() {
    if (micStream) return { ok: true };
    if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'mic-missing' };
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: FLAGS.aec, noiseSuppression: FLAGS.ns, autoGainControl: FLAGS.agc, channelCount: 1 }
      });
    } catch (e) {
      const n = e && e.name;
      return { ok: false, reason: (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') ? 'mic-denied' : 'mic-missing' };
    }
    logMicTrack('start');
    logOutputDevices();
    const ctx = ensureCtx();
    try {
      const code = `
        class PcmCapture extends AudioWorkletProcessor {
          constructor() {
            super();
            this.ratio = sampleRate / 16000;
            this.pos = 0;          // fractional read position across quanta
            this.acc = 0;          // sum of samples in the current step
            this.cnt = 0;          // samples in the current step
            this.out = new Int16Array(640);
            this.n = 0;
            this.sum = 0;
          }
          process(inputs) {
            const ch = inputs[0] && inputs[0][0];
            if (!ch || !ch.length) return true;
            const r = this.ratio;
            for (let i = 0; i < ch.length; i++) {
              this.acc += ch[i]; this.cnt++;
              this.pos += 1;
              if (this.pos >= r) {
                this.pos -= r;
                const v = Math.max(-1, Math.min(1, this.acc / this.cnt));
                this.acc = 0; this.cnt = 0;
                this.out[this.n++] = Math.round(v * 32767);
                this.sum += v * v;
                if (this.n === 640) {
                  const rms = Math.sqrt(this.sum / 640);
                  const buf = this.out.buffer;
                  this.port.postMessage({ buf, rms }, [buf]);
                  this.out = new Int16Array(640);
                  this.n = 0; this.sum = 0;
                }
              }
            }
            return true;
          }
        }
        registerProcessor('pcm-capture', PcmCapture);`;
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      micSource = ctx.createMediaStreamSource(micStream);
      workletNode = new AudioWorkletNode(ctx, 'pcm-capture');
      micSource.connect(workletNode);
      vadCalibUntil = Date.now() + 1000; vadCalibSum = 0; vadCalibN = 0;
      vadFloor = 0.004; vadBg = 0; vadBgWin = []; vadThresholdUsed = 0; speechEndAt = 0;
      micPackets = 0; micSent = 0; micRmsSum = 0; micRmsN = 0; micRmsMax = 0;
      vadActive = false; vadStreamOpen = false; vadPreRoll = []; vadLastSendAt = Date.now();
      pttMode = !!window.AurumStore?.ptt; pttHeld = false; pttCancel = false; pttReleaseUntil = 0;
      workletNode.port.onmessage = (e) => {
        if (!session || !connected) return;
        handleMicPacket(new Uint8Array(e.data.buf), e.data.rms || 0);
      };
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'mic-missing' };
    }
  }

  function stopMic() {
    detachMicTrack();
    try { workletNode && workletNode.disconnect(); } catch (e) {}
    try { micSource && micSource.disconnect(); } catch (e) {}
    try { micStream && micStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    workletNode = null; micSource = null; micStream = null;
  }

  // ---- App tools (function calling): shared list in data/hannah-tools.json ----
  let TOOLS = null;
  let toolsHash = null;
  let toolsCount = 0;
  let toolsPromise = null;
  async function loadTools() {
    if (TOOLS) return TOOLS;
    if (!toolsPromise) {
      toolsPromise = fetch('/data/hannah-tools.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (Array.isArray(j) && j[0]?.functionDeclarations?.length) {
            TOOLS = j;
            toolsCount = j[0].functionDeclarations.length;
            toolsHash = shortHash(JSON.stringify(j));
          }
          return TOOLS;
        })
        .catch(() => null)
        .finally(() => { toolsPromise = null; });
    }
    return toolsPromise;
  }

  // Forgiving landmark match (session 14 follow-up): exact, aliases, includes,
  // then word overlap with a little typo tolerance. Misses return the 3 closest.
  const PLACE_ALIASES = {
    abbey: 'Bath Abbey', crescent: 'Royal Crescent', baths: 'Roman Baths', circus: 'The Circus',
    pump: 'The Pump Room', 'pump room': 'The Pump Room', thermae: 'Thermae Bath Spa',
    'roman baths': 'Roman Baths', 'bath abbey': 'Bath Abbey', 'royal crescent': 'Royal Crescent'
  };
  const PLACE_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'at', 'in', 'on', 'to', 'st', 'saint']);
  function normPlace(s) {
    return String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ').replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function placeTokens(s) { return normPlace(s).split(' ').filter((w) => w && !PLACE_STOP.has(w)); }
  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  function tokenClose(a, b) {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 4) return false;
    return lev(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1);
  }
  function placeScore(query, name) {
    const qt = placeTokens(query), nt = placeTokens(name);
    if (!qt.length || !nt.length) return 0;
    const hit = qt.filter((q) => nt.some((n) => tokenClose(q, n))).length;
    const nHit = nt.filter((n) => qt.some((q) => tokenClose(q, n))).length;
    return (hit / qt.length) * 0.75 + (nHit / nt.length) * 0.25;
  }
  // Words that name a different KIND of place. A query with one the landmark's
  // name lacks is not that landmark: "Bath Spa University" is not Thermae Bath
  // Spa, "The Circus Restaurant" is not The Circus (review A8). Museum,
  // theatre, gardens etc. are left out: they are often part of a name.
  const OTHER_KIND = new Set(['university', 'uni', 'college', 'school', 'restaurant', 'cafe', 'coffee', 'pub', 'inn', 'bar', 'hotel', 'hostel',
    'mill', 'shop', 'store', 'hospital', 'surgery', 'pharmacy', 'chemist', 'carpark', 'parking', 'apartment', 'apartments', 'cinema', 'gym', 'supermarket']);
  function kindConflict(query, name) {
    const nt = placeTokens(name);
    return placeTokens(query.replace(/car park/gi, 'carpark').replace(/caf[eé]/gi, 'cafe')).some((w) => OTHER_KIND.has(w) && !nt.some((n) => tokenClose(w, n)));
  }
  // Fuzzy matching is for typos ("Royal Cresent"), so every meaningful word
  // of the query must be close to a word of the name: "Bath Spa University"
  // must not become the University of Bath (review A8).
  const PLACE_FILLER = new Set(['please', 'take', 'me', 'us', 'go', 'get', 'show', 'way', 'there', 'number', 'no', 'near', 'nearest', 'place', 'want', 'like', 'see', 'visit']);
  function allWordsClose(query, name) {
    const nt = placeTokens(name);
    return placeTokens(query).filter((w) => !PLACE_FILLER.has(w) && !/^\d+$/.test(w)).every((w) => nt.some((n) => tokenClose(w, n)));
  }
  function findPlaceMatch(name) {
    const M = window.AurumMap;
    const all = M?.S || [];
    const raw = String(name || '').trim();
    if (!M || !raw) return { place: null, closest: [] };
    const low = raw.toLowerCase();
    const nq = normPlace(raw);
    let hit = all.find((s) => s.n.toLowerCase() === low) || all.find((s) => normPlace(s.n) === nq);
    if (!hit) {
      const alias = PLACE_ALIASES[nq] || PLACE_ALIASES[low];
      if (alias) hit = all.find((s) => normPlace(s.n) === normPlace(alias));
    }
    // "Take me back to the station" / "Bath Spa station" → the railway station,
    // checked before the loose matches (review C1).
    if (!hit && M.isStationQuery?.(raw) && M.byId?.[M.STATION_ID]) return { place: M.byId[M.STATION_ID], closest: [] };
    if (!hit && nq.length >= 3) {
      hit = all.find((s) => { const n = normPlace(s.n); return n && (nq.includes(n) || n.includes(nq)) && !kindConflict(raw, s.n); });
    }
    if (!hit) {
      const scored = all.map((s) => ({ s, sc: placeScore(raw, s.n) })).filter((x) => x.sc >= 0.6 && !kindConflict(raw, x.s.n) && allWordsClose(raw, x.s.n))
        .sort((a, b) => b.sc - a.sc || a.s.n.length - b.s.n.length);
      if (scored.length) hit = scored[0].s;
    }
    if (hit) return { place: hit, closest: [] };
    const closest = all.map((s) => ({ s, sc: placeScore(raw, s.n) }))
      .sort((a, b) => b.sc - a.sc || a.s.n.length - b.s.n.length).slice(0, 3).map((x) => x.s.n);
    return { place: null, closest };
  }
  function findPlaceByName(name) { return findPlaceMatch(name).place; }
  // show_walk's start, by voice. The model has no geocoder, so its lat/lng for
  // an address is a guess (review B8). Accept only what the app can place:
  // a named start, a guide place, or the visitor's real position.
  function resolveVoiceStart(start) {
    const M = window.AurumMap;
    if (!M) return null;
    const label = String(typeof start === 'string' ? start : start?.label || '').trim();
    const q = label.toLowerCase();
    if (q) {
      const named = (M.STARTS || []).find((s) => q.includes(s.id) || q.includes(s.label.toLowerCase()) || (s.kind === 'parkride' && q.includes(s.label.split(' ')[0].toLowerCase())));
      if (named) return { id: named.id, label: named.label, lat: named.lat, lng: named.lng, kind: named.kind };
      if (M.isStationQuery?.(label)) { const st = M.startById?.('station'); if (st) return { id: st.id, label: st.label, lat: st.lat, lng: st.lng, kind: st.kind }; }
      if (/\b(here|my (location|position)|where (i|we) am|where (i|we) are|current (location|position))\b/.test(q) && M.gpsFixed && M.me) return { id: 'here', label: 'Where you are now', lat: M.me.lat, lng: M.me.lng, kind: 'here' };
      const place = findPlaceMatch(label).place;
      if (place && place.id !== M.STATION_ID) return { id: place.id, label: place.n, lat: place.lat, lng: place.lng, kind: 'place' };
    }
    // Coordinates only when they are the visitor's own position (from the context).
    const lat = Number(start?.lat), lng = Number(start?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && M.gpsFixed && M.me && M.dist(M.me, { lat, lng }) < 80) return { id: 'here', label: 'Where you are now', lat: M.me.lat, lng: M.me.lng, kind: 'here' };
    return null;
  }
  function logPlaceMiss(tool, query, closest) {
    // GDPR-SENSITIVE: the visitor's own words (place they asked for), in the sensitive field only (review D4)
    try { window.AurumTelemetry?.log('place-miss', { tool, closest }, { query: String(query || '').slice(0, 80) }); } catch (e) {}
  }
  function findVenueByName(name) {
    const Vv = window.AurumVenues;
    if (!Vv?.ready?.() || !name) return null;
    return Vv.findByName ? Vv.findByName(name) : null;
  }

  // Live surroundings for get_my_surroundings: fresh GPS (the context position
  // is captured once at call start and goes stale while walking).
  function bearingDeg(a, b) {
    const r = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  function compass8(deg) {
    return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8];
  }
  function bathTimeOfDay(d) {
    const M = window.AurumMap;
    const x = M?.londonDate ? M.londonDate(d) : d;
    const h = x.getHours() + x.getMinutes() / 60;
    if (h < 11) return 'morning (coffee or breakfast time)';
    if (h < 14.5) return 'lunchtime';
    if (h < 17) return 'afternoon (coffee or afternoon tea time)';
    return 'evening (dinner time)';
  }

  function surroundings() {
    const M = window.AurumMap;
    if (!M) return { ok: false, error: 'Map not ready.' };
    try { M.refreshPosition?.(); } catch (e) {}
    const me = M.me || { lat: 0, lng: 0 };
    const heading = M.gpsHeading != null ? Math.round(M.gpsHeading) : null;
    const nearest = (M.S || [])
      .map((s) => ({ n: s.n, d: Math.round(M.dist(me, s)), brg: bearingDeg(me, s) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map((x) => {
        let rel = '';
        if (heading != null) {
          let diff = ((x.brg - heading + 540) % 360) - 180;
          rel = Math.abs(diff) <= 45 ? ' ahead of you' : diff > 45 && diff <= 135 ? ' on your right' : diff < -45 && diff >= -135 ? ' on your left' : ' behind you';
        }
        return `${x.n} — ${x.d} m ${compass8(x.brg)}${rel}`;
      });
    let walkInfo = 'No walk selected.';
    const t = M.trail;
    if (t) {
      const leg = M.walk?.leg ?? 0;
      const total = t.stops.length;
      const next = leg < total ? M.byId[t.stops[leg]] : null;
      let toGo = null;
      if (next) {
        const curLeg = t.legs?.[leg];
        toGo = curLeg ? Math.max(0, Math.round(curLeg.len - (M.walk?.d || 0))) : Math.round(M.dist(me, next));
      }
      walkInfo = `Walk "${t.title}": stop ${Math.min(leg + 1, total)} of ${total}` +
        (next ? `, next stop ${next.n}${toGo != null ? `, about ${toGo} m to go` : ''}` : ', walk finished') +
        (M.walk?.run ? ', currently walking' : ', paused');
    }
    let nearbyFacts = [];
    try {
      const F = window.AurumFacts;
      const UI = window.AurumUI;
      if (F?.ready?.()) {
        const near = F.nearby(me, { radiusM: 120, limit: 8, theme: UI?.getTheme?.() || 'surprise', heading });
        offerFacts(near);
        nearbyFacts = near
          .map((g) => `${g.title} — ${g.distM} m: ${g.fact}${g.confidence === 'legend' ? ' [legend — tell as a story]' : ''}${g.verified === false ? ' [unverified — medium confidence, do not stress exact dates/numbers]' : ''}${g.changeable ? ' [changeable — add "check before you go"]' : ''}`);
      }
    } catch (e) {}
    return {
      ok: true,
      position: `${me.lat.toFixed(5)}, ${me.lng.toFixed(5)}`,
      gpsFixed: !!M.gpsFixed,
      accuracyM: M.gpsAccuracy != null ? Math.round(M.gpsAccuracy) : null,
      headingDeg: heading,
      headingCompass: heading != null ? compass8(heading) : null,
      nearestPlaces: nearest,
      nearbyFacts,
      walk: walkInfo,
      localTime: M.hm ? M.hm(M.nowDate()) : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timeOfDay: bathTimeOfDay(M.nowDate ? M.nowDate() : new Date())
    };
  }

  const nearbyCache = new Map();
  async function runTool(name, args, opts = {}) {
    const via = opts.via === 'chat' ? 'chat' : 'voice';
    const M = window.AurumMap;
    const UI = window.AurumUI;
    const t0 = Date.now();
    let result;
    try {
      result = await (async () => {
      if (name === 'show_walk') {
        const ids = [];
        const missing = [];
        let breakVenue = null;
        let breakAfter = null;
        for (const n of (args.stops || [])) {
          const s = findPlaceByName(n);
          if (s && !ids.includes(s.id)) { ids.push(s.id); continue; }
          if (s) continue;
          const v = findVenueByName(n);
          if (v) { if (!breakVenue) breakVenue = v; continue; }
          missing.push(n);
        }
        if (args.break_venue) {
          const v = findVenueByName(args.break_venue);
          if (!v) return { ok: false, error: `No venue called "${args.break_venue}". Call find_food for real venues and offer the visitor a choice.` };
          breakVenue = v;
        }
        if (!ids.length) {
          const closest = [...new Set(missing.flatMap((n) => findPlaceMatch(n).closest))].slice(0, 3);
          logPlaceMiss('show_walk', (args.stops || []).join(', '), closest);
          return { ok: false, error: `No recognised places in that list. Closest names in the guide: ${closest.join(', ')}. Offer these to the visitor.`, closest };
        }
        if (args.break_after) {
          const ba = String(args.break_after).toLowerCase().trim();
          if (ba === 'end') breakAfter = ids.length - 1;
          else {
            const idx = ids.findIndex((id) => M.byId[id]?.n.toLowerCase() === ba || M.byId[id]?.n.toLowerCase().includes(ba));
            if (idx >= 0) breakAfter = idx;
          }
        }
        const endWith = ['coffee', 'food', 'wine'].includes(args.end_with) ? args.end_with : null;
        const brKind = breakVenue ? null : (args.br || endWith || null);
        if (endWith && breakAfter == null) breakAfter = ids.length - 1;
        // Session 13: planning ahead — start point, date, time and loop.
        let planStart = null;
        if (args.start) {
          planStart = resolveVoiceStart(args.start);
          if (!planStart) return { ok: false, error: 'I can only start a walk from Bath Spa station, Bath bus station, Bath Abbey, a Park & Ride, a place in the guide, or where the visitor is now. I cannot look up a hotel or street address by voice: ask them to use Plan a walk in the menu, where they can search the address, or pick one of those starts.' };
        }
        const plan = (args.date || args.time || planStart) ? { date: args.date || null, time: args.time || null, start: planStart } : null;
        const loop = args.loop != null ? !!args.loop : (plan ? M.defaultLoop(planStart) : undefined);
        const ok = await M.applyTrail({
          title: args.title || 'Your walk', stops: ids, br: brKind,
          venueId: breakVenue?.id || null, brAfter: breakAfter,
          brMinutes: args.break_minutes || null, requireOpen: !!breakVenue,
          budgetMin: args.duration_minutes || null, gentle: !!args.step_free, withChildren: !!args.with_children,
          source: via, requestedVenue: breakVenue?.n || null,
          plan, loop
        }, true, { replace: true });
        if (!ok) return { ok: false, error: M.lastApplyError || 'Could not draw that walk.' };
        try { UI?.status?.(); } catch (e) {}
        const t = M.trail;
        const it = M.itinerary ? M.itinerary() : null;
        const displayed = (t?.stops || ids).map((id) => M.byId[id]?.n || id);
        // applyTrail silently filters edge-zone and steep stops; report every
        // dropped stop in `missing` with the reason (17 Dec log).
        for (const id of ids) {
          if ((t?.stops || []).includes(id)) continue;
          const s = M.byId[id];
          const why = s?.zone === 'edge' ? 'outside the walkable centre' : (args.step_free && s?.steep) ? 'too steep for step-free' : 'not on this walk';
          missing.push(`${s?.n || id} (${why})`);
        }
        const result = {
          ok: missing.length === 0,
          title: t?.title || args.title,
          displayed,
          missing,
          totalMinutes: it?.totals.totalMinutes ?? t?.mins,
          endsAt: it?.totals.endsAt,
          walkMinutes: it?.totals.walkMinutes,
          itinerary: it ? it.rows.map((r) => r.type === 'walk'
            ? `${r.minutes} min walk, ${r.metres} m to ${r.to}`
            : r.type === 'stop'
              ? `about ${r.arrive} ${r.name} — ${r.minutes} min there`
              : `about ${r.arrive} ${r.name} — ${r.kind === 'afternoon_tea' ? 'afternoon tea' : r.kind}, ${r.minutes} min, ${r.hoursToday}`) : [],
          warnings: []
        };
        if (t?.venue) result.break = { name: t.venue.n, arrives: t.brArrive ? M.hm(t.brArrive) : null, minutes: t.brMinutes, hoursToday: t.brHoursText || 'hours not known' };
        if (t?.loop) result.loop = { backToStart: true, returnMin: t.returnMin || 0, start: t.startLabel || 'the start' };
        if (t?.plan) result.plan = { date: t.plan.date || null, time: t.plan.time || null, start: t.plan.start?.label || null };
        if (missing.length) result.note = `NOT added: ${missing.join(', ')}. Tell the visitor which places weren't added and offer alternatives.`;
        return result;
      }
      if (name === 'guide_to_place') {
        const m = findPlaceMatch(args.place);
        const s = m.place;
        if (!s) {
          // A café, pub or restaurant from the venue list: route to the venue
          // itself (review A2).
          const v = findVenueByName(args.place);
          if (v && v.lat != null) {
            const res = await M.startDetour('food', { id: v.id, name: v.n, lat: v.lat, lng: v.lng, kind: (v.kinds || [])[0] || 'cafe', venueId: v.id });
            if (!res.ok) return { ok: false, error: res.error || 'Could not plan a route there.' };
            try { UI?.status?.(); } catch (e) {}
            const vm = M.dist && M.walkMin && M.me ? Math.max(1, Math.round(M.walkMin(M.dist(M.me, v) * 1.3))) : null;
            return { ok: true, style: 'brief', brief: vm ? `${v.n}, about ${vm} min walk` : v.n, destination: v.n, walkMin: vm, venue: true };
          }
          logPlaceMiss('guide_to_place', args.place, m.closest);
          return { ok: false, error: `Place not recognised. Closest names in the guide: ${m.closest.join(', ')}. Offer these to the visitor.`, closest: m.closest };
        }
        const ok = await M.guideTo(s.id);
        if (!ok) return { ok: false, error: 'Could not plan a route there.' };
        // Start the walk so GPS arrivals ring on the way (17 Dec log: arrival
        // triggers never fired on guide_to_place walks).
        if (!M.walk.run) M.continueWalk();
        try { UI?.status?.(); } catch (e) {}
        // 19 Dec brief, Part B: practical requests get a ready short line.
        const mins = M.dist && M.walkMin && M.me ? Math.max(1, Math.round(M.walkMin(M.dist(M.me, s)) * (s.steep ? 1.25 : 1))) : null;
        const far = M.dist && M.me && M.dist(M.me, s) > (M.FAR_WALK_M || 5000);
        return { ok: true, style: 'brief', brief: far ? `${s.n}, ${M.distLabel ? M.distLabel(s) : 'not nearby'}` : (mins ? `${s.n}, ${mins} min walk` : s.n), destination: s.n, walkMin: far ? null : mins, route: (M.trail?.stops || []).map((id) => M.byId[id]?.n || id) };
      }
      if (name === 'open_place') {
        const m = findPlaceMatch(args.place);
        const s = m.place;
        if (s) { UI?.openStop?.(s, false, via); return { ok: true, style: 'story', opened: s.n }; }
        // Also open VENUE cards (cafés, restaurants) — links to reviews online.
        const Vv = window.AurumVenues;
        const low = String(args.place || '').toLowerCase().trim();
        const v = Vv?.ready?.() ? Vv.all().find((x) => x.n.toLowerCase() === low)
          || Vv.all().find((x) => x.n.toLowerCase().includes(low) || low.includes(x.n.toLowerCase())) : null;
        if (v) { UI?.openVenue?.(v, false, via); return { ok: true, style: 'story', opened: v.n, venue: true }; }
        logPlaceMiss('open_place', args.place, m.closest);
        return { ok: false, error: `Place not recognised. Closest names in the guide: ${m.closest.join(', ')}. Offer these to the visitor.`, closest: m.closest };
      }
      if (name === 'open_in_maps') {
        const q = String(args.query || '').trim();
        if (!q) return { ok: false, error: 'No place given.' };
        const url = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q + ' Bath');
        try { window.open(url, '_blank', 'noopener'); } catch (e) {}
        return { ok: true, style: 'brief', brief: `Opened Maps for ${q}`, openedInMaps: q, url };
      }
      if (name === 'clear_walk') {
        UI?.endWalkAndClear?.(via);
        return { ok: true, cleared: true };
      }
      if (name === 'get_my_surroundings') {
        return surroundings();
      }
      if (name === 'search_facts') {
        const F = window.AurumFacts;
        if (!F?.ready?.()) return { ok: false, error: 'Facts database still loading. Answer from the landmark stories you have, and say you are not sure of specifics.' };
        try { M.refreshPosition?.(); } catch (e) {}
        const hits = F.search(args.query || '', { nearMe: !!args.near_me, me: M.me, theme: UI?.getTheme?.() || 'surprise', limit: 5 });
        offerFacts(hits);
        return {
          ok: true,
          results: hits.map((h) => `${h.title}${h.distM != null ? ` (${h.distM} m away)` : ''}: ${h.fact}${h.confidence === 'legend' ? ' [legend — tell as a story]' : ''}${h.verified === false ? ' [unverified — medium confidence, do not stress exact dates/numbers]' : ''}${h.changeable ? ' [changeable — add "check before you go"]' : ''}`),
          note: hits.length ? 'Use ONLY these facts for specifics. If the visitor asks for more detail than this, say you do not have it rather than inventing.' : 'No facts found for that. Say so honestly and offer the nearest facts from get_my_surroundings instead. Never invent.'
        };
      }
      if (name === 'find_food') {
        const Vv = window.AurumVenues;
        if (!Vv?.ready?.()) return { ok: false, error: 'Venue list still loading. Say you are not sure and suggest asking again in a moment.' };
        try { M.refreshPosition?.(); } catch (e) {}
        const now = M.nowDate ? M.nowDate() : new Date();
        const tod = bathTimeOfDay(now);
        const kind = ['cafe', 'lunch', 'dinner', 'afternoon_tea'].includes(args.kind) ? args.kind
          : /evening/.test(tod) ? 'dinner' : /lunchtime/.test(tod) ? 'lunch' : 'cafe';
        const band = ['£', '££', '£££'].includes(args.band) ? args.band : null;
        // Where and when the food is wanted, shared by both branches below:
        // with a filter or band, "on the walk" and arrival-time hours used to be
        // ignored (review A9).
        const onWalk = args.near === 'on_walk' && M.trail;
        let anchor = M.me;
        if (args.near === 'next_stop' && M.trail) {
          const nx = M.byId[M.trail.stops[M.walk?.leg ?? 0]];
          if (nx) anchor = nx;
        } else if (args.near === 'end_of_walk' && M.trail) {
          const last = M.byId[M.trail.stops[M.trail.stops.length - 1]];
          if (last) anchor = last;
        }
        // Expected arrival at the break: on the walk use the itinerary time;
        // otherwise now + walking time to the anchor.
        let arrival = now;
        if (onWalk) {
          const t = M.trail;
          const i = Math.min(t.brAfter >= 0 ? t.brAfter : Math.floor((t.stops.length - 1) / 2), t.stops.length - 1);
          if (t.arrivals && t.arrivals[i]) arrival = t.arrivals[i];
        } else if (anchor && anchor !== M.me) {
          arrival = new Date(now.getTime() + Math.max(1, Math.round((M.dist(M.me, anchor) * 1.3) / 60)) * 60000);
        }
        // Fix 4: filters via AurumAmenities.findFood (including missing-one-filter fallback and visitor needs).
        const A = window.AurumAmenities;
        const UI = window.AurumUI;
        if (A?.findFood && (args.filters?.length || args.good_for || args.open_now || args.band)) {
          const f = {};
          for (const x of (args.filters || [])) {
            const k = String(x).toLowerCase().trim();
            if (['vegan', 'vegetarian', 'gluten_free', 'dogs', 'kids', 'step_free', 'outdoor', 'quick', 'open_now'].includes(k)) f[k] = true;
            else if (k === 'band' || k === '£' || k === '££' || k === '£££') f.band = k === 'band' ? '£' : k;
          }
          if (args.good_for) {
            const g = String(args.good_for).toLowerCase();
            if (g === 'vegan') f.vegan = true;
            if (g === 'veggie' || g === 'vegetarian') f.vegetarian = true;
            if (['kids', 'quick', 'outdoor'].includes(g)) f[g] = true;
          }
          if (args.open_now) f.open_now = true;
          if (band) f.band = band;
          Object.assign(f, UI?.needsFilters?.() || {});
          // On the walk: search around the stop before the break.
          let from = anchor;
          if (onWalk) {
            const t = M.trail;
            const bi = Math.min(t.brAfter >= 0 ? t.brAfter : Math.floor((t.stops.length - 1) / 2), t.stops.length - 1);
            from = M.byId[t.stops[bi]] || anchor;
          }
          const res = await A.findFood(kind, f, from, arrival);
          const nearMinF = Math.min(...[...res.results, ...res.near].map((r) => r.walkMin || 0).filter(Boolean), Infinity);
          const farF = !onWalk && from === M.me && Number.isFinite(nearMinF) && nearMinF > 12;
          const farNoteF = farF ? ` IMPORTANT: the nearest match is about ${nearMinF} minutes away. Say Hannah's list only covers central Bath, then offer open_in_maps for food nearby.` : '';
          for (const r of [...res.results, ...res.near].slice(0, 5)) nearbyCache.set(r.id, { id: r.id, name: r.name, lat: r.lat, lng: r.lng, kind: 'food', venueId: r.id });
          const briefOf = (rows) => rows.length === 1
            ? `${rows[0].name}, ${M.distLabel ? M.distLabel(rows[0]) : `${rows[0].walkMin} min walk`}`
            : `${rows.length === 2 ? 'Two' : 'Three'} close by: ${rows.map((r) => `${r.name}, ${M.distLabel ? M.distLabel(r, { short: true }) : `${r.walkMin} min`}`).join('; ')}. Which one?`;
          if (res.exact) {
            const top = res.results.slice(0, 3);
            return { ok: true, style: 'brief', brief: briefOf(top), kind, exact: true, far: farF, arrival: M.hm ? M.hm(arrival) : null, ids: top.map((r) => ({ id: r.id, name: r.name })), venues: top.map((r) => `${r.name} (${r.band || '££'}${r.partner ? ', Partner' : ''}, ${M.distLabel ? M.distLabel(r) : `about ${r.walkMin} min walk`}): ${r.note} Hours: ${r.hoursText}`), note: 'Describe venues only from this. Never give ratings or review quotes. Partners may be mentioned first but never as "best". Mention hours only when the place closes within 30 minutes, with "last time I checked".' + farNoteF };
          }
          const nearTop = res.near.slice(0, 3);
          return { ok: true, style: 'brief', brief: briefOf(nearTop), kind, exact: false, far: farF, arrival: M.hm ? M.hm(arrival) : null, ids: nearTop.map((r) => ({ id: r.id, name: r.name })), venues: nearTop.map((r) => `${r.name} (${r.band || '££'}, ${M.distLabel ? M.distLabel(r) : `about ${r.walkMin} min walk`}): ${r.note} · missing: ${r.missing.join(', ')}`), note: 'No exact match nearby. Say so, then offer these nearest places that miss only one filter, saying which one (e.g. "Dogs welcome · vegan options not known").' + farNoteF };
        }
        try { M.revealVenues?.(); } catch (e) {}
        const wantKind = kind === 'afternoon_tea' ? 'cafe' : kind;
        let pool = Vv.all().filter((v) => (v.kinds || []).includes(wantKind));
        if (kind === 'afternoon_tea') pool = pool.filter((v) => /afternoon tea/i.test(v.cuisine || '') || /afternoon tea/i.test(v.d || ''));
        else if (kind === 'cafe' && !(M.isTeaTime && M.isTeaTime(arrival))) pool = pool.filter((v) => !(M.isTeaOnly && M.isTeaOnly(v)));
        if (band) { const b = pool.filter((v) => (v.band || '££') === band); if (b.length) pool = b; }
        if (args.good_for) pool = pool.filter((v) => (v.goodFor || []).includes(String(args.good_for).toLowerCase()));
        if (args.open_now) pool = pool.filter((v) => Vv.openNow(v) !== false);
        // Visitor needs ("I'm coeliac", "vegan", dog, step-free) apply to every
        // food pick, not only filtered ones (review A1).
        const needF = UI?.needsFilters?.() || {};
        let needsNote = '';
        if (Object.keys(needF).length && A?.venueMatches) {
          const suits = pool.filter((v) => A.venueMatches(v, needF, arrival));
          if (suits.length) pool = suits;
          else needsNote = ` None of these is known to suit the visitor's needs (${Object.keys(needF).join(', ').replace(/_/g, ' ')}). Say so plainly and suggest asking staff before ordering.`;
        }
        // Open at expected arrival ranks above hours not known; closed ranks last.
        const openRank = (v) => { const o = Vv.openAt ? Vv.openAt(v, arrival) : Vv.openNow(v); return o === true ? 0 : o === null ? 1 : 2; };
        const detourOf = (v) => {
          if (!onWalk) return M.dist(anchor, v);
          const t = M.trail;
          const i = Math.min(t.brAfter >= 0 ? t.brAfter : Math.floor((t.stops.length - 1) / 2), t.stops.length - 1);
          const prev = M.byId[t.stops[i]];
          const next = i + 1 < t.stops.length ? M.byId[t.stops[i + 1]] : null;
          return next ? M.dist(prev, v) + M.dist(v, next) - M.dist(prev, next) : M.dist(prev, v);
        };
        const ranked = pool.map((v) => ({ v, d: detourOf(v), or: openRank(v) }))
          .sort((a, b) => (a.or - b.or) || (a.v.partner === b.v.partner ? a.d - b.d : a.v.partner ? -1 : 1))
          .slice(0, 3);
        // Minutes at 60 m/min x 1.3 for straight-line distances, said as "about".
        const mins = (d) => Math.max(1, Math.round((d * 1.3) / 60));
        const nearestMin = ranked.length ? mins(ranked[0].d) : 0;
        for (const { v } of ranked) nearbyCache.set(v.id, { id: v.id, name: v.n, lat: v.lat, lng: v.lng, kind: 'food', venueId: v.id });
        const far = !onWalk && nearestMin > 12;
        const farNote = far
          ? ` IMPORTANT: the nearest place in Hannah's list is about ${nearestMin} minutes away — too far to walk for food. Do NOT list or recommend these venues as if they were nearby. Say plainly that Hannah's list only covers central Bath and there is nothing close to the visitor's current position in it, then offer to open a maps search for food nearby (call open_in_maps with "restaurants near me" or the kind asked for).`
          : '';
        const briefFood = ranked.length === 1
          ? `${ranked[0].v.n}, ${M.distLabel ? M.distLabel(ranked[0].v) : `${mins(ranked[0].d)} min walk`}`
          : ranked.length ? `${ranked.length === 2 ? 'Two' : 'Three'} close by: ${ranked.map(({ v, d }) => `${v.n}, ${M.distLabel ? M.distLabel(v, { short: true }) : `${mins(d)} min`}`).join('; ')}. Which one?` : '';
        return {
          ok: true,
          style: 'brief',
          brief: briefFood,
          far,
          nearestMin,
          arrival: M.hm ? M.hm(arrival) : null,
          timeOfDay: tod,
          ids: ranked.map(({ v }) => ({ id: v.id, name: v.n })),
          venues: ranked.map(({ v, d }) => {
            const h = Vv.hoursAt ? Vv.hoursAt(v, arrival) : { text: Vv.hoursText(v) };
            return `${v.n} (${v.band || '££'}${v.partner ? ', Partner' : ''}, ${onWalk ? `about ${mins(d)} min detour` : (M.distLabel ? M.distLabel(v) : `about ${mins(d)} min walk`)}): ${v.d} Hours: ${h.text}`;
          }),
          note: (ranked.length ? 'Describe venues only from this. Never give ratings or review quotes. Partners may be mentioned first but never as "best". To guide the visitor to one, call go_to_nearby with its id from ids.' : 'No venues match. Say so honestly and offer the nearest alternatives without inventing.') + needsNote + farNote
        };
      }
      if (name === 'find_nearby') {
        const A = window.AurumAmenities;
        if (!A?.ready?.()) return { ok: false, error: 'Amenities list still loading. Say you are not sure and suggest asking again in a moment.' };
        try { M.refreshPosition?.(); } catch (e) {}
        const kind = A.normKind(args.kind);
        if (!kind) return { ok: false, error: 'Unknown kind. Use one of: toilet, food, coffee, cash, pharmacy, water, shelter, getting_back, help.' };
        const filters = {};
        for (const f of (args.filters || [])) {
          const k = String(f).toLowerCase().trim();
          if (['accessible', 'baby_change', 'changing_places', 'free', 'vegan', 'vegetarian', 'gluten_free', 'dogs', 'kids', 'step_free', 'outdoor', 'quick', 'open_now'].includes(k)) filters[k] = true;
          else if (k === 'band' || k === '£' || k === '££' || k === '£££') filters.band = k === 'band' ? '£' : k;
        }
        // Visitor needs remembered for this visit (B3).
        const UI = window.AurumUI;
        if (kind === 'toilets') Object.assign(filters, UI?.toiletNeedsFilters?.() || {});
        if (kind === 'food' || kind === 'coffee') Object.assign(filters, UI?.needsFilters?.() || {});
        const max = Math.max(1, Math.min(6, Number(args.max) || 3));
        const now = M.nowDate ? M.nowDate() : new Date();
        let rows;
        if (kind === 'food' || kind === 'coffee') {
          const res = await A.findFood(kind, filters, M.me, now);
          rows = res.exact ? res.results : res.near;
          if (!res.exact && rows.length) {
            const top = rows.slice(0, max);
            return { ok: true, style: 'brief', brief: top.length === 1 ? `${top[0].name}, ${M.distLabel ? M.distLabel(top[0]) : `${top[0].walkMin} min walk`}` : `${top.length === 2 ? 'Two' : 'Three'} close by: ${top.map((r) => `${r.name}, ${M.distLabel ? M.distLabel(r, { short: true }) : `${r.walkMin} min`}`).join('; ')}. Which one?`, kind, exact: false, results: top.map((r) => ({ id: r.id, name: r.name, walkMin: r.walkMin, hours: r.hoursText, missing: r.missing, tags: r.tags })), note: 'No exact match nearby. Say so, then offer these nearest places that miss only one filter, saying which one (e.g. "Dogs welcome · vegan options not known").' };
          }
        } else {
          rows = await A.find(kind, filters, M.me, now);
        }
        if (kind === 'help') {
          return { ok: true, style: 'brief', kind, results: rows.slice(0, max).map((r) => ({ id: r.id, name: r.name, walkMin: r.walkMin, note: r.note })), note: 'Emergency: say to call 999 first — never delay that. Urgent but not an emergency: NHS 111. Give the nearest police station or A&E (Royal United Hospital) only if asked. If it is far, say so and suggest a taxi.' };
        }
        if (!rows.length) {
          try { window.AurumTelemetry?.log('nearby_gap', { kind, filters }); } catch (e) {}
          try { window.AurumTelemetry?.log('nearby', { kind, filters, via, results: 0, chosenRank: null, walkMin: null, mode: null, addedMin: 0, noneOpen: true }); } catch (e) {}
          if (kind === 'toilets') {
            const pubs = (window.AurumVenues?.ready?.() ? window.AurumVenues.all() : []).filter((v) => (v.kinds || []).includes('dinner') && /pub/i.test(v.cuisine || '')).map((v) => ({ v, d: M.dist(M.me, v) })).sort((a, b) => a.d - b.d)[0];
            return { ok: true, style: 'brief', kind, results: [], noneOpen: true, note: 'Nothing I know of is open near here right now. Say so plainly. As advice only, you may suggest the nearest pub: ' + (pubs ? pubs.v.n + ' — pubs will usually let you use theirs if you ask.' : 'pubs will usually let you use theirs if you ask.') + ' No route unless the visitor asks.' };
          }
          return { ok: true, style: 'brief', kind, results: [], noneOpen: true, note: 'Nothing found nearby. Say so honestly and offer open_in_maps.' };
        }
        const top = rows.slice(0, max);
        for (const r of rows) nearbyCache.set(r.id, { ...r, kind });
        let autoGo = null;
        if ((kind === 'toilets' || kind === 'food' || kind === 'coffee') && args.autoGo) {
          const r = top[0];
          const res = await M.startDetour(kind === 'toilets' ? 'toilet' : kind, r);
          if (res.ok) {
            try { window.AurumUI?.cacheDetourClip?.({ name: r.name, kind }); } catch (e) {}
            autoGo = { started: true, name: r.name, walkMin: r.walkMin, addedMin: res.addedMin || 0, next: res.next?.n || null, warnings: res.warnings || [] };
            try { window.AurumTelemetry?.log('nearby', { kind, filters, via, results: rows.length, chosenRank: 0, walkMin: r.walkMin, mode: 'detour', addedMin: res.addedMin || 0, noneOpen: false }); } catch (e) {}
            try { window.AurumTelemetry?.log('detour', { action: 'start', kind: kind === 'toilets' ? 'toilet' : kind, pauseSec: 0 }); } catch (e) {}
          }
        }
        const briefNearby = top.length === 1
          ? `${top[0].name}, ${M.distLabel ? M.distLabel(top[0]) : `${top[0].walkMin} min walk`}`
          : `${top.length === 2 ? 'Two' : 'Three'} close by: ${top.map((r) => `${r.name}, ${M.distLabel ? M.distLabel(r, { short: true }) : `${r.walkMin} min`}`).join('; ')}. Which one?`;
        return {
          ok: true,
          style: 'brief',
          brief: briefNearby,
          kind,
          autoGo,
          results: top.map((r) => ({ id: r.id, name: r.name, walkMin: r.walkMin, openNow: r.openNow, closesAt: r.closesAt, hours: r.hoursText, fee: r.fee, access: r.access, tags: r.tags, note: r.note, status: r.status, checkedDate: r.checkedDate })),
          note: 'Answer in 1 or 2 sentences: the name, the minutes, one useful note. Use only what this returns. Say "last time I checked" for hours, fees, dog and diet details. Never invent a place, opening time or fee. For status to_check say "should have", not "has". For allergies/coeliac never say a place or dish is safe: "They list gluten-free options. Tell the staff you\'re coeliac and ask about cross-contamination."'
        };
      }
      if (name === 'go_to_nearby') {
        const A = window.AurumAmenities;
        if (!A?.ready?.()) return { ok: false, error: 'Amenities list still loading.' };
        const id = String(args.id || '');
        const mode = ['detour', 'replace_next', 'end_walk'].includes(args.mode) ? args.mode : 'detour';
        // Fix 5: look the id up in the last results cache first; only if missing,
        // search without walking times (straight-line only).
        let found = nearbyCache.get(id) || null, foundKind = found?.kind || null;
        if (!found) {
          for (const k of ['toilets', 'cash', 'pharmacy', 'water', 'shelter', 'getting_back', 'help']) {
            const rows = await A.find(k, {}, M.me, M.nowDate ? M.nowDate() : new Date());
            const r = rows.find((x) => x.id === id);
            if (r) { found = r; foundKind = k; break; }
          }
        }
        if (!found) {
          const v = window.AurumVenues?.ready?.() ? window.AurumVenues.all().find((x) => x.id === id) : null;
          if (v) { found = { id: v.id, name: v.n, lat: v.lat, lng: v.lng, kind: (v.kinds || [])[0] || 'cafe', venueId: v.id }; foundKind = 'food'; }
        }
        if (!found) return { ok: false, error: 'Place not found. Use an id from find_nearby or find_food.' };
        if (mode === 'end_walk') {
          UI?.endWalkAndClear?.(via, { silent: true });
          const res = await M.startDetour(foundKind, found);
          return res.ok ? { ok: true, mode, name: found.name } : { ok: false, error: res.error || 'Could not route there.' };
        }
        if (mode === 'replace_next' && M.trail && M.walk.leg < M.trail.stops.length) {
          const prevTrail = M.trail;
          const prevLeg = M.walk.leg, prevRun = M.walk.run, prevStarted = M.walk.startedAt || 0;
          const prevSkipped = new Set(M.skipped || []);
          const stops = prevTrail.stops.slice();
          stops[prevLeg] = '__detour__';
          const prevById = M.byId.__detour__;
          M.byId.__detour__ = { id: '__detour__', n: found.name, lat: found.lat, lng: found.lng, t: ['detour'], m: 0, p: 0, a: 'detour', s: '', zone: 'centre', layer: 1, detour: true };
          const ok = await M.applyTrail({ title: prevTrail.title, stops, fixed: 1, noReverse: true, preset: prevTrail.preset ? 1 : 0, edited: true, venueId: prevTrail.venue?.id || null, brAfter: prevTrail.brAfter, brMinutes: prevTrail.brMinutes }, true);
          if (!ok) { if (prevById) M.byId.__detour__ = prevById; else delete M.byId.__detour__; return { ok: false, error: 'Could not replace the next stop.' }; }
          M.trail.origin = prevTrail.origin || M.trail.origin;
          M.walk.leg = prevLeg;
          M.walk.run = prevRun;
          M.walk.startedAt = prevStarted;
          if (M.skipped) { M.skipped.clear(); prevSkipped.forEach((i) => { const id = prevTrail.stops[i]; const ni = M.trail.stops.indexOf(id); if (ni >= 0 && ni < M.walk.leg) M.skipped.add(ni); }); }
          M.setDetour?.({ kind: foundKind, id: found.id, name: found.name, lat: found.lat, lng: found.lng, dwellMin: M.detourDwellFor ? M.detourDwellFor(foundKind, found) : 5, stopIndex: prevLeg, arrived: false, pausedAt: 0, oneOff: false });
          M.setDetour?.({ kind: foundKind, id: found.id, name: found.name, lat: found.lat, lng: found.lng, dwellMin: M.detourDwellFor ? M.detourDwellFor(foundKind, found) : 5, stopIndex: prevLeg, arrived: false, pausedAt: 0, oneOff: false });
          M.setDetour?.({ kind: foundKind, id: found.id, name: found.name, lat: found.lat, lng: found.lng, dwellMin: M.detourDwellFor ? M.detourDwellFor(foundKind, found) : 5, stopIndex: prevLeg, arrived: false, pausedAt: 0, oneOff: false });
          M.setDetour?.({ kind: foundKind, id: found.id, name: found.name, lat: found.lat, lng: found.lng, dwellMin: M.detourDwellFor ? M.detourDwellFor(foundKind, found) : 5, stopIndex: prevLeg, arrived: false, pausedAt: 0, oneOff: false });
          M.drawRoute?.(); M.drawPins?.(); M.saveWalk?.();
          return { ok: true, mode, name: found.name };
        }
        const res = await M.startDetour(foundKind, found);
        if (!res.ok) return { ok: false, error: res.error || 'Could not start the detour.' };
        try { window.AurumTelemetry?.log('detour', { action: 'start', kind: foundKind, pauseSec: 0 }); } catch (e) {}
        return { ok: true, style: 'brief', brief: `${found.name}, ${M.distLabel ? M.distLabel(found) : `${found.walkMin} min walk`}`, mode: 'detour', name: found.name, walkMin: found.walkMin, addedMin: res.addedMin || 0, next: res.next?.n || null, warnings: res.warnings || [] };
      }
      if (name === 'set_needs') {
        const UI = window.AurumUI;
        if (!UI?.setNeeds) return { ok: false, error: 'Needs not available.' };
        const list = UI.setNeeds(args.needs || []);
        return { ok: true, needs: list, note: 'Remembered for this visit. Use them for food, coffee and toilet picks.' };
      }
      if (name === 'clear_needs') {
        const UI = window.AurumUI;
        if (!UI?.clearNeeds) return { ok: false, error: 'Needs not available.' };
        UI.clearNeeds();
        return { ok: true, needs: [] };
      }
      if (name === 'set_theme') {
        const ok = UI?.setTheme?.(args.theme);
        return ok ? { ok: true, theme: UI.themeName(args.theme) } : { ok: false, error: 'Unknown theme. Use one of: surprise, roman-waters, georgian, austen, famous, hidden, legends-screen.' };
      }
      if (name === 'end_call') {
        pendingEndCall = true;
        return { ok: true, ending: true };
      }
      if (name === 'next_direction') {
        const r = window.AurumNav?.currentInstruction?.();
        if (!r) return { ok: false, error: 'No walk is active. Offer to start one or open Maps.' };
        return r;
      }
      if (name === 'remove_stop') {
        if (!M?.trail) return { ok: false, error: 'No walk is active.' };
        const q = String(args.name || '').toLowerCase().trim();
        if (!q) return { ok: false, error: 'Say which stop to remove.' };
        const t = M.trail;
        // Break venue first (café / meal), then stops with the forgiving landmark match.
        const v = findVenueByName(args.name);
        if (v && t.venue && t.venue.id === v.id) {
          const snap = await M.removeStop('break');
          if (!snap) return { ok: false, error: 'Could not remove the break.' };
          UI?.refreshStopList?.();
          try { window.AurumTelemetry?.log('walk_edit', { action: 'remove', stop: v.n, via, stopsLeft: M.trail.stops.length }); } catch (e) {}
          return { ok: true, removed: v.n, kind: 'break', stops: M.trail.stops.map((id) => M.byId[id]?.n), stopsNow: UI?.walkStopsLine?.() || '', note: 'Say the change in one short line, e.g. "Done, I\'ve taken the break off the walk."' };
        }
        let idx = -1;
        const exact = t.stops.findIndex((id) => M.byId[id]?.n.toLowerCase() === q);
        if (exact >= 0) idx = exact;
        if (idx < 0) {
          const hit = findPlaceByName(args.name);
          if (hit) idx = t.stops.indexOf(hit.id);
        }
        if (idx < 0) {
          idx = t.stops.findIndex((id) => {
            const n = M.byId[id]?.n.toLowerCase() || '';
            return n.includes(q) || q.includes(n.replace(/^the /, ''));
          });
        }
        if (idx < 0) return { ok: false, error: `"${args.name}" is not on the walk. Stops: ${t.stops.map((id) => M.byId[id]?.n).join(', ')}.` };
        if (idx < M.walk.leg) return { ok: false, error: `${M.byId[t.stops[idx]]?.n} has already been visited and can't be removed.` };
        const name = M.byId[t.stops[idx]]?.n || '';
        const snap = await M.removeStop(idx);
        if (!snap) return { ok: false, error: 'Could not remove that stop.' };
        if (snap.last) {
          await (UI?.finishWalkEarly || UI?.endWalkAndClear)?.('last_stop_removed');
          return { ok: true, removed: name, ended: true, stops: [], stopsNow: '', note: 'Say the change in one short line, e.g. "Done, I\'ve taken it off and ended the walk."' };
        }
        UI?.refreshStopList?.();
        try { window.AurumTelemetry?.log('walk_edit', { action: 'remove', stop: name, via, stopsLeft: M.trail.stops.length }); } catch (e) {}
        return { ok: true, removed: name, stops: M.trail.stops.map((id) => M.byId[id]?.n), stopsNow: UI?.walkStopsLine?.() || '', note: 'Say the change in one short line, e.g. "Done, I\'ve taken it off the walk." Never mention the removed stop again.' };
      }
      if (name === 'move_stop' || name === 'reorder_stops') {
        if (!M?.trail) return { ok: false, error: 'No walk is active.' };
        const t = M.trail;
        const nameOf = (id) => M.byId[id]?.n || id;
        // The break (café) is a row like any other: "the café", "the break",
        // or the venue's own name all resolve to its position after brAfter.
        const isBreakWord = (low) => /\b(caf|coffee|break|lunch|dinner|tea|meal|restaurant|pub)/.test(low.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
        const findIdx = (q) => {
          const low = String(q || '').toLowerCase().trim();
          if (!low) return -1;
          if (t.venue && (isBreakWord(low) || (findVenueByName(q) && findVenueByName(q).id === t.venue.id))) return t.brAfter;
          const exact = t.stops.findIndex((id) => nameOf(id).toLowerCase() === low);
          if (exact >= 0) return exact;
          const hit = findPlaceByName(q);
          if (hit) { const i = t.stops.indexOf(hit.id); if (i >= 0) return i; }
          return t.stops.findIndex((id) => { const n = nameOf(id).toLowerCase(); return n.includes(low) || low.includes(n.replace(/^the /, '')); });
        };
        const isBreakRef = (q) => {
          const low = String(q || '').toLowerCase().trim();
          if (!t.venue || !low) return false;
          if (isBreakWord(low)) return true;
          const v = findVenueByName(q);
          return !!(v && v.id === t.venue.id);
        };
        const before = M.itinerary ? M.itinerary() : null;
        let from = -1, to = -1;
        if (name === 'move_stop') {
          const movingBreak = isBreakRef(args.name);
          from = findIdx(args.name);
          if (from < 0) return { ok: false, error: `"${args.name}" is not on the walk. Stops: ${t.stops.map(nameOf).join(', ')}.` };
          if (args.before != null) { const b = findIdx(args.before); if (b < 0) return { ok: false, error: `"${args.before}" is not on the walk.` }; to = b > from ? b - 1 : b; }
          else if (args.after != null) { const a = findIdx(args.after); if (a < 0) return { ok: false, error: `"${args.after}" is not on the walk.` }; to = a < from ? a + 1 : a; }
          else if (args.position != null) {
            const p = String(args.position).toLowerCase();
            if (p === 'start' || p === 'first') to = 0;
            else if (p === 'end' || p === 'last') to = t.stops.length - 1;
            else { const n = parseInt(p, 10); if (!isNaN(n)) to = Math.max(0, Math.min(t.stops.length - 1, n - 1)); }
          }
          if (to < 0) return { ok: false, error: 'Say where to move it: before or after which stop, or start/end.' };
          if (movingBreak) {
            const snap = await M.moveBreak(to);
            if (!snap) return { ok: false, error: 'The break can\'t move there.' };
            const after = M.itinerary ? M.itinerary() : null;
            const warns = M.walkWarnings ? M.walkWarnings().map((w) => w.text) : [];
            try { window.AurumTelemetry?.log('walk_edit', { action: 'reorder', via, fromIndex: from, toIndex: to, minutesBefore: before?.totals.totalMinutes ?? null, minutesAfter: after?.totals.totalMinutes ?? null, kmBefore: before ? Math.round(before.totals.metres / 100) / 10 : null, kmAfter: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns }); } catch (e) {}
            UI?.refreshStopList?.();
            return { ok: true, moved: t.venue.n, position: to + 1, order: M.trail.stops.map(nameOf), totalMinutes: after?.totals.totalMinutes, km: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns, note: 'Say the change in one short sentence, e.g. "Done. The break is now after the Circus."' };
          }
        } else {
          const order = Array.isArray(args.order) ? args.order : [];
          if (order.length < 2) return { ok: false, error: 'Give at least two stop names in the new order.' };
          const idxs = order.map(findIdx);
          if (idxs.some((i) => i < 0)) return { ok: false, error: `Some names are not on the walk. Stops: ${t.stops.map(nameOf).join(', ')}.` };
          // Reorder the named stops among their own positions, keeping the rest.
          const positions = idxs.slice().sort((a, b) => a - b);
          const newStops = t.stops.slice();
          positions.forEach((pos, k) => { newStops[pos] = t.stops[idxs[k]]; });
          const snap = await M.editTrail(newStops, { venueId: t.venue?.id || null, brAfter: t.brAfter, brMinutes: t.brMinutes });
          if (!snap) return { ok: false, error: 'Could not reorder the stops.' };
          const after = M.itinerary ? M.itinerary() : null;
          const warns = M.walkWarnings ? M.walkWarnings().map((w) => w.text) : [];
          try { window.AurumTelemetry?.log('walk_edit', { action: 'reorder', via, minutesBefore: before?.totals.totalMinutes ?? null, minutesAfter: after?.totals.totalMinutes ?? null, kmBefore: before ? Math.round(before.totals.metres / 100) / 10 : null, kmAfter: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns }); } catch (e) {}
          UI?.refreshStopList?.();
          return { ok: true, order: M.trail.stops.map(nameOf), totalMinutes: after?.totals.totalMinutes, km: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns, note: 'Say the new order in one short sentence, e.g. "Done. The Circus is now third. The walk\'s about 1 hour 45 now."' };
        }
        const movedName = nameOf(t.stops[from]);
        const snap = await M.reorderStop(from, to);
        if (!snap) return { ok: false, error: 'That stop can\'t move — visited and current stops stay where they are.' };
        const after = M.itinerary ? M.itinerary() : null;
        const warns = M.walkWarnings ? M.walkWarnings().map((w) => w.text) : [];
        try { window.AurumTelemetry?.log('walk_edit', { action: 'reorder', via, fromIndex: from, toIndex: to, minutesBefore: before?.totals.totalMinutes ?? null, minutesAfter: after?.totals.totalMinutes ?? null, kmBefore: before ? Math.round(before.totals.metres / 100) / 10 : null, kmAfter: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns }); } catch (e) {}
        UI?.refreshStopList?.();
        return { ok: true, moved: movedName, position: to + 1, order: M.trail.stops.map(nameOf), totalMinutes: after?.totals.totalMinutes, km: after ? Math.round(after.totals.metres / 100) / 10 : null, warnings: warns, note: 'Say the change in one short sentence, e.g. "Done. The Circus is now third. The walk\'s about 1 hour 45 now."' };
      }
      if (name === 'save_walk') {
        if (!M?.trail) return { ok: false, error: 'No walk is active to save.' };
        const Sv = window.AurumSaved;
        if (!Sv) return { ok: false, error: 'Saving is not available.' };
        const w = Sv.fromTrail(M.trail, { name: args.name || null, needs: UI?.getNeeds?.() || null });
        const saved = await Sv.save(w);
        Sv.setActive(saved.id);
        const pack = await Sv.offlinePack(saved, M.trail);
        Sv.log('save', { offline: pack.status, sizeKB: pack.sizeKB });
        UI?.refreshSaved?.();
        return { ok: true, saved: saved.name, id: saved.id, offline: pack.status, sizeKB: pack.sizeKB, note: 'Say it is saved in Saved walks on this phone, in one short sentence.' };
      }
      if (name === 'list_walks') {
        const D = window.AURUM_DATA || {};
        const PRE = D.PRE || [];
        const S = D.S || [];
        const nameOf = (id) => (S.find((s) => s.id === id) || M?.byId?.[id] || {}).n || id;
        const walks = PRE.map((p) => ({ title: p.title, minutes: p.mins || null, stops: (p.stops || []).map(nameOf) }));
        return { ok: true, walks, note: 'Read out a few titles with their stops and minutes. If the visitor picks one, call show_walk with those stops in that order.' };
      }
      if (name === 'skip_stop') {
        if (!M?.trail) return { ok: false, error: 'No walk is active.' };
        if (M.walk.leg >= M.trail.stops.length) return { ok: false, error: 'The walk is finished.' };
        const snap = await M.skipCurrent();
        if (!snap) return { ok: false, error: 'Could not skip that stop.' };
        UI?.refreshStopList?.();
        try { window.AurumTelemetry?.log('walk_edit', { action: 'skip', stop: snap.name, via, stopsLeft: M.trail.stops.length }); } catch (e) {}
        const next = M.walk.leg < M.trail.stops.length ? M.byId[M.trail.stops[M.walk.leg]]?.n : null;
        if (!next) {
          await (UI?.finishWalkEarly || UI?.endWalkAndClear)?.('last_stop_removed');
          return { ok: true, skipped: snap.name, next: null, ended: true, stopsNow: '', note: 'Say the change in one short line, e.g. "Done, we\'ll skip that one — that was the last stop, so the walk is finished."' };
        }
        return { ok: true, skipped: snap.name, next, stopsNow: UI?.walkStopsLine?.() || '', note: 'Say the change in one short line, e.g. "Done, we\'ll skip that one."' };
      }
      if (name === 'walk_control') {
        const action = String(args.action || '');
        if (!M?.trail) return { ok: false, error: 'No walk is active.' };
        if (action === 'pause') {
          if (M.walk.run) M.toggleWalk();
          return { ok: true, action, running: !!M.walk.run };
        }
        if (action === 'resume') {
          if (!M.walk.run) M.continueWalk();
          return { ok: true, action, running: !!M.walk.run };
        }
        if (action === 'skip_next') {
          const leg = M.walk.leg;
          if (leg >= M.trail.stops.length) return { ok: false, error: 'The walk is finished.' };
          // Same path as the Skip button: re-routes from here, keeps the break
          // and the times right (review B6).
          const snap = await M.skipCurrent();
          if (!snap) return { ok: false, error: 'Could not skip that stop.' };
          const skippedName = snap.name;
          UI?.refreshStopList?.(); UI?.renderTrail?.(); UI?.status?.();
          const next = M.walk.leg < M.trail.stops.length ? M.byId[M.trail.stops[M.walk.leg]]?.n : null;
          if (!next) {
            await (UI?.finishWalkEarly || UI?.endWalkAndClear)?.('last_stop_removed');
            return { ok: true, action, skipped: skippedName, next: null, ended: true };
          }
          return { ok: true, action, skipped: skippedName, next };
        }
        if (action === 'reroute_from_here') {
          const ok = await M.rerouteFromHere();
          return ok ? { ok: true, action } : { ok: false, error: 'Could not re-route from here.' };
        }
        if (action === 'end_walk') {
          UI?.endWalkAndClear?.(via);
          return { ok: true, action };
        }
        if (action === 'set_loop') {
          // No value means "make it a loop": toggling turned a loop off when the
          // visitor asked for one (review A7).
          const want = args.loop != null ? args.loop !== false && args.loop !== 'false' : true;
          const ok = await M.setLoop(want);
          if (!ok) return { ok: false, error: 'Could not change the route type.' };
          UI?.refreshStopList?.();
          return { ok: true, action, loop: !!M.trail.loop, returnMin: M.trail.returnMin || 0, note: M.trail.loop ? 'Say it now comes back to the start, in one short sentence.' : 'Say it is now one way, in one short sentence.' };
        }
        if (action === 'next_stop_info') {
          const leg = M.walk.leg;
          if (leg >= M.trail.stops.length) return { ok: true, action, finished: true };
          const s = M.byId[M.trail.stops[leg]];
          const L = M.trail.legs?.[leg];
          const left = L ? Math.max(0, Math.round(L.len - (M.walk.d || 0))) : Math.round(M.dist(M.me, s));
          const mins = Math.max(1, Math.round(M.walkMin(left) * (s.steep ? 1.25 : 1)));
          const far = M.dist && M.me && M.dist(M.me, s) > (M.FAR_WALK_M || 5000);
          return { ok: true, action, next: s.n, metres: left, minutes: far ? null : mins, stopOf: `${leg + 1} of ${M.trail.stops.length}` };
        }
        return { ok: false, error: 'Unknown walk_control action.' };
      }
      return { ok: false, error: 'Unknown tool' };
      })();
    } catch (e) {
      result = { ok: false, error: String(e && e.message || e) };
    }
    const ok = !!(result && result.ok !== false);
    // GDPR-SENSITIVE: tool name, arguments and result (full mode only)
    try { window.AurumTelemetry?.log('tool', { tool: name, via, ok, ms: Date.now() - t0 }, { args: args || {}, result }); } catch (e) {}
    try {
      const tr = window.AurumToolTrace || (window.AurumToolTrace = []);
      tr.push({ t: Date.now(), via, name, args: args || {}, ok, error: ok ? null : (result?.error || 'error') });
      if (tr.length > 20) tr.shift();
      window.AurumUI?.renderDebug?.();
    } catch (e) {}
    return result;
  }

  async function handleToolCall(tc) {
    console.log('[live] toolCall received:', JSON.stringify(tc).slice(0, 400));
    if (!session || !tc?.functionCalls?.length) return;
    const functionResponses = [];
    for (const fc of tc.functionCalls) {
      const tt0 = Date.now();
      toolRunning++;
      let result;
      try { result = await runTool(fc.name, fc.args || {}, { via: 'voice' }); }
      finally { toolRunning = Math.max(0, toolRunning - 1); }
      turnToolMs += Date.now() - tt0;
      if (result && (result.style === 'brief' || result.style === 'story')) { turnStyle = result.style; turnTool = fc.name; }
      functionResponses.push({ name: fc.name, id: fc.id, response: { result, scheduling: 'INTERRUPT' } });
    }
    try {
      session.sendToolResponse({ functionResponses });
      logSend('toolResponse', { tools: functionResponses.map((r) => r.name) });
      // A tool response means the model is about to answer (item 1g).
      expectAnswer = true;
      armStallWatch();
    } catch (e) {}
  }

  // ---- Token prefetch (session 08 item 2a) ----
  // Tokens are single-use with a 10-min new-session window (live-token.js).
  // Prefetch one ahead of time so connect() skips the token round trip.
  let prefetchedToken = null; // { token, model, at }
  let tokenInFlight = null;   // shared in-flight request (prefetch + connect reuse it)
  let tokenAbort = null;      // abort controller for the current token request
  const TOKEN_TIMEOUT_MS = 6000;

  function fetchToken() {
    if (tokenInFlight) return tokenInFlight;
    const ctrl = new AbortController();
    tokenAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), TOKEN_TIMEOUT_MS);
    const lang = window.AurumStore?.lang || 'en';
    tokenInFlight = (async () => {
      try {
        const t0 = Date.now();
        const r = await fetch('/api/live-token', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lang })
        });
        if (!r.ok) {
          let code = '';
          try { code = (await r.json()).error || ''; } catch (e) {}
          const reason = r.status === 429 || code === 'quota' || code === 'busy' ? 'quota' : 'token';
          lastConnectError = { message: 'token ' + r.status + ' ' + (code || ''), code: r.status };
          console.log(`[live] token failed: ${r.status} ${code || ''} -> ${reason}`);
          return { ok: false, reason };
        }
        const j = await r.json();
        if (!j.token) return { ok: false, reason: 'token' };
        prefetchedToken = { token: j.token, model: j.model, languageCode: j.languageCode || 'en-GB', setupHash: j.setupHash || null, lang, at: Date.now() };
        console.log(`[live] token fetched in ${Date.now() - t0}ms (${prefetchedToken.languageCode})`);
        return { ok: true, token: prefetchedToken };
      } catch (e) {
        lastConnectError = { message: String(e && e.message || e).slice(0, 200), code: e?.name || null };
        return { ok: false, reason: 'network' };
      }
      finally { clearTimeout(timer); tokenInFlight = null; tokenAbort = null; }
    })();
    return tokenInFlight;
  }
  function abortToken() {
    try { tokenAbort && tokenAbort.abort(); } catch (e) {}
    tokenAbort = null; tokenInFlight = null;
  }
  async function prefetchToken() {
    const lang = window.AurumStore?.lang || 'en';
    if (prefetchedToken && prefetchedToken.lang === lang && Date.now() - prefetchedToken.at < 8 * 60 * 1000) return { ok: true, token: prefetchedToken };
    return fetchToken();
  }
  function takeToken() {
    const lang = window.AurumStore?.lang || 'en';
    if (prefetchedToken && prefetchedToken.lang === lang && Date.now() - prefetchedToken.at < 9 * 60 * 1000) {
      const t = prefetchedToken;
      prefetchedToken = null;
      return t;
    }
    prefetchedToken = null;
    return null;
  }

  let connectStartedAt = 0;
  let reconnects = 0;
  let dropTimes = []; // recent drop timestamps (weak-signal notice, item 10)

  function noteDrop() {
    const now = Date.now();
    dropTimes = dropTimes.filter((t) => now - t < 2 * 60 * 1000);
    dropTimes.push(now);
    try { window.AurumUI?.onSignalDrop?.(dropTimes.length); } catch (e) {}
  }

  // Stall watch (17 Dec night item 1g): only armed once the server has shown
  // it heard the visitor (inputTranscription) or is running a tool
  // (toolResponse). audioStreamEnd alone is not "answer expected" — the app
  // sends it after any noise and Gemini will often rightly say nothing.
  function armStallWatch() {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      if (!wantConnected || !connected) return;
      if (expectAnswer && Date.now() - lastMsgAt > 6000) {
        console.log('[live] stall: no server message for 6s while answer expected — reconnecting');
        noteDrop();
        try { session && session.close(); } catch (e) {}
        connected = false; connecting = false;
        scheduleReconnect(true);
      }
    }, 6500);
  }
  function disarmStallWatch() {
    clearTimeout(stallTimer); stallTimer = null;
  }

  function makeCallbacks(gen, opts) {
    const live = () => gen === connGen || (pendingGen && gen === pendingGen);
    return {
      onopen: () => {
        if (!live()) return;
        connected = true; connecting = false;
        lastMsgAt = Date.now();
        wsOpenMs = Date.now() - connectStartedAt;
        console.log(`[live] ws open in ${wsOpenMs}ms`);
        try { window.dispatchEvent(new CustomEvent('aurum-live-connected')); } catch (e) {}
        if (!prebuffered && !opts.refresh) setState('listen');
        armRefreshTimer();
        // Resume mid-answer after a drop: continue, don't restart (item 5).
        if (!opts.fresh && resumePromptPending) {
          resumePromptPending = false;
          const words = guideWords.trim().split(/\s+/).filter(Boolean).slice(-12).join(' ');
          if (words) {
            sendClientContent(`You were cut off after: "${words}". Carry on from there in a sentence or two — do not restart.`);
          }
        }
      },
      onmessage: (msg) => {
        if (!live()) return;
        try {
          lastMsgAt = Date.now();
          if (msg.setupComplete) {
            sessionReady = true;
            readyGen = gen;
            setupMs = connectStartedAt ? Date.now() - connectStartedAt : null;
            logSrv('setupComplete', { setupMs }, null, true);
            flushPreSetup();
            return;
          }
          if (msg.toolCall) { logSrv('toolCall', { calls: (msg.toolCall.functionCalls || []).map((c) => c.name) }); handleToolCall(msg.toolCall); return; }
          if (msg.toolCallCancellation) logSrv('toolCallCancellation', {});
          if (msg.usageMetadata) {
            const u = msg.usageMetadata;
            lastUsage = { promptTokens: u.promptTokenCount ?? null, responseTokens: u.responseTokenCount ?? null, totalTokens: u.totalTokenCount ?? null };
            logSrv('usageMetadata', lastUsage);
          }
          if (msg.goAway) {
            logSrv('goAway', { timeLeft: msg.goAway.timeLeft || null });
            goAwayAt = Date.now();
            requestRefresh('goAway');
          }
          if (msg.sessionResumptionUpdate) {
            const u = msg.sessionResumptionUpdate;
            logSrv('sessionResumptionUpdate', { resumable: !!u.resumable, hasHandle: !!u.newHandle });
            if (u.resumable && u.newHandle) resumeHandle = u.newHandle;
          }
          const sc = msg.serverContent;
          if (sc) {
            if (sc.interrupted) { logSrv('interrupted', {}); serverInterrupt(); }
            if (sc.turnComplete) discardReply = false;
            if (sc.inputTranscription?.text) {
              // GDPR-SENSITIVE: visitor speech transcript (full mode only)
              logSrv('inputTranscription', { chars: sc.inputTranscription.text.length }, { text: sc.inputTranscription.text });
              userTextBuf += sc.inputTranscription.text; scheduleFlush('u');
              lastVisitorAt = Date.now();
              // The server heard the visitor: now an answer is expected (item 1g).
              expectAnswer = true;
              armStallWatch();
              try { onStateCb && onStateCb('user-speaking'); } catch (e) {}
            }
            if (sc.outputTranscription?.text) {
              // GDPR-SENSITIVE: Hannah speech transcript (full mode only)
              logSrv('outputTranscription', { chars: sc.outputTranscription.text.length }, { text: sc.outputTranscription.text });
              guideTextBuf += sc.outputTranscription.text; scheduleFlush('g');
              guideWords += sc.outputTranscription.text;
              if (turnStartAt) turnReplied = true;
            }
            const parts = sc.modelTurn?.parts || [];
            for (const p of parts) {
              if (p.inlineData?.data) {
                srvAudioChunks++; srvAudioBytes += Math.floor(p.inlineData.data.length * 0.75);
                playPcm(p.inlineData.data);
              }
            }
            if (sc.turnComplete) {
              logSrv('turnComplete', { queuedSec: audioCtx ? Math.round(Math.max(0, playTime - audioCtx.currentTime) * 100) / 100 : 0 });
              expectAnswer = false;
              disarmStallWatch();
              if (turnStartAt) {
                const speechEndMs = turnSpeechEndAt || turnStartAt;
                const heardMs = turnHeardAt || turnFirstHeardAt || null;
                const feltDelayMs = heardMs ? heardMs - speechEndMs : null;
                if (feltDelayMs != null) lastFeltDelayMs = feltDelayMs;
                try {
                  window.AurumTelemetry?.log('turn', {
                    callId,
                    userSpeechEndMs: turnStartAt,
                    speechEndMs,
                    heardMs,
                    feltDelayMs,
                    firstReplyAudioMs: turnFirstAudioAt ? turnFirstAudioAt - turnStartAt : null,
                    gapToFirstHeardMs: turnFirstHeardAt ? turnFirstHeardAt - turnStartAt : null,
                    leadMs: Math.round(leadSec * 1000),
                    interrupted: turnInterrupted,
                    replyAudioDroppedSec: Math.round(turnDroppedSec * 10) / 10,
                    queuedAudioSecAtTurnComplete: audioCtx ? Math.round(Math.max(0, playTime - audioCtx.currentTime) * 10) / 10 : 0,
                    audioStreamEnd: lastAudioStreamEnd ? lastAudioStreamEnd.reason : null,
                    toolMs: turnToolMs || null,
                    audioSecondsReceived: Math.round(answerAudioSec * 10) / 10,
                    secondsElapsed: Math.round((Date.now() - turnStartAt) / 100) / 10,
                    promptTokens: lastUsage?.promptTokens ?? null,
                    totalTokens: lastUsage?.totalTokens ?? null
                  }, userTurnText ? { userText: userTurnText } : null);
                } catch (e) {}
                // Reply length (19 Dec brief, Part C): words from the output
                // transcript, style from the last tool that set it.
                const replyWords = guideWords.trim().split(/\s+/).filter(Boolean).length;
                if (replyWords) {
                  try {
                    window.AurumTelemetry?.log('reply_len', {
                      callId,
                      style: turnStyle,
                      tool: turnTool,
                      words: replyWords,
                      ...(turnStyle === 'brief' && replyWords > 30 ? { long_brief: true } : {})
                    });
                  } catch (e) {}
                }
                turnStartAt = 0; turnFirstAudioAt = 0; turnToolMs = 0; turnDroppedSec = 0;
                turnInterrupted = false; turnFirstHeardAt = 0; turnHeardAt = 0; turnSpeechEndAt = 0; turnReplied = false;
                turnStyle = 'story'; turnTool = null;
                lastAudioStreamEnd = null; userTurnText = '';
              }
              answerStartAt = 0; answerAudioSec = 0;
              // While ringing (prebuffered) keep holding the opening audio
              // until Answer — flushing here set firstPlayedAt at ring time
              // and made firstAudioMs negative (17 Dec item 4).
              if (pendingSec > 0 && !playing && !prebuffered) flushPending();
              flushUser(); flushGuide();
              // Stay in 'speak' until the queued audio has actually played
              // (17 Dec item 4); finishReply() then switches to 'listen'.
              turnDone = true;
              if (playing) watchReply();
              else if (connected && !prebuffered) setState('listen');
              try { onTurnCb && onTurnCb(); } catch (e) {}
              tryRefresh();
            }
            if (sc.generationComplete) logSrv('generationComplete', {});
          }
        } catch (e) {}
      },
      onerror: () => {
        if (!live()) return;
        if (gen === pendingGen) return; // refresh attempt failed; old session still live
        connected = false; connecting = false;
        if (!wantConnected) return;
        if (refreshPending === 'goAway' || (goAwayAt && Date.now() - goAwayAt < 120000)) { doRefresh('goAway'); return; }
        noteDrop(); scheduleReconnect();
      },
      onclose: (ev) => {
        if (!live()) return;
        if (gen === pendingGen) return;
        // Log every WebSocket close (17 Dec night item 4b).
        try {
          window.AurumTelemetry?.log('ws-close', {
            callId,
            code: ev?.code ?? null,
            reason: String(ev?.reason || '').slice(0, 120),
            wasClean: ev?.wasClean ?? null,
            msSinceServer: lastMsgAt ? Date.now() - lastMsgAt : null,
            wantConnected
          });
        } catch (e) {}
        connected = false; connecting = false;
        if (!wantConnected) return;
        if (refreshPending === 'goAway' || (goAwayAt && Date.now() - goAwayAt < 120000)) { doRefresh('goAway'); return; }
        noteDrop(); scheduleReconnect();
      }
    };
  }

  // Short non-reversible hash for logging (17 Dec night item 4g): lets the
  // logs show whether the same systemInstruction reached the session.
  function shortHash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  async function openSession(systemInstruction, opts = {}) {
    const GoogleGenAI = await loadSdk();
    if (!GoogleGenAI) return { ok: false, reason: 'network' };
    const tools = await loadTools();
    if (!tools) return { ok: false, reason: 'network' };
    let tok = opts.freshToken ? null : takeToken();
    if (!tok) {
      const t0 = Date.now();
      const res = await fetchToken();
      tokenMs = Date.now() - t0;
      if (!res.ok) return { ok: false, reason: res.reason || 'token' };
      tok = res.token;
      if (opts.freshToken) prefetchedToken = null;
    } else tokenMs = 0;
    const { token, model, languageCode } = tok;
    const si = systemInstruction || '';
    siHash = si ? shortHash(si) : null;
    siLen = si.length;
    const pm = si.match(/ALL PLACES IN THE GUIDE \(names only\): ([^\n]*)/);
    placesInPrompt = pm ? (window.AurumMap?.S || []).filter((s) => pm[1].includes(s.n)).length : 0;
    try { window.AurumTelemetry?.log('srv', { callId, kind: 'connectSetup', siHash, siLen, placesInPrompt, voice: VOICE, model: model || LIVE_MODEL_FALLBACK, languageCode: languageCode || 'en-GB', tools: toolsCount, toolsHash, setupHash: tok.setupHash || null }); } catch (e) {}
    const client = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1alpha' } });
    const Modality = window.Modality || { AUDIO: 'AUDIO' };
    const gen = opts.gen || ++connGen;
    const useResume = opts.fresh ? null : resumeHandle;
    if (useResume) usedResumeHandle = true;
    const s = await client.live.connect({
      model: model || LIVE_MODEL_FALLBACK,
      config: {
        responseModalities: [Modality.AUDIO],
        tools,
        systemInstruction: systemInstruction || undefined,
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } }, languageCode: languageCode || 'en-GB' },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        sessionResumption: useResume ? { handle: useResume } : {},
        contextWindowCompression: { slidingWindow: {}, triggerTokens: '65536' },
        realtimeInputConfig: {
          automaticActivityDetection: {
            silenceDurationMs: 1000,
            prefixPaddingMs: 300,
            startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
            endOfSpeechSensitivity: 'END_SENSITIVITY_LOW'
          }
        }
      },
      callbacks: makeCallbacks(gen, opts)
    });
    session = s;
    ai = client;
    return { ok: true, reason: 'ok', session: s };
  }

  async function connect(systemInstruction) {
    if (connected) return { ok: true, reason: 'ok' };
    // A second start() while the first connect is still in flight must wait
    // for it, not report a failure (17 Dec night item 1: this is what made
    // liveOnlySay retry while the session was opening).
    if (connecting && connectPromise) return connectPromise;
    connecting = true;
    connectStartedAt = Date.now();
    setState('think');
    connectPromise = (async () => {
      try {
        const r = await openSession(systemInstruction, {});
        if (!r.ok) { connecting = false; return r; }
        return { ok: true, reason: 'ok' };
      } catch (e) {
        connecting = false;
        const msg = String(e && e.message || e);
        const reason = /429|quota|RESOURCE_EXHAUSTED/i.test(msg) ? 'quota' : 'network';
        lastConnectError = { message: msg.slice(0, 200), code: e?.code ?? e?.status ?? null };
        console.log('[live] connect failed:', reason, msg.slice(0, 160));
        return { ok: false, reason };
      } finally {
        connectPromise = null;
      }
    })();
    return connectPromise;
  }

  // ---- Session refresh (17 Dec item 3) ----
  // The Live API slows down on long sessions (connection limit ~10 min,
  // uncompressed audio-only session 15 min). Instead of blocking long calls,
  // at ~8 min or on GoAway (whichever first) wait for a natural pause, open a
  // NEW session with a new token, seed it with an app-built summary
  // (turnComplete false, so Hannah does not speak), then close the old one.
  // Session resumption stays for unplanned network drops only.
  function armRefreshTimer() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!wantConnected) return;
      if (!connected) { armRefreshTimer(); return; }
      requestRefresh('timer');
    }, REFRESH_AFTER_MS);
  }
  function requestRefresh(reason) {
    if (!wantConnected || !callStartedAt) return;
    if (!refreshPending) refreshPending = reason;
    tryRefresh();
    if (refreshPending && !refreshPoll) {
      refreshPoll = setInterval(() => {
        if (!refreshPending || !wantConnected) { clearInterval(refreshPoll); refreshPoll = null; return; }
        tryRefresh();
      }, 500);
    }
  }
  function canRefreshNow() {
    if (!connected || connecting || refreshing) return false;
    if (playing || pendingSec > 0 || expectAnswer || toolRunning > 0) return false;
    if (lastState === 'speak' || lastState === 'think') return false;
    if (vadActive || pttHeld) return false;
    if (Date.now() - lastVisitorAt < REFRESH_PAUSE_MS) return false;
    return true;
  }
  function tryRefresh() {
    if (!refreshPending || !canRefreshNow()) return;
    doRefresh(refreshPending);
  }
  function buildRefreshSummary() {
    const M = window.AurumMap;
    const UI = window.AurumUI;
    const parts = [];
    parts.push('CONTINUATION NOTE — the call is continuing on a new connection. Do not greet again, do not mention this note; carry on naturally as if nothing happened.');
    if (M?.trail) {
      const t = M.trail;
      const leg = M.walk?.leg ?? 0;
      const nx = leg < t.stops.length ? M.byId[t.stops[leg]] : null;
      let dist = '';
      if (nx) {
        const L = t.legs?.[leg];
        const left = L ? Math.max(0, Math.round(L.len - (M.walk?.d || 0))) : Math.round(M.dist(M.me, nx));
        const mins = Math.max(1, Math.round(M.walkMin(left) * (nx.steep ? 1.25 : 1)));
        dist = `, about ${left} m / ${mins} min away`;
        if (M.dist && M.me && M.dist(M.me, nx) > (M.FAR_WALK_M || 5000)) dist = `, ${M.distLabel ? M.distLabel(nx) : 'not nearby'}`;
      }
      parts.push(`Walk: "${t.title}" — stop ${Math.min(leg + 1, t.stops.length)} of ${t.stops.length}` + (nx ? `, next stop ${nx.n}${dist}.` : ', walk finished.'));
    } else {
      parts.push('No walk selected.');
    }
    if (M?.me) {
      const near = (M.S || []).map((s) => ({ n: s.n, d: Math.round(M.dist(M.me, s)) })).sort((a, b) => a.d - b.d).slice(0, 3);
      parts.push(`Visitor position${M.gpsFixed ? '' : ' (last known)'}: ${M.me.lat.toFixed(5)}, ${M.me.lng.toFixed(5)}. Nearest: ${near.map((x) => `${x.n} (${x.d} m)`).join(', ')}.`);
    }
    const hist = UI?.recentHistory ? UI.recentHistory(20) : [];
    const text = hist.map((m) => m.t).join(' ');
    const low = text.toLowerCase();
    const mentioned = [];
    for (const s of (M?.S || [])) {
      if (s.n && low.includes(s.n.toLowerCase()) && !mentioned.includes(s.n)) mentioned.push(s.n);
    }
    if (mentioned.length) parts.push(`Places already talked about: ${mentioned.slice(0, 12).join(', ')}.`);
    const last = hist.slice(-6);
    if (last.length) parts.push('Last exchanges:\n' + last.map((m) => `${m.r === 'u' ? 'Visitor' : 'Hannah'}: ${String(m.t || '').slice(0, 300)}`).join('\n'));
    const prefs = [];
    const theme = UI?.getTheme?.();
    if (theme && theme !== 'surprise') prefs.push(`theme: ${UI.themeName ? UI.themeName(theme) : theme}`);
    if (/slow|gentle|step.?free|wheelchair|pushchair|buggy|pram/.test(low)) prefs.push('prefers gentle / step-free pace');
    if (/veggie|vegan|vegetarian|gluten|allerg|dairy/.test(low)) prefs.push('dietary needs mentioned earlier');
    if (window.AurumStore?.ptt) prefs.push('visitor uses hold-to-talk');
    if (prefs.length) parts.push(`Preferences: ${prefs.join('; ')}.`);
    return parts.join('\n');
  }
  async function doRefresh(reason) {
    if (refreshing || !wantConnected || !callStartedAt) return;
    refreshing = true;
    refreshPending = null;
    clearInterval(refreshPoll); refreshPoll = null;
    refreshReason = reason;
    refreshStartedAt = Date.now();
    const oldSession = session;
    flushUser(); flushGuide();
    const summary = buildRefreshSummary();
    try {
      connecting = true;
      pendingGen = connGen + 1;
      const r = await openSession(lastSystemInstruction, { fresh: true, refresh: true, freshToken: true, gen: pendingGen });
      if (!r.ok) {
        pendingGen = 0;
        connecting = false;
        refreshing = false;
        refreshPending = reason;
        if (!refreshPoll) refreshPoll = setInterval(() => {
          if (!refreshPending || !wantConnected) { clearInterval(refreshPoll); refreshPoll = null; return; }
          tryRefresh();
        }, 2000);
        return;
      }
      if (!wantConnected) {
        // Call ended while the new session was connecting.
        try { r.session && r.session.close(); } catch (e) {}
        pendingGen = 0; connecting = false; refreshing = false;
        return;
      }
      // Only once the NEW session has had setupComplete; sessionReady is still
      // true from the old one here (review A10).
      if (readyGen === pendingGen) {
        try {
          session.sendClientContent({ turns: [{ role: 'user', parts: [{ text: summary }] }], turnComplete: false });
          logSend('clientContent', { chars: summary.length, refresh: true });
        } catch (e) {}
      } else {
        pendingRefreshSummary = summary; // sent once setupComplete arrives
      }
      connGen = pendingGen; pendingGen = 0;
      try { oldSession && oldSession.close(); } catch (e) {}
      resumeHandle = null; usedResumeHandle = false;
      expectAnswer = false; answerStartAt = 0; answerAudioSec = 0;
      guideWords = '';
      lastMsgAt = Date.now();
      goAwayAt = 0;
      const secs = Math.round((Date.now() - refreshStartedAt) / 100) / 10;
      lastRefresh = { reason, secs, chars: summary.length };
      try { window.AurumTelemetry?.log('refresh', { callId, reason, secs, chars: summary.length }); } catch (e) {}
    } catch (e) {
      connecting = false;
      refreshPending = reason;
    } finally {
      refreshing = false;
    }
  }

  let resumePromptPending = false;
  let reconnectDelay = 2000;
  let reconnectTries = 0;
  const RECONNECT_DELAYS = [2000, 4000, 8000, 16000, 30000];
  const RECONNECT_MAX = 6;

  function scheduleReconnect(immediate) {
    if (!wantConnected || reconnectTimer) return;
    if (reconnectTries >= RECONNECT_MAX) {
      console.log('[live] reconnect gave up after', reconnectTries, 'tries');
      try { window.AurumTelemetry?.log('milestone', { name: 'live-reconnect-gave-up', tries: reconnectTries }); } catch (e) {}
      // The call is over: call.js ends it and offers "try again", instead of
      // a live-looking call pill with no voice (review A11).
      let handled = false;
      try { handled = !window.dispatchEvent(new CustomEvent('aurum-live-gave-up', { cancelable: true, detail: { tries: reconnectTries } })); } catch (e) {}
      if (!handled) {
        try { window.AurumUI?.banner?.('Weak signal — still trying…', 'Couldn\'t reach Hannah — tap to try again', { ms: 8000, onTap: () => { reconnectTries = 0; scheduleReconnect(true); } }); } catch (e) {}
      }
      return;
    }
    reconnects++;
    reconnectTries++;
    if (expectAnswer && guideWords.trim()) resumePromptPending = true;
    const delay = immediate ? 300 : (RECONNECT_DELAYS[Math.min(reconnectTries - 1, RECONNECT_DELAYS.length - 1)] || 30000);
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (!wantConnected || connected || connecting) return;
      // The old session is dead: hold the "You were cut off" note and mic
      // audio until the NEW session's setupComplete, as start() does
      // (review A10).
      sessionReady = false; pendingStreamEnd = null;
      const r = await connect(lastSystemInstruction);
      if (r && r.ok) { reconnectTries = 0; reconnectDelay = 2000; }
      else if (wantConnected) scheduleReconnect();
    }, delay);
  }

  // Reconnect straight away when the network comes back (item 5).
  window.addEventListener('online', () => {
    if (wantConnected && !connected) { clearTimeout(reconnectTimer); reconnectTimer = null; scheduleReconnect(true); }
  });
  try {
    navigator.connection?.addEventListener?.('change', () => {
      if (wantConnected && !connected && navigator.onLine) { clearTimeout(reconnectTimer); reconnectTimer = null; scheduleReconnect(true); }
    });
  } catch (e) {}

  let lastSystemInstruction = null;

  let callStartedAt = 0;
  let tokenMs = null;
  let wsOpenMs = null;
  let backlogMax = 0;
  let backlogTimer = null;

  function startBacklogSampler() {
    stopBacklogSampler();
    backlogMax = 0;
    backlogTimer = setInterval(() => {
      try {
        const n = session?.conn?.bufferedAmount ?? session?._conn?.bufferedAmount ?? null;
        if (typeof n === 'number' && n > backlogMax) backlogMax = n;
      } catch (e) {}
    }, 1000);
  }
  function stopBacklogSampler() {
    if (backlogTimer) { clearInterval(backlogTimer); backlogTimer = null; }
  }

  function logCallSummary(endReason) {
    try {
      window.AurumTelemetry?.log('call', {
        callId,
        trace: traceOn,
        flags: { aec: FLAGS.aec, ns: FLAGS.ns, agc: FLAGS.agc, gateOff: FLAGS.gateOff, leadMs: FLAGS.leadMs },
        endReason: endReason || 'hangup',
        durationMs: callStartedAt ? Date.now() - callStartedAt : null,
        tokenMs, wsOpenMs, setupMs, siHash, siLen, placesInPrompt, toolsHash, toolsCount,
        firstAudioMs: firstPlayedAt && answerTapAt ? firstPlayedAt - answerTapAt : null,
        underruns, rebuffers, reconnects,
        leadMs: Math.round(leadSec * 1000),
        bytesUp, bytesDown,
        backlogMax,
        resumed: usedResumeHandle,
        vadFloor: Math.round(vadFloor * 10000) / 10000,
        vadThreshold: Math.round(vadThresholdUsed * 10000) / 10000,
        vadBg: Math.round(vadBg * 10000) / 10000,
        micRmsAvg: micRmsN ? Math.round((micRmsSum / micRmsN) * 10000) / 10000 : null,
        micRmsMax: Math.round(micRmsMax * 10000) / 10000,
        micSentPct: micPackets ? Math.round((micSent / micPackets) * 100) : null,
        ptt: pttMode,
        micLabel: traceMicTrack?.label || null,
        micBluetooth: BT_RE.test(traceMicTrack?.label || ''),
        outputs: lastOutputs,
        outputBluetooth: lastOutputs.some((l) => BT_RE.test(l))
      });
    } catch (e) {}
  }

  async function start(systemInstruction, opts = {}) {
    // A second start() inside the same call (liveSay/liveOnlySay retry) must
    // not wipe the call's counters or log a second call-connected. Reconnect
    // the existing session instead.
    if (callStartedAt && wantConnected) {
      if (connected) {
        if (prebuffered) await answerPrebuffered();
        return { ok: true, reason: 'ok' };
      }
      // Still connecting: wait for the in-flight connect instead of failing
      // (17 Dec night item 1: returning 'network' here started the retry loop
      // while the session was opening and working).
      if (connecting) {
        const r = connectPromise ? await connectPromise : { ok: false, reason: 'network' };
        if (r.ok && prebuffered) await answerPrebuffered();
        return r;
      }
      const r = await connect(systemInstruction || lastSystemInstruction);
      if (r.ok && prebuffered) await answerPrebuffered();
      return r;
    }
    lastSystemInstruction = systemInstruction;
    onStateCb = opts.onState || null;
    onTurnCb = opts.onTurn || null;
    onWeakAudioCb = opts.onWeakAudio || null;
    onFragmentCb = opts.onFragment || null;
    onEndCallCb = opts.onEndCall || null;
    pendingEndCall = false; toolRunning = 0; lastVisitorAt = Date.now(); speechAboveSince = 0;
    underruns = 0; rebuffers = 0; bytesDown = 0; bytesUp = 0;
    firstAudioAt = 0; firstPlayedAt = 0; reconnects = 0; dropTimes = [];
    reconnectTries = 0; reconnectDelay = 2000;
    resumeHandle = null; usedResumeHandle = false;
    turnStartAt = 0; turnFirstAudioAt = 0; turnToolMs = 0; turnDroppedSec = 0; turnReplied = false; turnStyle = 'story'; turnTool = null;
    guideWords = ''; expectAnswer = false; answerStartAt = 0;
    prebuffered = false; playing = false; pendingChunks = []; pendingSec = 0;
    turnDone = false; discardReply = false; fadedOut = false;
    sessionReady = false; preSetupMic = []; pendingClientTexts = []; pendingStreamEnd = null; pendingRefreshSummary = null; setupMs = null;
    lastConnectError = null; siHash = null; siLen = null; placesInPrompt = 0;
    leadSec = FLAGS.leadMs ? FLAGS.leadMs / 1000 : LEAD_START;
    tokenMs = null; wsOpenMs = null; callStartedAt = Date.now();
    wantConnected = true;
    startTrace();
    startLeadWatch();
    unlockAudio();
    const mic = await startMic();
    if (!mic.ok) {
      wantConnected = false; callStartedAt = 0;
      try { window.AurumTelemetry?.log('milestone', { name: 'call-failed', reason: mic.reason }); } catch (e) {}
      return { ok: false, reason: mic.reason || 'mic-missing' };
    }
    const r = await connect(systemInstruction);
    if (!r.ok) {
      wantConnected = false; callStartedAt = 0; stopMic();
      try { window.AurumTelemetry?.log('milestone', { name: 'call-failed', reason: r.reason }); } catch (e) {}
      return r;
    }
    startBacklogSampler();
    startRateWatch();
    try { window.AurumTelemetry?.log('milestone', { name: 'call-connected' }); } catch (e) {}
    return { ok: true, reason: 'ok' };
  }

  // Connect-while-rings (item 2b): open the session and buffer the opening
  // audio before the visitor answers. No mic yet. Returns true if the
  // session is up (audio may still be arriving into the buffer).
  async function preconnect(systemInstruction, promptText, opts = {}) {
    lastSystemInstruction = systemInstruction;
    onStateCb = opts.onState || null;
    onTurnCb = opts.onTurn || null;
    onWeakAudioCb = opts.onWeakAudio || null;
    onFragmentCb = opts.onFragment || null;
    onEndCallCb = opts.onEndCall || null;
    pendingEndCall = false; toolRunning = 0; lastVisitorAt = Date.now(); speechAboveSince = 0;
    underruns = 0; rebuffers = 0; bytesDown = 0; bytesUp = 0;
    firstAudioAt = 0; firstPlayedAt = 0; reconnects = 0; dropTimes = [];
    resumeHandle = null; usedResumeHandle = false;
    turnStartAt = 0; turnFirstAudioAt = 0; turnToolMs = 0; turnDroppedSec = 0; turnReplied = false; turnStyle = 'story'; turnTool = null;
    guideWords = ''; expectAnswer = false; answerStartAt = 0;
    prebuffered = true; playing = false; pendingChunks = []; pendingSec = 0;
    turnDone = false; discardReply = false; fadedOut = false;
    sessionReady = false; preSetupMic = []; pendingClientTexts = []; pendingStreamEnd = null; pendingRefreshSummary = null; setupMs = null;
    lastConnectError = null; siHash = null; siLen = null; placesInPrompt = 0;
    leadSec = FLAGS.leadMs ? FLAGS.leadMs / 1000 : LEAD_START;
    tokenMs = null; wsOpenMs = null; callStartedAt = Date.now();
    wantConnected = true;
    startTrace();
    startLeadWatch();
    unlockAudio();
    const r = await connect(systemInstruction);
    if (!r.ok) { prebuffered = false; wantConnected = false; callStartedAt = 0; return r; }
    startBacklogSampler();
    startRateWatch();
    if (promptText) sendClientContent(promptText);
    return { ok: true, reason: 'ok' };
  }

  // Visitor answered: play the buffered opening at once, then start the mic.
  async function answerPrebuffered() {
    prebuffered = false;
    answerTapAt = Date.now();
    unlockAudio();
    const mic = await startMic();
    if (pendingSec > 0) flushPending();
    if (!mic.ok) console.log('[live] prebuffered answer: mic failed, audio still plays');
    return mic;
  }

  function discardPrebuffer() {
    prebuffered = false;
    stop();
  }

  // A ringing preconnect that failed to connect must not leave callStartedAt
  // set, or the next start() would think a call is already running.
  function resetCall() {
    if (callStartedAt && !connected && !connecting) {
      wantConnected = false;
      callStartedAt = 0;
      resumeHandle = null; usedResumeHandle = false;
      sessionReady = false; preSetupMic = []; pendingClientTexts = []; pendingStreamEnd = null; pendingRefreshSummary = null;
      clearTimeout(refreshTimer); refreshTimer = null;
      clearInterval(refreshPoll); refreshPoll = null;
      refreshPending = null; refreshing = false; goAwayAt = 0;
      stopMic();
      stopBacklogSampler();
      stopRateWatch();
      stopLeadWatch();
      stopTrace();
    }
  }

  function sendText(text) {
    if (!session || !connected) return false;
    try {
      session.sendRealtimeInput({ text });
      return true;
    } catch (e) { return false; }
  }

  function sendClientContent(text) {
    if (!session || !connected) {
      // Session still opening: hold the text so a greeting sent while
      // connecting is never lost (17 Dec night item 1b).
      if (connecting) {
        pendingClientTexts.push(text);
        if (pendingClientTexts.length > 4) pendingClientTexts.shift();
        return true;
      }
      return false;
    }
    if (!sessionReady) {
      // Hold the greeting/prompt until setupComplete (17 Dec night item 4f).
      pendingClientTexts.push(text);
      if (pendingClientTexts.length > 4) pendingClientTexts.shift();
      return true;
    }
    // A new prompt is a fresh answer: clear any leftover discard flag.
    discardReply = false;
    expectAnswer = true;
    answerStartAt = 0; answerAudioSec = 0; answerPlayedSec = 0;
    discardReply = false;
    guideWords = '';
    lastMsgAt = Date.now();
    // Stall watch is armed by inputTranscription/toolResponse, not here (item 1g).
    try {
      if (typeof session.sendClientContent === 'function') {
        session.sendClientContent({ turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true });
      } else {
        session.sendRealtimeInput({ text });
      }
      logSend('clientContent', { chars: text.length });
      return true;
    } catch (e) { return false; }
  }

  function stop() {
    const wasActive = !!(callStartedAt && (connected || connecting || prebuffered));
    wantConnected = false;
    prebuffered = false;
    expectAnswer = false;
    resumeHandle = null; usedResumeHandle = false;
    abortToken();
    clearTimeout(reconnectTimer); reconnectTimer = null;
    clearTimeout(stallTimer); stallTimer = null;
    clearTimeout(refreshTimer); refreshTimer = null;
    clearInterval(refreshPoll); refreshPoll = null;
    refreshPending = null; refreshing = false; goAwayAt = 0; pendingGen = 0;
    clearTimeout(userFlushTimer); clearTimeout(guideFlushTimer);
    flushUser(); flushGuide();
    stopPlayback();
    try { session && session.close(); } catch (e) {}
    session = null; connected = false; connecting = false; connectPromise = null;
    sessionReady = false; preSetupMic = []; pendingClientTexts = []; pendingStreamEnd = null; pendingRefreshSummary = null;
    stopMic();
    stopBacklogSampler();
    stopRateWatch();
    stopLeadWatch();
    pendingEndCall = false; toolRunning = 0;
    if (wasActive) logCallSummary('hangup');
    stopTrace();
    callStartedAt = 0;
    setState('idle');
  }

  // Unlock audio inside the tap gesture itself (capture phase, before any
  // async work) — mobile browsers only honour resume() from a gesture.
  document.addEventListener('pointerdown', () => unlockAudio(), { capture: true });

  // Coming back from another app (e.g. Google Maps, 17 Dec item 6): resume
  // the AudioContext if the browser suspended it while hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    try { outAudioEl && outAudioEl.play().catch(() => {}); } catch (e) {}
    if (callStartedAt && wantConnected) {
      try { window.AurumUI?.banner?.('Hannah is still on the call', 'Tap the mic to carry on talking', { ms: 5000 }); } catch (e) {}
    }
  });

  window.AurumLive = {
    get available() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.AudioWorkletNode); },
    get connected() { return connected; },
    get connecting() { return connecting; },
    get ready() { return sessionReady; },
    get msSinceServer() { return lastMsgAt ? Date.now() - lastMsgAt : null; },
    get lastError() { return lastConnectError; },
    get state() { return lastState; },
    get ctxState() { return audioCtx ? audioCtx.state : 'none'; },
    get ctxRate() { return audioCtx ? audioCtx.sampleRate : 0; },
    get outRoute() { return outRoute; },
    get leadMs() { return Math.round(leadSec * 1000); },
    get underruns() { return underruns; },
    get rebuffers() { return rebuffers; },
    get reconnects() { return reconnects; },
    get prebuffered() { return prebuffered; },
    get bufferedSec() { return pendingSec; },
    get busy() { return !!(playing || pendingSec > 0 || toolRunning > 0 || expectAnswer || connecting || refreshing); },
    get lastVisitorAt() { return lastVisitorAt; },
    get pendingEndCall() { return pendingEndCall; },
    get lastRefresh() { return lastRefresh; },
    get firstAudioMs() { return firstPlayedAt && answerTapAt ? firstPlayedAt - answerTapAt : null; },
    get bytesUp() { return bytesUp; },
    get bytesDown() { return bytesDown; },
    get micSent() { return micSent; },
    get micPackets() { return micPackets; },
    get vadFloor() { return vadFloor; },
    start, stop, sendText, sendClientContent, stopPlayback, interrupt, unlockAudio, executeTool: runTool, runTool, loadTools,
    findPlaceByName, findPlaceMatch, kindConflict,
    prefetchToken, preconnect, answerPrebuffered, discardPrebuffer, rebuffer, resetCall,
    setAnswerTap() { answerTapAt = Date.now(); },
    setPttHeld(v) {
      const was = pttHeld;
      pttHeld = !!v;
      if (pttHeld) pttCancel = false;
      else if (was) pttReleaseUntil = Date.now() + 500;
    },
    setPttCancel() { pttCancel = true; pttHeld = false; pttLastSpeechAt = Date.now(); },
    get traceOn() { return traceOn; },
    get callId() { return callId; },
    get debug() { return DEBUG; },
    setState
  };
})();
