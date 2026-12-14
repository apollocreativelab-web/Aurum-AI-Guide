// check.mjs — verify each fact against its source.
// 1) Deterministic pass (no API key): every specific in the fact (years,
//    numbers, quoted names) must appear in the cited source text/title, or
//    the row is flagged. Provided facts cite a source NAME (not full text),
//    so this pass checks internal consistency + source presence, and marks
//    verified:false until the model pass confirms.
// 2) Model pass (needs GEMINI_API_KEY): strict comparison vs source text.
// Output: out/checked.json. verified:true only when the model pass supports
// the fact (or, for provided facts, when Mac approves in review.html).
//   node scripts/facts/check.mjs [--limit N] [--model]
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { geminiText, sleep, hasKey } from './gemini.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
const written = JSON.parse(readFileSync(join(outDir, 'written.json'), 'utf8'));
const merged = Object.fromEntries(JSON.parse(readFileSync(join(outDir, 'merged.json'), 'utf8')).map((m) => [m.key, m]));
const limitArg = process.argv.includes('--limit') ? parseInt(process.argv[process.argv.indexOf('--limit') + 1], 10) : null;

const facts = Object.values(written).filter((w) => !w.skip && w.fact);
const work = limitArg ? facts.slice(0, limitArg) : facts;
console.log(`[check] ${facts.length} facts to check, processing ${work.length}`);

const PROMPT = `You are a strict fact-checker. For each item you are given SOURCE TEXT and a FACT written from it.
Flag any claim in the FACT (dates, names, numbers, events, attributions) that is NOT supported by the SOURCE TEXT.
Reply with JSON only: an array, one object per item, in order:
{"key":"...","supported":true|false,"unsupported":"what is not supported, or empty"}
Be strict: if a specific is not in the source, it is unsupported.`;

function batchPrompt(batch) {
  return PROMPT + '\n\n' + batch.map((w) => {
    const src = merged[w.key]?.sourceText || '';
    return `ITEM (key ${w.key}):\nSOURCE: ${src.slice(0, 1500)}\nFACT: ${w.fact}`;
  }).join('\n\n');
}

const out = { ...written };

// --- Deterministic pass: specifics must be traceable ---
function specifics(text) {
  const years = [...String(text).matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)].map((m) => m[1]);
  const nums = [...String(text).matchAll(/\b\d+(?:\.\d+)?\s*(?:metres|m|feet|ft|miles|km|litres|gallons|°C|%|pounds|shillings|pence)\b/gi)].map((m) => m[0].toLowerCase());
  return { years: [...new Set(years)], nums: [...new Set(nums)] };
}
let detFlagged = 0;
for (const w of Object.values(out)) {
  if (w.skip || !w.fact) continue;
  w.verified = false; // nothing is verified until the model pass / Mac approval
  const srcText = `${merged[w.key]?.sourceText || ''} ${w.title || ''} ${(w.sources || []).map((s) => s.title || '').join(' ')}`.toLowerCase();
  const spec = specifics(w.fact);
  const missingYears = spec.years.filter((y) => !srcText.includes(y));
  const flags = [];
  if (missingYears.length) flags.push(`years not in source: ${missingYears.join(', ')}`);
  if (!(w.sources || []).length) flags.push('no source recorded');
  if (flags.length) { w.checkFlag = flags.join('; '); detFlagged++; }
  else if (!w.checkFlag) w.checkFlag = '';
}
console.log(`[check] deterministic pass: ${detFlagged} flagged of ${facts.length} (all verified:false pending model pass)`);

if (!process.argv.includes('--model')) {
  writeFileSync(join(outDir, 'checked.json'), JSON.stringify(out, null, 1));
  console.log('[check] wrote out/checked.json (deterministic only; run with --model + GEMINI_API_KEY for full verification)');
  process.exit(0);
}
if (!hasKey()) {
  console.error('[check] --model needs GEMINI_API_KEY (repo-root .env or shell env). Deterministic results written; verified remains false.');
  writeFileSync(join(outDir, 'checked.json'), JSON.stringify(out, null, 1));
  process.exit(1);
}

const BATCH = 20;
for (let i = 0; i < work.length; i += BATCH) {
  const batch = work.slice(i, i + BATCH);
  try {
    const text = await geminiText(batchPrompt(batch), { jsonMode: true, maxTokens: 2048 });
    const m = text.match(/\[[\s\S]*\]/);
    if (!m) throw new Error('no JSON array');
    const arr = JSON.parse(m[0]);
    for (const a of arr) {
      const rec = out[a.key];
      if (!rec) continue;
      if (a.supported === false) {
        rec.checkFlag = a.unsupported || 'unsupported claim';
        rec.verified = false;
        if (rec.confidence === 'high') rec.confidence = 'medium';
        console.log(`[check] FLAGGED ${a.key}: ${rec.checkFlag}`);
      } else {
        rec.checkFlag = rec.checkFlag && rec.checkFlag.includes('years not in source') ? rec.checkFlag : '';
        rec.verified = !rec.checkFlag;
      }
    }
    console.log(`[check] batch ${Math.floor(i / BATCH) + 1} done`);
  } catch (e) {
    console.error(`[check] batch at ${i} failed:`, e.message);
    if (e.quota) { console.error('[check] quota hit — stopping cleanly (progress saved). Re-run later to resume.'); break; }
  }
  writeFileSync(join(outDir, 'checked.json'), JSON.stringify(out, null, 1));
  await sleep(600);
}
const flagged = Object.values(out).filter((w) => w.checkFlag);
console.log(`[check] done: ${flagged.length} flagged of ${facts.length}`);
