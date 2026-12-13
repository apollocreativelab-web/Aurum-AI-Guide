// POST /api/live-token -> { token, model } ephemeral token for Gemini Live.
// The real GEMINI_API_KEY never leaves the server; the browser connects
// directly to the Live API with this short-lived, locked token.
import { sendJson } from './_lib.js';

export const LIVE_MODEL = 'gemini-4-live';

export default async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return sendJson(res, 500, { error: 'GEMINI_API_KEY not set' });
  const now = Date.now();
  const body = {
    uses: 1,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
    liveConnectConstraints: {
      model: LIVE_MODEL,
      config: {
        sessionResumption: {},
        responseModalities: ['AUDIO'],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} }
      }
    }
  };
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.name) {
      console.log('[live-token] failed', r.status, JSON.stringify(j).slice(0, 300));
      return sendJson(res, 502, { error: 'token mint failed', status: r.status });
    }
    return sendJson(res, 200, { token: j.name, model: LIVE_MODEL });
  } catch (e) {
    return sendJson(res, 502, { error: String(e.message || e) });
  }
}
