// POST /api/translate { text, lang, name } -> { text }
import { langName, sendJson, readJson, geminiText, publicError } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'bad json' }); }
  const { text = '', lang = 'en', name = '' } = body;
  if (!text) return sendJson(res, 400, { error: 'text required' });
  if (lang === 'en') return sendJson(res, 200, { text });
  try {
    const out = await geminiText(
      `Translate this short tourist-guide story about ${name} in Bath into ${langName(lang)}. Keep names of places in their usual form. Reply with the translation only.\n\n${text}`,
      { model: 'gemini-3.8-flash' }
    );
    return sendJson(res, 200, { text: out });
  } catch (e) {
    console.log('[translate] error:', e.message);
    return sendJson(res, 502, { error: publicError(e) });
  }
}
