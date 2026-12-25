// The student dashboard: the signed-in home of a registered student. Everything
// shown here comes from the server — the student's own record in Neon through
// GET /api/v1/profile, and, when they are available, their examination summary
// and AI allowance. Nothing is claimed from browser storage.
import * as authClient from "./firebase/auth-client.mjs";
import { registrationDecision, registrationUrl } from "./registration-gate.mjs";

const $ = (id) => document.getElementById(id);
const NEXT = "student-dashboard.html";

let user = null;

const PURPOSES = {
  academic_study: "Academic study and revision",
  exam_preparation: "Examination preparation",
  legal_research: "Legal research",
  all: "All of them"
};
const MODES = {
  reading: "Reading and notes",
  ai_tutoring: "AI tutoring",
  audio: "Listening",
  practice_exams: "Practice examinations",
  all: "All modes"
};

function setStatus(message, tone = "") {
  const node = $("sd-status");
  node.textContent = message;
  if (tone) node.setAttribute("data-tone", tone);
  else node.removeAttribute("data-tone");
}

function row(list, label, value) {
  const term = document.createElement("dt");
  term.textContent = label;
  const detail = document.createElement("dd");
  detail.textContent = value === null || value === undefined || value === "" ? "Not set" : String(value);
  const wrap = document.createElement("div");
  wrap.append(term, detail);
  list.append(wrap);
}

function when(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
}

async function readProfile() {
  try {
    const response = await authClient.apiRequest("/api/v1/profile");
    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch { return { status: 0, body: {} }; }
}

/** Optional extras. A missing service must never keep the dashboard closed. */
async function readStudySummary() {
  const summary = [];
  try {
    const response = await authClient.apiRequest("/api/v1/exam-results?limit=1");
    if (response.ok) {
      const data = (await response.json()).data || {};
      const totals = data.summary || {};
      summary.push(["Examinations marked", totals.completed ?? 0]);
      if (totals.best_percentage !== null && totals.best_percentage !== undefined) summary.push(["Best result", `${totals.best_percentage}%`]);
      if (totals.average_percentage !== null && totals.average_percentage !== undefined) summary.push(["Average result", `${totals.average_percentage}%`]);
      if (totals.awaiting_review) summary.push(["Awaiting marking", totals.awaiting_review]);
    }
  } catch { /* the results service is optional here */ }
  try {
    const response = await authClient.apiRequest("/api/v1/ai/me");
    if (response.ok) {
      const allowance = (await response.json()).data?.allowance;
      if (allowance && typeof allowance === "object") {
        const remaining = allowance.remaining ?? allowance.messages_remaining ?? allowance.daily_remaining;
        if (remaining !== undefined && remaining !== null) summary.push(["AI messages left today", remaining]);
      }
    }
  } catch { /* the AI service is optional here */ }
  return summary;
}

function renderIdentity(profile, registration) {
  const name = registration.preferred_name || registration.full_name || profile.full_name || "Student";
  const first = String(name).trim().split(/\s+/)[0];
  $("sd-greeting").textContent = `Welcome back, ${first}`;
  if (profile.photo_url) $("sd-photo").src = profile.photo_url;
  $("sd-account-name").textContent = registration.full_name || profile.full_name || "Student";
  $("sd-account-email").textContent = profile.email || user.email || "Signed in with Google";
  $("sd-student-id").textContent = registration.fire_counsel_student_id || "Being issued";
  const list = $("sd-identity-list");
  list.textContent = "";
  row(list, "Full name", registration.full_name || profile.full_name);
  row(list, "Preferred name", registration.preferred_name);
  row(list, "Institution", registration.institution_name || registration.institution_request);
  row(list, "Faculty", registration.faculty);
  row(list, "Department", registration.department);
  row(list, "Programme", registration.programme);
  row(list, "Level", registration.level);
  row(list, "Academic session", registration.academic_session);
  row(list, "Matriculation number", registration.matric_number);
}

function renderRegistration(registration) {
  const state = $("sd-registration-state");
  const missing = Array.isArray(registration.missing) ? registration.missing : [];
  const done = registration.completed === true;
  state.textContent = done
    ? "Complete. The administrator has your registration and your student ID."
    : `Unfinished. Still missing: ${missing.join(", ")}.`;
  const percent = done ? 100 : Math.max(0, Math.round(((12 - missing.length) * 100) / 12));
  $("sd-progress-bar").style.width = `${percent}%`;
  $("sd-progress-track").setAttribute("aria-valuenow", String(percent));
  const list = $("sd-registration-list");
  list.textContent = "";
  row(list, "Phone number", registration.phone_number);
  row(list, "State of origin", registration.state_of_origin);
  row(list, "Local government area", registration.local_government_area || registration.lga_request);
  row(list, "State of residence", registration.state_of_residence);
  row(list, "Purpose", PURPOSES[registration.learning_purpose] || registration.learning_purpose);
  row(list, "Learning mode", MODES[registration.preferred_learning_mode] || registration.preferred_learning_mode);
  row(list, "Terms accepted", registration.terms_accepted ? "Yes" : "Not yet");
}

function renderAccount(profile) {
  const list = $("sd-account-list");
  list.textContent = "";
  row(list, "Email", profile.email || user.email);
  row(list, "Email verified", profile.email_verified ? "Yes" : "No — verify it in account settings");
  row(list, "Plan", profile.plan?.name || "Standard");
  row(list, "Registered browser", profile.installation?.registered ? "This browser" : "Not registered");
  row(list, "Registered on", when(profile.installation?.bound_at));
  row(list, "Last profile sync", when(profile.installation?.last_seen_at));
  row(list, "Last observed IP", profile.installation?.observed_ip || "Unavailable");
}

function renderStudy(summary) {
  if (!summary.length) return;
  const list = $("sd-study-list");
  list.textContent = "";
  for (const [label, value] of summary) row(list, label, value);
  $("sd-study-card").hidden = false;
}

function showTrouble(message) {
  $("sd-grid").hidden = true;
  $("sd-trouble").hidden = false;
  $("sd-trouble-message").textContent = message;
  setStatus("Your student record could not be loaded.", "error");
}

async function load() {
  setStatus("Checking your student record…");
  $("sd-trouble").hidden = true;
  const { status, body } = await readProfile();
  const decision = registrationDecision({ admin: false, status, body });
  if (decision === "redirect" || decision === "mismatch") {
    // An unfinished registration is completed first; this page cannot open on a
    // record the server does not hold.
    setStatus("Finish your student registration to open your dashboard.", "busy");
    location.replace(registrationUrl(NEXT, location.href).href);
    return;
  }
  if (status === 0) return showTrouble("The Fire Counsel service could not be reached. Check your connection and try again — your local study tools still work.");
  if (body.code === "STUDENT_PROFILES_DISABLED") return showTrouble("Student profiles are switched off on this server. Turn on STUDENT_PROFILES_ENABLED in Render to open registrations.");
  if (status === 401 || status === 403) return showTrouble(body.error || "Please sign in again with the same Google account.");
  if (status !== 200 || !body.data) return showTrouble(body.error || `The server answered ${status}. Try again in a moment.`);

  const profile = body.data;
  const registration = profile.registration || {};
  renderIdentity(profile, registration);
  renderRegistration(registration);
  renderAccount(profile);
  $("sd-grid").hidden = false;
  setStatus("Your registration is on file. Everything below comes from the Fire Counsel server.", "ok");
  void readStudySummary().then(renderStudy);
}

async function boot() {
  user = await new Promise((resolve, reject) => {
    const unsubscribe = authClient.onAuthStateChanged(authClient.firebaseAuth, (next) => { unsubscribe(); resolve(next); }, reject);
  });
  if (!user) {
    setStatus("Sign in to open your dashboard.");
    location.replace("./auth.html?next=student-dashboard.html");
    return;
  }
  $("sd-account").hidden = false;
  void load();
  $("sd-retry").addEventListener("click", () => void load());
  $("sd-signout").addEventListener("click", async () => {
    try { await authClient.signOut(authClient.firebaseAuth); } catch { /* the gate locks the page either way */ }
    location.replace("./auth.html?next=student-dashboard.html");
  });
}

boot().catch(() => setStatus("Sign-in is unavailable right now. Check your connection and reload this page.", "error"));
