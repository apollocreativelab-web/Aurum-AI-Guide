// Shared Gemini REST helper for the facts pipeline (laptop only).
// Uses GEMINI_API_KEY from the environment or repo-root .env (gitignored —
// never commit it, never print it). Lite-first, Flash fallback — same
// routing as the app (api/_lib.js geminiText). Throttled to stay under the
// free-tier 15 RPM limit; stops cleanly on quota errors.
import { readFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

function loadEnvKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const p = join(root, '.env');
    if (!existsSync(p)) return null;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/);
      if (m) return m[1].replace(/^["']|["']$/g, '');
    }
  } catch (e) {}
  return null;
}
const API_KEY = loadEnvKey();
export const hasKey = () => !!API_KEY;
// Free tier: 15 RPM. Space requests ≥4.5 s apart (plus batch latency).
let lastCallAt = 0;
async function throttle() {
  const wait = Math.max(0, 4500 - (Date.now() - lastCallAt));
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();
}
export async function geminiText(prompt, { jsonMode = false, maxTokens = 2048, timeoutMs = 30000 } = {}) {
  const key = API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set (add it to repo-root .env — gitignored — or shell env; never commit it)');
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens }
  };
  if (jsonMode) body.generationConfig.responseMimeType = 'application/json';
  const models = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
  let lastErr = null;
  for (const m of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await throttle();
      const t0 = Date.now();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${key}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal
        });
        clearTimeout(timer);
        if (r.status === 503 || r.status === 429) {
          console.log(`[gemini] ${m} -> ${r.status} in ${Date.now() - t0}ms (busy/quota, retrying once)`);
          lastErr = new Error('Gemini ' + r.status + ' (quota/busy)');
          if (attempt === 1 && m === models[models.length - 1]) throw Object.assign(lastErr, { quota: true });
          await new Promise((res) => setTimeout(res, 5000 * (attempt + 1)));
          continue;
        }
        if (!r.ok) throw new Error('Gemini ' + r.status + ' ' + (await r.text()).slice(0, 300));
        const j = await r.json();
        const text = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (text.trim()) { console.log(`[gemini] ${m} OK in ${Date.now() - t0}ms (${text.trim().length} chars)`); return text.trim(); }
        lastErr = new Error('Gemini empty reply');
      } catch (e) {
        lastErr = e;
        if (attempt < 1) await new Promise((res) => setTimeout(res, 800));
      }
    }
  }
  throw lastErr || new Error('Gemini failed');
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
