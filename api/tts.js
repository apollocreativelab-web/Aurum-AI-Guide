// POST /api/tts { text, lang } -> audio/mpeg (ElevenLabs if configured, else Gemini TTS, else 501 -> browser voice)
import { sendJson, readJson } from './_lib.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'bad json' }); }
  const text = (body.text || '').slice(0, 1200);
  if (!text) return sendJson(res, 400, { error: 'text required' });

  // 1) ElevenLabs (best voices) if keys present
  const elKey = process.env.ELEVENLABS_API_KEY;
  const elVoice = process.env.ELEVENLABS_VOICE_ID;
  if (elKey && elVoice) {
    try {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${elVoice}`, {
        method: 'POST',
        headers: { 'xi-api-key': elKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' })
      });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        res.statusCode = 200; res.setHeader('Content-Type', 'audio/mpeg');
        return res.end(buf);
      }
    } catch (e) { /* fall through */ }
  }

  // 2) Gemini TTS if key present — natural neural voice (same family as Gemini Live)
  const gKey = process.env.GEMINI_API_KEY;
  if (gKey) {
    const voice = process.env.GEMINI_TTS_VOICE || 'Kore';
    for (const model of ['gemini-3.8-flash-preview-tts', 'gemini-2.5-flash-preview-tts']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${gKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text }] }],
            generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
          })
        });
        if (r.ok) {
          const j = await r.json();
          const b64 = j?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (b64) {
            res.statusCode = 200; res.setHeader('Content-Type', 'audio/wav');
            return res.end(Buffer.from(b64, 'base64'));
          }
        }
      } catch (e) { /* try next model */ }
    }
  }

  // 3) No server voice configured — client falls back to browser speechSynthesis
  return sendJson(res, 501, { error: 'no tts configured' });
}
