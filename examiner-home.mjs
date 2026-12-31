// FIRE COUNSEL Ai EXAMINER — student home behaviours.
// The Examiner home (hero, source cards, Quick setup, shortcuts, exam
// history, bell, bottom bar) lives here. It only drives the existing hall:
// Quick setup fills the full create form (#ex-create-form) and submits it,
// uploads go through POST /api/v1/exams/extract-source (PyMuPDF/OCR on the
// server) into #ex-create-source-text, and the marking scheme goes into
// #ex-create-marking-scheme. examiner.mjs stays the owner of the hall flow.
const $ = (selector) => document.querySelector(selector);

const SOURCE_MODES = {
  ai: "AI-only is on — type a course and topic below, or tap Upload / Past Questions to set questions from your own file.",
  upload: "Upload mode: Victorious AI will set questions from your file, read exactly with PyMuPDF / OCR. A typed topic below is still welcome.",
  past: "Past Questions mode: upload a previous paper and AI will base the new exam closely on it — its scope, style and questions.",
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

function syncSourceToForm() {
  const combined = combinedSourceText();
  const textarea = $("#ex-create-source-text");
  const wrap = $("#ex-create-source-wrap");
  const status = $("#ex-create-source-status");
  if (textarea) textarea.value = combined;
  if (wrap) wrap.hidden = !combined;
  const modeInput = $("#ex-create-source-mode");
  if (modeInput) modeInput.value = state.sources.length ? state.sourceMode : "ai";
  if (status) {
    const methods = [...new Set(state.sources.map((s) => METHOD_LABELS[s.method] || s.method))].join(", ");
    const warnings = state.sources.flatMap((s) => s.warnings || []).slice(0, 3);
    status.textContent = combined
      ? `${state.sources.length} uploaded file(s) read (${methods}). Victorious AI will set questions from this material.${warnings.length ? ` ${warnings.join(" ")}` : ""}`
      : "";
  }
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
  syncSourceToForm();
  persistSources();
  if (failures.length) sourceNote(failures.join(" "));
  else if (state.sources.length) sourceNote(`${state.sources.length} file(s) read exactly from your upload. Check the text in full setup, then tap Generate exam — AI sets the questions from it.`);
}

function setSourceMode(mode, { openPicker = true } = {}) {
  state.sourceMode = SOURCE_MODES[mode] ? mode : "ai";
  document.querySelectorAll("[data-ex-source-mode]").forEach((card) => {
    const active = card.dataset.exSourceMode === state.sourceMode;
    card.classList.toggle("is-active", active);
    card.setAttribute("aria-pressed", String(active));
  });
  sourceNote(SOURCE_MODES[state.sourceMode]);
  syncSourceToForm();
  persistSources();
  if (openPicker) $("#ex-home-file-input")?.click();
}

// ------------------------------------------------------------- marking scheme
function setSchemeText(text, origin) {
  const clean = String(text || "").slice(0, 6000);
  const home = $("#ex-create-marking-scheme-home");
  const form = $("#ex-create-marking-scheme");
  if (home && origin !== "home") home.value = clean;
  if (form && origin !== "form") form.value = clean;
}

function schemeStatus(text) {
  const homeStatus = $("#ex-home-scheme-status");
  const formStatus = $("#ex-create-scheme-status");
  if (homeStatus) homeStatus.textContent = text;
  if (formStatus) formStatus.textContent = text;
}

async function handleSchemeFile(file) {
  if (!file) return;
  schemeStatus(`Reading “${file.name}”…`);
  try {
    const extracted = await extractOneFile(file);
    if (!extracted.text) throw new Error("No readable text was found in that file.");
    const existing = String($("#ex-create-marking-scheme-home")?.value || $("#ex-create-marking-scheme")?.value || "").trim();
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

function syncQuickToCreate() {
  const courseText = String($("#ex-home-course")?.value || "").trim();
  const select = $("#ex-create-course");
  const custom = $("#ex-create-custom-course");
  const customWrap = $("#ex-create-custom-wrap");
  const titleWrap = $("#ex-create-title-wrap");
  if (select && courseText) {
    const matched = [...select.options].find(
      (option) => option.value !== "__custom__" && option.value.trim().toLowerCase() === courseText.toLowerCase()
    );
    if (matched) {
      select.value = matched.value;
      if (customWrap) customWrap.hidden = true;
      titleWrap?.classList.add("ex-create-span-2");
    } else {
      select.value = "__custom__";
      if (custom) custom.value = courseText;
      if (customWrap) customWrap.hidden = false;
      titleWrap?.classList.remove("ex-create-span-2");
    }
  }
  const topic = String($("#ex-home-topic")?.value || "").trim();
  if (topic) {
    const topics = $("#ex-create-topics");
    if (topics) topics.value = topic;
  }
  const setValue = (quickId, createId) => {
    const quick = $(quickId);
    const target = $(createId);
    if (quick && target) target.value = quick.value;
  };
  setValue("#ex-home-type", "#ex-create-type");
  setValue("#ex-home-duration", "#ex-create-duration");
  setValue("#ex-home-count", "#ex-create-count");
  return { courseText, topic };
}

function wireQuickForm() {
  const form = $("#ex-home-quick-form");
  const generate = $("#ex-home-generate");
  if (!form) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const { courseText, topic } = syncQuickToCreate();
    const hasFullFormMaterial = Boolean(
      String($("#ex-create-topics")?.value || "").trim()
      || String($("#ex-create-notes")?.value || "").trim()
      || String($("#ex-create-title")?.value || "").trim()
    );
    if (!courseText && !topic && !state.sources.length && !hasFullFormMaterial) {
      quickStatus("Type your course name and topic — or tap Upload / Past Questions and add your file — so Victorious AI can set your exam.");
      $("#ex-home-course")?.focus();
      return;
    }
    quickStatus("");
    if (generate) generate.disabled = true;
    // Re-enable if the hall refuses and stays on the home screen; the status
    // mirror below also reports the hall's own message here.
    setTimeout(() => { if (generate) generate.disabled = false; }, 45000);
    $("#ex-create-form")?.requestSubmit();
  });

  // The hall writes its progress/errors into #ex-create-status (full setup).
  // Mirror them onto Quick setup while the student is still on Home.
  const createStatus = $("#ex-create-status");
  if (createStatus) {
    new MutationObserver(() => {
      const text = String(createStatus.textContent || "").trim();
      const waitingVisible = !$("#ex-waiting")?.hidden;
      if (text && waitingVisible) {
        quickStatus(text);
        if (generate && createStatus.dataset.kind === "error") generate.disabled = false;
      }
    }).observe(createStatus, { childList: true, characterData: true, subtree: true });
  }
}

function buildCourseDatalist() {
  const list = $("#ex-home-course-list");
  const select = $("#ex-create-course");
  if (!list) return;
  const names = new Set();
  [...(select?.options || [])].forEach((option) => {
    if (option.value && option.value !== "__custom__") names.add(option.value);
  });
  EXTRA_COURSES.forEach((name) => names.add(name));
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
    holder.innerHTML = '<p class="ex-home-bell-empty">No exam invitations right now. When a host invites you, it appears here — and on your phone if notifications are on.</p>';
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
  if (Notification.permission === "granted") button.textContent = "Phone notifications on — tap to refresh";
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
    { id: "demo-1", title: "Constitutional Law — Moot Court Special", course: "Constitutional Law", examination_type: "Objective", expires_at: null },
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
    syncSourceToForm();
    persistSources();
    if (!state.sources.length) setSourceMode("ai", { openPicker: false });
  });
  $("#ex-home-files-clear")?.addEventListener("click", () => {
    state.sources = [];
    renderSourceFiles();
    syncSourceToForm();
    persistSources();
    setSourceMode("ai", { openPicker: false });
  });
  // Full-setup upload button (same pipeline, same extracted-text field)
  $("#ex-create-source-upload")?.addEventListener("click", () => $("#ex-create-source-input")?.click());
  $("#ex-create-source-input")?.addEventListener("change", (event) => {
    void handleSourceFiles(event.target.files);
    event.target.value = "";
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
  $("#ex-create-scheme-upload")?.addEventListener("click", () => $("#ex-create-scheme-input")?.click());
  $("#ex-create-scheme-input")?.addEventListener("change", (event) => {
    void handleSchemeFile(event.target.files?.[0]);
    event.target.value = "";
  });
  $("#ex-create-marking-scheme-home")?.addEventListener("input", (event) => setSchemeText(event.target.value, "home"));
  $("#ex-create-marking-scheme")?.addEventListener("input", (event) => setSchemeText(event.target.value, "form"));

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
    syncSourceToForm();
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
