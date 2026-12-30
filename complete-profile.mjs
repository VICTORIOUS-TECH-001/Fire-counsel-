import * as authClient from "./firebase/auth-client.mjs";
import { INSTALLATION_POLICY } from "./installation.mjs";
import { STUDENT_DASHBOARD_PAGE, safeReturnUrl } from "./registration-gate.mjs";

const API = "/api/v1";
const DRAFT_KEY = "fire-counsel-profile-draft-v1";
// Where a finished registration continues: the page the student was sent here
// from (an examination invitation, a saved result, the study workspace), or
// their own student dashboard.

const $ = (id) => document.getElementById(id);

let user = null;
let geo = { states: [], lgas: {}, levels: [] };
let institutionId = "";
let pickedInstitutionName = "";
let searchTimer = 0;
let autosaveTimer = 0;
let submitting = false;
let serverReady = false;

const SESSIONS = (() => {
  const year = new Date().getFullYear();
  return [`${year - 1}/${year}`, `${year}/${year + 1}`, `${year + 1}/${year + 2}`];
})();

const FALLBACK_LEVELS = ["100 Level", "200 Level", "300 Level", "400 Level", "500 Level", "600 Level", "Postgraduate", "Other"];

const FIELD_INPUTS = {
  full_name: "cp-full-name",
  phone_number: "cp-phone",
  gender: "cp-gender",
  preferred_name: "cp-preferred-name",
  faculty: "cp-faculty",
  department: "cp-department",
  programme: "cp-programme",
  level: "cp-level",
  academic_session: "cp-session",
  matric_number: "cp-matric",
  state_of_origin: "cp-state",
  state_of_residence: "cp-residence",
  learning_purpose: "cp-purpose",
  preferred_learning_mode: "cp-mode"
};

const PROGRESS_FIELDS = ["full_name", "phone_number", "institution", "faculty", "department", "programme", "level", "academic_session", "state_of_origin", "local_government_area", "learning_purpose", "preferred_learning_mode"];

const MESSAGES = {
  required: "This field is required.",
  name: "Use letters, spaces, full stops, hyphens and apostrophes only.",
  short: "Use at least 2 characters.",
  long: "Keep this under 160 characters.",
  phone: "Enter a valid Nigerian phone number: 0XXXXXXXXXX or +234XXXXXXXXXX.",
  institution: "Choose an institution from the list, or request to add yours.",
  session: "Choose an academic session like 2026/2027.",
  consent: "Please confirm accuracy and accept the terms to continue."
};

function setStatus(message, tone = "", code = "") {
  const el = $("cp-status");
  el.textContent = message;
  if (tone) el.setAttribute("data-tone", tone);
  else el.removeAttribute("data-tone");
  if (code) el.setAttribute("data-code", code);
  else el.removeAttribute("data-code");
}

function fieldError(name, message) {
  const el = document.querySelector(`[data-error-for="${name}"]`);
  if (el) el.textContent = message || "";
}

function valueOf(inputId) {
  return ($(inputId)?.value || "").trim();
}

function requestInput(name) {
  return name === "institution" ? $("cp-institution") : name === "local_government_area" ? $("cp-lga") : $(FIELD_INPUTS[name]);
}

function lgaChosen() {
  const v = valueOf("cp-lga");
  return v && v !== "__other__";
}

function currentLgaRequest() {
  return valueOf("cp-lga") === "__other__" ? valueOf("cp-lga-request") : "";
}

function progressValue(name) {
  if (name === "institution") return institutionId || valueOf("cp-institution-request");
  if (name === "local_government_area") return lgaChosen() || currentLgaRequest();
  return valueOf(FIELD_INPUTS[name]);
}

function updateProgress() {
  let done = 0;
  for (const name of PROGRESS_FIELDS) if (progressValue(name)) done += 1;
  if ($("cp-accuracy").checked) done += 1;
  if ($("cp-terms").checked) done += 1;
  const total = PROGRESS_FIELDS.length + 2;
  const pct = Math.round((done * 100) / total);
  $("cp-progress-text").textContent = `${pct}% Complete`;
  $("cp-progress-bar").style.width = `${pct}%`;
  $("cp-progress-track").setAttribute("aria-valuenow", String(pct));
}

/* ---------------- validation (mirrors the server rules) ---------------- */

function validateField(name, value) {
  const v = (value || "").trim();
  switch (name) {
    case "full_name":
      if (!v) return MESSAGES.required;
      if (v.length < 2) return MESSAGES.short;
      if (!/^[\p{L}\p{M}'’. -]+$/u.test(v)) return MESSAGES.name;
      if (v.length > 120) return MESSAGES.long;
      return "";
    case "phone_number":
      if (!v) return MESSAGES.required;
      if (!/^(\+234\d{10}|0\d{10})$/.test(v.replace(/[\s()-]/g, ""))) return MESSAGES.phone;
      return "";
    case "preferred_name":
    case "matric_number":
      if (v.length > 120) return MESSAGES.long;
      if (!v) return "";
      if (!/^[\p{L}\p{M}\d .,'()/&-]+$/u.test(v)) return MESSAGES.short;
      return "";
    case "faculty":
      if (!v) return MESSAGES.required;
      if (v.length > 120) return MESSAGES.long;
      return "";
    case "department":
    case "programme":
      if (!v) return MESSAGES.required;
      if (v.length > 160) return MESSAGES.long;
      return "";
    case "level":
      if (!v) return MESSAGES.required;
      if (![...FALLBACK_LEVELS, ...(geo.levels.length ? geo.levels : [])].includes(v)) return MESSAGES.required;
      return "";
    case "academic_session":
      if (!v) return MESSAGES.required;
      if (!/^\d{4}\/\d{4}$/.test(v)) return MESSAGES.session;
      return "";
    case "state_of_origin":
    case "state_of_residence":
      if (name === "state_of_residence" && !v) return "";
      if (!v) return MESSAGES.required;
      if (geo.states.length && !geo.states.includes(v)) return MESSAGES.required;
      return "";
    case "learning_purpose":
      if (!v) return MESSAGES.required;
      if (!["academic_study", "exam_preparation", "legal_research", "all"].includes(v)) return MESSAGES.required;
      return "";
    case "preferred_learning_mode":
      if (!v) return MESSAGES.required;
      if (!["reading", "ai_tutoring", "audio", "practice_exams", "all"].includes(v)) return MESSAGES.required;
      return "";
    case "gender":
      if (v && !["Male", "Female", "Other"].includes(v)) return MESSAGES.required;
      return "";
    default:
      return "";
  }
}

function validate() {
  const errors = {};
  for (const name of Object.keys(FIELD_INPUTS)) {
    const message = validateField(name, valueOf(FIELD_INPUTS[name]));
    if (message) errors[name] = message;
  }
  const institutionOk = Boolean(institutionId) || valueOf("cp-institution-request").length >= 4;
  if (!institutionOk) errors.institution = MESSAGES.institution;
  const lgaOk = lgaChosen() || currentLgaRequest().length >= 2;
  if (!lgaOk) errors.local_government_area = MESSAGES.required;
  if (!$("cp-accuracy").checked || !$("cp-terms").checked) errors.consent = MESSAGES.consent;
  return errors;
}

function paintErrors(errors) {
  for (const name of [...Object.keys(FIELD_INPUTS), "institution", "local_government_area", "consent"]) {
    fieldError(name, errors[name] || "");
  }
}

/* ---------------- payload & saving ---------------- */

function collectPayload() {
  const payload = {};
  for (const [name, inputId] of Object.entries(FIELD_INPUTS)) payload[name] = valueOf(inputId);
  payload.gender = valueOf("cp-gender") || null;
  payload.matric_number = valueOf("cp-matric") || null;
  payload.state_of_residence = valueOf("cp-residence") || null;
  payload.preferred_name = valueOf("cp-preferred-name") || null;
  if (institutionId) Object.assign(payload, { institution_id: institutionId, institution_request: "" });
  else payload.institution_request = valueOf("cp-institution-request");
  if (lgaChosen()) payload.local_government_area = valueOf("cp-lga");
  else payload.lga_request = currentLgaRequest();
  return payload;
}

function autosavePayload() {
  const full = collectPayload();
  const out = {};
  for (const [name, val] of Object.entries(full)) {
    if (val === null || val === undefined || val === "") continue; // never clear confirmed values on a partial save
    if (name === "institution_id") continue; // handled below
    if (name === "institution_request" && val.length < 4) continue;
    if (name === "lga_request") { if (!lgaChosen()) out.lga_request = val; continue; }
    if (name === "local_government_area" && !lgaChosen()) continue;
    if (FIELD_INPUTS[name] && validateField(name, String(val))) continue; // only valid fields travel
    out[name] = val;
  }
  // The server takes an institution only with a level, and a state only with its LGA.
  if (institutionId && out.level) out.institution_id = institutionId;
  if (!out.local_government_area && !out.lga_request) delete out.state_of_origin;
  if (!out.state_of_origin) { delete out.local_government_area; delete out.lga_request; }
  return Object.keys(out).length ? out : null;
}

function saveDraftLocal() {
  try {
    const values = {};
    for (const inputId of Object.values(FIELD_INPUTS)) values[inputId] = valueOf(inputId);
    values.institution = valueOf("cp-institution");
    values.institution_id = institutionId;
    values.institution_request = valueOf("cp-institution-request");
    values.lga = valueOf("cp-lga");
    values.lga_request = valueOf("cp-lga-request");
    values.accuracy = $("cp-accuracy").checked;
    values.terms = $("cp-terms").checked;
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ uid: user?.uid || "", values, at: Date.now() }));
  } catch { /* storage may be unavailable */ }
}

function loadDraftLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    if (raw && raw.uid === user?.uid && raw.values) return raw.values;
  } catch { /* ignore corrupt drafts */ }
  return null;
}

function clearDraftLocal() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

function applyDraft(values) {
  for (const [inputId, val] of Object.entries(values)) {
    if (inputId === "institution_id") { institutionId = String(val || ""); pickedInstitutionName = values.institution || ""; continue; }
    if (inputId === "accuracy" || inputId === "terms") { $(inputId === "accuracy" ? "cp-accuracy" : "cp-terms").checked = Boolean(val); continue; }
    if (inputId.startsWith("cp-")) setValue(inputId, val);
  }
  setValue("cp-institution", values.institution);
  setInstitutionRequest(values.institution_request);
  setLga(values.lga, values.lga_request);
  if (institutionId) $("cp-institution-note").textContent = "Institution saved from your draft.";
}

async function postRegistration(payload) {
  return authClient.apiRequest(`${API}/profile/registration`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runAutosave, 1500);
}

async function runAutosave() {
  if (submitting || !user || !serverReady) return;
  const payload = autosavePayload();
  if (!payload) return;
  try {
    const response = await postRegistration(payload);
    if (response.ok) saveDraftLocal();
  } catch { /* offline: the local draft keeps the work */ }
}

/* ---------------- success & submit ---------------- */

// Where a finished registration continues: the page the student was sent here
// from (an examination invitation, a saved result, the AI studio, Fire Counsel
// Social), or their own student dashboard. Only known same-origin pages are
// honoured, so this can never be turned into an open redirect.
function profileDestinationUrl() {
  return safeReturnUrl(new URLSearchParams(location.search).get("next") || STUDENT_DASHBOARD_PAGE, location.href).href;
}

function showSuccess(studentId, already) {
  submitting = false;
  clearDraftLocal();
  const destination = profileDestinationUrl();
  $("cp-install").hidden = true;
  $("cp-form").hidden = true;
  $("cp-done").hidden = false;
  $("cp-done-id").textContent = studentId || "Issued on your dashboard";
  const dashLink = $("cp-dashboard");
  if (dashLink) {
    dashLink.href = destination;
    dashLink.textContent = (destination.endsWith("/social.html") || destination.endsWith("/social")) ? "Open Fire Counsel Social" : "Open My Student Dashboard";
  }
  setStatus(already ? "Your profile is already complete." : "Registration complete! Opening your student dashboard…", "ok");
  if (!already) setTimeout(() => location.assign(destination), 2000);
}

async function submitRegistration(event) {
  event.preventDefault();
  if (submitting) return; // double-submit guard
  const errors = validate();
  paintErrors(errors);
  if (Object.keys(errors).length) {
    setStatus("Please fix the highlighted fields before continuing.", "error");
    const first = errors.institution ? $("cp-institution") : errors.local_government_area ? $("cp-lga") : requestInput(Object.keys(errors)[0]);
    first?.focus();
    return;
  }
  submitting = true;
  clearTimeout(autosaveTimer);
  $("cp-submit").disabled = true;
  $("cp-submit-error").hidden = true;
  setStatus("Saving your registration…", "busy");
  const payload = collectPayload();
  payload.terms_accepted = true;
  try {
    const response = await postRegistration(payload);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      if (response.status === 400 && body.fields) {
        // The server marks the fields and explains them in one sentence.
        paintErrors(Object.fromEntries(Object.keys(body.fields).map((name) => [name === "terms_accepted" ? "consent" : name, body.error])));
        setStatus("Please fix the highlighted fields before continuing.", "error");
      } else {
        const message = body.error || "Your registration could not be saved. Please try again.";
        $("cp-submit-error").textContent = message;
        $("cp-submit-error").hidden = false;
        setStatus("Save failed — you are not registered yet.", "error");
      }
      return;
    }
    const data = (await response.json()).data;
    if (data.completed) {
      showSuccess(data.fire_counsel_student_id, false);
    } else {
      const missing = Array.isArray(data.missing) ? data.missing : [];
      setStatus(`Saved, but still missing: ${missing.join(", ")}. Complete those fields and submit again.`, "busy");
      for (const name of missing) fieldError(name === "terms_consent" ? "consent" : name, MESSAGES.required);
    }
  } catch {
    $("cp-submit-error").textContent = "Could not reach the Fire Counsel service. Your entries are kept on this device — try again in a moment.";
    $("cp-submit-error").hidden = false;
    setStatus("Save failed — you are not registered yet.", "error");
  } finally {
    submitting = false;
    $("cp-submit").disabled = false;
  }
}

/* ---------------- institution search & geo ---------------- */

function rebuildLgaSelect(selected) {
  const select = $("cp-lga");
  const state = valueOf("cp-state");
  const lgas = [...(state && geo.lgas[state] ? geo.lgas[state] : [])].sort();
  select.innerHTML = '<option value="">Choose your LGA…</option>';
  for (const lga of lgas) {
    const option = document.createElement("option");
    option.value = lga;
    option.textContent = lga;
    select.append(option);
  }
  if (selected && selected !== "__other__" && !lgas.includes(selected)) {
    const option = document.createElement("option");
    option.value = selected;
    option.textContent = `${selected} (saved)`;
    select.append(option);
  }
  const other = document.createElement("option");
  other.value = "__other__";
  other.textContent = "Other (not in the list)…";
  select.append(other);
  select.value = selected || "";
  $("cp-lga-request-wrap").hidden = select.value !== "__other__";
}

async function loadGeo() {
  try {
    const response = await authClient.apiRequest(`${API}/profile/geo`);
    const { states, levels } = (await response.json()).data; // states: [{ state, lgas }]
    geo = { states: states.map((entry) => entry.state), lgas: Object.fromEntries(states.map((entry) => [entry.state, entry.lgas])), levels };
  } catch { /* offline fallback lists stay in place */ }
  const stateSelect = $("cp-state");
  const residenceSelect = $("cp-residence");
  const keepState = stateSelect.value;
  const keepResidence = residenceSelect.value;
  for (const select of [stateSelect, residenceSelect]) {
    select.innerHTML = '<option value="">Choose your state…</option>';
    for (const state of geo.states.length ? geo.states : FALLBACK_STATES) {
      const option = document.createElement("option");
      option.value = state;
      option.textContent = state;
      select.append(option);
    }
  }
  stateSelect.value = keepState;
  residenceSelect.value = keepResidence;
  const levelSelect = $("cp-level");
  const keepLevel = levelSelect.value;
  levelSelect.innerHTML = '<option value="">Choose your level…</option>';
  for (const level of geo.levels.length ? geo.levels : FALLBACK_LEVELS) {
    const option = document.createElement("option");
    option.value = level;
    option.textContent = level;
    levelSelect.append(option);
  }
  levelSelect.value = keepLevel;
}

// The names the server accepts.
const FALLBACK_STATES = ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "Federal Capital Territory", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"];

function fillSessions() {
  const select = $("cp-session");
  const keep = select.value;
  select.innerHTML = '<option value="">Choose your session…</option>';
  for (const session of SESSIONS) {
    const option = document.createElement("option");
    option.value = session;
    option.textContent = session;
    select.append(option);
  }
  if (keep) select.value = keep;
}

async function searchInstitutions(query) {
  const pick = $("cp-institution-pick");
  const note = $("cp-institution-note");
  try {
    const response = await authClient.apiRequest(`${API}/profile/institutions?q=${encodeURIComponent(query)}`);
    if (!response.ok) throw new Error("search failed");
    const results = (await response.json()).data;
    if (valueOf("cp-institution") !== query) return; // a newer search is on its way
    pick.innerHTML = "";
    if (!query) { pick.hidden = true; return; }
    if (!results.length) {
      pick.hidden = true;
      note.textContent = "No match yet — type the official name below to request adding it.";
      $("cp-institution-request-wrap").hidden = false;
      return;
    }
    for (const item of results) {
      const option = document.createElement("option");
      option.value = String(item.id);
      option.textContent = `${item.name}${item.state ? ` — ${item.state}` : ""}`;
      option.dataset.name = item.name;
      pick.append(option);
    }
    pick.hidden = false;
    note.textContent = "Pick your institution from the suggestions.";
  } catch {
    pick.hidden = true;
    note.textContent = "Institution search is unavailable right now — you can request your institution by name below.";
    if (query) $("cp-institution-request-wrap").hidden = false;
  }
}

/* ---------------- boot ---------------- */

/** Fills one input. A list keeps a saved value that it no longer offers. */
function setValue(inputId, value) {
  const input = $(inputId);
  if (value === null || value === undefined) return;
  if (input.options && value && ![...input.options].some((option) => option.value === value)) input.append(new Option(value, value));
  input.value = String(value);
}

function setInstitutionRequest(name) {
  setValue("cp-institution-request", name);
  if (name) $("cp-institution-request-wrap").hidden = false;
}

/** The LGA list depends on the state, so the state is set before this. */
function setLga(lga, request) {
  rebuildLgaSelect(lga || (request ? "__other__" : ""));
  setValue("cp-lga-request", request);
}

/** `data` is the profile with its registration block, as GET /profile sends it. */
function prefill({ full_name, registration = {} }) {
  for (const [name, inputId] of Object.entries(FIELD_INPUTS)) setValue(inputId, registration[name]);
  setValue("cp-full-name", full_name);
  setLga(registration.local_government_area, registration.lga_request);
  institutionId = registration.institution_id || "";
  pickedInstitutionName = registration.institution_name || "";
  setValue("cp-institution", pickedInstitutionName);
  if (institutionId) $("cp-institution-note").textContent = "Matched with the directory.";
  else setInstitutionRequest(registration.institution_request);
}

function bindEvents() {
  const form = $("cp-form");
  form.addEventListener("submit", submitRegistration);
  form.addEventListener("input", (event) => {
    if (event.target === $("cp-institution")) {
      if (event.target.value !== pickedInstitutionName) {
        institutionId = "";
        $("cp-institution-pick").hidden = true;
      }
      clearTimeout(searchTimer);
      const query = event.target.value.trim();
      searchTimer = setTimeout(() => void searchInstitutions(query), 320);
    }
    updateProgress();
    saveDraftLocal();
    scheduleAutosave();
  });
  form.addEventListener("change", (event) => {
    if (event.target === $("cp-state")) rebuildLgaSelect("");
    if (event.target === $("cp-institution-pick")) {
      const option = event.target.selectedOptions[0];
      if (option) {
        institutionId = option.value;
        pickedInstitutionName = option.dataset.name;
        $("cp-institution").value = pickedInstitutionName;
        $("cp-institution-pick").hidden = true;
        $("cp-institution-request-wrap").hidden = true;
        $("cp-institution-request").value = "";
        $("cp-institution").setCustomValidity("");
        fieldError("institution", "");
      }
    }
    if (event.target === $("cp-lga")) {
      const other = event.target.value === "__other__";
      $("cp-lga-request-wrap").hidden = !other;
      if (!other) fieldError("local_government_area", "");
    }
    updateProgress();
    saveDraftLocal();
    scheduleAutosave();
  });
  $("cp-accuracy").addEventListener("change", () => { updateProgress(); saveDraftLocal(); });
  $("cp-terms").addEventListener("change", () => { updateProgress(); saveDraftLocal(); });
}

async function readProfile() {
  try {
    const response = await authClient.apiRequest(`${API}/profile`);
    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: {} };
  }
}

async function boot() {
  user = await new Promise((resolve, reject) => {
    const unsubscribe = authClient.onAuthStateChanged(authClient.firebaseAuth, (next) => { unsubscribe(); resolve(next); }, reject);
  });
  if (!user) {
    setStatus("Sign in to continue your registration.");
    location.replace("./auth?next=complete-profile");
    return;
  }
  $("cp-account").hidden = false;
  $("cp-email").textContent = user.email || "Signed in with Google";
  $("cp-verified").textContent = user.emailVerified ? "Google account · verified" : "Google account connected";
  if (user.photoURL) $("cp-photo").src = user.photoURL;
  if (user.email) $("cp-email-field").value = user.email;

  fillSessions();
  const [profile] = await Promise.all([readProfile(), loadGeo()]);
  if (profile.status === 404 && profile.body.code === "PROFILE_NOT_CREATED") return askForInstallation();
  if (profile.status === 200 && profile.body.data?.registration) return openForm(profile.body.data);
  if (profile.body.code === "STUDENT_PROFILES_DISABLED") {
    return profileUnavailable(profile, "Student registration is not open yet. Please try again shortly.");
  }
  // This account already belongs to another browser. Nothing is transferred,
  // and there is no form here that could save anything.
  if (profile.body.code === "INSTALLATION_MISMATCH") return explainInstallationMismatch(profile.body.error);
  // Never draw an editable form for an answer that cannot save a registration.
  if (profile.status === 401 || profile.status === 403) {
    return profileUnavailable(profile, profile.body.error || "Please sign in again to continue.");
  }
  return profileUnavailable(profile);
}

/** The service could not provide a savable registration, so show no form. */
function profileUnavailable(profile = { status: 0, body: {} }, message = "") {
  serverReady = false;
  $("cp-install").hidden = true;
  $("cp-form").hidden = true;
  $("cp-done").hidden = true;
  const code = profile.body?.code || "";
  const text = message || "We could not reach your profile service. Your entries stay on this device; reload this page to try again.";
  setStatus(text, "error", code);
}

/** The account belongs to another browser: never transfer it, explain the way out. */
function explainInstallationMismatch(message) {
  serverReady = false;
  $("cp-install").hidden = true;
  $("cp-form").hidden = true;
  $("cp-done").hidden = true;
  setStatus(
    `${message || "This account is registered to another browser installation."} `
    + "Open this page in the browser you registered, or ask a FIRE COUNSEL Ai administrator to reset your registered browser. "
    + "Your saved notes and files stay on the device that made them.",
    "error", "INSTALLATION_MISMATCH"
  );
}

/** The profile is created only after the student has accepted what it binds. */
function askForInstallation() {
  const form = $("cp-install");
  let signInAgain = false;
  form.hidden = false;
  setStatus("First, register this browser to your account.");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if ($("cp-install-save").disabled) return;
    $("cp-install-save").disabled = true;
    setStatus(signInAgain ? "Signing out…" : "Registering this browser…", "busy");
    try {
      if (signInAgain) {
        await authClient.signOut(authClient.firebaseAuth);
        return location.replace("./auth?next=complete-profile");
      }
      const response = await authClient.apiRequest(`${API}/profile`, {
        method: "POST",
        body: JSON.stringify({ installation_policy: INSTALLATION_POLICY })
      });
      const body = await response.json().catch(() => ({}));
      if (body.code === "RECENT_SIGN_IN_REQUIRED") {
        signInAgain = true;
        $("cp-install-save").textContent = "Sign in again";
        return setStatus("You signed in a while ago. Sign in again with the same Google account to confirm that it is you.", "error");
      }
      if (!response.ok) return setStatus(body.error || "This browser could not be registered. Please try again.", "error");
      form.hidden = true;
      // An account from before this browser may already hold registration fields.
      // Read the registration block back; the create response alone is not a
      // savable registration response.
      const savedProfile = await readProfile();
      if (savedProfile.status === 200 && savedProfile.body.data?.registration) {
        return openForm(savedProfile.body.data);
      }
      return profileUnavailable(savedProfile);
    } catch {
      return profileUnavailable({ status: 0, body: {} }, "Could not reach the Fire Counsel service. Your entries stay on this device; reload this page to try again.");
    } finally {
      $("cp-install-save").disabled = false;
    }
  });
}

/** `data` is the profile with its server-computed registration block. */
function openForm(data) {
  if (!data?.registration || typeof data.registration !== "object") {
    return profileUnavailable();
  }
  serverReady = true;
  if (data.registration.completed) return showSuccess(data.registration.fire_counsel_student_id, true);
  prefill(data);
  setStatus("Resume where you left off, or finish the remaining fields.");

  const draft = loadDraftLocal();
  if (draft) applyDraft(draft);
  $("cp-form").hidden = false;
  bindEvents();
  updateProgress();
}

boot().catch(() => setStatus("Sign-in is unavailable right now. Check your connection and reload this page.", "error"));
