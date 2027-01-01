// Admin-only classifications. Never return provider messages, quota resource
// names, request ids, keys, account ids or arbitrary upstream reason strings.
import { AiError } from "../ai/providers.js";

export const ADMIN_LABELS = { victorious: "Fire Counsel Ai (Victorious)", gemini: "Admin Gemini", groq: "Admin Groq", cloudflare: "Cloudflare" };
export const ADMIN_COOLDOWN_MS = {
  ADMIN_PROVIDER_AUTH: 60_000, ADMIN_FREE_TIER_UNAVAILABLE: 60_000, ADMIN_VERIFICATION_REQUIRED: 60_000,
  ADMIN_PROJECT_RESTRICTED: 60_000, ADMIN_MODEL_UNAVAILABLE: 60_000, ADMIN_PROVIDER_QUOTA: 60_000,
  ADMIN_PROVIDER_TIMEOUT: 30_000, ADMIN_PROVIDER_UNAVAILABLE: 30_000
};
export const ADMIN_ACCOUNT_ERRORS = new Set(["ADMIN_PROVIDER_AUTH", "ADMIN_FREE_TIER_UNAVAILABLE", "ADMIN_VERIFICATION_REQUIRED", "ADMIN_PROJECT_RESTRICTED"]);

export async function adminHttpError(name, response) {
  const status = response.status, label = ADMIN_LABELS[name];
  let body;
  try { body = await response.json(); } catch { /* status alone is enough */ }
  // Read only to select OUR finite classifications. This text never escapes.
  const detail = String(body?.error?.message || body?.errors?.[0]?.message || "");
  const reason = (Array.isArray(body?.error?.details) ? body.error.details : []).find(item => typeof item?.["@type"] === "string" && item["@type"].endsWith("/google.rpc.ErrorInfo"))?.reason;
  const internal = Number(body?.errors?.[0]?.code);
  let code = "ADMIN_PROVIDER_FAILED", http = 502, hint = "Check the configured model and its supported request parameters.";
  if (name === "gemini" && /FREE_TIER_VERIFICATION_REQUIRED/.test(`${reason} ${detail}`)) {
    code = "ADMIN_VERIFICATION_REQUIRED"; http = 503; hint = "The admin Google project requires verification in Google AI Studio. A new key in the same project does not complete verification.";
  } else if (name === "gemini" && [400, 403].includes(status) && /FREE_TIER_UNAVAILABLE|free[ -]tier.{0,60}(?:unavailable|not available|not eligible)|not eligible.{0,40}free[ -]tier/i.test(`${reason} ${detail}`)) {
    code = "ADMIN_FREE_TIER_UNAVAILABLE"; http = 503; hint = "The admin Google project is not eligible for this free-tier request. Review its project status, region and billing options in AI Studio; rotating a key in the same project does not fix eligibility.";
  } else if (name === "gemini" && status === 403 && /project.{0,40}(?:denied access|restricted|suspended)|SERVICE_DISABLED/i.test(`${reason} ${detail}`)) {
    code = "ADMIN_PROJECT_RESTRICTED"; http = 503; hint = "The admin project is restricted or its API is disabled. Check project access, verification and billing status.";
  } else if ([401, 403].includes(status)) {
    code = "ADMIN_PROVIDER_AUTH"; http = 503; hint = "The admin credential or permissions were rejected. Check the private admin setting, project access and API permissions, not the student key.";
  } else if ([404, 410].includes(status)) {
    code = "ADMIN_MODEL_UNAVAILABLE"; http = 503; hint = "This configured admin model is missing, retired or unavailable to the admin account. Test another configured model.";
  } else if (name === "cloudflare" && internal === 3040) {
    code = "ADMIN_PROVIDER_UNAVAILABLE"; hint = "The provider has temporarily run out of inference capacity. This is not proof of an exhausted account allowance.";
  } else if ([402, 429].includes(status)) {
    code = "ADMIN_PROVIDER_QUOTA"; http = 429;
    hint = name === "gemini" ? "The admin Google project's limits, quota or billing allowance were reached. Limits can be project/model scoped; waiting or another model may help only when its quota is available."
      : "The admin account's rate limit, credit or usage allowance was reached. Check its limits and billing.";
  } else if ([408, 504].includes(status)) {
    code = "ADMIN_PROVIDER_TIMEOUT"; http = 504; hint = "The provider could not finish within its upstream deadline. Use a smaller document section.";
  } else if (status === 413) {
    code = "ADMIN_REQUEST_TOO_LARGE"; http = 413; hint = "The document section exceeds this model's input/context limit. Split at complete questions; nothing was silently removed.";
  } else if (status >= 500) {
    code = "ADMIN_PROVIDER_UNAVAILABLE"; hint = "The provider is temporarily unavailable or overloaded. This response does not establish a free-tier block.";
  }
  const error = new AiError(http, `${label} returned HTTP ${status}. ${hint}`, code, { retryable: true });
  error.http_status = status;
  const retry = Number(response.headers?.get?.("Retry-After"));
  if (Number.isFinite(retry) && retry > 0) error.retry_after_seconds = Math.min(Math.ceil(retry), 3600);
  return error;
}

export function adminProviderError(error, name) {
  if (error instanceof AiError && /^ADMIN_/.test(error.code)) return error;
  const code = ({ PROVIDER_TIMEOUT: "ADMIN_PROVIDER_TIMEOUT", PROVIDER_UNAVAILABLE: "ADMIN_PROVIDER_UNAVAILABLE", PROVIDER_QUOTA: "ADMIN_PROVIDER_QUOTA",
    PROVIDER_AUTH: "ADMIN_PROVIDER_AUTH", MODEL_UNAVAILABLE: "ADMIN_MODEL_UNAVAILABLE", PROVIDER_TOO_LARGE: "ADMIN_REQUEST_TOO_LARGE",
    PROVIDER_EMPTY: "ADMIN_PROVIDER_EMPTY", PROVIDER_OUTPUT_LIMIT: "ADMIN_PROVIDER_INVALID_RESPONSE", PROVIDER_INVALID_RESPONSE: "ADMIN_PROVIDER_INVALID_RESPONSE",
    PROVIDER_SAFETY: "ADMIN_PROVIDER_SAFETY" })[error?.code] || "ADMIN_PROVIDER_FAILED";
  const status = code === "ADMIN_PROVIDER_SAFETY" ? 422 : code === "ADMIN_PROVIDER_TIMEOUT" ? 504 : code === "ADMIN_REQUEST_TOO_LARGE" ? 413 : code === "ADMIN_PROVIDER_QUOTA" ? 429 : 502;
  const hints = {
    ADMIN_PROVIDER_TIMEOUT: "The client deadline expired before a complete response. Use a smaller document section.",
    ADMIN_PROVIDER_UNAVAILABLE: "No usable provider response was received. A connection/DNS/TLS failure is possible; this does not prove a quota or free-tier block.",
    ADMIN_PROVIDER_SAFETY: "The provider declined the document under its content policy. Automatic fallback does not bypass policy restrictions.",
    ADMIN_REQUEST_TOO_LARGE: "The section exceeds the configured admin token budget. Use smaller sections or verify the admin account's actual token allowance."
  };
  return new AiError(status, `${ADMIN_LABELS[name]}: ${hints[code] || "No usable document response was returned. Check the admin model and its explicit connection test."}`, code,
    { retryable: code !== "ADMIN_PROVIDER_SAFETY" });
}
