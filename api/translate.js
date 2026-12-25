// POST /api/translate { text, lang, name } -> { text }
import { langName, LANG_NAMES, sendJson, readJson, bodyError, geminiText, publicError, guard } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  if (!guard(req, res, 'translate')) return;
  let body;
  try { body = await readJson(req, 16 * 1024); } catch (e) { return bodyError(res, e); }
  const { text = '', lang = 'en', name = '' } = body;
  // Strings only, story-sized, and a language the app offers (review A3).
  if (typeof text !== 'string' || !text.trim()) return sendJson(res, 400, { error: 'text required' });
  if (text.length > 6000 || typeof name !== 'string' || name.length > 120) return sendJson(res, 413, { error: 'too_big' });
  if (typeof lang !== 'string' || !LANG_NAMES[lang]) return sendJson(res, 400, { error: 'bad lang' });
  if (lang === 'en') return sendJson(res, 200, { text });
  try {
    const out = await geminiText(
      `Translate this short tourist-guide story about ${name} in Bath into ${langName(lang)}. Keep names of places in their usual form. Reply with the translation only.\n\n${text}`
    );
    return sendJson(res, 200, { text: out });
  } catch (e) {
    console.log('[translate] error:', e.message);
    return sendJson(res, 502, { error: publicError(e) });
  }
}
