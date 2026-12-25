// Review batch 3 tests (docs/reviews/2026-12-24-full-review.md, section 6):
// A3 the paid endpoints answer only the app's own pages, with a per-IP limit
// and size caps; A3b a non-string chat message is a 400, not a 500; D2 no
// Live token on app open; D3 no "sample venue" line in the photo prompt.
// The handlers run for real with fake requests. No request reaches Gemini:
// the API key is removed and fetch throws if anything tries.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

delete process.env.GEMINI_API_KEY;
delete process.env.ALLOWED_ORIGINS;
const gemini = [];
globalThis.fetch = async (url) => { gemini.push(String(url)); throw new Error('no network in tests'); };

const lib = await import('../api/_lib.js');
const chat = (await import('../api/chat.js')).default;
const { checkChatBody } = await import('../api/chat.js');
const liveToken = (await import('../api/live-token.js')).default;
const translate = (await import('../api/translate.js')).default;
const photo = (await import('../api/photo.js')).default;

const PROD = 'https://aurum-ai-guide.vercel.app';
let ipN = 0;
function fakeReq({ origin = PROD, referer, ip, body = {}, raw, method = 'POST', url = '/api/x', type = 'application/json' } = {}) {
  const data = raw != null ? Buffer.from(raw) : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const headers = { 'content-type': type, 'x-forwarded-for': ip || `10.0.0.${++ipN}` };
  if (origin) headers.origin = origin;
  if (referer) headers.referer = referer;
  return {
    method, url, headers, socket: {},
    async *[Symbol.asyncIterator]() { for (let i = 0; i < data.length; i += 8192) yield data.subarray(i, i + 8192); }
  };
}
function fakeRes() {
  const r = { statusCode: 200, headers: {}, body: '' };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  r.write = (s) => { r.body += s; };
  r.end = (s) => { if (s) r.body += s; r.ended = true; };
  r.json = () => JSON.parse(r.body || '{}');
  return r;
}
async function call(handler, opts) { const res = fakeRes(); await handler(fakeReq(opts), res); return res; }

test('A3: origins: production, this deployment and localhost allowed; others refused', () => {
  const ok = [PROD, PROD + '/', 'http://localhost:3000', 'http://127.0.0.1:3123'];
  for (const o of ok) assert.equal(lib.originAllowed(o, {}), true, o);
  const env = { VERCEL_URL: 'aurum-ai-guide-abc123-team.vercel.app', VERCEL_BRANCH_URL: 'aurum-ai-guide-git-main-team.vercel.app' };
  assert.equal(lib.originAllowed('https://aurum-ai-guide-abc123-team.vercel.app', env), true, 'the preview itself (VERCEL_URL)');
  assert.equal(lib.originAllowed('https://aurum-ai-guide-git-main-team.vercel.app', env), true, 'branch URL');
  assert.equal(lib.originAllowed('https://aurum-ai-guide-abc123-team.vercel.app', {}), false, 'other previews are not allowed by name');
  const bad = ['', null, 'null', 'https://evil.example', 'https://aurum-ai-guide.vercel.app.evil.com', 'https://notaurum-ai-guide.vercel.app', 'http://aurum-ai-guide.vercel.app', 'https://other-app.vercel.app', 'https://aurum-ai-guide-copy.vercel.app'];
  for (const o of bad) assert.equal(lib.originAllowed(o, {}), false, String(o));
  assert.equal(lib.originAllowed('https://hannah.example', { ALLOWED_ORIGINS: 'https://hannah.example/, https://x.test' }), true, 'ALLOWED_ORIGINS adds a custom domain');
});

test('A3: every paid endpoint refuses a request with no Origin (curl) or a foreign one', async () => {
  for (const [name, h] of [['live-token', liveToken], ['chat', chat], ['translate', translate], ['photo', photo]]) {
    const none = await call(h, { origin: null, body: { message: 'hi', text: 'x', lang: 'de' } });
    assert.equal(none.statusCode, 403, `${name}: no origin`);
    const evil = await call(h, { origin: 'https://evil.example', body: { message: 'hi' } });
    assert.equal(evil.statusCode, 403, `${name}: foreign origin`);
  }
  // Referer is used when a browser leaves Origin out.
  const viaRef = await call(liveToken, { origin: null, referer: PROD + '/?walk=abc' });
  assert.equal(viaRef.statusCode, 500, 'passes the guard (then stops: no key in tests)');
  assert.deepEqual(gemini, [], 'nothing reached Gemini');
});

test('A3: per-IP limit answers 429 busy, which the app shows as "very busy"', async () => {
  lib.resetRateLimits();
  const { limit } = lib.RATE_LIMITS['live-token'];
  let last;
  for (let i = 0; i < limit; i++) last = await call(liveToken, { ip: '203.0.113.9' });
  assert.equal(last.statusCode, 500, 'within the limit: passes the guard');
  const over = await call(liveToken, { ip: '203.0.113.9' });
  assert.equal(over.statusCode, 429);
  assert.equal(over.json().error, 'busy');
  assert.equal(over.headers['retry-after'], '60');
  const other = await call(liveToken, { ip: '203.0.113.10' });
  assert.equal(other.statusCode, 500, 'another address is not affected');
  // The window rolls: after 10 minutes the address may call again.
  assert.equal(lib.rateAllowed('live-token', '203.0.113.9', Date.now() + 11 * 60 * 1000), true);
  assert.ok(lib.RATE_LIMITS.chat.limit >= 30, 'chat allows a normal typed conversation (up to 5 rounds a message)');
  lib.resetRateLimits();
});

test('A3: client IP is the first x-forwarded-for address', () => {
  assert.equal(lib.clientIp({ headers: { 'x-forwarded-for': '198.51.100.7, 10.1.1.1' } }), '198.51.100.7');
  assert.equal(lib.clientIp({ headers: { 'x-real-ip': '198.51.100.8' } }), '198.51.100.8');
});

test('A3: body size caps: 413 before anything is sent on', async () => {
  const bigChat = await call(chat, { body: { message: 'x'.repeat(300 * 1024) } });
  assert.equal(bigChat.statusCode, 413);
  const bigTr = await call(translate, { body: { text: 'x'.repeat(20 * 1024), lang: 'de' } });
  assert.equal(bigTr.statusCode, 413);
  const longTr = await call(translate, { body: { text: 'x'.repeat(7000), lang: 'de' } });
  assert.equal(longTr.statusCode, 413, 'story-sized text only');
  const bigPhoto = await call(photo, { raw: Buffer.alloc(5 * 1024 * 1024, 1), type: 'multipart/form-data; boundary=zz' });
  assert.equal(bigPhoto.statusCode, 413);
  assert.deepEqual(gemini, []);
});

test('A3b: chat checks types and sizes (no raw 500 for a non-string message)', async () => {
  const num = await call(chat, { body: { message: 42 } });
  assert.equal(num.statusCode, 400);
  assert.equal(num.json().error, 'message must be text');
  assert.deepEqual(checkChatBody({ message: 'hi', contents: new Array(61).fill({ role: 'user', parts: [] }) }), { status: 413, error: 'too_big' });
  assert.deepEqual(checkChatBody({ message: 'hi', contents: [{ role: 'system', parts: [] }] }), { status: 400, error: 'bad contents' });
  assert.deepEqual(checkChatBody({ message: 'hi', mode: 'other' }), { status: 400, error: 'bad mode' });
  assert.equal(checkChatBody({ message: 'x'.repeat(2001) }).status, 413);
  // What the app really sends passes: 20 history turns + 5 tool rounds.
  const contents = [];
  for (let i = 0; i < 20; i++) contents.push({ role: i % 2 ? 'model' : 'user', parts: [{ text: 'line ' + i }] });
  for (let i = 0; i < 5; i++) { contents.push({ role: 'model', parts: [{ functionCall: { name: 'find_food', args: {} } }] }); contents.push({ role: 'user', parts: [{ functionResponse: { name: 'find_food', response: {} } }] }); }
  assert.equal(checkChatBody({ mode: 'chat', message: 'hi', lang: 'en', context: 'c'.repeat(4000), history: contents.slice(0, 20), contents }), null);
});

test('A3: translate accepts only the app languages and text', async () => {
  const badLang = await call(translate, { body: { text: 'Hello', lang: 'xx' } });
  assert.equal(badLang.statusCode, 400);
  const notText = await call(translate, { body: { text: { a: 1 }, lang: 'de' } });
  assert.equal(notText.statusCode, 400);
  const en = await call(translate, { body: { text: 'Hello', lang: 'en' } });
  assert.equal(en.statusCode, 200, 'English needs no model call');
  assert.deepEqual(gemini, []);
});

test('D2: no Live token is fetched when the app opens', () => {
  const app = read('js/app.js');
  assert.ok(!/setTimeout\(\(\) => \{ window\.AurumLive\?\.prefetchToken/.test(app), 'no timed prefetch at start-up');
  assert.equal((app.match(/prefetchToken\?\.\(\)/g) || []).length, 1, 'only the prefetch ahead of the next stop is left');
  assert.ok(/function prefetchAhead\(\)[\s\S]{0,1500}prefetchToken/.test(app));
});

test('D3: the photo prompt no longer mentions sample venues', () => {
  assert.ok(!/sample (partner )?venue/i.test(read('api/photo.js')));
});

test('A3: the guard runs first in every paid handler', () => {
  for (const [f, name] of [['api/live-token.js', 'live-token'], ['api/chat.js', 'chat'], ['api/translate.js', 'translate'], ['api/photo.js', 'photo']]) {
    const src = read(f);
    const g = src.indexOf(`guard(req, res, '${name}')`);
    assert.ok(g > 0, `${f} calls guard`);
    const firstWork = Math.min(...['readJson(', 'readMultipart(req)', 'process.env.GEMINI_API_KEY'].map((k) => { const i = src.indexOf(k, src.indexOf('export default')); return i < 0 ? Infinity : i; }));
    assert.ok(g < firstWork, `${f}: guard before reading the body or the key`);
  }
});
