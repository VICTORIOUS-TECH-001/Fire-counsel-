// Gemini Live voice sessions. The browser never receives GEMINI_API_KEY: this
// module exchanges it server-side for a single-use, short-lived ephemeral token
// that the browser uses to open the realtime socket itself. Audio never passes
// through this server, Neon or R2.
//
// Isolation: only GEMINI_API_KEY is read. ADMIN_GEMINI_API_KEY (document OCR,
// separate quota) is deliberately never used for student voice.

export const LIVE_VOICE_DEFAULT_MODEL = "gemini-live-1";
export const LIVE_VOICE_TOKEN_URL = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
const MODEL_PATTERN = /^[\w.-]{1,80}$/;
const TOKEN_TTL_MS = 30 * 60_000;
const NEW_SESSION_TTL_MS = 60_000;

export class LiveVoiceError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const isTrue = (value) => /^\s*(?:true|1|yes|on)\s*$/i.test(String(value ?? ""));

export function liveVoiceConfig(env = process.env) {
  const apiKey = String(env.GEMINI_API_KEY ?? "").trim();
  const requestedModel = String(env.GEMINI_LIVE_MODEL ?? "").trim() || LIVE_VOICE_DEFAULT_MODEL;
  const modelValid = MODEL_PATTERN.test(requestedModel) && !/^(?:AIza|AQ\.)/.test(requestedModel);
  return {
    enabled: isTrue(env.GEMINI_LIVE_ENABLED),
    configured: Boolean(apiKey) && modelValid,
    apiKey,
    model: modelValid ? requestedModel : null,
    modelState: modelValid ? "present" : "invalid_format"
  };
}

// Returns only what the browser needs: the token, the model name and expiry.
export async function createLiveVoiceSession({ env = process.env, fetchImpl = fetch, now = Date.now(), timeoutMs = 15_000 } = {}) {
  const config = liveVoiceConfig(env);
  if (!config.enabled) throw new LiveVoiceError(404, "Voice conversation is not enabled on this server.", "LIVE_VOICE_DISABLED");
  if (!config.configured) throw new LiveVoiceError(503, "Voice conversation is not configured on this server.", "LIVE_VOICE_NOT_CONFIGURED");

  const expireTime = new Date(now + TOKEN_TTL_MS).toISOString();
  const newSessionExpireTime = new Date(now + NEW_SESSION_TTL_MS).toISOString();
  let response;
  try {
    response = await fetchImpl(LIVE_VOICE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify({ uses: 1, expireTime, newSessionExpireTime }),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    // Never echo the upstream error: it can contain request details.
    throw new LiveVoiceError(502, "Voice service could not be reached. Try again shortly.", "LIVE_VOICE_UNREACHABLE");
  }
  if (!response.ok) {
    const status = response.status === 429 ? 429 : 502;
    throw new LiveVoiceError(status, status === 429 ? "Voice service is busy. Try again shortly." : "Voice service is unavailable right now.", "LIVE_VOICE_UPSTREAM");
  }
  const data = await response.json().catch(() => null);
  const token = typeof data?.name === "string" ? data.name : "";
  if (!token) throw new LiveVoiceError(502, "Voice service returned no session.", "LIVE_VOICE_UPSTREAM");
  return {
    token,
    model: config.model,
    expires_at: expireTime,
    new_session_expires_at: newSessionExpireTime
  };
}

// Express handler factory, mounted on the AI router behind verifyFirebaseToken.
export function createVoiceSessionHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async function voiceSession(req, res) {
    try {
      const session = await createLiveVoiceSession({ env, fetchImpl });
      res.set("Cache-Control", "no-store");
      return res.json(session);
    } catch (error) {
      if (error instanceof LiveVoiceError) return res.status(error.status).json({ error: error.message, code: error.code });
      console.error("Live voice session failed:", error?.name || "error");
      return res.status(500).json({ error: "Voice conversation could not start. Try again shortly.", code: "LIVE_VOICE_FAILED" });
    }
  };
}
