// AI failure logging for the administrator.
//
// Every failed AI request is classified by ORIGIN so the owner can see at once
// whether the failure came from
//   provider, the AI engine (Victorious), a search provider or the network,
//   router, this API's own routing/validation/queue logic, or
//   database - Neon (connection, schema, constraint or timeout).
// The detail is written to Neon (ai_incidents), printed to the server log with
// the matching request id, and optionally emailed to AI_ALERT_EMAIL.
//
// Students only ever see a friendly "this request was not counted" message:
// provider names, upstream reasons and stack traces never reach the browser.
//
// Email is best-effort and dependency-free: it uses the Resend HTTPS API
// (RESEND_API_KEY, sender FIRE_COUNSEL_FROM/MAIL_FROM/AI_ALERT_FROM) or SMTP
// (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM, with optional
// SMTP_SECURE). This transport also sends student-facing mail (admin-sent
// password resets, exam invitation links via deliverEmailTo). With neither
// configured the incident is still stored and logged, so nothing is lost.

const ORIGIN_LABELS = {
  provider: "AI/search provider",
  router: "Fire Counsel Ai router",
  database: "Neon database",
  queue: "Request queue",
  validation: "Request validation",
  unknown: "Unknown"
};

// Codes that mean "the AI engine or a search service failed", not our code.
const PROVIDER_CODES = new Set([
  "AI_UNAVAILABLE", "AI_NOT_CONFIGURED", "AI_DEADLINE", "PROVIDER_TIMEOUT", "PROVIDER_QUOTA",
  "PROVIDER_MONTHLY_QUOTA", "PROVIDER_AUTH", "PROVIDER_UNAVAILABLE", "PROVIDER_INVALID_RESPONSE",
  "PROVIDER_EMPTY", "PROVIDER_OUTPUT_LIMIT", "PROVIDER_REJECTED", "PROVIDER_TOO_LARGE",
  "PROVIDER_UNSUPPORTED", "PROVIDER_SAFETY", "PROVIDERS_UNAVAILABLE", "SEARCH_UNAVAILABLE",
  "SEARCH_NOT_CONFIGURED", "SEARCH_NO_RESULTS", "SEARCH_QUOTA", "SEARCH_UNSUPPORTED",
  "QUIZ_FAILED", "MODEL_UNAVAILABLE", "MODEL_RETIRED"
]);
const DATABASE_CODES = new Set([
  "DATABASE_NOT_CONFIGURED", "AI_SCHEMA_NOT_READY", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT",
  "ENOTFOUND", "EAI_AGAIN", "57P01", "57P03", "53300", "40001", "40P01"
]);
const ROUTER_CODES = new Set(["BUSY", "AI_QUEUE_FULL", "RATE_LIMIT", "API_RATE_LIMIT"]);

export { ORIGIN_LABELS };

/** True when the failure is a database failure rather than an AI/provider one. */
export function isDatabaseError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  if (DATABASE_CODES.has(code)) return true;
  // PostgreSQL SQLSTATE classes: 08 connection, 23 integrity, 28 auth,
  // 3D/42 undefined object, 40 serialization, 53/57 resources/shutdown.
  if (/^(?:08|23|28|3D|40|42|53|57|58)[0-9A-Z]{3}$/.test(code)) return true;
  return /DATABASE_URL is not configured|getaddrinfo|ECONNREFUSED|Client has encountered a connection error|Connection terminated|timeout exceeded when trying to connect|too many clients already/i
    .test(String(error.message || ""));
}

/**
 * Classifies a failure into provider / router / database / queue / validation.
 * `stage` is the pipeline step (e.g. "writing", "searching", "saving").
 */
export function classifyAiFailure(error, { stage = null, code = null } = {}) {
  const failureCode = String(code || error?.code || "").toUpperCase();
  if (isDatabaseError(error) && !PROVIDER_CODES.has(failureCode)) {
    return { origin: "database", code: failureCode || "DB_FAILED" };
  }
  if (PROVIDER_CODES.has(failureCode)) return { origin: "provider", code: failureCode };
  if (failureCode === "AI_QUEUE_FULL") return { origin: "queue", code: failureCode };
  if (ROUTER_CODES.has(failureCode)) return { origin: "router", code: failureCode };
  if (["VALIDATION_ERROR", "NOT_FOUND", "EMAIL_NOT_VERIFIED", "EXAM_PAPER_INVALID"].includes(failureCode)) {
    return { origin: "validation", code: failureCode };
  }
  // A provider attempt deeply failed (network/timeout) but surfaced as an
  // AiError with an HTTP status from the engine layer.
  if (error instanceof Error && Number(error.status) === 504) return { origin: "provider", code: failureCode || "PROVIDER_TIMEOUT" };
  if (stage && ["searching", "researching_case", "writing"].includes(stage)) {
    return { origin: "provider", code: failureCode || "AI_FAILED" };
  }
  return { origin: "unknown", code: failureCode || "AI_FAILED" };
}

/** One-line, secret-free administrative detail. Provider text is passed in already redacted upstream. */
export function incidentDetail(error, extra = {}) {
  const detail = { ...extra };
  if (error?.name) detail.error_name = String(error.name).slice(0, 80);
  if (error?.status) detail.http_status = Number(error.status) || null;
  if (error?.retryable !== undefined) detail.retryable = Boolean(error.retryable);
  if (Array.isArray(error?.attempts) && error.attempts.length) {
    detail.attempts = error.attempts.slice(0, 8).map((a) => ({ provider: a.provider, model: a.model, status: a.status, code: a.code }));
  }
  if (error?.http_status) detail.upstream_status = Number(error.http_status);
  const message = String(error?.message || "");
  if (message) detail.message = message.slice(0, 600);
  return detail;
}

function emailRecipients(env) {
  return String(env.AI_ALERT_EMAIL || env.ADMIN_ALERT_EMAIL || env.ADMIN_EMAILS || "")
    .split(",").map((value) => value.trim()).filter((value) => /^[^\s@]+@[^\s@]+$/.test(value)).slice(0, 5);
}

function incidentEmail({ origin, code, mode, stage, requestId, provider, httpStatus, message }) {
  const when = new Date().toISOString();
  const text = [
    "FIRE COUNSEL Ai, request failed",
    "",
    `When:       ${when}`,
    `Source:     ${ORIGIN_LABELS[origin] || origin}${origin === "provider" ? " (AI engine / search, not the student)" : ""}`,
    `Code:       ${code || "AI_FAILED"}`,
    `Tool:       ${mode || "chat"}${stage ? ` · stage ${stage}` : ""}`,
    `Request ID: ${requestId || "(none)"}`,
    provider ? `Provider:   ${provider}` : null,
    httpStatus ? `HTTP:       ${httpStatus}` : null,
    "",
    "Message:",
    String(message || "(no message)").slice(0, 1200),
    "",
    "The student saw a friendly retry message and the request was not counted.",
    "Provider names, keys and internal details are never shown to students.",
    "",
    "Open Admin → AI Studio to review the incident log."
  ].filter((line) => line !== null).join("\n");
  return {
    subject: `[Fire Counsel Ai] AI ${origin} failure: ${code || "AI_FAILED"}`,
    text,
    html: `<h2>FIRE COUNSEL Ai, request failed</h2>
<p><b>Source:</b> ${escapeHtml(ORIGIN_LABELS[origin] || origin)}</p>
<p><b>Code:</b> ${escapeHtml(code || "AI_FAILED")} · <b>Tool:</b> ${escapeHtml(mode || "chat")}${stage ? ` · <b>Stage:</b> ${escapeHtml(stage)}` : ""}</p>
<p><b>Request ID:</b> ${escapeHtml(requestId || "(none)")}</p>
<p><b>When:</b> ${escapeHtml(when)}</p>
<pre style="white-space:pre-wrap">${escapeHtml(String(message || "(no message)").slice(0, 1200))}</pre>
<p>The student saw a friendly retry message and the request was not counted.</p>`
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function sendWithResend(env, to, mail, fetchImpl) {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` },
    body: JSON.stringify({ from: env.FIRE_COUNSEL_FROM || env.MAIL_FROM || env.AI_ALERT_FROM || "Fire Counsel Ai <onboarding@resend.dev>", to, subject: mail.subject, text: mail.text, html: mail.html })
  });
  if (!response.ok) throw new Error(`Resend rejected the alert email (HTTP ${response.status}).`);
  return true;
}

// Minimal SMTP client over node:net / node:tls: EHLO, STARTTLS, AUTH LOGIN,
// MAIL/RCPT/DATA. When SMTP_USER or SMTP_PASS is set, credentials are sent only
// over TLS: implicit TLS (SMTP_SECURE=true or port 465), or STARTTLS on the
// plain port. The server certificate is always verified. A server that offers
// no STARTTLS is refused before any credential is written.
async function sendWithSmtp(env, to, mail) {
  const net = await import("node:net");
  const tls = await import("node:tls");
  const host = String(env.SMTP_HOST || "").trim();
  const port = Number(env.SMTP_PORT) || (String(env.SMTP_SECURE || "").toLowerCase() === "true" ? 465 : 587);
  const implicitTls = String(env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465;
  const user = String(env.SMTP_USER || "").trim();
  const pass = String(env.SMTP_PASS || "");
  const from = String(env.SMTP_FROM || user || "fire-counsel@localhost").trim();
  const requireTls = Boolean(user || pass);
  const offersStartTls = (capabilities) => /^250[- ]STARTTLS\b/im.test(capabilities);
  let socket = implicitTls ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  let buffer = "";
  const queue = [];
  const waiters = [];
  let failure = null;
  // Handlers ignore the socket that was replaced by STARTTLS.
  const attach = (current) => {
    current.setTimeout(15_000, () => current.destroy(new Error("SMTP connection timed out.")));
    const fail = (error) => {
      if (current !== socket) return;
      failure ||= error;
      for (const waiter of waiters.splice(0)) waiter.reject(failure);
    };
    current.on("data", (chunk) => {
      if (current !== socket) return;
      buffer += chunk.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
        if (!/^\d{3}[ -]/.test(line)) continue;
        const waiter = waiters.shift();
        if (waiter) waiter.resolve(line);
        else queue.push(line);
      }
    });
    current.on("error", fail);
    current.on("close", () => fail(new Error("SMTP connection closed.")));
  };
  const read = () => {
    if (queue.length) return Promise.resolve(queue.shift());
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
  };
  // Reads one complete reply (multi-line replies end with "NNN " on the last line).
  const expect = async (codes, command) => {
    if (command !== undefined) socket.write(`${command}\r\n`);
    const lines = [];
    for (;;) {
      const line = await read();
      lines.push(line);
      if (line[3] === " ") break;
    }
    const code = Number(lines.at(-1).slice(0, 3));
    if (!codes.includes(code)) throw new Error(`SMTP ${command ? command.split(" ")[0] : "greeting"} failed (${code}).`);
    return lines.join("\n");
  };
  const upgradeToTls = () => new Promise((resolve, reject) => {
    const secured = tls.connect({ socket, servername: host }, () => resolve(secured));
    secured.once("error", reject);
  });
  const ehlo = `EHLO ${env.SMTP_EHLO_NAME || "firecounselai.com.ng"}`;
  try {
    attach(socket);
    await expect([220]);
    let capabilities = await expect([250], ehlo);
    let encrypted = implicitTls;
    if (!encrypted && offersStartTls(capabilities)) {
      await expect([220], "STARTTLS");
      socket = await upgradeToTls();
      attach(socket);
      encrypted = true;
      capabilities = await expect([250], ehlo);
    }
    if (requireTls && !encrypted) throw new Error("The SMTP server does not offer STARTTLS, so the mail password was not sent.");
    if (user) {
      await expect([334], "AUTH LOGIN");
      await expect([334], Buffer.from(user).toString("base64"));
      await expect([235], Buffer.from(pass).toString("base64"));
    }
    await expect([250], `MAIL FROM:<${from.replace(/^.*<|>.*$/g, "")}>`);
    for (const recipient of to) await expect([250, 251], `RCPT TO:<${recipient}>`);
    await expect([354], "DATA");
    const headers = [
      `From: ${from}`, `To: ${to.join(", ")}`, `Subject: ${mail.subject}`,
      `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8", "", mail.text, "."
    ].join("\r\n");
    await expect([250], headers.replace(/\n/g, "\r\n"));
    socket.write("QUIT\r\n");
    return true;
  } finally {
    socket.destroy();
  }
}

/** True when a mail transport (Resend or SMTP) is configured in the environment. */
export function mailTransportConfigured(env = process.env) {
  return Boolean(String(env.RESEND_API_KEY || "").trim() || String(env.SMTP_HOST || "").trim());
}

/** Sends an email to explicit recipients via Resend/SMTP. Returns the delivery
 * channel, or null when no mail transport is configured. */
export async function deliverEmailTo(env, recipients, mail, { fetchImpl = fetch } = {}) {
  const to = (recipients || []).map((value) => String(value || "").trim()).filter((value) => /^[^\s@]+@[^\s@]+$/.test(value));
  if (!to.length) return null;
  if (String(env.RESEND_API_KEY || "").trim()) {
    await sendWithResend(env, to, mail, fetchImpl);
    return "resend";
  }
  if (String(env.SMTP_HOST || "").trim()) {
    await sendWithSmtp(env, to, mail);
    return "smtp";
  }
  return null;
}

/** Sends the alert email. Returns the delivery channel, or null when email is not configured. */
export async function deliverAlertEmail(env, mail, { fetchImpl = fetch } = {}) {
  return deliverEmailTo(env, emailRecipients(env), mail, { fetchImpl });
}

/**
 * Records one failed AI request. Never throws: a logging or email problem must
 * not turn into a second student-facing failure.
 */
export async function logAiIncident(db, {
  error = null,
  code = null,
  stage = null,
  mode = null,
  requestId = null,
  uid = null,
  provider = null,
  httpStatus = null,
  detail = {},
  env = process.env,
  fetchImpl = fetch,
  now = () => new Date()
} = {}) {
  const classified = classifyAiFailure(error, { stage, code });
  const record = {
    request_id: requestId ? String(requestId).slice(0, 80) : null,
    firebase_uid: uid ? String(uid).slice(0, 128) : null,
    mode: mode ? String(mode).slice(0, 24) : null,
    stage: stage ? String(stage).slice(0, 40) : null,
    origin: classified.origin,
    code: classified.code || "AI_FAILED",
    provider: provider ? String(provider).slice(0, 40) : null,
    http_status: Number(httpStatus || error?.status) || null,
    message: String(error?.message || detail.message || "AI request failed").slice(0, 600),
    detail: incidentDetail(error, detail)
  };
  const line = `[AI INCIDENT] source=${ORIGIN_LABELS[record.origin]} code=${record.code} mode=${record.mode || "-"} stage=${record.stage || "-"} request=${record.request_id || "-"} provider=${record.provider || "-"}`;
  if (record.origin === "database") console.error(line, record.message);
  else console.warn(line, record.message);

  let email = null;
  try {
    if (db?.query) {
      const result = await db.query(
        `INSERT INTO ai_incidents (request_id, firebase_uid, mode, stage, origin, code, provider, http_status, message, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb) RETURNING id`,
        [record.request_id, record.firebase_uid, record.mode, record.stage, record.origin, record.code, record.provider, record.http_status, record.message, JSON.stringify(record.detail || {})]
      );
      record.id = result.rows?.[0]?.id ?? null;
    }
  } catch (saveError) {
    // The incident table may not exist until 009_ai_reliability.sql is applied.
    if (saveError?.code !== "42P01") console.error("[AI INCIDENT] could not save incident:", saveError?.code || saveError?.name);
  }
  try {
    email = await deliverAlertEmail(env, incidentEmail({
      origin: record.origin, code: record.code, mode: record.mode, stage: record.stage,
      requestId: record.request_id, provider: record.provider, httpStatus: record.http_status, message: record.message
    }), { fetchImpl });
    if (email && record.id && db?.query) {
      await db.query("UPDATE ai_incidents SET notified = true WHERE id = $1", [record.id]).catch(() => {});
    }
  } catch (mailError) {
    console.error("[AI INCIDENT] alert email failed:", mailError?.name || "Error", String(mailError?.message || "").slice(0, 160));
  }
  return { ...record, email };
}
