// Admin document workloads have their OWN credentials. Never pass the full
// environment to the student generate() helper: its alias discovery is broad.
import { createHash } from "node:crypto";
import { AiError, aiConfig, callGemini, callGroq, callVictorious, parseJsonReply } from "../ai/providers.js";
import { ADMIN_LABELS as LABELS, ADMIN_COOLDOWN_MS as COOLDOWN_MS, ADMIN_ACCOUNT_ERRORS, adminHttpError, adminProviderError } from "./adminErrors.js";

const clean = value => String(value || "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim().replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "").trim();
const setting = value => value === undefined ? "missing" : clean(value) ? "present" : "empty";
const DEFAULT_GEMINI = ["gemini-3.5-flash-lite", "gemini-4-hydrogen"];
const ORDER = ["gemini", "cloudflare", "groq"];
const MODEL_PATTERNS = { gemini: /^[\w.-]{1,120}$/, groq: /^[\w.-]{1,80}(?:\/[\w.-]{1,80})?$/, cloudflare: /^@(?:cf|hf)\/[\w.-]+\/[\w./-]{1,120}$/ };
const validModel = (name, value) => MODEL_PATTERNS[name].test(value) && !/^(?:AIza|AQ\.|gsk_|sk-|xai-)/.test(value)
  && value.split("/").every(part => part && part !== "." && part !== "..");

function modelsFor(name, env, defaults, secrets) {
  const prefix = `ADMIN_${name.toUpperCase()}`;
  const list = clean(env[`${prefix}_MODELS`]);
  const singular = clean(env[`${prefix}_MODEL`]);
  // An explicit list is exact: do not silently append an unapproved model.
  // The old singular setting remains the first preference during migration.
  const models = [...new Set(list ? list.split(",").map(item => item.trim()) : singular ? [singular, ...defaults] : defaults)];
  const valid = models.length > 0 && models.length <= 4 && models.every(item => validModel(name, item) && !secrets.includes(item));
  return { models: valid ? models : [], modelState: valid ? "present" : "invalid_format" };
}
function privateKey(candidate, students) {
  const key = clean(candidate);
  const state = !key ? setting(candidate) : students.includes(key) ? "same_as_student" : /\s/.test(key) ? "invalid_format" : "present";
  return { key: state === "present" ? key : "", state };
}

export function adminProviderConfig(env = process.env) {
  // Compare, but never ROUTE using, non-admin values. This also refuses an
  // identical student key stored under a legacy/misspelled provider alias.
  const studentSettings = Object.entries(env).filter(([name]) => !/^ADMIN_/i.test(name));
  const studentValues = studentSettings.map(([, value]) => clean(value)).filter(Boolean);
  const studentSecrets = studentSettings.filter(([name, value]) => /KEY|TOKEN|SECRET/i.test(name) || /^(?:AIza|gsk_|sk-)/.test(clean(value))).map(([, value]) => value);
  const secrets = [...studentSecrets, env.ADMIN_GEMINI_API_KEY, env.ADMIN_GROQ_API_KEY, env.ADMIN_CLOUDFLARE_API_TOKEN, env.ADMIN_CLOUDFLARE_ACCOUNT_ID].map(clean).filter(Boolean);
  const gemini = { ...privateKey(env.ADMIN_GEMINI_API_KEY, studentValues), ...modelsFor("gemini", env, DEFAULT_GEMINI, secrets) };
  const groq = { ...privateKey(env.ADMIN_GROQ_API_KEY, studentValues), ...modelsFor("groq", env, ["openai/gpt-oss-20b"], secrets),
    tokensPerMinute: Math.min(Math.max(Math.floor(Number(env.ADMIN_GROQ_TOKENS_PER_MINUTE)) || 8000, 2048), 1_000_000) };
  const token = clean(env.ADMIN_CLOUDFLARE_API_TOKEN), account = clean(env.ADMIN_CLOUDFLARE_ACCOUNT_ID);
  const cfModel = clean(env.ADMIN_CLOUDFLARE_MODEL) || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const cloudflare = { token, account, models: validModel("cloudflare", cfModel) && !secrets.includes(cfModel) ? [cfModel] : [],
    tokenState: !token ? setting(env.ADMIN_CLOUDFLARE_API_TOKEN) : /\s/.test(token) ? "invalid_format" : "present",
    accountState: !account ? setting(env.ADMIN_CLOUDFLARE_ACCOUNT_ID) : /^[a-f0-9]{32}$/i.test(account) ? "present" : "invalid_format" };
  for (const item of [gemini, groq]) {
    item.configured = Boolean(item.key && item.models.length);
    item.model = item.models[0] || null;
  }
  cloudflare.model = cloudflare.models[0] || null;
  cloudflare.modelState = cloudflare.model ? "present" : "invalid_format";
  cloudflare.configured = cloudflare.tokenState === "present" && cloudflare.accountState === "present" && Boolean(cloudflare.model);
  const vicCfg = aiConfig(env).victorious;
  const victorious = {
    configured: vicCfg.configured,
    key: vicCfg.key,
    baseUrl: vicCfg.baseUrl,
    state: vicCfg.configured ? "present" : "missing",
    models: vicCfg.models,
    model: vicCfg.models[0] || null,
    modelState: vicCfg.configured ? "present" : "missing"
  };
  return { victorious, gemini, groq, cloudflare, timeoutMs: Math.min(Math.max(Number(env.ADMIN_AI_TIMEOUT_MS) || 90_000, 5_000), 240_000) };
}

export function describeAdminProviders(env = process.env) {
  const c = adminProviderConfig(env);
  const describe = name => ({ configured: c[name].configured, setting_state: c[name].state,
    model: c[name].model, models: c[name].models, model_state: c[name].modelState });
  const hasLegacyAdmin = ORDER.some(name => c[name].configured);
  return {
    configured: hasLegacyAdmin || c.victorious.configured,
    victorious: { configured: c.victorious.configured, setting_state: c.victorious.state,
      model: c.victorious.model, models: c.victorious.models, model_state: c.victorious.modelState },
    gemini: describe("gemini"), groq: describe("groq"),
    cloudflare: { configured: c.cloudflare.configured, token_state: c.cloudflare.tokenState, account_state: c.cloudflare.accountState,
      model: c.cloudflare.model, models: c.cloudflare.models, model_state: c.cloudflare.modelState },
    order: c.victorious.configured && !hasLegacyAdmin ? ["victorious"] : ORDER, ocr: c.gemini.configured ? "admin_gemini" : clean(env.OCR_SPACE_API_KEY) ? "ocr_space" : null,
    isolation: c.victorious.configured && !hasLegacyAdmin ? "shared_victorious" : "admin_only"
  };
}

// Give the local PDF/Word reader ONLY the admin Gemini capability/config.
export function adminExtractionEnv(env = process.env) {
  const c = adminProviderConfig(env);
  return { GEMINI_API_KEY: c.gemini.key && c.gemini.configured ? c.gemini.key : "", GEMINI_MODELS: c.gemini.models.join(","),
    OCR_SPACE_API_KEY: env.OCR_SPACE_API_KEY, DOCUMENT_AI_KEY_NAME: "ADMIN_GEMINI_API_KEY",
    DOCUMENT_OCR_MAX_PAGES: env.DOCUMENT_OCR_MAX_PAGES, DOCUMENT_OCR_BATCH_PAGES: env.DOCUMENT_OCR_BATCH_PAGES };
}

async function cloudflare(request, config, fetchImpl, timeoutMs) {
  const maxTokens = Math.min(request.maxTokens || 8192, 16384), controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      new Promise((_, reject) => { timer = setTimeout(() => {
        controller.abort(); reject(new AiError(504, "Cloudflare Workers AI exceeded the admin deadline.", "ADMIN_PROVIDER_TIMEOUT", { retryable: true }));
      }, timeoutMs); }),
      (async () => {
        const response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${config.account}/ai/run/${config.model}`, {
          method: "POST", redirect: "error", headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [{ role: "system", content: request.system || "Process the administrator's document." },
            ...(request.messages || []).map(message => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.text || "" }))],
          max_tokens: maxTokens, temperature: request.temperature ?? 0 }), signal: controller.signal
        });
        if (!response.ok) throw await adminHttpError("cloudflare", response);
        const body = await response.json().catch(() => null), result = body?.result;
        if (["content_filter", "safety"].includes(String(result?.finish_reason || "").toLowerCase())) {
          throw new AiError(422, "Cloudflare declined this document under its content policy. Automatic failover does not bypass safety restrictions.", "ADMIN_PROVIDER_SAFETY");
        }
        const text = result?.response;
        if (body?.success === false || typeof text !== "string" || !text.trim()) throw new AiError(502, "Cloudflare returned no document text. Check its configured Workers AI text model.", "ADMIN_PROVIDER_EMPTY");
        return { text: text.trim(), provider: "cloudflare", model: config.model,
          truncated: result.finish_reason === "length" || Number(result.usage?.completion_tokens) >= maxTokens };
      })()
    ]);
  } catch (error) {
    if (error instanceof AiError) throw error;
    throw new AiError(502, "Cloudflare Workers AI could not be reached. Check its provider connection; a connection error does not prove a quota block.", "ADMIN_PROVIDER_UNAVAILABLE", { retryable: true });
  } finally { clearTimeout(timer); controller.abort(); }
}

const attemptLabel = item => `${LABELS[item.provider]} (${item.model})`;
const errorInfo = error => ({ code: error.code, ...(error.http_status ? { http_status: error.http_status } : {}),
  ...(error.retry_after_seconds ? { retry_after_seconds: error.retry_after_seconds } : {}) });

// A bounded, admin-only model/key/account/capability circuit. Invalid document
// JSON is not a provider outage. Rotated credentials bypass the old circuit.
export function createAdminGenerator({ now = () => Date.now() } = {}) {
  const cooling = new Map();
  const identity = (item, config, vision) => createHash("sha256").update(JSON.stringify([
    item.provider, item.model, config[item.provider].key || config[item.provider].token, config[item.provider].account || "", vision ? "ocr" : "text"
  ])).digest("hex");
  function hold(id, error) {
    if (cooling.size >= 64 && !cooling.has(id)) cooling.delete(cooling.keys().next().value);
    cooling.set(id, { until: now() + COOLDOWN_MS[error.code], error });
  }
  return async function generate(request, { env = process.env, fetchImpl = fetch, provider = "auto", model, allowFallback = true, validateReply, timeoutMs: budget } = {}) {
    if (!["auto", "victorious", ...ORDER].includes(provider)) throw new AiError(400, "Choose Auto, Fire Counsel Ai (Victorious), Admin Gemini, Cloudflare or Admin Groq.", "VALIDATION_ERROR");
    const config = adminProviderConfig(env), vision = request.messages?.some(message => message.attachments?.length);
    const hasLegacyAdmin = ORDER.some(name => config[name].configured);
    const useVictoriousDirect = config.victorious.configured && (
      provider === "victorious"
      || (provider === "auto" && !hasLegacyAdmin)
      || (vision && !config.gemini.configured && !clean(env.OCR_SPACE_API_KEY))
    );
    if (vision && !config.gemini.configured && !useVictoriousDirect) throw new AiError(503, "Scanned documents need Victorious AI (AI_API_KEY), ADMIN_GEMINI_API_KEY, or configured OCR.space.", "ADMIN_OCR_REQUIRED");
    if (useVictoriousDirect) {
      const vModel = model || config.victorious.model || "auto";
      const deadline = now() + (Number.isFinite(budget) && budget > 0 ? Math.min(budget, config.timeoutMs) : config.timeoutMs);
      const vResult = await callVictorious(vModel, {
        system: request.system || "Process the administrator's document faithfully.",
        messages: (request.messages || []).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", text: m.text || "", ...(m.attachments?.length ? { attachments: m.attachments } : {}) })),
        temperature: request.temperature ?? 0,
        maxTokens: Math.min(request.maxTokens || 8192, 16384)
      }, { key: config.victorious.key, baseUrl: config.victorious.baseUrl, fetchImpl, timeoutMs: Math.max(5_000, deadline - now()) });
      if (!vResult?.text?.trim()) throw new AiError(502, "Fire Counsel Ai returned no document text.", "ADMIN_PROVIDER_EMPTY");
      if (request.json) {
        const parsed = parseJsonReply(vResult.text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || vResult.truncated) throw new AiError(502, "Fire Counsel Ai returned incomplete or invalid document JSON.", "ADMIN_PROVIDER_INVALID_RESPONSE");
      }
      if (validateReply && !validateReply(vResult)) throw new AiError(502, "The AI response failed source-completeness or structured-document validation. No partial paper was accepted.", "ADMIN_PROVIDER_INVALID_RESPONSE");
      return { text: vResult.text.trim(), provider: "victorious", model: vResult.model || vModel, truncated: Boolean(vResult.truncated), warnings: [], fallback: false, attempts: [{ provider: "victorious", model: vResult.model || vModel, status: "succeeded" }] };
    }
    if (model !== undefined && (provider === "auto" || provider === "victorious" || typeof model !== "string" || !config[provider].models.includes(model))) {
      throw new AiError(400, "Choose a configured admin model from Connections & setup. Arbitrary model names or URLs are not accepted.", "VALIDATION_ERROR");
    }
    const preferred = vision ? "gemini" : provider === "auto" ? ORDER[0] : provider;
    const order = vision ? ["gemini"] : [preferred, ...ORDER.filter(name => name !== preferred)];
    let candidates = order.filter(name => config[name].configured).flatMap(name => config[name].models.map(itemModel => ({ provider: name, model: itemModel })));
    if (allowFallback && model !== undefined && config[preferred].configured) {
      candidates = [{ provider: preferred, model }, ...candidates.filter(item => !(item.provider === preferred && item.model === model))];
    }
    if (!allowFallback) candidates = config[preferred].configured ? [{ provider: preferred, model: model || config[preferred].model }] : [];
    if (!candidates.length) throw new AiError(503, "Admin AI is not configured. Set AI_API_KEY (or VICTORIOUS_API_KEY) in Render, or configure an explicit admin model.", "ADMIN_AI_NOT_CONFIGURED");
    for (const [id, info] of cooling) if (info.until <= now()) cooling.delete(id);
    const deadline = now() + (Number.isFinite(budget) && budget > 0 ? Math.min(budget, config.timeoutMs) : config.timeoutMs);
    const attempts = [], errors = [];
    // No search, broad model discovery, student registry or streaming callbacks.
    const query = { ...request, search: false, onText: undefined };
    for (const [index, item] of candidates.entries()) {
      const { provider: name, model } = item, id = identity(item, config, vision), held = allowFallback && cooling.get(id);
      if (held) {
        attempts.push({ ...item, status: "skipped", ...errorInfo(held.error) }); errors.push(held.error); continue;
      }
      try {
        const remaining = candidates.slice(index).filter(next => !allowFallback || !cooling.has(identity(next, config, vision))).length;
        const left = deadline - now();
        if (left <= 0) throw new AiError(504, "The total admin document request deadline expired.", "ADMIN_PROVIDER_TIMEOUT");
        const timeoutMs = Math.max(1, Math.floor(left / remaining));
        const transport = async (url, init) => {
          const response = await fetchImpl(url, init);
          if (!response.ok) throw await adminHttpError(name, response);
          return response;
        };
        const result = name === "cloudflare" ? await cloudflare(query, config.cloudflare, fetchImpl, timeoutMs)
          : name === "groq" ? await callGroq(model, query, { key: config.groq.key, fetchImpl: transport, timeoutMs, tokensPerMinute: config.groq.tokensPerMinute })
            : await callGemini(model, query, { key: config.gemini.key, fetchImpl: transport, timeoutMs });
        if (!result?.text?.trim()) throw new AiError(502, "The admin provider returned no document text.", "ADMIN_PROVIDER_EMPTY");
        if (request.json) {
          const parsed = parseJsonReply(result.text);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || result.truncated) throw new AiError(502, "The admin provider returned incomplete or invalid document JSON.", "ADMIN_PROVIDER_INVALID_RESPONSE");
        }
        if (validateReply && !validateReply(result)) throw new AiError(502, "The admin response failed source-completeness or structured-document validation. No partial paper was accepted.", "ADMIN_PROVIDER_INVALID_RESPONSE");
        cooling.delete(id);
        const warnings = attempts.map(attempt => `${attemptLabel(attempt)} ${attempt.status === "skipped" ? "is cooling down after" : "failed with"} ${attempt.code}${attempt.http_status ? ` (HTTP ${attempt.http_status})` : ""}; switched automatically to ${attemptLabel(item)}. No student key was used.`);
        if (!config[preferred].configured) warnings.unshift(`${LABELS[preferred]} is not configured; ${attemptLabel(item)} was used automatically. No student key was used.`);
        const fallback = attempts.length > 0 || name !== preferred;
        attempts.push({ ...item, status: "succeeded" });
        return { ...result, ...item, warnings, fallback, attempts };
      } catch (error) {
        const safe = adminProviderError(error, name);
        if (safe.code === "ADMIN_PROVIDER_SAFETY") throw safe;
        errors.push(safe); attempts.push({ ...item, status: "failed", ...errorInfo(safe) });
        if (allowFallback && COOLDOWN_MS[safe.code]) {
          // Authentication/eligibility restrictions are account/project-wide;
          // quota, missing models, timeouts and outages can be model-specific.
          const heldItems = ADMIN_ACCOUNT_ERRORS.has(safe.code) ? candidates.filter(next => next.provider === name) : [item];
          for (const next of heldItems) hold(identity(next, config, vision), safe);
        }
      }
    }
    if (errors.length === 1) throw errors[0];
    const summary = attempts.map(attempt => `${attemptLabel(attempt)}: ${attempt.code}${attempt.http_status ? `/HTTP ${attempt.http_status}` : ""}${attempt.status === "skipped" ? " (cooling down)" : ""}`).join("; ");
    const error = new AiError(503, `All configured admin providers failed (${summary}). Keep the source and reviewed text. Test the named admin models in Connections & setup; no library save was replayed and no student key was used.`, "ADMIN_PROVIDERS_EXHAUSTED", { retryable: true });
    error.attempts = attempts;
    throw error;
  };
}

export const generateAdmin = createAdminGenerator();

// An explicit probe tests ONE allowlisted model. Status/health never infer
// provider health, spend quota, query models remotely or send a document.
export async function testAdminProvider(provider, { env = process.env, fetchImpl = fetch, model } = {}) {
  if (!["victorious", ...ORDER].includes(provider)) throw new AiError(400, "Choose Fire Counsel Ai (Victorious), Admin Gemini, Cloudflare or Admin Groq for this explicit connection test.", "VALIDATION_ERROR");
  const started = Date.now(), config = adminProviderConfig(env);
  await generateAdmin({ system: "Connection test only. Reply with READY. No research or tools.",
    messages: [{ role: "user", text: "Reply with READY." }], temperature: 0, maxTokens: provider === "gemini" ? 512 : provider === "groq" ? 256 : 32 },
  { env, fetchImpl, provider, model, allowFallback: false, timeoutMs: Math.min(config.timeoutMs, 20_000) });
  return { ok: true, provider, model: model || config[provider].model, elapsed_ms: Date.now() - started, check: "live_provider_request" };
}
