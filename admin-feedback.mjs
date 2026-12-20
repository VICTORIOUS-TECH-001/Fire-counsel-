// Admin Studio: the student feedback inbox. Every read and update goes through
// the same authenticated admin API; the browser never decides who is an admin.
const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const STATUS_LABELS = { new: "New", reviewing: "Reviewing", planned: "Planned", done: "Done" };
const SOURCE_LABELS = { exam_result: "After an exam", chat: "From the AI", general: "General" };

let authClient = null;
let verified = false;
let session = 0;

function setStatus(text, kind = "") {
  const node = $("#feedback-status");
  if (!node) return;
  node.textContent = text;
  node.dataset.kind = kind;
}

async function api(path, options = {}) {
  const response = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function stars(rating) {
  const value = Number(rating) || 0;
  return value ? `${"★".repeat(value)}${"☆".repeat(Math.max(0, 5 - value))} <small>${value}/5</small>` : "<small>No rating</small>";
}

function render(rows) {
  const list = $("#feedback-list");
  if (!list) return;
  if (!rows.length) {
    list.innerHTML = `<p class="fc-feedback-empty">No feedback in this filter yet.</p>`;
    return;
  }
  list.innerHTML = rows.map((row) => `
    <article class="fc-feedback-item" data-feedback-id="${escapeHTML(row.id)}">
      <header>
        <div><span class="fc-feedback-stars">${stars(row.rating)}</span><strong>${escapeHTML(SOURCE_LABELS[row.source] || "Feedback")}${row.exam_title ? ` · ${escapeHTML(row.exam_title)}` : ""}</strong></div>
        <span class="fc-feedback-date">${escapeHTML(row.created_at ? new Date(row.created_at).toLocaleString() : "")}</span>
      </header>
      <p>${row.comment ? escapeHTML(row.comment) : "<em>No written comment.</em>"}</p>
      <p class="fc-feedback-who">${escapeHTML(row.email || "Account email not recorded")}</p>
      <div class="fc-feedback-actions">
        <label>Status<select data-feedback-status>${Object.entries(STATUS_LABELS).map(([value, label]) => `<option value="${value}"${row.status === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
        <label class="fc-feedback-note">Private note<input data-feedback-note maxlength="2000" value="${escapeHTML(row.admin_note || "")}" placeholder="What will you change?"></label>
        <button class="button button-primary" type="button" data-feedback-save>Save</button>
        <span class="fc-status" data-feedback-row-status role="status" aria-live="polite"></span>
      </div>
    </article>`).join("");
}

async function load(silent = false) {
  if (!verified || !authClient) return;
  const mySession = session;
  const filter = $("#feedback-filter")?.value || "";
  if (!silent) setStatus("Loading feedback…");
  const button = $("#feedback-refresh");
  if (button) button.disabled = true;
  try {
    const body = await api(`/api/v1/feedback/admin${filter ? `?status=${encodeURIComponent(filter)}` : ""}`);
    if (mySession !== session) return;
    render(Array.isArray(body.data?.feedback) ? body.data.feedback : []);
    setStatus(`Loaded ${body.data?.feedback?.length || 0} feedback item${body.data?.feedback?.length === 1 ? "" : "s"}.`, "ok");
  } catch (error) {
    if (mySession !== session) return;
    setStatus(error.message || "Feedback could not be loaded.", "error");
  } finally {
    if (button && mySession === session) button.disabled = !verified;
  }
}

async function save(item) {
  const id = item.dataset.feedbackId;
  const status = item.querySelector("[data-feedback-status]")?.value;
  const note = item.querySelector("[data-feedback-note]")?.value || "";
  const rowStatus = item.querySelector("[data-feedback-row-status]");
  const button = item.querySelector("[data-feedback-save]");
  if (button) button.disabled = true;
  if (rowStatus) rowStatus.textContent = "Saving…";
  try {
    await api(`/api/v1/feedback/admin/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, admin_note: note })
    });
    if (rowStatus) rowStatus.textContent = "Saved";
    setStatus("Feedback updated. The student is not shown this note.", "ok");
    if (($("#feedback-filter")?.value || "") && status !== $("#feedback-filter").value) load(true);
  } catch (error) {
    if (rowStatus) rowStatus.textContent = error.message || "Could not save.";
  } finally {
    if (button) button.disabled = false;
  }
}

$("#feedback-list")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-feedback-save]");
  if (button) save(button.closest("[data-feedback-item]")).catch(() => {});
});

$("#feedback-refresh")?.addEventListener("click", () => load());
$("#feedback-filter")?.addEventListener("change", () => load());

function onAdminState(state) {
  verified = state === "verified";
  const button = $("#feedback-refresh");
  if (button) button.disabled = !verified;
  $("#feedback-panel-status") && ($("#feedback-panel-status").textContent = verified ? "ADMIN ACCESS VERIFIED" : "SIGN IN AS ADMIN");
  if (!verified) {
    session += 1;
    $("#feedback-list")?.replaceChildren();
    setStatus("Sign in as an administrator to load feedback.", "");
    return;
  }
  session += 1;
  load().catch(() => {});
}

document.addEventListener("fire-counsel:admin-state", (event) => onAdminState(event.detail?.state));
try {
  authClient = await import("./firebase/auth-client.mjs");
  onAdminState($("#admin-auth-status")?.dataset.state);
} catch { /* sign-in not configured: the inbox stays disabled */ }
