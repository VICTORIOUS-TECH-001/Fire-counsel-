// FIRE COUNSEL Ai EXAMINER, student home behaviours.
// The Examiner home (hero, source cards, Quick setup, shortcuts, exam
// history, bell, bottom bar) lives here. It only drives the existing hall:
// Quick setup creates the examination through POST
// /api/v1/exams/create-with-ai, uploads go through
// POST /api/v1/exams/extract-source (PyMuPDF/OCR on the server) into the
// quick-setup source text, and the marking scheme is sent with it.
// examiner.mjs stays the owner of the hall flow.
const $ = (selector) => document.querySelector(selector);

const SOURCE_MODES = {
  ai: "AI-only is on, type a course and topic below, or tap Upload / Past Questions to set questions from your own file.",
  upload: "Upload mode: Victorious AI will set questions from your file, read exactly with PyMuPDF / OCR. A typed topic below is still welcome.",
  past: "Past Questions mode: upload a previous paper and AI will base the new exam closely on it, its scope, style and questions.",
  hybrid: "Hybrid · Pro: your uploaded material and the course/topic you type are combined, then AI sets the questions."
};
const METHOD_LABELS = {
  pymupdf: "PyMuPDF text",
  pymupdf_tesseract: "PyMuPDF + OCR",
  pdf_text: "PDF text",
  pdf_text_partial: "PDF text (partial)",
  vision_pdf: "AI vision OCR",
  vision_image: "AI vision OCR",
  ocr_space: "OCR.space",
  text: "text file",
  docx: "Word text"
};
const EXTRA_COURSES = [
  "Customary Law", "Sharia and Islamic Law", "Public International Law",
  "Private International Law", "Intellectual Property Law", "Labour Law",
  "Human Rights Law", "Arbitration and Alternative Dispute Resolution",
  "Professional Ethics and Legal Practice", "Legal Methods", "Law of Succession",
  "Environmental Law", "Election Law", "Tax Law", "Banking Law", "Military Law"
];
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const SOURCE_STORE_KEY = "fc-examiner-home-source-v1";
const SEEN_INVITES_KEY = "fc-examiner-seen-invites-v1";

const state = {
  sourceMode: "ai",
  sources: [] // { name, text, method, pageCount, warnings }
};

function api(path, options = {}) {
  return import("./firebase/auth-client.mjs").then((authClient) => authClient.apiRequest(path, options));
}

async function apiJson(path, method = "GET", body) {
  const response = await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(payload.error || `Request failed (${response.status}).`), { code: payload.code, status: response.status });
  }
  return payload.data ?? payload;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function guessMime(file) {
  const ext = String(file.name || "").split(".").pop()?.toLowerCase();
  return {
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    webp: "image/webp", txt: "text/plain", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  }[ext] || file.type || "";
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("This file could not be read on your phone."));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

/** Extract one file through the server pipeline (PyMuPDF -> OCR -> vision). */
async function extractOneFile(file) {
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error(`“${file.name}” is larger than 10 MB. Split it into smaller files and upload again.`);
  }
  const data = await readAsDataUrl(file);
  const extracted = await apiJson("/api/v1/exams/extract-source", "POST", {
    file_name: file.name,
    mime_type: guessMime(file) || "application/octet-stream",
    data
  });
  return {
    name: file.name,
    text: String(extracted.text || "").trim(),
    method: extracted.method || "pdf_text",
    pageCount: extracted.pageCount || null,
    warnings: Array.isArray(extracted.warnings) ? extracted.warnings : []
  };
}

// --------------------------------------------------------------- source files
function sourceNote(text) {
  const note = $("#ex-home-source-note");
  if (note) note.textContent = text;
}

function combinedSourceText() {
  return state.sources
    .map((source) => `--- ${source.name} ---\n${source.text}`)
    .join("\n\n")
    .slice(0, 12000);
}


function renderSourceFiles() {
  const holder = $("#ex-home-files");
  const list = $("#ex-home-file-list");
  if (!holder || !list) return;
  holder.hidden = !state.sources.length;
  list.innerHTML = state.sources.map((source, index) => {
    const pages = source.pageCount ? ` · ${source.pageCount} page(s)` : "";
    return `<li><span>${escapeHtml(source.name)}</span>`
      + `<span class="ex-home-file-meta">${escapeHtml(METHOD_LABELS[source.method] || source.method)}${pages} · ${source.text.length} chars</span>`
      + `<button type="button" data-ex-source-remove="${index}" aria-label="Remove ${escapeHtml(source.name)}">Remove</button></li>`;
  }).join("");
}

function persistSources() {
  try {
    sessionStorage.setItem(SOURCE_STORE_KEY, JSON.stringify({ mode: state.sourceMode, sources: state.sources }));
  } catch { /* full storage: uploads simply do not persist across reloads */ }
}

function restoreSources() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SOURCE_STORE_KEY) || "null");
    if (saved && Array.isArray(saved.sources) && saved.sources.length) {
      state.sources = saved.sources.filter((s) => s && typeof s.text === "string" && s.text);
      if (saved.mode && SOURCE_MODES[saved.mode]) state.sourceMode = saved.mode;
    }
  } catch { /* corrupted storage never blocks the hall */ }
}

async function handleSourceFiles(fileList) {
  const files = [...(fileList || [])].filter(Boolean);
  if (!files.length) return;
  sourceNote(`Reading ${files.length} file(s) with PyMuPDF / OCR…`);
  const failures = [];
  for (const file of files) {
    try {
      const extracted = await extractOneFile(file);
      if (extracted.text) state.sources.push(extracted);
      else failures.push(`“${file.name}” had no readable text.`);
    } catch (error) {
      failures.push(`Could not read “${file.name}”: ${error.message}`);
    }
  }
  renderSourceFiles();
  persistSources();
  if (failures.length) sourceNote(failures.join(" "));
  else if (state.sources.length) sourceNote(`${state.sources.length} file(s) read exactly from your upload. AI will set the questions from this material.`);
}

function setSourceMode(mode, { openPicker = true } = {}) {
  state.sourceMode = SOURCE_MODES[mode] ? mode : "ai";
  document.querySelectorAll("[data-ex-source-mode]").forEach((card) => {
    const active = card.dataset.exSourceMode === state.sourceMode;
    card.classList.toggle("is-active", active);
    card.setAttribute("aria-pressed", String(active));
  });
  sourceNote(SOURCE_MODES[state.sourceMode]);
  persistSources();
  if (openPicker) $("#ex-home-file-input")?.click();
}

// ------------------------------------------------------------- marking scheme
function setSchemeText(text) {
  const clean = String(text || "").slice(0, 6000);
  const home = $("#ex-create-marking-scheme-home");
  if (home) home.value = clean;
}

function schemeStatus(text) {
  const homeStatus = $("#ex-home-scheme-status");
  if (homeStatus) homeStatus.textContent = text;
}

async function handleSchemeFile(file) {
  if (!file) return;
  schemeStatus(`Reading “${file.name}”…`);
  try {
    const extracted = await extractOneFile(file);
    if (!extracted.text) throw new Error("No readable text was found in that file.");
    const existing = String($("#ex-create-marking-scheme-home")?.value || "").trim();
    setSchemeText(existing ? `${existing}\n\n${extracted.text}` : extracted.text);
    schemeStatus(`Marking scheme read from “${file.name}” (${METHOD_LABELS[extracted.method] || extracted.method}). Rubrics will follow it and scripts will be marked against it first.`);
  } catch (error) {
    schemeStatus(`Could not read the marking scheme: ${error.message}`);
  }
}

// ----------------------------------------------------------------- quick form
function scrollToQuickSetup(focusCourse = true) {
  const form = $("#ex-home-quick-form");
  if (!form) return;
  form?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  if (focusCourse) {
    setTimeout(() => $("#ex-home-course")?.focus({ preventScroll: true }), 400);
  }
}

function quickStatus(text) {
  const node = $("#ex-home-quick-status");
  if (!node) return;
  node.hidden = !text;
  node.textContent = text || "";
}


function wireQuickForm() {
  const form = $("#ex-home-quick-form");
  const generate = $("#ex-home-generate");
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const courseText = String($("#ex-home-course")?.value || "").trim();
    const topic = String($("#ex-home-topic")?.value || "").trim();
    const markingScheme = String($("#ex-create-marking-scheme-home")?.value || "").trim();
    const sourceText = combinedSourceText();
    const sourceMode = state.sources.length ? state.sourceMode : "ai";
    const questionCount = Math.min(15, Math.max(1, Math.floor(Number($("#ex-home-count")?.value) || 5)));
    const questionType = String($("#ex-home-type")?.value || "essay");
    const durationMinutes = Math.min(180, Math.max(2, Math.round(Number($("#ex-home-duration")?.value) || 60)));
    if (!courseText && !topic && !state.sources.length) {
      quickStatus("Type your course name and topic, or tap Upload / Past Questions and add your file, so Victorious AI can set your exam.");
      $("#ex-home-course")?.focus();
      return;
    }
    quickStatus("Victorious AI is generating your examination questions and marking rubrics…");
    if (generate) generate.disabled = true;
    try {
      const created = await apiJson("/api/v1/exams/create-with-ai", "POST", {
        courseName: courseText || "Nigerian Law",
        title: "",
        topics: topic,
        authorities: "",
        studyNotes: "",
        sourceText,
        markingScheme,
        sourceMode: ["upload", "past", "hybrid"].includes(sourceMode) ? sourceMode : "ai",
        questionCount,
        questionType,
        durationMinutes,
        totalMarks: 100,
        instructions: "",
        synchronized: false
      });
      const id = created?.exam?.id || created?.id;
      if (!id) throw new Error("The examination could not be created. Please try again.");
      quickStatus("Examination saved. Opening the Examination Hall…");
      const from = new URLSearchParams(location.search).get("from");
      const suffix = from === "student" ? "&from=student" : "";
      location.href = `./examiner?exam_id=${encodeURIComponent(id)}${suffix}`;
    } catch (error) {
      quickStatus(error?.message || "Victorious AI could not create this examination right now. Please try again.");
      if (generate) generate.disabled = false;
    }
  });
}

const BASE_COURSES = [
  "Nigerian Constitutional Law", "Law of Contract", "Law of Torts", "Land Law",
  "Criminal Law", "Commercial Law", "Company Law", "Equity and Trusts",
  "Law of Evidence", "Jurisprudence and Legal Theory", "Administrative Law",
  "Family Law", "Oil and Gas Law"
];

function buildCourseDatalist() {
  const list = $("#ex-home-course-list");
  if (!list) return;
  const names = new Set([...BASE_COURSES, ...EXTRA_COURSES]);
  list.innerHTML = [...names].map((name) => `<option value="${escapeHtml(name)}"></option>`).join("");
}

// --------------------------------------------------------------- invitations
function seenInviteIds() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_INVITES_KEY) || "[]")); }
  catch { return new Set(); }
}

function rememberInviteIds(ids) {
  try { localStorage.setItem(SEEN_INVITES_KEY, JSON.stringify(ids)); } catch { /* private mode */ }
}

function notifyNewInvites(fresh) {
  if (!fresh.length || !("Notification" in window) || Notification.permission !== "granted") return;
  for (const invite of fresh) {
    try {
      new Notification("Exam invitation waiting", {
        body: `You have been invited to sit "${invite.title || "an examination"}". Open the Examiner to accept.`,
        icon: "./assets/fire-counsel-192.png",
        tag: `exam-invite-${invite.id}`
      });
    } catch { /* notification display is best-effort */ }
  }
}

function renderInvites(invitations) {
  const holder = $("#ex-home-invitations");
  const badge = $("#ex-home-bell-badge");
  if (badge) {
    badge.hidden = !invitations.length;
    badge.textContent = String(invitations.length);
  }
  if (!holder) return;
  if (!invitations.length) {
    holder.innerHTML = '<p class="ex-home-bell-empty">No exam invitations right now. When a host invites you, it appears here, and on your phone if notifications are on.</p>';
    return;
  }
  holder.innerHTML = invitations.map((invite) => {
    const expires = invite.expires_at
      ? new Date(invite.expires_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
      : "";
    const meta = [invite.course, invite.examination_type, expires ? `expires ${expires}` : ""].filter(Boolean).join(" · ");
    return `<div class="ex-home-invite-item">
      <strong>${escapeHtml(invite.title || "Examination invitation")}</strong>
      ${meta ? `<small>${escapeHtml(meta)}</small>` : ""}
      <button type="button" data-ex-invite-accept="${escapeHtml(invite.id)}">Accept &amp; open exam</button>
    </div>`;
  }).join("");
}

async function loadInvitations({ announce = false } = {}) {
  const data = await apiJson("/api/v1/exams/invitations/mine");
  const invitations = Array.isArray(data.invitations) ? data.invitations : [];
  renderInvites(invitations);
  const seen = seenInviteIds();
  const fresh = invitations.filter((invite) => !seen.has(invite.id));
  // First ever look seeds silently; later arrivals are what the phone alert is for.
  if (announce && seen.size) notifyNewInvites(fresh);
  rememberInviteIds(invitations.map((invite) => invite.id));
  return invitations;
}

// ------------------------------------------------------------ phone push setup
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}

function pushStatus(text) {
  const node = $("#ex-home-push-status");
  if (node) node.textContent = text || "";
}

async function enablePhoneNotifications() {
  const button = $("#ex-home-push-enable");
  if (!("Notification" in window)) {
    pushStatus("This browser cannot show phone notifications. Invitations still appear here in the bell.");
    return;
  }
  const permission = await Notification.requestPermission().catch(() => "denied");
  if (permission !== "granted") {
    pushStatus("Notifications are off for this browser. Allow them in your browser settings, then tap again.");
    return;
  }
  let publicKey = null;
  try {
    const keyData = await apiJson("/api/v1/exams/push/public-key");
    publicKey = keyData.publicKey || null;
  } catch { /* local notifications still work below */ }
  if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    pushStatus("Phone alerts are on for this browser while Fire Counsel is open. (Server push keys are not configured yet, so alerts arrive through this browser.)");
    if (button) button.textContent = "Phone notifications on (this browser)";
    return;
  }
  try {
    await navigator.serviceWorker.register("./sw.js").catch(() => {});
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error("service worker timeout")), 6000))
    ]);
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
    }
    await apiJson("/api/v1/exams/push/subscriptions", "POST", { subscription: subscription.toJSON() });
    pushStatus("Phone notifications are on. New exam invitations will reach this device even when the app is closed.");
    if (button) button.textContent = "Phone notifications on";
  } catch (error) {
    pushStatus(`Phone alerts are on for this browser while Fire Counsel is open. Push setup needs attention: ${error.message}`);
  }
}

function wirePushButton() {
  const button = $("#ex-home-push-enable");
  if (!button) return;
  if (!("Notification" in window)) { button.hidden = true; return; }
  if (Notification.permission === "granted") button.textContent = "Phone notifications on, tap to refresh";
  button.addEventListener("click", () => { void enablePhoneNotifications(); });
}

// --------------------------------------------------------------------- drawer
function wireDrawerAndBell() {
  const drawer = $("#ex-home-drawer");
  const menuButton = $("#ex-home-menu");
  const panel = $("#ex-home-bell-panel");
  const bellButton = $("#ex-home-bell");
  const closeDrawer = () => {
    if (drawer) drawer.hidden = true;
    menuButton?.setAttribute("aria-expanded", "false");
  };
  const closeBell = () => {
    if (panel) panel.hidden = true;
    bellButton?.setAttribute("aria-expanded", "false");
  };
  menuButton?.addEventListener("click", () => {
    if (!drawer) return;
    drawer.hidden = false;
    menuButton.setAttribute("aria-expanded", "true");
  });
  $("#ex-home-menu-close")?.addEventListener("click", closeDrawer);
  drawer?.addEventListener("click", (event) => { if (event.target === drawer) closeDrawer(); });
  drawer?.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeDrawer));

  bellButton?.addEventListener("click", () => {
    if (!panel) return;
    const opening = panel.hidden;
    panel.hidden = !opening;
    bellButton.setAttribute("aria-expanded", String(opening));
    if (opening) loadInvitations().catch(() => renderInvites([]));
  });
  $("#ex-home-bell-close")?.addEventListener("click", closeBell);
  document.addEventListener("click", (event) => {
    if (panel && !panel.hidden && !panel.contains(event.target) && !bellButton?.contains(event.target)) closeBell();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { closeDrawer(); closeBell(); }
  });

  panel?.addEventListener("click", async (event) => {
    const button = event.target.closest?.("[data-ex-invite-accept]");
    if (!button || button.disabled) return;
    button.disabled = true;
    button.textContent = "Opening…";
    try {
      const accepted = await apiJson("/api/v1/exams/invitations/accept-by-id", "POST", { invitation_id: button.dataset.exInviteAccept });
      location.href = `./examiner?exam_id=${encodeURIComponent(accepted.exam_id)}`;
    } catch (error) {
      button.disabled = false;
      button.textContent = "Accept & open exam";
      pushStatus(error.message);
    }
  });
}

// -------------------------------------------------------------------- avatar
function wireAvatar() {
  const initial = $("#ex-home-avatar-initial");
  if (!initial) return;
  import("./firebase/auth-client.mjs").then((authClient) => {
    const apply = () => {
      const user = authClient.firebaseAuth.currentUser;
      if (!user) return;
      const name = String(user.displayName || user.email || "").trim();
      const letter = name.replace(/^[^a-zA-Z0-9]+/, "").charAt(0).toUpperCase();
      if (letter) initial.textContent = letter;
    };
    apply();
    authClient.onIdTokenChanged?.(authClient.firebaseAuth, apply);
  }).catch(() => {});
}

// ------------------------------------------------------------- preview (ui=)
function wirePreview() {
  const params = new URLSearchParams(location.search);
  if (params.get("ui") !== "preview") return;
  document.body.classList.add("ex-ui-preview");
  const demoInvites = [
    { id: "demo-1", title: "Constitutional Law - Moot Court Special", course: "Constitutional Law", examination_type: "Objective", expires_at: null },
    { id: "demo-2", title: "Law of Contract Class Test", course: "Law of Contract", examination_type: "Theory", expires_at: null },
    { id: "demo-3", title: "Customary Law Quiz", course: "Customary Law", examination_type: "Objective", expires_at: null }
  ];
  renderInvites(demoInvites);
  const list = $("#ex-saved-exams-list");
  const section = $("#ex-saved-exams-section");
  if (list && section) {
    const row = (title, sub, score) => `<article class="ex-saved-item"><div class="ex-saved-meta"><strong>${title}</strong><small>${sub}</small><span class="ex-history-score">${score}</span><span class="ex-saved-pill">marked</span></div><a class="ex-btn ex-btn-go" href="./exam-results">View in Exam Hall →</a></article>`;
    list.innerHTML = [
      row("Constitutional Law", "Objective · 10 questions", "8/10"),
      row("Law of Contract", "Theory · 4 questions", "62/100"),
      row("Customary Law", "Objective · 20 questions", "15/20")
    ].join("");
    section.hidden = false;
  }
}

// ----------------------------------------------------------------------- init
function initExaminerHome() {
  buildCourseDatalist();
  restoreSources();

  // Source-mode cards (Upload / Past Questions / Hybrid · Pro)
  document.querySelectorAll("[data-ex-source-mode]").forEach((card) => {
    card.addEventListener("click", () => setSourceMode(card.dataset.exSourceMode));
  });
  $("#ex-home-file-input")?.addEventListener("change", (event) => {
    void handleSourceFiles(event.target.files);
    event.target.value = "";
  });
  $("#ex-home-file-list")?.addEventListener("click", (event) => {
    const remove = event.target.closest?.("[data-ex-source-remove]");
    if (!remove) return;
    state.sources.splice(Number(remove.dataset.exSourceRemove), 1);
    renderSourceFiles();
      persistSources();
    if (!state.sources.length) setSourceMode("ai", { openPicker: false });
  });
  $("#ex-home-files-clear")?.addEventListener("click", () => {
    state.sources = [];
    renderSourceFiles();
      persistSources();
    setSourceMode("ai", { openPicker: false });
  });
  // Marking scheme: card toggles the panel; uploads fill both textareas.
  const schemePanel = $("#ex-home-scheme-panel");
  const schemeCard = $("#ex-home-card-scheme");
  schemeCard?.addEventListener("click", () => {
    if (!schemePanel) return;
    schemePanel.hidden = !schemePanel.hidden;
    schemeCard.setAttribute("aria-expanded", String(!schemePanel.hidden));
    if (!schemePanel.hidden) $("#ex-home-scheme-upload")?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  });
  $("#ex-home-scheme-upload")?.addEventListener("click", () => $("#ex-home-scheme-input")?.click());
  $("#ex-home-scheme-input")?.addEventListener("change", (event) => {
    void handleSchemeFile(event.target.files?.[0]);
    event.target.value = "";
  });
  $("#ex-create-marking-scheme-home")?.addEventListener("input", (event) => setSchemeText(event.target.value));

  $("#ex-home-start")?.addEventListener("click", () => scrollToQuickSetup());
  $("#ex-home-card-myexams")?.addEventListener("click", () => {
    const target = $("#ex-saved-exams-section:not([hidden])") || $("#ex-home-history-empty");
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  });
  $("#ex-home-nav-exam")?.addEventListener("click", (event) => {
    if ($("#ex-waiting") && !$("#ex-waiting").hidden) {
      event.preventDefault();
      scrollToQuickSetup();
    }
  });

  wireQuickForm();
  wireDrawerAndBell();
  wirePushButton();
  wireAvatar();
  wirePreview();

  if (state.sources.length) {
    setSourceMode(state.sourceMode, { openPicker: false });
    renderSourceFiles();
    }

  // Exam-history empty note follows the hall's own saved-list loader.
  const savedSection = $("#ex-saved-exams-section");
  const emptyNote = $("#ex-home-history-empty");
  const syncEmpty = () => { if (savedSection && emptyNote) emptyNote.hidden = !savedSection.hidden; };
  if (savedSection && emptyNote) {
    new MutationObserver(syncEmpty).observe(savedSection, { attributes: true, attributeFilter: ["hidden"] });
    syncEmpty();
  }

  // Invitations: load once, then watch for new ones (phone alert via the
  // browser Notification API; server Web Push handles closed-app devices).
  if (new URLSearchParams(location.search).get("ui") !== "preview") {
    loadInvitations().catch(() => {});
    setInterval(() => {
      if (!document.hidden) loadInvitations({ announce: true }).catch(() => {});
    }, 60_000);
  }
}

initExaminerHome();
