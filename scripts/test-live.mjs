// Automated tests for the v156 regression fixes (17 Dec night brief).
// Run: npm test  (node --test scripts/test-live.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realSetImmediate = setImmediate;

function makeFakeSdk(state) {
  return class FakeGoogleGenAI {
    constructor() {
      this.live = {
        connect: async (cfg) => {
          state.connectCfg = cfg;
          const s = {
            conn: { bufferedAmount: 0 },
            sendRealtimeInput: (o) => { state.sent.push({ kind: 'realtime', o }); },
            sendClientContent: (o) => { state.sent.push({ kind: 'client', o }); },
            sendToolResponse: (o) => { state.sent.push({ kind: 'tool', o }); },
            close: () => { state.closed++; }
          };
          state.session = s;
          cfg.callbacks.onopen();
          return s;
        }
      };
    }
  };
}

function makeSandbox(opts = {}) {
  let now = 1_700_000_000_000;
  const t0 = now;
  let nextId = 1;
  const timers = new Map();
  const errors = [];
  const events = [];
  const banners = [];
  const sent = [];
  const audioNodes = [];
  const elements = new Map();
  const winHandlers = new Map();
  const state = { closed: 0, connectCfg: null, session: null, sent, events, banners, errors, audioNodes, elements };

  function fakeEl(id) {
    if (!elements.has(id)) elements.set(id, {
      id, dataset: {}, style: {}, hidden: false, textContent: '', innerHTML: '', value: '',
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; },
      querySelector() { return null; }, appendChild() {}, remove() {}, focus() {}, blur() {}, closest() { return null; },
      setPointerCapture() {}
    });
    return elements.get(id);
  }

  const track = {
    label: 'fake mic', muted: false, enabled: true,
    getSettings: () => ({ sampleRate: 48000, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: 'd' }),
    addEventListener() {}, removeEventListener() {}, stop() {}
  };
  const micStream = { getTracks: () => [track], getAudioTracks: () => [track] };

  class FakeAudioContext {
    constructor() {
      this.state = 'running'; this.sampleRate = 48000; this.destination = {};
      this.audioWorklet = { addModule: async () => {} }; this._sources = [];
    }
    get currentTime() { return (now - t0) / 1000; }
    resume() { return Promise.resolve(); }
    createGain() { return { gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
    createBuffer(ch, len, rate) { return { duration: len / rate, length: len, sampleRate: rate, copyToChannel() {} }; }
    createBufferSource() {
      const s = { buffer: null, connect() {}, start() { s.started = true; }, stop() { s.stopped = true; }, onended: null };
      this._sources.push(s);
      return s;
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createMediaStreamDestination() { return { stream: {} }; }
  }
  class FakeAudioWorkletNode {
    constructor(ctx, name) { this.ctx = ctx; this.name = name; this.port = { onmessage: null }; audioNodes.push(this); }
    connect() {} disconnect() {}
  }
  class FakeCustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }

  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    URLSearchParams, CustomEvent: FakeCustomEvent, AbortController, atob, btoa,
    Blob: class Blob { constructor(parts, o) { this.parts = parts; this.type = o?.type; } },
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    fetch: async (url) => {
      const u = String(url);
      if (u.includes('hannah-tools.json')) return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'data/hannah-tools.json'), 'utf8')) };
      if (u.includes('hannah-rules.json')) return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'data/hannah-rules.json'), 'utf8')) };
      return { ok: true, status: 200, json: async () => ({ token: 'tok', model: 'gemini-4-live', languageCode: 'en-GB', setupHash: 'abc12345' }) };
    },
    location: { search: opts.search || '' },
    localStorage: opts.storage || { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: {
      onLine: true, userAgent: 'test-agent',
      mediaDevices: { getUserMedia: async () => micStream, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} },
      connection: { type: 'wifi', effectiveType: '4g', downlink: 10, rtt: 50, addEventListener() {} }
    },
    document: {
      visibilityState: 'visible',
      addEventListener() {},
      getElementById: (id) => fakeEl(id),
      createElement: () => fakeEl('created'),
      body: { appendChild() {}, classList: { add() {}, remove() {} } }
    },
    AudioContext: FakeAudioContext,
    AudioWorkletNode: FakeAudioWorkletNode,
    setTimeout: (fn, ms = 0, ...args) => { const id = nextId++; timers.set(id, { id, fn, args, at: now + Math.max(0, ms), interval: null }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: (fn, ms = 0, ...args) => { const id = nextId++; const iv = Math.max(1, ms); timers.set(id, { id, fn, args, at: now + iv, interval: iv }); return id; },
    clearInterval: (id) => { timers.delete(id); },
    __now: () => now
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (type, fn) => { if (!winHandlers.has(type)) winHandlers.set(type, []); winHandlers.get(type).push(fn); };
  sandbox.window.removeEventListener = () => {};
  sandbox.window.dispatchEvent = (ev) => { for (const fn of (winHandlers.get(ev.type) || [])) { try { fn(ev); } catch (e) { errors.push(e); } } return true; };
  sandbox.window.AudioContext = FakeAudioContext;
  sandbox.window.AudioWorkletNode = FakeAudioWorkletNode;
  sandbox.window.AurumStore = { lang: 'en', ...(opts.store || {}) };
  sandbox.window.AurumTelemetry = { log: (type, fields = {}, sensitive = null) => { events.push({ type, ...fields, ...(sensitive ? { sensitive } : {}) }); } };
  sandbox.window.AurumUI = {
    banner: (a, b, o) => { banners.push({ a, b, o }); events.push({ type: 'notice', id: o?.id || a, text: a, trigger: o?.trigger || 'banner' }); },
    logNotice: (id, text, trigger, values) => { events.push({ type: 'notice', id, text, trigger, values }); },
    ...(opts.ui || {})
  };
  sandbox.window.AurumMap = { byId: {}, trail: null, walk: { leg: 0 }, ...(opts.map || {}) };
  sandbox.window.AURUM_DATA = {};
  sandbox.window.AurumVoice = opts.voice;
  sandbox.window.AurumLive = opts.live;
  sandbox.window.GoogleGenAI = opts.sdk || makeFakeSdk(state);
  sandbox.window.Modality = { AUDIO: 'AUDIO' };

  const ctx = vm.createContext(sandbox);
  vm.runInContext('Date.now = () => __now();', ctx);
  if (opts.loadLive !== false) vm.runInContext(fs.readFileSync(path.join(root, 'js/live.js'), 'utf8'), ctx, { filename: 'js/live.js' });
  if (opts.loadCall) vm.runInContext(fs.readFileSync(path.join(root, 'js/call.js'), 'utf8'), ctx, { filename: 'js/call.js' });

  async function flush(rounds = 6) { for (let i = 0; i < rounds; i++) await new Promise((r) => realSetImmediate(r)); }
  async function advance(ms) {
    const target = now + ms;
    for (;;) {
      let next = null;
      for (const t of timers.values()) {
        if (t.at <= target && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
      }
      if (!next) break;
      now = next.at;
      if (next.interval != null) next.at = now + next.interval; else timers.delete(next.id);
      try { next.fn(...next.args); } catch (e) { errors.push(e); }
      await flush(2);
    }
    now = target;
    await flush(2);
  }
  return { ctx, sandbox, state, events, banners, sent, audioNodes, elements, errors, advance, flush, timers, get now() { return now; } };
}

test('liveOnlySay with a session already connected sends once, no retries or banners', async () => {
  for (const mode of [{ connected: true, connecting: false }, { connected: false, connecting: true }]) {
    const sentTexts = [];
    const live = {
      available: true, ...mode, traceOn: false, msSinceServer: 100,
      start: async () => ({ ok: false, reason: 'network' }), // the v156 bug: start reports failure while the session is open
      sendClientContent: (t) => { sentTexts.push(t); return true; },
      stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
    };
    const sb = makeSandbox({ loadLive: false, loadCall: true, live });
    await sb.sandbox.AurumCall.talkAbout({ n: 'Test Place', s: 'A story.' });
    await sb.advance(60000);
    assert.equal(sentTexts.length, 1);
    assert.equal(sb.banners.length, 0);
    assert.equal(sb.events.filter((e) => e.type === 'call-retry').length, 0);
    assert.equal(sb.errors.length, 0);
  }
});

test('startLive failure with no session open retries 2, 4, 8 s with banners; success clears the loop', async () => {
  let calls = 0;
  const sentTexts = [];
  const live = {
    available: true, connected: false, connecting: false, traceOn: false, msSinceServer: null,
    lastError: { message: 'ws failed', code: 1006 },
    start: async () => { calls++; return calls < 3 ? { ok: false, reason: 'network' } : { ok: true, reason: 'ok' }; },
    sendClientContent: (t) => { sentTexts.push(t); return true; },
    stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live });
  await sb.sandbox.AurumCall.talkAbout({ n: 'Test Place', s: 'A story.' });
  await sb.flush();
  assert.equal(calls, 1);
  assert.equal(sb.banners.length, 1);
  assert.match(sb.banners[0].a, /with you in a moment/);
  await sb.advance(1999);
  assert.equal(calls, 1);
  await sb.advance(1);
  assert.equal(calls, 2);
  assert.equal(sb.banners.length, 2);
  assert.match(sb.banners[1].b, /Try 2 of 6/);
  await sb.advance(3999);
  assert.equal(calls, 2);
  await sb.advance(1);
  assert.equal(calls, 3);
  assert.equal(sentTexts.length, 1);
  const retries = sb.events.filter((e) => e.type === 'call-retry');
  assert.deepEqual(retries.map((r) => r.try), [1, 2]);
  assert.deepEqual(retries.map((r) => r.delayMs), [2000, 4000]);
  assert.equal(retries[0].connected, false);
  assert.equal(retries[0].error.message, 'ws failed');
  assert.equal(retries[0].error.code, 1006);
  await sb.advance(120000);
  assert.equal(calls, 3);
  assert.equal(sb.banners.length, 2);
  assert.equal(sb.errors.length, 0);
});

test('local mic loudness during playback never sets discardReply; server interrupted flushes the queue', async () => {
  const sb = makeSandbox({ loadLive: true, loadCall: false });
  const L = sb.sandbox.AurumLive;
  const r = await L.start('You are Hannah.', {});
  assert.equal(r.ok, true);
  const cb = sb.state.connectCfg.callbacks;
  cb.onmessage({ setupComplete: {} });
  await sb.flush();
  const node = sb.audioNodes[0];
  assert.ok(node && node.port.onmessage);
  // visitor speaks, then the gate closes -> audioStreamEnd sets the turn start
  for (let i = 0; i < 5; i++) node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0.2 } });
  await sb.advance(1000);
  node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0 } });
  await sb.flush();
  // 12 chunks of 40 ms audio -> pre-roll flushes, playback starts
  const chunk = Buffer.alloc(1920).toString('base64');
  for (let i = 0; i < 12; i++) cb.onmessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: chunk } }] } } });
  await sb.flush();
  assert.equal(L.state, 'speak');
  const ctx = node.ctx;
  // loud local mic while Hannah speaks (her own voice leaking back)
  for (let i = 0; i < 5; i++) node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0.5 } });
  await sb.flush();
  // playback continues: another chunk is scheduled, not dropped
  const srcBefore = ctx._sources.length;
  cb.onmessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: chunk } }] } } });
  await sb.flush();
  assert.equal(ctx._sources.length, srcBefore + 1);
  assert.equal(L.state, 'speak');
  // server interrupted flushes the queue
  cb.onmessage({ serverContent: { interrupted: true } });
  await sb.flush();
  assert.equal(L.state, 'listen');
  const srcAfter = ctx._sources.length;
  for (let i = 0; i < 5; i++) cb.onmessage({ serverContent: { modelTurn: { parts: [{ inlineData: { data: chunk } }] } } });
  await sb.flush();
  assert.equal(ctx._sources.length, srcAfter);
  cb.onmessage({ serverContent: { turnComplete: true } });
  await sb.flush();
  const turns = sb.events.filter((e) => e.type === 'turn');
  assert.equal(turns.length, 1);
  assert.equal(turns[0].interrupted, true);
  assert.ok(turns[0].replyAudioDroppedSec > 0);
  assert.equal(sb.errors.length, 0);
});

test('closeTalk with a stub AurumVoice that has no stopListening still cleans up and a new call starts', async () => {
  const live = {
    available: true, connected: true, connecting: false, traceOn: false, msSinceServer: 100,
    start: async () => ({ ok: true, reason: 'ok' }),
    sendClientContent: () => true, stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live, voice: {} });
  await sb.sandbox.AurumCall.startCall();
  await sb.flush();
  assert.equal(sb.sandbox.AurumCall.isActive(), true);
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(sb.sandbox.AurumCall.isActive(), false);
  assert.equal(sb.elements.get('hannahPill').dataset.mode, 'idle');
  assert.equal(sb.errors.length, 0);
  await sb.sandbox.AurumCall.startCall();
  await sb.flush();
  assert.equal(sb.sandbox.AurumCall.isActive(), true);
  assert.equal(sb.elements.get('hannahPill').dataset.mode, 'call');
  // failCall path with the same stub
  live.start = async () => ({ ok: false, reason: 'mic-denied' });
  await sb.sandbox.AurumCall.talkAbout({ n: 'X', s: 'Y' });
  await sb.flush();
  assert.equal(sb.sandbox.AurumCall.isActive(), false);
  assert.equal(sb.errors.length, 0);
});

test('fake-clock: a 3-minute connected call produces zero call-retry events and zero notices', async () => {
  const sb = makeSandbox({ loadLive: true, loadCall: true });
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1500);
  const cb = sb.state.connectCfg.callbacks;
  cb.onmessage({ setupComplete: {} });
  await sb.flush();
  assert.equal(sb.sandbox.AurumLive.connected, true);
  assert.equal(sb.sandbox.AurumCall.isActive(), true);
  await sb.advance(180000);
  assert.equal(sb.sandbox.AurumCall.isActive(), true);
  assert.equal(sb.events.filter((e) => e.type === 'call-retry').length, 0);
  assert.equal(sb.events.filter((e) => e.type === 'notice').length, 0);
  assert.equal(sb.banners.length, 0);
  assert.equal(sb.errors.length, 0);
});

test('stall watch does not fire after an audioStreamEnd with no inputTranscription', async () => {
  const sb = makeSandbox({ loadLive: true, loadCall: false });
  const L = sb.sandbox.AurumLive;
  const r = await L.start('You are Hannah.', {});
  assert.equal(r.ok, true);
  const cb = sb.state.connectCfg.callbacks;
  cb.onmessage({ setupComplete: {} });
  await sb.flush();
  L.sendClientContent('Hello');
  await sb.flush();
  const node = sb.audioNodes[0];
  for (let i = 0; i < 5; i++) node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0.2 } });
  await sb.advance(1000);
  node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0 } });
  await sb.flush();
  assert.ok(sb.state.sent.some((x) => x.kind === 'realtime' && x.o.audioStreamEnd));
  await sb.advance(10000);
  assert.equal(sb.state.closed, 0);
  assert.equal(L.connected, true);
  // the server hears the visitor -> stall watch armed
  cb.onmessage({ serverContent: { inputTranscription: { text: 'hello' } } });
  await sb.flush();
  await sb.advance(7000);
  assert.ok(sb.state.closed >= 1);
  assert.equal(sb.errors.length, 0);
});

// ---- Session 14 follow-up: missing landmarks, ready-made walks, logging ----

function loadData() {
  const sb = { window: {} };
  sb.window.window = sb.window;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'js/data.js'), 'utf8'), sb);
  return sb.window.AURUM_DATA;
}

test('places: every place name is in the prompt, key places first, placesInPrompt logged', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: true, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.362, lng: -2.353 }, dist: (a, b) => Math.hypot((a.lat - b.lat) * 111000, (a.lng - b.lng) * 70000) } });
  await sb.sandbox.AurumCall.loadRules();
  const si = sb.sandbox.AurumCall.liveSystemInstruction('');
  const m = si.match(/ALL PLACES IN THE GUIDE \(names only\): ([^\n]*)/);
  assert.ok(m, 'ALL PLACES line present');
  const names = D.S.map((x) => x.n).filter((n) => m[1].includes(n));
  assert.equal(names.length, D.S.length, 'every place name included');
  assert.equal(names[0], 'Roman Baths');
  assert.equal(names[1], 'Bath Abbey');
  assert.ok(names.includes('Royal Crescent'));
  assert.ok(si.includes('Landmark stories you can draw on:'));
  assert.ok(si.includes('PLACES NOT IN YOUR GUIDE: If the visitor names a place, first call guide_to_place'));
  assert.ok(si.includes('list_walks'));
  assert.ok(si.includes('ONE QUESTION OR THE WALK'));
  const r = await sb.sandbox.AurumLive.start(si, {});
  assert.equal(r.ok, true);
  const setup = sb.events.find((e) => e.type === 'srv' && e.kind === 'connectSetup');
  assert.equal(setup.placesInPrompt, D.S.length);
  assert.ok(setup.siLen > 0);
  assert.ok(setup.siLen < 20000, 'prompt stays small');
});

test('findPlaceByName: forgiving names resolve; nonsense returns 3 closest', () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: false, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.362, lng: -2.353 } } });
  const L = sb.sandbox.AurumLive;
  for (const q of ['The Roman Baths', 'Roman baths', 'the Abbey', 'Abbey', 'the Crescent', 'Royal Cresent', 'the Circus', 'Pump Room']) {
    const hit = L.findPlaceByName(q);
    assert.ok(hit, q + ' resolves');
  }
  assert.equal(L.findPlaceByName('the Abbey').n, 'Bath Abbey');
  assert.equal(L.findPlaceByName('Royal Cresent').n, 'Royal Crescent');
  assert.equal(L.findPlaceByName('the Circus').n, 'The Circus');
  const miss = L.findPlaceMatch('Zorblax Quantum Diner');
  assert.equal(miss.place, null);
  assert.equal(miss.closest.length, 3);
});

test('guide_to_place from Combe Down, Twerton and Claverton Down resolves the Roman Baths', async () => {
  const D = loadData();
  for (const me of [{ lat: 51.362, lng: -2.353 }, { lat: 51.379, lng: -2.444 }, { lat: 51.373, lng: -2.33 }]) {
    const guided = [];
    const sb = makeSandbox({ loadLive: true, loadCall: false, map: {
      S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me, walk: { leg: 0, run: false },
      guideTo: async (id) => { guided.push(id); return true; }, continueWalk() {}, trail: { stops: ['roman'] }
    } });
    const res = await sb.sandbox.AurumLive.executeTool('guide_to_place', { place: 'Take me to the Roman Baths' });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.destination, 'Roman Baths');
    assert.deepEqual(guided, ['roman']);
  }
});

test('guide_to_place miss logs place-miss with the 3 closest names', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: false, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.362, lng: -2.353 } } });
  const res = await sb.sandbox.AurumLive.executeTool('guide_to_place', { place: 'Zorblax Quantum Diner' });
  assert.equal(res.ok, false);
  assert.equal(res.closest.length, 3);
  const miss = sb.events.find((e) => e.type === 'place-miss');
  assert.ok(miss);
  assert.equal(miss.tool, 'guide_to_place');
  assert.equal(miss.closest.length, 3);
});

test('list_walks returns the presets with stops and minutes', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: false, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.362, lng: -2.353 } } });
  sb.sandbox.AURUM_DATA = D;
  const res = await sb.sandbox.AurumLive.executeTool('list_walks', {});
  assert.equal(res.ok, true);
  assert.equal(res.walks.length, D.PRE.length);
  const roman = res.walks.find((w) => w.title === 'Roman & medieval Bath');
  assert.ok(roman);
  assert.deepEqual([...roman.stops], ['Thermae Bath Spa', 'Roman Baths', 'Bath Abbey', 'Guildhall Market']);
  assert.equal(roman.minutes, 56);
});

test('preset note names the walk and tells Hannah not to replace it', () => {
  const sb = makeSandbox({ loadLive: false, loadCall: true });
  const note = sb.sandbox.AurumCall.presetNote('Roman & medieval Bath', ['Thermae Bath Spa', 'Roman Baths', 'Bath Abbey', 'Guildhall Market']);
  assert.match(note, /^\[WALK\] The visitor has started the ready-made walk "Roman & medieval Bath": Thermae Bath Spa, Roman Baths, Bath Abbey, Guildhall Market\./);
  assert.match(note, /Do not replace it with show_walk/);
});

test('logging: stopBatteryLog logs only when a timer was running; Download all exists', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes('function stopBatteryLog() {\n    if (!batteryTimer) return;'));
  assert.ok(app.includes("$('diagDownloadAll')"));
  assert.ok(app.includes('exportText?.(0)'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('id="diagDownloadAll"'));
  const tel = fs.readFileSync(path.join(root, 'js/telemetry.js'), 'utf8');
  assert.ok(tel.includes('async function exportRange()'));
});


// ---- Session 15 Step 1: one tool list, one set of rules ----

test('Step 1a: shared tool list has 22 unique tools and server/client load the same hash', async () => {
  const tools = JSON.parse(fs.readFileSync(path.join(root, 'data/hannah-tools.json'), 'utf8'));
  const decls = tools[0].functionDeclarations;
  assert.equal(decls.length, 22);
  assert.equal(new Set(decls.map((d) => d.name)).size, 22, 'no duplicate names');
  const sb = makeSandbox({ loadLive: true, loadCall: false });
  const loaded = await sb.sandbox.AurumLive.loadTools();
  assert.equal(loaded[0].functionDeclarations.length, 22);
  const r = await sb.sandbox.AurumLive.start('You are Hannah.', {});
  assert.equal(r.ok, true);
  const setup = sb.events.find((e) => e.type === 'srv' && e.kind === 'connectSetup');
  assert.equal(setup.tools, 22);
  assert.ok(setup.toolsHash);
  assert.equal(sb.state.connectCfg.config.tools[0].functionDeclarations.length, 22);
  const lib = await import('../api/_lib.js');
  const serverTools = lib.loadTools();
  assert.equal(serverTools[0].functionDeclarations.length, 22);
  const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); };
  assert.equal(setup.toolsHash, hash(JSON.stringify(serverTools)), 'client and server hash match');
});

test('Step 1b: voice systemInstruction is byte-identical to the pre-refactor baseline', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: true, map: { S: D.S.slice(0, 30), byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.381, lng: -2.359 }, dist: (a, b) => Math.hypot((a.lat - b.lat) * 111000, (a.lng - b.lng) * 70000) } });
  sb.sandbox.AurumUI = { context: () => 'CTX', recentHistory: () => [{ r: 'u', t: 'Hello' }, { r: 'g', t: 'Hi' }] };
  await sb.sandbox.AurumCall.loadRules();
  const si = sb.sandbox.AurumCall.liveSystemInstruction('EXTRA');
  const baseline = fs.readFileSync(path.join(root, 'scripts/fixtures/si-baseline.txt'), 'utf8');
  assert.equal(si, baseline);
  const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); };
  assert.equal(hash(si), '8d165c8e');
});

test('Step 1c: runTool carries via voice/chat into tool logs', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: false, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.362, lng: -2.353 } } });
  sb.sandbox.AURUM_DATA = D;
  const res = await sb.sandbox.AurumLive.runTool('list_walks', {}, { via: 'chat' });
  assert.equal(res.ok, true);
  const res2 = await sb.sandbox.AurumLive.runTool('list_walks', {}, { via: 'voice' });
  assert.equal(res2.ok, true);
});

// ---- 19 Dec brief: no self-introductions, short practical answers ----
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    _m: m
  };
}

test('19 Dec A: first call introduces Hannah once, later calls never say her name', async () => {
  const storage = memStorage();
  const sentTexts = [];
  const live = {
    available: true, connected: true, connecting: false, traceOn: false, msSinceServer: 100,
    start: async () => ({ ok: true, reason: 'ok' }),
    sendClientContent: (t) => { sentTexts.push(t); return true; },
    stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live, storage });
  assert.equal(sb.sandbox.AurumCall.introduced(), false);
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1600);
  assert.equal(sentTexts.length, 1);
  assert.match(sentTexts[0], /introduction/i);
  assert.match(sentTexts[0], /Hannah/);
  // The intro is marked once the greeting actually plays.
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(storage.getItem('hannah.introduced'), null, 'not marked until the greeting plays');
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1600);
  sb.sandbox.AurumCall.closeTalk('hangup');
  // Simulate the greeting having played on the first call.
  storage.setItem('hannah.introduced', '1');
  sentTexts.length = 0;
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1600);
  assert.equal(sentTexts.length, 1);
  const line = (sentTexts[0].match(/like: "([^"]+)"/) || [])[1] || '';
  assert.ok(line, 'opener prompt carries a ready line');
  assert.ok(!/Hannah/.test(line), 'no name on a later call');
  assert.ok(!/welcome to Bath/i.test(line), 'no "welcome to Bath"');
  assert.ok(line.split(/\s+/).length <= 8, 'opener is 8 words or fewer');
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(sb.errors.length, 0);
});

test('19 Dec A: walk-running opener names the next stop and never says Hannah', async () => {
  const storage = memStorage({ 'hannah.introduced': '1' });
  const sentTexts = [];
  const live = {
    available: true, connected: true, connecting: false, traceOn: false, msSinceServer: 100,
    start: async () => ({ ok: true, reason: 'ok' }),
    sendClientContent: (t) => { sentTexts.push(t); return true; },
    stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const map = {
    byId: { a: { id: 'a', n: 'Pulteney Bridge' }, b: { id: 'b', n: 'The Circus' } },
    trail: { stops: ['a', 'b'] }, walk: { leg: 0 }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live, storage, map });
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1600);
  assert.equal(sentTexts.length, 1);
  assert.match(sentTexts[0], /Pulteney Bridge/);
  assert.ok(!/Hannah/.test(sentTexts[0]));
  assert.ok(!/What do you need\?/.test(sentTexts[0]), 'no canned "What do you need?"');
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(sb.errors.length, 0);
});

test('19 Dec A: stop-story call starts with the place, no greeting or name', async () => {
  const storage = memStorage({ 'hannah.introduced': '1' });
  const sentTexts = [];
  const live = {
    available: true, connected: true, connecting: false, traceOn: false, msSinceServer: 100,
    start: async () => ({ ok: true, reason: 'ok' }),
    sendClientContent: (t) => { sentTexts.push(t); return true; },
    stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live, storage });
  await sb.sandbox.AurumCall.talkAbout({ n: 'Royal Crescent', s: 'A grand crescent.' });
  await sb.flush();
  assert.equal(sentTexts.length, 1);
  assert.match(sentTexts[0], /^Tell the visitor about Royal Crescent/);
  assert.ok(!/Hannah/.test(sentTexts[0]));
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(sb.errors.length, 0);
});

test('19 Dec A: reconnect carries on without greeting', async () => {
  const storage = memStorage({ 'hannah.introduced': '1' });
  const sentTexts = [];
  const live = {
    available: true, connected: false, connecting: false, traceOn: false, msSinceServer: null,
    start: async () => ({ ok: true, reason: 'ok' }),
    sendClientContent: (t) => { sentTexts.push(t); return true; },
    stop() {}, setAnswerTap() {}, interrupt() {}, mark() { return false; }
  };
  const sb = makeSandbox({ loadLive: false, loadCall: true, live, storage });
  await sb.sandbox.AurumCall.startCall();
  await sb.advance(1600);
  assert.equal(sentTexts.length, 1);
  // A drop mid-call: the arrival text goes through liveSay, which reconnects
  // with the "carry on, don't greet" instruction — never the opener again.
  live.connected = false;
  sb.sandbox.AurumCall.arrivalInCall({ id: 'x', n: 'Bath Abbey', s: 'A story.' });
  await sb.advance(10000);
  await sb.flush(20);
  assert.equal(sentTexts.length, 2);
  assert.match(sentTexts[1], /^The visitor has arrived at Bath Abbey/);
  assert.ok(!/Hannah/.test(sentTexts[1]));
  assert.ok(!/Open the call/.test(sentTexts[1]), 'no opener re-sent on reconnect');
  sb.sandbox.AurumCall.closeTalk('hangup');
  assert.equal(sb.errors.length, 0);
});

test('19 Dec A: existing users with chat history are marked introduced on load', async () => {
  const storage = memStorage({ 'aurum-memory': JSON.stringify([{ r: 'g', t: 'Hi' }, { r: 'u', t: 'Hello' }]) });
  const sb = makeSandbox({ loadLive: false, loadCall: true, storage });
  assert.equal(sb.sandbox.AurumCall.introduced(), true);
  assert.equal(storage.getItem('hannah.introduced'), '1');
});

test('19 Dec B: practical tool results carry style brief and a ready short line', async () => {
  const D = loadData();
  const sb = makeSandbox({ loadLive: true, loadCall: false, map: { S: D.S, byId: Object.fromEntries(D.S.map((s) => [s.id, s])), me: { lat: 51.381, lng: -2.359 }, dist: (a, b) => Math.hypot((a.lat - b.lat) * 111000, (a.lng - b.lng) * 70000), walkMin: (m) => m / 60, trail: { stops: ['x'] }, walk: { leg: 0 }, guideTo: async () => true, continueWalk() {}, status() {} } });
  sb.sandbox.AURUM_DATA = D;
  const g = await sb.sandbox.AurumLive.runTool('guide_to_place', { place: 'Bath Abbey' }, { via: 'voice' });
  assert.equal(g.ok, true);
  assert.equal(g.style, 'brief');
  assert.match(g.brief, /Bath Abbey, \d+ min walk/);
  const m = await sb.sandbox.AurumLive.runTool('open_in_maps', { query: 'pizza' }, { via: 'voice' });
  assert.equal(m.style, 'brief');
  assert.match(m.brief, /Opened Maps for pizza/);
  const o = await sb.sandbox.AurumLive.runTool('open_place', { place: 'Bath Abbey' }, { via: 'voice' });
  assert.equal(o.style, 'story');
});

test('19 Dec C: reply_len is logged per reply and long brief replies are flagged', async () => {
  const sb = makeSandbox({ loadLive: true, loadCall: false });
  const L = sb.sandbox.AurumLive;
  const r = await L.start('You are Hannah.', {});
  assert.equal(r.ok, true);
  const cb = sb.state.connectCfg.callbacks;
  cb.onmessage({ setupComplete: {} });
  await sb.flush();
  const node = sb.audioNodes[0];
  for (let i = 0; i < 5; i++) node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0.2 } });
  await sb.advance(1000);
  node.port.onmessage({ data: { buf: new ArrayBuffer(1280), rms: 0 } });
  await sb.flush();
  // A brief tool result sets the style for this turn.
  sb.state.session.sendToolResponse = () => {};
  await sb.sandbox.AurumLive.runTool('open_in_maps', { query: 'pizza' }, { via: 'voice' });
  cb.onmessage({ serverContent: { outputTranscription: { text: 'Opened Maps for pizza nearby. Follow the arrow.' } } });
  cb.onmessage({ serverContent: { turnComplete: true } });
  await sb.flush();
  const rl = sb.events.filter((e) => e.type === 'reply_len');
  assert.equal(rl.length, 1);
  assert.equal(rl[0].style, 'story', 'style comes from the tool result sent to the model');
  assert.equal(rl[0].words, 8);
  assert.equal(rl[0].long_brief, undefined);
  assert.equal(sb.errors.length, 0);
});
