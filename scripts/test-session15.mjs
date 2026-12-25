// Session 15 tests: shared rules/tools in typed chat, tool loop, debug trace.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-key';

function fakeRes() {
  const out = { status: 200, headers: {}, chunks: [], ended: false };
  return {
    out,
    set statusCode(v) { out.status = v; },
    get statusCode() { return out.status; },
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    write(s) { out.chunks.push(s); },
    end(s) { if (s) out.chunks.push(s); out.ended = true; },
    json() { return JSON.parse(out.chunks.join('')); }
  };
}
let reqN = 0;
function fakeReq(body, url = '/api/chat?stream=1') {
  const raw = Buffer.from(JSON.stringify(body));
  return {
    method: 'POST', url,
    // The app's own page, one address per request (review A3 guard).
    headers: { origin: 'https://aurum-ai-guide.vercel.app', 'x-forwarded-for': '10.15.0.' + (++reqN) },
    async *[Symbol.asyncIterator]() { yield raw; }
  };
}
function sseResponse(events) {
  const enc = new TextEncoder();
  const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  return {
    ok: true, status: 200,
    body: { getReader() { let done = false; return { async read() { if (done) return { done: true }; done = true; return { done: false, value: enc.encode(text) }; } }; } }
  };
}

test('Step 2a: typed chat prompt uses shared rules + TYPED CHAT line + server catalog, ignores client system prompt', async () => {
  const { default: handler } = await import('../api/chat.js');
  const origFetch = globalThis.fetch;
  let sentBody = null;
  globalThis.fetch = async (url, init) => {
    sentBody = JSON.parse(init.body);
    return sseResponse([{ candidates: [{ content: { parts: [{ text: 'Hello.' }] } }] }]);
  };
  try {
    const res = fakeRes();
    await handler(fakeReq({ mode: 'chat', message: 'Hi', lang: 'en', context: 'LIVE GPS position: 51.38100, -2.35900', history: [], system: 'EVIL PROMPT' }), res);
    assert.ok(sentBody, 'Gemini called');
    const sys = sentBody.systemInstruction.parts[0].text;
    assert.ok(sys.includes('FACTS RULES:'), 'shared rules included');
    assert.ok(sys.includes('This is typed chat. Same rules and tools as a call.'), 'typed chat line included');
    assert.ok(sys.includes('ALL PLACES IN THE GUIDE (names only):'), 'all places from server catalog');
    assert.ok(sys.includes('Landmark stories you can draw on:'), 'nearest stories from server catalog');
    assert.ok(!sys.includes('EVIL PROMPT'), 'client system prompt ignored');
    assert.ok(Array.isArray(sentBody.tools) && sentBody.tools[0].functionDeclarations.length === 22, 'shared tools sent');
    assert.ok(res.out.chunks.join('').includes('Hello.'), 'reply streamed');
  } finally { globalThis.fetch = origFetch; }
});

test('Step 2b: server streams tool calls as SSE event: tool and accepts contents back', async () => {
  const { default: handler } = await import('../api/chat.js');
  const origFetch = globalThis.fetch;
  let sentBody = null;
  globalThis.fetch = async (url, init) => {
    sentBody = JSON.parse(init.body);
    return sseResponse([{ candidates: [{ content: { parts: [{ functionCall: { name: 'list_walks', args: {}, id: 'c1' } }] } }] }]);
  };
  try {
    const res = fakeRes();
    await handler(fakeReq({ mode: 'chat', message: 'What walks?', lang: 'en', context: '', history: [] }), res);
    const raw = res.out.chunks.join('');
    assert.ok(raw.includes('event: tool'), 'tool event sent');
    assert.ok(raw.includes('"name":"list_walks"'), 'tool name sent');
    assert.ok(raw.includes('"id":"c1"'), 'tool id sent');
    // second call with contents (functionCall + functionResponse)
    const contents = [
      { role: 'user', parts: [{ text: 'What walks?' }] },
      { role: 'model', parts: [{ functionCall: { name: 'list_walks', args: {}, id: 'c1' } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'list_walks', id: 'c1', response: { result: { ok: true, walks: [] } } } }] }
    ];
    const res2 = fakeRes();
    await handler(fakeReq({ mode: 'chat', message: 'What walks?', lang: 'en', context: '', history: [], contents }), res2);
    assert.deepEqual(sentBody.contents, contents, 'client contents sent back to Gemini');
  } finally { globalThis.fetch = origFetch; }
});

test('Step 2c: typed message during a call goes into the Live session, not /api/chat', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes("if (window.AurumCall?.isActive?.() && window.AurumLive?.available !== false) {"));
  assert.ok(app.includes('typedEcho = q;'));
  assert.ok(app.includes('window.AurumLive.sendClientContent(q);'));
  const live = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  assert.ok(live.includes('consumeTypedEcho'));
});

test('Step 2d: old JSON walk path removed from typed chat; offline fallback kept', () => {
  const chat = fs.readFileSync(path.join(root, 'api/chat.js'), 'utf8');
  assert.ok(!chat.includes('extractWalk'));
  assert.ok(!chat.includes('stripWalkBlock'));
  assert.ok(!chat.includes('ask once more'));
  const lib = fs.readFileSync(path.join(root, 'api/_lib.js'), 'utf8');
  assert.ok(!lib.includes('export function extractWalk'));
  assert.ok(!lib.includes('export function stripWalkBlock'));
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes('function offlinePractical'));
  assert.ok(app.includes('function local(q)'));
});

test('Step 2e: ?debug=1 overlay lists last 10 tool calls with time, via, name, args, ok/error', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes('window.AurumToolTrace'));
  assert.ok(app.includes("x.via"));
  assert.ok(app.includes("x.ok ? 'ok' : 'error: '"));
  const live = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  assert.ok(live.includes('window.AurumToolTrace'));
  assert.ok(live.includes('tr.push({ t: Date.now(), via, name, args: args || {}, ok'));
});

test('Step 2f: chat_turn log and via on every tool event', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes("log('chat_turn', { toolRounds, tools: toolNames, ms: Date.now() - t0, ok })"));
  const live = fs.readFileSync(path.join(root, 'js/live.js'), 'utf8');
  assert.ok(live.includes("log('tool', { tool: name, via, ok, ms: Date.now() - t0 }"));
  assert.ok(live.includes("via: 'voice'"));
  assert.ok(live.includes("opts.via === 'chat' ? 'chat' : 'voice'"));
});

test('Step 2: client tool loop runs runTool with via chat and posts functionResponse back', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes("window.AurumLive.runTool(c.name, c.args || {}, { via: 'chat' })"));
  assert.ok(app.includes('functionResponse'));
  assert.ok(app.includes('CHAT_MAX_ROUNDS = 5'));
  assert.ok(app.includes('CHAT_TIMEOUT_MS = 20000'));
  assert.ok(app.includes("Sorry, that took too long. Could you ask again?"));
});

test('Step 2g: thoughtSignature from the functionCall part is echoed back (Gemini 3.x tool round-trip)', async () => {
  const { default: handler } = await import('../api/chat.js');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => sseResponse([{ candidates: [{ content: { parts: [{ functionCall: { name: 'find_nearby', args: { kind: 'toilet' }, id: 'c1' }, thoughtSignature: 'sig-abc' }] } }] }]);
  try {
    const res = fakeRes();
    await handler(fakeReq({ mode: 'chat', message: 'Where is the nearest toilet?', lang: 'en', context: '', history: [] }), res);
    const raw = res.out.chunks.join('');
    assert.ok(raw.includes('"thoughtSignature":"sig-abc"'), 'signature sent to the client with the tool event');
  } finally { globalThis.fetch = origFetch; }
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.ok(app.includes('c.thoughtSignature ? { functionCall: fc, thoughtSignature: c.thoughtSignature }'), 'client echoes the signature on the model part');
  const lib = fs.readFileSync(path.join(root, 'api/_lib.js'), 'utf8');
  assert.ok(lib.includes('thoughtSignature: p.thoughtSignature || pendingSig || null'), 'stream yields the signature');
});
