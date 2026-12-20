// Admin Studio: review AI-detected and student-supplied legal authorities.
// A candidate is never published by this module's read path. Approval requires
// an administrator-confirmed source and goes through the server-side admin API.
const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const STATUS_LABELS = {
  pending: "Pending", requires_review: "Needs review", verified_match: "Name matches approved authority",
  approved: "Approved", rejected: "Rejected", duplicate: "Duplicate", conflict: "Conflict"
};
const SOURCE_LABELS = { ai: "AI catch", student: "Student submission", admin: "Admin", import: "Import" };
const SOURCE_TYPES = { case_report: "Case report", statute: "Statute", textbook: "Textbook", court_record: "Court record", official_website: "Official website", other: "Other" };

let authClient = null;
let verified = false;
let session = 0;

function setStatus(text, kind = "") {
  const node = $("#authority-status");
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

function sourceBadge(row) {
  const label = SOURCE_LABELS[row.source_type] || row.source_type || "Submission";
  return `<span class="fc-badge-pill">${escapeHTML(label)}</span>`;
}

function render(rows) {
  const list = $("#authority-list");
  if (!list) return;
  if (!rows.length) {
    list.innerHTML = `<p class="fc-feedback-empty">No authority candidates in this filter yet.</p>`;
    return;
  }
  list.innerHTML = rows.map((row) => {
    const decided = ["approved", "rejected"].includes(row.status);
    const context = row.provenance?.context ? `<p class="fc-feedback-who">Detected in answer: ${escapeHTML(row.provenance.context)}</p>` : "";
    return `
    <article class="fc-feedback-item" data-authority-id="${escapeHTML(row.id)}">
      <header>
        <div><strong>${escapeHTML(row.supplied_case_name)}</strong>${sourceBadge(row)}<span class="fc-badge-pill">${escapeHTML(STATUS_LABELS[row.status] || row.status)}</span></div>
        <span class="fc-feedback-date">${escapeHTML(row.created_at ? new Date(row.created_at).toLocaleString() : "")}</span>
      </header>
      <p>${row.supplied_citation ? `<strong>${escapeHTML(row.supplied_citation)}</strong>` : "<em>No citation supplied.</em>"}${row.supplied_principle ? ` · ${escapeHTML(row.supplied_principle)}` : ""}</p>
      ${row.verification_notes ? `<p class="fc-feedback-who">${escapeHTML(row.verification_notes)}</p>` : ""}
      ${context}
      ${decided ? "" : `
      <div class="fc-feedback-actions">
        <label>Case name<input data-authority-case maxlength="300" value="${escapeHTML(row.supplied_case_name)}"></label>
        <label>Citation<input data-authority-citation maxlength="200" value="${escapeHTML(row.supplied_citation || "")}" placeholder="e.g. [1893] 1 QB 256"></label>
        <label class="fc-feedback-note">Principle<input data-authority-principle maxlength="4000" value="${escapeHTML(row.supplied_principle || "")}" placeholder="What does this authority establish?"></label>
        <label>Source type<select data-authority-source-type>${Object.entries(SOURCE_TYPES).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
        <label class="fc-feedback-note">Source title<input data-authority-source-title maxlength="300" placeholder="The report or statute you checked"></label>
        <label>Source citation<input data-authority-source-citation maxlength="300" placeholder="Page, section or URL reference"></label>
        <label><input type="checkbox" data-authority-source-verified> I checked this source</label>
        <label class="fc-feedback-note">Decision note<input data-authority-note maxlength="2000" placeholder="Optional note for the audit record"></label>
        <button class="button button-primary" type="button" data-authority-approve>Approve and publish</button>
        <button class="button button-light" type="button" data-authority-reject>Reject</button>
        <span class="fc-status" data-authority-row-status role="status" aria-live="polite"></span>
      </div>`}
    </article>`;
  }).join("");
}

async function load(silent = false) {
  if (!verified || !authClient) return;
  const mySession = session;
  const status = $("#authority-status-filter")?.value ?? "pending";
  const source = $("#authority-source-filter")?.value || "";
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (source) query.set("source", source);
  if (!silent) setStatus("Loading authority queue…");
  const button = $("#authority-refresh");
  if (button) button.disabled = true;
  try {
    const body = await api(`/api/v1/admin/intelligence/candidates${query.toString() ? `?${query}` : ""}`);
    if (mySession !== session) return;
    const rows = Array.isArray(body.data?.candidates) ? body.data.candidates : [];
    render(rows);
    setStatus(`Loaded ${rows.length} authority candidate${rows.length === 1 ? "" : "s"}.`, "ok");
  } catch (error) {
    if (mySession !== session) return;
    setStatus(error.message || "The authority queue could not be loaded.", "error");
  } finally {
    if (button && mySession === session) button.disabled = !verified;
  }
}

async function decide(item, decision) {
  const id = item.dataset.authorityId;
  const rowStatus = item.querySelector("[data-authority-row-status]");
  const approve = item.querySelector("[data-authority-approve]");
  const reject = item.querySelector("[data-authority-reject]");
  if (approve) approve.disabled = true;
  if (reject) reject.disabled = true;
  if (rowStatus) rowStatus.textContent = decision === "approve" ? "Publishing…" : "Rejecting…";
  try {
    let body;
    if (decision === "approve") {
      const title = item.querySelector("[data-authority-source-title]")?.value?.trim() || "";
      const confirmed = item.querySelector("[data-authority-source-verified]")?.checked === true;
      if (!title || !confirmed) {
        if (rowStatus) rowStatus.textContent = "Add a source title and confirm you checked it.";
        return;
      }
      body = {
        decision: "approve",
        case_name: item.querySelector("[data-authority-case]")?.value || "",
        citation: item.querySelector("[data-authority-citation]")?.value || "",
        principle: item.querySelector("[data-authority-principle]")?.value || "",
        note: item.querySelector("[data-authority-note]")?.value || "",
        sources: [{
          source_type: item.querySelector("[data-authority-source-type]")?.value || "other",
          title,
          citation: item.querySelector("[data-authority-source-citation]")?.value || "",
          verified: true
        }]
      };
    } else {
      body = { decision: "reject", note: item.querySelector("[data-authority-note]")?.value || "" };
    }
    await api(`/api/v1/admin/intelligence/candidates/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    await load(true);
    setStatus(decision === "approve"
      ? "Authority approved and added to the shared database."
      : "Candidate rejected; it was not added to shared knowledge.", "ok");
  } catch (error) {
    if (rowStatus) rowStatus.textContent = error.message || "The decision could not be saved.";
  } finally {
    if (approve) approve.disabled = false;
    if (reject) reject.disabled = false;
  }
}

$("#authority-list")?.addEventListener("click", (event) => {
  const approve = event.target.closest("[data-authority-approve]");
  if (approve) return decide(approve.closest("[data-authority-id]"), "approve").catch(() => {});
  const reject = event.target.closest("[data-authority-reject]");
  if (reject) return decide(reject.closest("[data-authority-id]"), "reject").catch(() => {});
});
$("#authority-refresh")?.addEventListener("click", () => load());
$("#authority-status-filter")?.addEventListener("change", () => load());
$("#authority-source-filter")?.addEventListener("change", () => load());

function onAdminState(state) {
  verified = state === "verified";
  const button = $("#authority-refresh");
  if (button) button.disabled = !verified;
  const panelStatus = $("#authority-panel-status");
  if (panelStatus) panelStatus.textContent = verified ? "ADMIN ACCESS VERIFIED" : "SIGN IN AS ADMIN";
  if (!verified) {
    session += 1;
    $("#authority-list")?.replaceChildren();
    setStatus("Sign in as an administrator to load the authority queue.", "");
    return;
  }
  session += 1;
  load().catch(() => {});
}

document.addEventListener("fire-counsel:admin-state", (event) => onAdminState(event.detail?.state));
try {
  authClient = await import("./firebase/auth-client.mjs");
  onAdminState($("#admin-auth-status")?.dataset.state);
} catch { /* sign-in not configured: the queue stays disabled */ }
