// POST /api/live-token -> { token, model } ephemeral token for Gemini Live.
// The real GEMINI_API_KEY never leaves the server; the browser connects
// directly to the Live API with this short-lived token. The setup is LOCKED
// server-side (model, voice, tools) via bidiGenerateContentSetup — the REST
// name for liveConnectConstraints — so the browser cannot change them.
// System instruction stays client-sent: it carries per-call context/history.
import { sendJson, readJson, loadTools, guard } from './_lib.js';

export const LIVE_MODEL = 'gemini-4-live';
const LIVE_VOICE = 'Kore';
const LANG_CODES = {
  en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT',
  nl: 'nl-NL', pl: 'pl-PL', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR'
};

// Short non-reversible hash of the locked setup (17 Dec night item 4g): the
// client logs it at connect so the logs show the same setup reached the session.
function shortHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  if (!guard(req, res, 'live-token')) return;
  const key = process.env.GEMINI_API_KEY;
  if (!key) return sendJson(res, 500, { error: 'GEMINI_API_KEY not set' });
  let lang = 'en';
  try { lang = String((await readJson(req, 2048)).lang || 'en').toLowerCase().slice(0, 5); } catch (e) {}
  const languageCode = LANG_CODES[lang] || LANG_CODES.en;
  const LIVE_TOOLS = loadTools();
  const now = Date.now();
  // fieldMask lists ONLY the locked fields: those come from this token's
  // setup, and everything else (systemInstruction, per-call context) is
  // taken from the browser's Live connection setup. Without a mask the
  // connection setup is ignored entirely, which silently dropped the
  // client's turn-detection settings (17 Dec item 2).
  const body = {
    uses: 1,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 10 * 60 * 1000).toISOString(),
    fieldMask: 'model,generationConfig,tools,sessionResumption,realtimeInputConfig,inputAudioTranscription,outputAudioTranscription,contextWindowCompression',
    bidiGenerateContentSetup: {
      model: 'models/' + LIVE_MODEL,
      sessionResumption: {},
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: LIVE_VOICE } },
          languageCode
        }
      },
      tools: LIVE_TOOLS,
      realtimeInputConfig: {
        automaticActivityDetection: {
          silenceDurationMs: 1000,
          prefixPaddingMs: 300,
          startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
          endOfSpeechSensitivity: 'END_SENSITIVITY_LOW'
        }
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {}, triggerTokens: '65536' }
    }
  };
  const setupHash = shortHash(JSON.stringify(body.bidiGenerateContentSetup));
  const toolsCount = LIVE_TOOLS[0]?.functionDeclarations?.length || 0;
  const toolsHash = shortHash(JSON.stringify(LIVE_TOOLS));
  console.log('[live-token] mint', JSON.stringify({ lang, languageCode, model: LIVE_MODEL, voice: LIVE_VOICE, tools: toolsCount, toolsHash, setupHash }));
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.name) {
      console.log('[live-token] failed', r.status, JSON.stringify(j).slice(0, 500));
      return sendJson(res, 502, { error: r.status === 429 || r.status === 503 ? 'busy' : 'failed' });
    }
    return sendJson(res, 200, { token: j.name, model: LIVE_MODEL, languageCode, setupHash, toolsHash, toolsCount });
  } catch (e) {
    console.log('[live-token] error:', e.message);
    return sendJson(res, 502, { error: 'failed' });
  }
}
