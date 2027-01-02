// Admin Studio → Student registrations. Every registration a student completes at
// /complete-profile is stored in Neon; this panel reads those records back
// through /api/v1/admin/registrations, which checks the Firebase admin claim on
// every request. Administrators can also send a password-reset email or wipe a
// student account (audited, via /api/v1/sas) so they can sign up fresh.
const $ = (selector) => document.querySelector(selector);
import { escapeHTML } from "./admin-escape.mjs";
const PAGE_SIZE = 25;

let authClient = null;
let verified = false;
let session = 0;
let offset = 0;
let total = 0;
let students = [];
let searchTimer = null;

function setText(selector, text, kind = "") {
  const node = $(selector);
  if (!node) return;
  node.textContent = text;
  node.dataset.kind = kind;
}

let detailStudent = null;

async function api(path, options = {}) {
  const response = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = new Error(body.error || ([502, 503, 504].includes(response.status) ? "The server is waking up. Wait a minute and try again." : `Request failed (${response.status}).`));
    error.status = response.status;
    throw error;
  }
  return body;
}

function setEnabled(on) {
  for (const id of ["#registrations-search", "#registrations-filter", "#registrations-refresh", "#registrations-export"]) {
    const node = $(id);
    if (node) node.disabled = !on;
  }
  setText("#registrations-panel-status", on ? "LIVE · SAVED IN NEON" : "SIGN IN AS ADMIN", "");
}

function query(extra = {}) {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
    status: $("#registrations-filter")?.value || "all"
  });
  const q = $("#registrations-search")?.value.trim();
  if (q) params.set("q", q);
  for (const [key, value] of Object.entries(extra)) params.set(key, String(value));
  return params.toString();
}

function when(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}

function renderStats(summary) {
  if (!summary) return;
  setText("#registrations-total", String(summary.total ?? 0));
  setText("#registrations-completed", String(summary.completed ?? 0));
  setText("#registrations-incomplete", String(summary.incomplete ?? 0));
  setText("#registrations-recent", String(summary.completed_last_7_days ?? 0));
}

function renderRows() {
  const rows = $("#registrations-rows");
  if (!rows) return;
  if (!students.length) {
    rows.innerHTML = `<tr><td colspan="6">No student matches this filter. Registrations appear here as soon as a student finishes the form at <b>/complete-profile</b>.</td></tr>`;
  } else {
    rows.innerHTML = students.map((student, index) => `<tr>
      <td><b>${escapeHTML(student.full_name || "Unnamed")}</b><small>${escapeHTML(student.email || "")}${student.preferred_name ? ` · ${escapeHTML(student.preferred_name)}` : ""}</small></td>
      <td>${student.fire_counsel_student_id ? `<b>${escapeHTML(student.fire_counsel_student_id)}</b>` : "<small>not issued yet</small>"}</td>
      <td>${[student.institution_name || student.institution_request, student.level, [student.faculty, student.department].filter(Boolean).join(" · "), student.programme].filter(Boolean).map(part => escapeHTML(part)).join("<br>") || "<small>not finished</small>"}</td>
      <td>${escapeHTML(student.phone_number || "-")}<small>${escapeHTML([student.state_of_origin, student.local_government_area || student.lga_request].filter(Boolean).join(" · "))}</small></td>
      <td><span class="fc-state" data-ok="${student.completed === true}">${student.completed === true ? "REGISTERED" : "NOT FINISHED"}</span>${student.completed ? `<small>${escapeHTML(when(student.completed_at))}</small>` : `<small>missing ${escapeHTML(student.missing.join(", "))}</small>`}</td>
      <td><button class="button button-light" type="button" data-registration="${index}">Open</button></td>
    </tr>`).join("");
  }
  const first = students.length ? offset + 1 : 0;
  const last = offset + students.length;
  setText("#registrations-page-status", total ? `${first}-${last} of ${total}` : "No records loaded");
  const prev = $("#registrations-prev");
  const next = $("#registrations-next");
  if (prev) prev.disabled = !verified || offset === 0;
  if (next) next.disabled = !verified || last >= total;
}

const FIELD_LABELS = [
  ["Student ID", "fire_counsel_student_id"], ["Full name", "full_name"], ["Preferred name", "preferred_name"],
  ["Email", "email"], ["Username", "username"], ["Phone number", "phone_number"], ["Gender", "gender"],
  ["Institution", "institution_name"], ["Requested institution", "institution_request"], ["Faculty", "faculty"],
  ["Department", "department"], ["Programme", "programme"], ["Level", "level"], ["Academic session", "academic_session"],
  ["Matriculation number", "matric_number"], ["State of origin", "state_of_origin"], ["LGA", "local_government_area"],
  ["Requested LGA", "lga_request"], ["State of residence", "state_of_residence"], ["Learning purpose", "learning_purpose"],
  ["Preferred learning mode", "preferred_learning_mode"], ["Account status", "account_status"]
];

function openDetail(index) {
  const student = students[index];
  const card = $("#registrations-detail");
  if (!student || !card) return;
  detailStudent = student;
  setText("#registrations-admin-action-status", "");
  setText("#registrations-detail-title", student.full_name || "Registration record");
  setText("#registrations-detail-note", student.completed
    ? `Completed ${when(student.completed_at) || "on file"}.`
    : "This student has not finished the registration form.");
  setText("#registrations-detail-eyebrow", student.fire_counsel_student_id || "REGISTRATION RECORD");
  const fields = $("#registrations-detail-fields");
  fields.innerHTML = FIELD_LABELS.map(([label, key]) => `<p><span>${escapeHTML(label)}</span><strong>${escapeHTML(student[key] || "-")}</strong></p>`).join("")
    + `<p><span>Terms accepted</span><strong>${student.terms_accepted ? "Yes" : "No"}</strong></p>`
    + `<p><span>Registration</span><strong>${student.completed ? "Complete" : "Not finished"}</strong></p>`
    + `<p><span>Account created</span><strong>${escapeHTML(when(student.created_at) || "-")}</strong></p>`;
  setText("#registrations-detail-missing", student.completed
    ? "Every required field is filled in."
    : `Still missing: ${student.missing.join(", ")}. The student is taken back to the registration form until these are filled in.`,
  student.completed ? "ok" : "error");
  card.hidden = false;
  card.scrollIntoView({ block: "nearest" });
}

async function load(mySession = session) {
  if (!verified) return;
  setText("#registrations-status", "Loading student registrations…");
  try {
    const body = await api(`/api/v1/admin/registrations?${query()}`);
    if (mySession !== session) return;
    const data = body.data || {};
    students = Array.isArray(data.students) ? data.students : [];
    total = data.total || 0;
    renderStats(data.summary);
    renderRows();
    setText("#registrations-status", total ? `${total} student record${total === 1 ? "" : "s"} stored in Neon.` : "No student has registered yet.", "ok");
  } catch (error) {
    if (mySession !== session) return;
    students = [];
    total = 0;
    renderRows();
    setText("#registrations-status", error.message, "error");
  }
}

async function exportCsv() {
  if (!verified) return;
  setText("#registrations-status", "Preparing the CSV file…");
  try {
    const response = await authClient.apiRequest(`/api/v1/admin/registrations/export?${query({ limit: 200, offset: 0 })}`);
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fire-counsel-student-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setText("#registrations-status", "Student registrations exported.", "ok");
  } catch (error) {
    setText("#registrations-status", error.message, "error");
  }
}

function onAdminState(state) {
  session += 1;
  verified = state === "verified" && Boolean(authClient);
  setEnabled(verified);
  if (!verified) {
    students = [];
    total = 0;
    offset = 0;
    renderRows();
    setText("#registrations-status", "Sign in as an administrator to load registrations.");
    return;
  }
  if (!$("#panel-registrations")?.hidden) void load(session);
}

document.addEventListener("fire-counsel:admin-state", (event) => onAdminState(event.detail?.state));

// The records are read when the panel is opened, so a large student body is not
// fetched while the administrator is editing something else.
document.addEventListener("fire-counsel:admin-panel", (event) => {
  if (event.detail?.panel === "registrations" && verified) void load();
});

$("#registrations-refresh")?.addEventListener("click", () => void load());
$("#registrations-export")?.addEventListener("click", () => void exportCsv());
$("#registrations-filter")?.addEventListener("change", () => { offset = 0; void load(); });
$("#registrations-search")?.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { offset = 0; void load(); }, 320);
});
$("#registrations-prev")?.addEventListener("click", () => { offset = Math.max(0, offset - PAGE_SIZE); void load(); });
$("#registrations-next")?.addEventListener("click", () => { offset += PAGE_SIZE; void load(); });
$("#registrations-detail-close")?.addEventListener("click", () => { $("#registrations-detail").hidden = true; detailStudent = null; });

async function sasAction(path, options) {
  const body = await api(`/api/v1/sas${path}`, options);
  return body.data || {};
}

$("#registrations-reset-password")?.addEventListener("click", async () => {
  if (!verified || !detailStudent?.firebase_uid) return;
  const reason = prompt(`Send a password-reset email to ${detailStudent.email || "this student"}?\nWrite how you confirmed who is asking (5+ characters):`);
  if (!reason || reason.trim().length < 5) return;
  setText("#registrations-admin-action-status", "Sending password-reset email…");
  try {
    const result = await sasAction(`/students/${encodeURIComponent(detailStudent.firebase_uid)}/password-reset`, {
      method: "POST", body: JSON.stringify({ reason: reason.trim() })
    });
    setText("#registrations-admin-action-status", result.delivered
      ? `Password-reset email sent to ${result.email}.`
      : `Mail delivery is not configured on the server. Pass this reset link to the student: ${result.reset_link || ""}`, "ok");
  } catch (error) {
    setText("#registrations-admin-action-status", error.message, "error");
  }
});

$("#registrations-wipe")?.addEventListener("click", async () => {
  if (!verified || !detailStudent?.firebase_uid) return;
  const email = detailStudent.email || "";
  const reason = prompt(`WIPE ${detailStudent.full_name || email} (${email}) completely?\nTheir Neon record and Firebase account will be deleted so they can sign up fresh.\nWrite why (5+ characters):`);
  if (!reason || reason.trim().length < 5) return;
  const confirmEmail = prompt(`Type the student's email exactly to confirm the wipe:\n${email}`);
  if (!confirmEmail || confirmEmail.trim().toLowerCase() !== email.trim().toLowerCase()) return;
  setText("#registrations-admin-action-status", "Wiping the student account…");
  try {
    await sasAction(`/students/${encodeURIComponent(detailStudent.firebase_uid)}`, {
      method: "DELETE", body: JSON.stringify({ reason: reason.trim(), confirm_email: confirmEmail.trim() })
    });
    $("#registrations-detail").hidden = true;
    detailStudent = null;
    setText("#registrations-status", `Student account wiped. ${email} can now sign up again from the start.`, "ok");
    void load();
  } catch (error) {
    setText("#registrations-admin-action-status", error.message, "error");
  }
});
$("#registrations-rows")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-registration]");
  if (button) openDetail(Number(button.dataset.registration));
});

setEnabled(false);
try {
  authClient = await import("./firebase/auth-client.mjs");
  onAdminState($("#admin-auth-status")?.dataset.state);
} catch { /* sign-in is not configured: the panel stays locked */ }
