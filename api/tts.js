// POST /api/tts { text, lang } -> audio (Edge TTS natural voice, free/no key; ElevenLabs if configured; Gemini TTS; else 501 -> browser voice)
import { sendJson, readJson } from './_lib.js';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const EDGE_VOICES = {
  en: 'en-GB-SoniaNeural', de: 'de-DE-KatjaNeural', fr: 'fr-FR-DeniseNeural',
  es: 'es-ES-ElviraNeural', it: 'it-IT-ElsaNeural', nl: 'nl-NL-FennaNeural',
  pl: 'pl-PL-AgnieszkaNeural', zh: 'zh-CN-XiaoxiaoNeural', ja: 'ja-JP-NanamiNeural', ko: 'ko-KR-SunHiNeural'
};

async function edgeSpeak(text, lang) {
  const voice = EDGE_VOICES[lang] || EDGE_VOICES.en;
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);
    const chunks = [];
    for await (const c of audioStream) chunks.push(c);
    return Buffer.concat(chunks);
  } finally {
    try { tts.close(); } catch (e) {}
  }
}

// Stream Edge TTS audio to the client as it is generated (first sound in <1s)
async function edgeStream(res, text, lang) {
  const voice = EDGE_VOICES[lang] || EDGE_VOICES.en;
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Transfer-Encoding', 'chunked');
    for await (const c of audioStream) res.write(c);
    res.end();
    return true;
  } catch (e) {
    return false;
  } finally {
    try { tts.close(); } catch (e) {}
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, 400, { error: 'bad json' }); }
  const text = (body.text || '').slice(0, 1200);
  if (!text) return sendJson(res, 400, { error: 'text required' });

  // 1) Edge TTS streamed — natural neural voices, free, no key, first sound <1s
  if (await edgeStream(res, text, body.lang || 'en')) return;

  // 2) ElevenLabs (most natural) if keys present — short answers keep character use low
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

  // 3) Gemini TTS if key present — natural neural voice (same family as Gemini Live)
  const gKey = process.env.GEMINI_API_KEY;
  if (gKey) {
    const voice = process.env.GEMINI_TTS_VOICE || 'Kore';
    for (const model of ['gemini-3.8-flash-preview-tts', 'gemini-2.5-flash-preview-tts']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gKey },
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

  // 4) No server voice available — client falls back to browser speechSynthesis
  return sendJson(res, 501, { error: 'no tts configured' });
}
