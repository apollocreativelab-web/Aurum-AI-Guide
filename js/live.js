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
  let audioCtx = null;
  let micStream = null;
  let micSource = null;
  let workletNode = null;
  let connected = false;
  let connecting = false;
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
  let sdkPromise = null;

  function setState(s) {
    lastState = s;
    try { onStateCb && onStateCb(s); } catch (e) {}
  }

  async function loadSdk() {
    if (window.GoogleGenAI) return window.GoogleGenAI;
    if (!sdkPromise) {
      sdkPromise = import('https://esm.run/@google/genai@1')
        .then((m) => { window.GoogleGenAI = m.GoogleGenAI; window.Modality = m.Modality; return m.GoogleGenAI; })
        .catch(() => null);
    }
    return sdkPromise;
  }

  function ensureCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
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

  function playPcm(b64) {
    const ctx = ensureCtx();
    const bytes = b64ToBytes(b64);
    const n = Math.floor(bytes.length / 2);
    if (!n) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
    const f32 = new Float32Array(n);
    for (let i = 0; i < n; i++) f32[i] = view.getInt16(i * 2, true) / 32768;
    const buf = ctx.createBuffer(1, n, 24000);
    buf.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    if (playTime < now + 0.08) playTime = now + 0.08; // small jitter buffer
    src.start(playTime);
    playTime += buf.duration;
    sources.push(src);
    src.onended = () => { sources = sources.filter((s) => s !== src); };
    setState('speak');
  }

  function stopPlayback() {
    for (const s of sources) { try { s.stop(); } catch (e) {} }
    sources = [];
    playTime = 0;
  }

  function flushUser() {
    const t = userTextBuf.trim();
    userTextBuf = '';
    if (t && window.AurumUI?.pushMsg) window.AurumUI.pushMsg('u', t);
  }
  function flushGuide() {
    const t = guideTextBuf.trim();
    guideTextBuf = '';
    if (t && window.AurumUI?.pushMsg) window.AurumUI.pushMsg('g', t);
  }
  function scheduleFlush(which) {
    if (which === 'u') { clearTimeout(userFlushTimer); userFlushTimer = setTimeout(flushUser, 2500); }
    else { clearTimeout(guideFlushTimer); guideFlushTimer = setTimeout(flushGuide, 2500); }
  }

  async function startMic() {
    if (micStream) return true;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
    } catch (e) { return false; }
    const ctx = ensureCtx();
    try {
      const code = `
        class PcmCapture extends AudioWorkletProcessor {
          process(inputs) {
            const ch = inputs[0] && inputs[0][0];
            if (!ch || !ch.length) return true;
            const ratio = sampleRate / 16000;
            const outLen = Math.floor(ch.length / ratio);
            const out = new Int16Array(outLen);
            for (let i = 0; i < outLen; i++) {
              const idx = Math.floor(i * ratio);
              const v = Math.max(-1, Math.min(1, ch[idx] || 0));
              out[i] = v < 0 ? v * 32768 : v * 32767;
            }
            this.port.postMessage(out.buffer, [out.buffer]);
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
      workletNode.port.onmessage = (e) => {
        if (!session || !connected) return;
        const bytes = new Uint8Array(e.data);
        try {
          session.sendRealtimeInput({ audio: { data: bytesToB64(bytes), mimeType: 'audio/pcm;rate=16000' } });
        } catch (err) {}
      };
      return true;
    } catch (e) {
      return false;
    }
  }

  function stopMic() {
    try { workletNode && workletNode.disconnect(); } catch (e) {}
    try { micSource && micSource.disconnect(); } catch (e) {}
    try { micStream && micStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    workletNode = null; micSource = null; micStream = null;
  }

  async function connect(systemInstruction) {
    if (connected || connecting) return connected;
    connecting = true;
    setState('think');
    try {
      const GoogleGenAI = await loadSdk();
      if (!GoogleGenAI) { connecting = false; return false; }
      const tokRes = await fetch('/api/live-token', { method: 'POST' });
      if (!tokRes.ok) { connecting = false; return false; }
      const { token, model } = await tokRes.json();
      ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1alpha' } });
      const Modality = window.Modality || { AUDIO: 'AUDIO' };
      session = await ai.live.connect({
        model: model || LIVE_MODEL_FALLBACK,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: systemInstruction || undefined,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
          contextWindowCompression: { slidingWindow: {} },
          realtimeInputConfig: {
            automaticActivityDetection: { silenceDurationMs: 500, prefixPaddingMs: 200 }
          }
        },
        callbacks: {
          onopen: () => { connected = true; connecting = false; setState('listen'); },
          onmessage: (msg) => {
            try {
              const sc = msg.serverContent;
              if (sc) {
                if (sc.interrupted) { stopPlayback(); setState('listen'); }
                if (sc.inputTranscription?.text) { userTextBuf += sc.inputTranscription.text; scheduleFlush('u'); }
                if (sc.outputTranscription?.text) { guideTextBuf += sc.outputTranscription.text; scheduleFlush('g'); }
                const parts = sc.modelTurn?.parts || [];
                for (const p of parts) {
                  if (p.inlineData?.data) playPcm(p.inlineData.data);
                }
                if (sc.turnComplete) {
                  flushUser(); flushGuide();
                  if (connected) setState('listen');
                  try { onTurnCb && onTurnCb(); } catch (e) {}
                }
              }
              if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate?.newHandle) {
                resumeHandle = msg.sessionResumptionUpdate.newHandle;
              }
              if (msg.goAway) scheduleReconnect();
            } catch (e) {}
          },
          onerror: () => { connected = false; connecting = false; if (wantConnected) scheduleReconnect(); },
          onclose: () => {
            connected = false; connecting = false;
            if (wantConnected) scheduleReconnect();
          }
        }
      });
      return true;
    } catch (e) {
      connecting = false;
      return false;
    }
  }

  function scheduleReconnect() {
    if (!wantConnected || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (wantConnected && !connected && !connecting) connect(lastSystemInstruction);
    }, 1500);
  }

  let lastSystemInstruction = null;

  async function start(systemInstruction, opts = {}) {
    lastSystemInstruction = systemInstruction;
    onStateCb = opts.onState || null;
    onTurnCb = opts.onTurn || null;
    wantConnected = true;
    ensureCtx();
    const micOk = await startMic();
    if (!micOk) { wantConnected = false; return false; }
    const ok = await connect(systemInstruction);
    if (!ok) { wantConnected = false; stopMic(); return false; }
    return true;
  }

  function sendText(text) {
    if (!session || !connected) return false;
    try {
      session.sendRealtimeInput({ text });
      return true;
    } catch (e) { return false; }
  }

  function sendClientContent(text) {
    if (!session || !connected) return false;
    try {
      if (typeof session.sendClientContent === 'function') {
        session.sendClientContent({ turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true });
      } else {
        session.sendRealtimeInput({ text });
      }
      return true;
    } catch (e) { return false; }
  }

  function stop() {
    wantConnected = false;
    clearTimeout(reconnectTimer); reconnectTimer = null;
    clearTimeout(userFlushTimer); clearTimeout(guideFlushTimer);
    flushUser(); flushGuide();
    stopPlayback();
    try { session && session.close(); } catch (e) {}
    session = null; connected = false; connecting = false;
    stopMic();
    setState('idle');
  }

  window.AurumLive = {
    get available() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.AudioWorkletNode); },
    get connected() { return connected; },
    get state() { return lastState; },
    start, stop, sendText, sendClientContent, stopPlayback,
    setState
  };
})();
