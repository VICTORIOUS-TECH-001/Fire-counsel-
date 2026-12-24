import * as authClient from "./firebase/auth-client.mjs";
import { INSTALLATION_POLICY } from "./installation.mjs";

const API = "/api/v1";
const DRAFT_KEY = "fire-counsel-profile-draft-v1";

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
  name: "Enter a valid name (letters and apostrophes only).",
  short: "Use at least 2 characters.",
  long: "Keep this under 160 characters.",
  phone: "Enter a valid Nigerian phone number: 0XXXXXXXXXX or +234XXXXXXXXXX.",
  institution: "Choose an institution from the list, or request to add yours.",
  session: "Choose an academic session like 2026/2027.",
  consent: "Please confirm accuracy and accept the terms to continue."
};

function setStatus(message, tone = "") {
  const el = $("cp-status");
  el.textContent = message;
  if (tone) el.setAttribute("data-tone", tone);
  else el.removeAttribute("data-tone");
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
      if (!/^[A-Za-z\u00C0-\u024F' -]+$/.test(v)) return MESSAGES.name;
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
  if (institutionId) payload.institution_id = institutionId;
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
    if (name === "institution_request") { if (!institutionId) out.institution_request = val; continue; }
    if (name === "lga_request") { if (!lgaChosen()) out.lga_request = val; continue; }
    if (name === "local_government_area" && !lgaChosen()) continue;
    if (FIELD_INPUTS[name] && validateField(name, String(val))) continue; // only valid fields travel
    out[name] = val;
  }
  if (institutionId) out.institution_id = institutionId;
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
    const el = $(inputId);
    if (el && val !== undefined && val !== null) el.value = String(val);
  }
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

function showSuccess(studentId, already) {
  submitting = false;
  clearDraftLocal();
  $("cp-form").hidden = true;
  $("cp-done").hidden = false;
  $("cp-done-id").textContent = studentId || "Issued on your dashboard";
  setStatus(already ? "Your profile is already complete." : "Registration complete! Opening your dashboard…", "ok");
  if (!already) setTimeout(() => location.assign("./study.html#dashboard"), 2600);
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
  $("cp-submit").disabled = true;
  $("cp-submit-error").hidden = true;
  setStatus("Saving your registration…", "busy");
  const payload = collectPayload();
  payload.terms_accepted = true;
  try {
    let response = await postRegistration(payload);
    if (response.status === 404) {
      // The profile row is missing — create it once, then retry the save.
      const created = await authClient.apiRequest(`${API}/profile`, {
        method: "POST",
        body: JSON.stringify({ installation_policy: INSTALLATION_POLICY, full_name: valueOf("cp-full-name") })
      });
      if (created.ok) response = await postRegistration(payload);
      else if (created.status === 403) throw Object.assign(new Error((await created.json().catch(() => ({})))?.message || "Your session needs to be refreshed."), { status: 403 });
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      if (response.status === 400 && body.fields) {
        paintErrors(body.fields);
        setStatus("Please fix the highlighted fields before continuing.", "error");
      } else {
        const message = body.message || "Your registration could not be saved. Please try again.";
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
  } catch (error) {
    const message = error?.status === 403
      ? error.message
      : "Could not reach the Fire Counsel service. Your entries are kept on this device — try again in a moment.";
    $("cp-submit-error").textContent = message;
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
  select.value = selected && (lgas.includes(selected) || selected === "__other__") ? selected : "";
  $("cp-lga-request-wrap").hidden = select.value !== "__other__";
}

async function loadGeo() {
  try {
    const response = await authClient.apiRequest(`${API}/profile/geo`);
    if (!response.ok) return;
    const body = await response.json();
    const data = body?.data || {};
    geo.states = Array.isArray(data.states) ? data.states : [];
    geo.lgas = data.lgas && typeof data.lgas === "object" ? data.lgas : {};
    geo.levels = Array.isArray(data.levels) ? data.levels : [];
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

const FALLBACK_STATES = ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"];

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
    const body = await response.json();
    const results = Array.isArray(body?.data?.results) ? body.data.results : [];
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
      option.textContent = `${item.display_name}${item.location ? ` — ${item.location}` : ""}`;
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

function prefill(data) {
  const set = (inputId, val) => { if (val !== null && val !== undefined && $(inputId)) $(inputId).value = String(val); };
  set("cp-full-name", data.full_name);
  set("cp-phone", data.phone_number);
  set("cp-gender", data.gender);
  set("cp-preferred-name", data.preferred_name);
  set("cp-faculty", data.faculty);
  set("cp-department", data.department);
  set("cp-programme", data.programme);
  set("cp-level", data.academic_level || data.level);
  set("cp-session", data.academic_session);
  set("cp-matric", data.matric_number);
  set("cp-state", data.state_of_origin);
  set("cp-lga", data.local_government_area);
  set("cp-residence", data.state_of_residential);
  set("cp-purpose", data.learning_purpose);
  set("cp-mode", data.preferred_learning_mode);
  if (data.university_name) {
    $("cp-institution").value = data.university_name;
    institutionId = data.university_id || "";
    pickedInstitutionName = data.university_name;
    $("cp-institution-note").textContent = institutionId ? "Matched with the directory." : "Saved from your earlier request.";
  } else if (data.institution_request) {
    $("cp-institution-request").value = data.institution_request;
    $("cp-institution-request-wrap").hidden = false;
  }
  if (data.local_government_area) $("cp-lga").value = data.local_government_area;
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
        pickedInstitutionName = option.textContent.split(" — ")[0];
        $("cp-institution").value = pickedInstitutionName;
        $("cp-institution-pick").hidden = true;
        $("cp-institution-request-wrap").hidden = true;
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

async function getProfile() {
  return authClient.apiRequest(`${API}/profile`);
}

async function boot() {
  user = await new Promise((resolve) => {
    const unsubscribe = authClient.onIdTokenChanged((next) => { unsubscribe(); resolve(next); });
  });
  if (!user) {
    setStatus("Sign in to continue your registration.");
    location.replace("./auth.html?next=complete-profile.html");
    return;
  }
  $("cp-account").hidden = false;
  $("cp-email").textContent = user.email || "Signed in with Google";
  $("cp-verified").textContent = user.emailVerified ? "Google account · verified" : "Google account connected";
  if (user.photoURL) $("cp-photo").src = user.photoURL;
  if (user.email) $("cp-email-field").value = user.email;

  void loadGeo();
  fillSessions();

  let profile = await getProfile().catch(() => null);
  if (profile && profile.status === 404) {
    const created = await authClient.apiRequest(`${API}/profile`, {
      method: "POST",
      body: JSON.stringify({ installation_policy: INSTALLATION_POLICY, full_name: user.displayName || "" })
    }).catch(() => null);
    if (created && created.ok) profile = await getProfile().catch(() => null);
    else if (created && created.status === 403) {
      const body = await created.json().catch(() => ({}));
      setStatus(body.message || "Please sign in again to continue.", "error");
    }
  }

  if (profile && profile.ok) {
    serverReady = true;
    const body = await profile.json().catch(() => ({}));
    const registration = body?.data?.registration;
    if (registration?.completed) {
      showSuccess(registration.fire_counsel_student_id, true);
      return;
    }
    prefill(body.data || {});
    setStatus("Resume where you left off, or finish the remaining fields.");
  } else if (profile && profile.status !== 403) {
    setStatus("We could not reach your profile service. You can fill the form now — saving will retry when the service returns.", "error");
  }

  const draft = loadDraftLocal();
  if (draft) applyDraft(draft);

  rebuildLgaSelect(valueOf("cp-lga"));
  $("cp-form").hidden = false;
  bindEvents();
  updateProgress();
}

void boot();
