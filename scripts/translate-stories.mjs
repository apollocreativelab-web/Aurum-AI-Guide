// Pre-translate all landmark stories into the 9 non-English guide languages.
// Writes data/stories-i18n.json ({ id: { de, fr, ... } }) and per-language
// files data/stories-i18n.<lang>.json (loaded lazily by the app).
// Resumable: existing translations are kept; only missing ones are requested.
//
//   node scripts/translate-stories.mjs            (uses GEMINI_API_KEY, Lite model)
//   node scripts/translate-stories.mjs --gtx      (fallback: public Google Translate endpoint)
//   node scripts/translate-stories.mjs --lang pl  (one language only)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import https from 'node:https';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = path.join(root, 'js', 'data.js');
const outDir = path.join(root, 'data');
const outPath = path.join(outDir, 'stories-i18n.json');
const LANGS = ['de', 'fr', 'es', 'it', 'nl', 'pl', 'zh', 'ja', 'ko'];
const LANG_NAMES = {
  de: 'German (Deutsch)', fr: 'French (Français)', es: 'Spanish (Español)', it: 'Italian (Italiano)',
  nl: 'Dutch (Nederlands)', pl: 'Polish (Polski)', zh: 'Chinese (中文)', ja: 'Japanese (日本語)', ko: 'Korean (한국어)'
};
const args = process.argv.slice(2);
const useGtx = args.includes('--gtx');
const onlyLang = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : null;
const langs = onlyLang ? [onlyLang] : LANGS;
const BATCH = useGtx ? 5 : 10;
const key = process.env.GEMINI_API_KEY || '';
if (!useGtx && !key) {
  console.error('GEMINI_API_KEY not set. Set it, or pass --gtx to use the public translate endpoint.');
  process.exit(1);
}

const src = fs.readFileSync(dataPath, 'utf8');
const ctx = { window: {} };
vm.runInNewContext(src, ctx);
const S = ctx.window.AURUM_DATA.S;

fs.mkdirSync(outDir, { recursive: true });
let out = {};
try { out = JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch (e) {}
for (const s of S) if (!out[s.id]) out[s.id] = {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function geminiBatch(items, lang) {
  const prompt = `Translate these short tourist-guide stories about Bath, UK into ${LANG_NAMES[lang]}. Keep place names in their usual form. Reply with JSON only: an object mapping each id to its translation.\n\n${JSON.stringify(items)}`;
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('gemini ' + r.status);
  const j = await r.json();
  const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no json');
  return JSON.parse(m[0]);
}

async function gtxBatch(items, lang) {
  const sep = '@@@';
  const q = items.map((it) => it.s).join('\n' + sep + '\n');
  const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${lang}&dt=t&q=${encodeURIComponent(q)}`;
  const j = await new Promise((resolve, reject) => {
    https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => {
      let d = '';
      r.on('data', (c) => (d += c));
      r.on('end', () => {
        if (r.statusCode !== 200) return reject(new Error('gtx ' + r.statusCode));
        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
  const text = (j[0] || []).map((x) => x[0] || '').join('');
  const parts = text.split(sep).map((p) => p.trim());
  if (parts.length !== items.length) throw new Error(`gtx split ${parts.length} != ${items.length}`);
  const res = {};
  items.forEach((it, i) => { res[it.id] = parts[i]; });
  return res;
}

function save() {
  fs.writeFileSync(outPath, JSON.stringify(out, null, 1), 'utf8');
  for (const lang of LANGS) {
    const per = {};
    for (const s of S) if (out[s.id]?.[lang]) per[s.id] = out[s.id][lang];
    fs.writeFileSync(path.join(outDir, `stories-i18n.${lang}.json`), JSON.stringify(per), 'utf8');
  }
}

let done = 0, failed = 0;
for (const lang of langs) {
  const todo = S.filter((s) => !out[s.id]?.[lang]);
  console.log(`${lang}: ${todo.length} to translate`);
  for (let i = 0; i < todo.length; i += BATCH) {
    const items = todo.slice(i, i + BATCH).map((s) => ({ id: s.id, n: s.n, s: s.s }));
    let res = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      try {
        res = useGtx ? await gtxBatch(items, lang) : await geminiBatch(items, lang);
      } catch (e) {
        console.log(`  ${lang} batch ${i / BATCH + 1} attempt ${attempt + 1} failed: ${e.message}`);
        await sleep(useGtx ? 8000 * (attempt + 1) : 1500 * (attempt + 1));
      }
    }
    if (!res) { failed++; continue; }
    for (const it of items) {
      const t = res[it.id];
      if (typeof t === 'string' && t.trim()) { out[it.id][lang] = t.trim(); done++; }
    }
    save();
    await sleep(useGtx ? 1800 : 250);
  }
}
save();
console.log(`Done: ${done} new translations, ${failed} failed batches. Wrote ${outPath}`);
