// Admin document workloads have their OWN credentials. Never pass the full
// environment to the student generate() helper: its alias discovery is broad.
import { createHash } from "node:crypto";
import { AiError, callGemini, parseJsonReply } from "../ai/providers.js";

const clean = value => String(value || "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim().replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "").trim();
const setting = value => value === undefined ? "missing" : clean(value) ? "present" : "empty";
const model = (value, fallback) => /^[\w@./:-]{1,160}$/.test(value || "") ? value : fallback;

export function adminProviderConfig(env = process.env) {
  const candidate = clean(env.ADMIN_GEMINI_API_KEY);
  // Accidentally pasting the old student credential under a new name is not
  // workload isolation. Refuse it rather than silently spending that key.
  const keyState = !candidate ? setting(env.ADMIN_GEMINI_API_KEY) : candidate === clean(env.GEMINI_API_KEY) ? "same_as_student" : /\s/.test(candidate) ? "invalid_format" : "present";
  const key = keyState === "present" ? candidate : "";
  const token = clean(env.ADMIN_CLOUDFLARE_API_TOKEN);
  const account = clean(env.ADMIN_CLOUDFLARE_ACCOUNT_ID);
  return {
    gemini: { configured: Boolean(key), key, state: keyState, model: model(env.ADMIN_GEMINI_MODEL, "gemini-flash-latest") },
    cloudflare: { configured: Boolean(token && !/\s/.test(token) && /^[a-f0-9]{32}$/i.test(account)), token, account,
      tokenState: !token ? setting(env.ADMIN_CLOUDFLARE_API_TOKEN) : /\s/.test(token) ? "invalid_format" : "present",
      accountState: !account ? setting(env.ADMIN_CLOUDFLARE_ACCOUNT_ID) : /^[a-f0-9]{32}$/i.test(account) ? "present" : "invalid_format",
      model: model(env.ADMIN_CLOUDFLARE_MODEL, "@cf/meta/llama-3.3-70b-instruct-fp8-fast") },
    timeoutMs: Math.min(Math.max(Number(env.ADMIN_AI_TIMEOUT_MS) || 90_000, 5_000), 240_000)
  };
}

export function describeAdminProviders(env = process.env) {
  const c = adminProviderConfig(env);
  return {
    configured: c.gemini.configured || c.cloudflare.configured,
    gemini: { configured: c.gemini.configured, setting_state: c.gemini.state, model: c.gemini.model },
    cloudflare: { configured: c.cloudflare.configured, token_state: c.cloudflare.tokenState, account_state: c.cloudflare.accountState, model: c.cloudflare.model },
    ocr: c.gemini.configured ? "admin_gemini" : clean(env.OCR_SPACE_API_KEY) ? "ocr_space" : null,
    isolation: "admin_only"
  };
}

// extractDocument is also a general-purpose local PDF/Word reader. Give its
// capability check ONLY the admin Gemini key, never the student's credentials.
export function adminExtractionEnv(env = process.env) {
  const c = adminProviderConfig(env);
  return {
    GEMINI_API_KEY: c.gemini.key,
    GEMINI_MODELS: c.gemini.model,
    OCR_SPACE_API_KEY: env.OCR_SPACE_API_KEY,
    DOCUMENT_AI_KEY_NAME: "ADMIN_GEMINI_API_KEY",
    DOCUMENT_OCR_MAX_PAGES: env.DOCUMENT_OCR_MAX_PAGES,
    DOCUMENT_OCR_BATCH_PAGES: env.DOCUMENT_OCR_BATCH_PAGES
  };
}

async function cloudflare(request, config, fetchImpl) {
  if (request.messages?.some(message => message.attachments?.length)) throw new AiError(400, "Cloudflare processes extracted text. Scanned PDFs and photos need ADMIN_GEMINI_API_KEY for OCR first.", "ADMIN_OCR_REQUIRED");
  const maxTokens = Math.min(request.maxTokens || 8192, 16384);
  const controller = new AbortController();
  let timer;
  // Cover connection AND response-body reads, even a transport that ignores
  // AbortSignal. A user-triggered test cannot occupy the API indefinitely.
  try {
    return await Promise.race([
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new AiError(504, "Cloudflare Workers AI exceeded the admin deadline.", "ADMIN_PROVIDER_TIMEOUT", { retryable: true }));
        }, config.timeoutMs);
      }),
      (async () => {
        const response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${config.cloudflare.account}/ai/run/${config.cloudflare.model}`, {
          method: "POST", redirect: "error",
          headers: { Authorization: `Bearer ${config.cloudflare.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [{ role: "system", content: request.system || "Process the administrator's document." },
            ...(request.messages || []).map(message => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.text || "" }))],
          max_tokens: maxTokens, temperature: request.temperature ?? 0 }),
          signal: controller.signal
        });
        // Do not echo upstream errors: some providers include credential text.
        if (!response.ok) {
          const status = response.status, auth = [401, 403].includes(status), quota = [402, 429].includes(status), timeout = [408, 504].includes(status);
          const code = auth ? "ADMIN_PROVIDER_AUTH" : quota ? "ADMIN_PROVIDER_QUOTA" : status === 404 ? "ADMIN_MODEL_UNAVAILABLE"
            : timeout ? "ADMIN_PROVIDER_TIMEOUT" : status === 413 ? "ADMIN_REQUEST_TOO_LARGE" : status >= 500 ? "ADMIN_PROVIDER_UNAVAILABLE" : "ADMIN_PROVIDER_FAILED";
          throw new AiError(auth || status === 404 ? 503 : quota ? 429 : timeout ? 504 : status === 413 ? 413 : 502,
            auth ? "Cloudflare rejected the admin token or account permission. Check ADMIN_CLOUDFLARE_API_TOKEN and its Workers AI access."
              : quota ? "Cloudflare Workers AI rate limit or allowance was reached. Check the admin account usage."
                : `Cloudflare Workers AI could not process this request (HTTP ${status}).`, code, { retryable: true });
        }
        const body = await response.json().catch(() => null);
        const result = body?.result;
        if (["content_filter", "safety"].includes(String(result?.finish_reason || "").toLowerCase())) {
          throw new AiError(422, "Cloudflare declined this document under its content policy. Automatic failover does not bypass safety restrictions.", "ADMIN_PROVIDER_SAFETY");
        }
        const text = result?.response;
        if (body?.success === false || typeof text !== "string" || !text.trim()) throw new AiError(502, "Cloudflare returned no document text. Check the configured Workers AI text model.", "ADMIN_PROVIDER_EMPTY");
        return { text: text.trim(), provider: "cloudflare", model: config.cloudflare.model,
          truncated: result.finish_reason === "length" || Number(result.usage?.completion_tokens) >= maxTokens };
      })()
    ]);
  } catch (error) {
    if (error instanceof AiError) throw error;
    throw new AiError(502, "Cloudflare Workers AI could not be reached. Check the API service's provider connection.", "ADMIN_PROVIDER_UNAVAILABLE", { retryable: true });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

const LABELS = { cloudflare: "Cloudflare", gemini: "Admin Gemini" };
const COOLDOWN_MS = { ADMIN_PROVIDER_QUOTA: 60_000, ADMIN_PROVIDER_AUTH: 60_000, ADMIN_MODEL_UNAVAILABLE: 60_000,
  ADMIN_PROVIDER_TIMEOUT: 30_000, ADMIN_PROVIDER_UNAVAILABLE: 30_000 };

// Never propagate raw upstream detail, transport errors, key fingerprints or
// a provider's arbitrary error code into a job, warning or public response.
function providerError(error, name) {
  if (name === "cloudflare" && error instanceof AiError && /^ADMIN_/.test(error.code)) return error;
  const errors = {
    PROVIDER_QUOTA: [429, "Admin Gemini rate limit, quota or billing allowance was reached. Check the admin Google project's limits.", "ADMIN_PROVIDER_QUOTA"],
    PROVIDER_AUTH: [503, "Google rejected the admin Gemini credential or its permissions. Check ADMIN_GEMINI_API_KEY on this API service, not the student key.", "ADMIN_PROVIDER_AUTH"],
    MODEL_UNAVAILABLE: [503, "The configured admin Gemini model is unavailable for this project. Check ADMIN_GEMINI_MODEL and the admin key's model access.", "ADMIN_MODEL_UNAVAILABLE"],
    PROVIDER_TIMEOUT: [504, "The admin Gemini request exceeded its deadline. Try a smaller document section; status-API errors are separate from provider errors.", "ADMIN_PROVIDER_TIMEOUT"],
    PROVIDER_UNAVAILABLE: [502, "The admin Gemini provider is temporarily unavailable. Your reviewed text can be retained while you check the admin connections.", "ADMIN_PROVIDER_UNAVAILABLE"],
    PROVIDER_EMPTY: [502, "Admin Gemini returned no document text.", "ADMIN_PROVIDER_EMPTY"],
    PROVIDER_INVALID_RESPONSE: [502, "Admin Gemini returned an unreadable response.", "ADMIN_PROVIDER_INVALID_RESPONSE"],
    PROVIDER_TOO_LARGE: [413, "The document section exceeds the admin Gemini request limit. Split it into smaller sections.", "ADMIN_REQUEST_TOO_LARGE"],
    PROVIDER_SAFETY: [422, "Admin Gemini declined this document under its content policy. Automatic failover does not bypass safety restrictions.", "ADMIN_PROVIDER_SAFETY"]
  };
  const [status, message, code] = errors[error?.code] || [502, "Admin Gemini could not process this document. Check the admin model and provider diagnostics.", "ADMIN_PROVIDER_FAILED"];
  return new AiError(status, message, code, { retryable: code !== "ADMIN_PROVIDER_SAFETY" });
}

// Separate circuit state from the student registry. A bounded, process-local
// cooldown prevents every section/job hammering the same unavailable service.
// Rotation of a model/key/account gets a different internal fingerprint.
export function createAdminGenerator({ now = () => Date.now() } = {}) {
  const cooling = new Map();
  const identity = (name, config, vision) => createHash("sha256").update(JSON.stringify([
    name, config[name].model, config[name].key || config[name].token, config[name].account || "", vision ? "ocr" : "text"
  ])).digest("hex");
  return async function generate(request, { env = process.env, fetchImpl = fetch, provider = "auto", allowFallback = true, validateReply } = {}) {
    if (!["auto", "cloudflare", "gemini"].includes(provider)) throw new AiError(400, "Choose Auto, Cloudflare or Admin Gemini.", "VALIDATION_ERROR");
    const config = adminProviderConfig(env);
    const vision = request.messages?.some(message => message.attachments?.length);
    if (vision && !config.gemini.configured) throw new AiError(503, "Scanned documents need the separate ADMIN_GEMINI_API_KEY (or configured OCR.space). The student key is never used.", "ADMIN_OCR_REQUIRED");
    const preferred = vision ? "gemini" : provider === "auto" ? "cloudflare" : provider;
    const order = vision ? ["gemini"] : [preferred, preferred === "cloudflare" ? "gemini" : "cloudflare"];
    const candidates = (allowFallback ? order : order.slice(0, 1)).filter(name => config[name].configured);
    if (!candidates.length) throw new AiError(503, "Admin AI is not configured. Add ADMIN_GEMINI_API_KEY or ADMIN_CLOUDFLARE_ACCOUNT_ID plus ADMIN_CLOUDFLARE_API_TOKEN in the server environment. The student Gemini key is not a fallback.", "ADMIN_AI_NOT_CONFIGURED");
    for (const [key, info] of cooling) if (info.until <= now()) cooling.delete(key);
    const deadline = now() + config.timeoutMs;
    const attempts = [], errors = [];
    for (const [index, name] of candidates.entries()) {
      const id = identity(name, config, vision), held = allowFallback && cooling.get(id);
      if (held) {
        attempts.push({ provider: name, model: config[name].model, status: "skipped", code: held.error.code });
        errors.push(held.error);
        continue;
      }
      try {
        // One total deadline for this section/OCR batch. Reserve a fair share
        // for each remaining compatible writer, including stalled body reads.
        const remaining = candidates.slice(index).filter(next => !allowFallback || !cooling.has(identity(next, config, vision))).length;
        const left = deadline - now();
        if (left <= 0) throw new AiError(504, "The admin document request exceeded its deadline.", "ADMIN_PROVIDER_TIMEOUT");
        const timeoutMs = Math.max(1, Math.floor(left / remaining));
        const result = name === "cloudflare" ? await cloudflare(request, { ...config, timeoutMs }, fetchImpl)
          : await callGemini(config.gemini.model, request, { key: config.gemini.key, fetchImpl, timeoutMs });
        if (!result?.text?.trim()) throw new AiError(502, "The admin provider returned no document text.", "ADMIN_PROVIDER_EMPTY");
        if (request.json) {
          const parsed = parseJsonReply(result.text);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || result.truncated) {
            throw new AiError(502, "The admin provider returned incomplete or invalid document JSON.", "ADMIN_PROVIDER_INVALID_RESPONSE");
          }
        }
        // Server-owned structured-import validation runs BEFORE accepting a
        // writer. Invalid question/case output can therefore fail over too.
        if (validateReply && !validateReply(result)) throw new AiError(502, "The admin provider returned unusable structured document text.", "ADMIN_PROVIDER_INVALID_RESPONSE");
        cooling.delete(id);
        const warnings = attempts.map(attempt => `${LABELS[attempt.provider]} ${attempt.status === "skipped" ? "is cooling down after" : "failed with"} ${attempt.code}; switched automatically to ${LABELS[name]}. No student key was used.`);
        if (!config[preferred].configured) warnings.unshift(`${LABELS[preferred]} is not configured; ${LABELS[name]} was used automatically. No student key was used.`);
        const fallback = attempts.length > 0 || name !== preferred;
        attempts.push({ provider: name, model: config[name].model, status: "succeeded" });
        return { ...result, provider: name, model: config[name].model, warnings, fallback, attempts };
      } catch (error) {
        const safe = error instanceof AiError && /^ADMIN_/.test(error.code) ? error : providerError(error, name);
        if (safe.code === "ADMIN_PROVIDER_SAFETY") throw safe;
        errors.push(safe);
        attempts.push({ provider: name, model: config[name].model, status: "failed", code: safe.code });
        const duration = COOLDOWN_MS[safe.code];
        if (duration) {
          if (cooling.size >= 64 && !cooling.has(id)) cooling.delete(cooling.keys().next().value);
          cooling.set(id, { until: now() + duration, error: safe });
        }
      }
    }
    if (errors.length === 1) throw errors[0];
    const summary = attempts.map(attempt => `${LABELS[attempt.provider]}: ${attempt.code}${attempt.status === "skipped" ? " (cooling down)" : ""}`).join("; ");
    throw new AiError(503, `All configured admin text providers failed (${summary}). Keep the reviewed text, check Connections & setup and retry. No student key was used.`, "ADMIN_PROVIDERS_EXHAUSTED", { retryable: true });
  };
}

export const generateAdmin = createAdminGenerator();

// Explicit, bounded live acceptance probe. Never called by /status or health,
// never selects Auto/fallback, never touches Neon or sends a document.
export async function testAdminProvider(provider, { env = process.env, fetchImpl = fetch } = {}) {
  if (!["gemini", "cloudflare"].includes(provider)) throw new AiError(400, "Choose Admin Gemini or Cloudflare for this explicit connection test.", "VALIDATION_ERROR");
  const started = Date.now();
  await generateAdmin({ system: "Connection test only. Reply with READY. No research or tools.",
    messages: [{ role: "user", text: "Reply with READY." }], temperature: 0, maxTokens: provider === "gemini" ? 512 : 32 },
    { env: { ...env, ADMIN_AI_TIMEOUT_MS: Math.min(Number(env.ADMIN_AI_TIMEOUT_MS) || 20_000, 20_000) }, fetchImpl, provider, allowFallback: false });
  // Only return our selected/configured identifiers, never arbitrary upstream
  // text or model metadata. Explicit selection above guarantees no failover.
  return { ok: true, provider, model: adminProviderConfig(env)[provider].model, elapsed_ms: Date.now() - started, check: "live_provider_request" };
}
