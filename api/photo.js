// POST /api/photo  multipart: image (jpeg), question, lang, near
// Returns { text }
import { stories, storiesNear, langName, sendJson, geminiText, publicError, guard } from './_lib.js';

export const config = { api: { bodyParser: false } };
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

async function readMultipart(req) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    // A phone photo resized by the app is well under 1 MB (review A3).
    if (n > MAX_PHOTO_BYTES) { const e = new Error('too_big'); e.code = 'too_big'; throw e; }
    chunks.push(c);
  }
  const buf = Buffer.concat(chunks);
  const ct = req.headers['content-type'] || '';
  const boundary = ct.split('boundary=')[1];
  if (!boundary) throw new Error('no boundary');
  const parts = {};
  const sep = Buffer.from('--' + boundary);
  let start = buf.indexOf(sep);
  while (start !== -1) {
    let end = buf.indexOf(sep, start + sep.length);
    if (end === -1) break;
    const part = buf.subarray(start + sep.length, end);
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headers = part.subarray(0, headerEnd).toString('utf8');
      const data = part.subarray(headerEnd + 4, part.length - 2); // strip trailing CRLF
      const nameMatch = headers.match(/name="([^"]+)"/);
      const fileMatch = headers.match(/filename="([^"]*)"/);
      const typeMatch = headers.match(/Content-Type:\s*([^\r\n]+)/i);
      if (nameMatch) {
        const name = nameMatch[1];
        if (fileMatch && fileMatch[1]) parts[name] = { data: Buffer.from(data), mime: (typeMatch && typeMatch[1].trim()) || 'image/jpeg' };
        else parts[name] = data.toString('utf8');
      }
    }
    start = end;
  }
  return parts;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  if (!guard(req, res, 'photo')) return;
  try {
    let parts;
    try { parts = await readMultipart(req); } catch (e) { return sendJson(res, e.code === 'too_big' ? 413 : 400, { error: e.code === 'too_big' ? 'too_big' : 'bad body' }); }
    const img = parts.image;
    if (!img) return sendJson(res, 400, { error: 'image required' });
    const q = String(parts.question || 'What is this?').slice(0, 500);
    const lang = String(parts.lang || 'en').slice(0, 5);
    const near = String(parts.near || '').slice(0, 2000);
    const lat = parseFloat(parts.lat);
    const lng = parseFloat(parts.lng);
    const hasPos = Number.isFinite(lat) && Number.isFinite(lng);
    const prompt = `You are Hannah — that is YOUR name. You are a warm, knowledgeable walking guide for visitors to Bath, UK. The person you are talking to is your visitor: they are NOT Hannah, and you must never greet them as Hannah or call them Hannah. Many visitors are older or from abroad: use clear, simple language. Plain text, no markdown. Reply in ${langName(lang)}.
The visitor has just taken this photo and asks: "${q}"
${near}
Work out what the photo shows: a landmark, a building or architectural detail, a carving or plaque, a shop, a café, a pub or a restaurant, or something else. Use the visitor's position to help.
- If it is a landmark or building, say what it is and share one or two memorable facts, then suggest what to look for.
- If it is a café, pub or restaurant, describe what you can see (style, what it seems to serve, any menu or sign you can read). Never invent ratings, prices or opening hours.
- If you cannot tell for sure, say what it might be and how confident you are. Never guess a name as if it were certain.
Keep it to 3–5 sentences.
Known landmark stories you can draw on:
${hasPos ? storiesNear(lat, lng, 20) : stories()}`;
    const text = await geminiText(prompt, { images: [{ mime: img.mime, data: img.data.toString('base64') }], timeoutMs: 30000 });
    return sendJson(res, 200, { text });
  } catch (e) {
    console.log('[photo] error:', e.message);
    return sendJson(res, 502, { error: publicError(e) });
  }
}
