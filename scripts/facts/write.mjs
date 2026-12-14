// write.mjs — for each merged record, have Gemini write the spoken "fact"
// FROM THE SOURCE TEXT ONLY. Batches of ~20. Output: out/written.json.
//   node scripts/facts/write.mjs [--limit N] [--samples]
// Re-runnable: records already in written.json (same key + source hash) are kept.
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { THEMES, KINDS, ERAS } from './config.mjs';
import { geminiText, sleep, hasKey } from './gemini.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
const merged = JSON.parse(readFileSync(join(outDir, 'merged.json'), 'utf8'));
const limitArg = process.argv.includes('--limit') ? parseInt(process.argv[process.argv.indexOf('--limit') + 1], 10) : null;
const samplesMode = process.argv.includes('--samples');
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 10);

let existing = {};
const writtenPath = join(outDir, 'written.json');
if (existsSync(writtenPath)) { try { existing = JSON.parse(readFileSync(writtenPath, 'utf8')); } catch (e) {} }

// Provided facts pass through verbatim (Mac's wording + source); only
// open-data records go to Gemini.
for (const m of merged) {
  if (!m.provided) continue;
  existing[m.key] = {
    key: m.key, hash: hash(m.sourceText), lat: m.lat, lng: m.lng,
    standLat: m.standLat, standLng: m.standLng,
    title: m.title, fact: m.provided.fact, skip: false, reason: '',
    themes: m.provided.themes, kind: m.provided.kind, era: m.provided.era,
    confidence: m.provided.confidence, visible: m.provided.visible,
    sources: m.sources
  };
}
const todo = merged.filter((m) => {
  if (m.provided) return false;
  const h = hash(m.sourceText);
  const prev = existing[m.key];
  return !prev || prev.hash !== h;
});
const work = limitArg ? todo.slice(0, limitArg) : todo;
console.log(`[write] ${merged.length} merged, ${todo.length} to write, processing ${work.length}${samplesMode ? ' (samples mode)' : ''}`);

const STYLE = `You write short spoken facts for Hannah, a walking-tour guide in Bath, UK, for older and international visitors.
Rules:
- Use ONLY the source text given for each item. No outside knowledge, no embellishment, no invented dates/names/numbers.
- 2-3 spoken sentences, warm and clear, written to be heard. Include one "look for" detail ONLY if the source supports it.
- If the source is too thin for an interesting true fact, output SKIP for that item.
- Assign themes from: ${THEMES.join(', ')}. Kind from: ${KINDS.join(', ')}. Era from: ${ERAS.join(', ')}.
- Confidence: "high" if fully supported by the source; "medium" if partly inferred; "legend" only if the source itself presents it as legend/story.
- visible: true if it can be seen from the street, else false.`;

function batchPrompt(batch) {
  const items = batch.map((m, i) => `ITEM ${i + 1} (key ${m.key}, title "${m.title}", at ${m.lat},${m.lng}):\n${m.sourceText.slice(0, 1500)}`).join('\n\n');
  return `${STYLE}\n\n${items}\n\nReply with JSON only: an array with one object per item, in order:
{"key":"...","skip":false,"title":"short title","fact":"2-3 spoken sentences","themes":["georgian"],"kind":"building","era":"georgian","confidence":"high","visible":true}
For skipped items: {"key":"...","skip":true,"reason":"too thin"}.`;
}

const BATCH = 20;
for (let i = 0; i < work.length; i += BATCH) {
  const batch = work.slice(i, i + BATCH);
  try {
    const text = await geminiText(batchPrompt(batch), { jsonMode: true, maxTokens: 4096 });
    const m = text.match(/\[[\s\S]*\]/);
    if (!m) throw new Error('no JSON array in reply');
    const arr = JSON.parse(m[0]);
    const byKey = Object.fromEntries(batch.map((b) => [b.key, b]));
    for (const a of arr) {
      const rec = byKey[a.key];
      if (!rec) continue;
      existing[a.key] = {
        key: a.key, hash: hash(rec.sourceText), lat: rec.lat, lng: rec.lng,
        standLat: rec.standLat, standLng: rec.standLng,
        title: a.title || rec.title, fact: a.fact || '', skip: !!a.skip, reason: a.reason || '',
        themes: (a.themes || []).filter((t) => THEMES.includes(t)),
        kind: KINDS.includes(a.kind) ? a.kind : 'building',
        era: ERAS.includes(a.era) ? a.era : 'georgian',
        confidence: ['high', 'medium', 'legend'].includes(a.confidence) ? a.confidence : 'medium',
        visible: a.visible !== false,
        sources: rec.sources
      };
    }
    console.log(`[write] batch ${Math.floor(i / BATCH) + 1}: ${arr.length} results`);
  } catch (e) {
    console.error(`[write] batch at ${i} failed:`, e.message);
    if (e.quota) { console.error('[write] quota hit — stopping cleanly (progress saved). Re-run later to resume.'); break; }
  }
  writeFileSync(writtenPath, JSON.stringify(existing, null, 1));
  await sleep(600);
}
const vals = Object.values(existing);
console.log(`[write] done: ${vals.filter((v) => !v.skip).length} facts, ${vals.filter((v) => v.skip).length} skipped, ${vals.length} total`);
