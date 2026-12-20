// FIRE COUNSEL AI studio (student side, ai.html). Talks only to this site's
// /api/v1/ai routes with the signed-in Firebase token; the server holds the AI
// keys, checks daily allowances and runs long jobs in the background. While a
// job runs the page shows "Fire is coming" with the live step from the server,
// and it stops waiting (with a retry button) if a reply takes far too long.
import { escapeHTML, renderMarkdown, safeHref } from "./ai-markdown.mjs";
import { EXAMINER_URL, parseExamMarkdown } from "./examiner-packet.mjs";

const $ = (selector) => document.querySelector(selector);
const workspace = $("#ai-workspace");
if (workspace) initStudio();

function initStudio() {
  const thread = $("#ai-thread");
  const form = $("#ai-form");
  const input = $("#ai-input");
  const sendButton = $("#ai-send");
  const fileInput = $("#ai-file-input");
  const filesHolder = $("#ai-files");
  const historyList = $("#ai-history-list");
  const courseSelect = $("#ai-course-select");
  const status = $("#ai-status");
  const MAX_FILES = 6;
  const MAX_FILE = 10 * 1024 * 1024;
  const MAX_TOTAL = 18 * 1024 * 1024;

  const MODES = {
    chat: { eyebrow: "FIRE COUNSEL AI · CHAT", title: "Ask Fire Counsel AI", help: "Ask a legal question or upload notes, textbook photos or a PDF. Answers include checked links when web search is on.", placeholder: "Ask a question, or paste your notes…", feature: "chat" },
    case: { eyebrow: "CASE ANALYSIS · MASTER CASE RESEARCH FORMAT", title: "Case analysis", help: "Type a case name or citation, or upload the textbook pages; every case they cite is researched. Each source is opened and checked, and you can download the result as a PDF. This can take 1–4 minutes.", placeholder: "Optional: what your lecturer or textbook says about the case, or the subject (e.g. Law of Contract)…", feature: "case" },
    notes: { eyebrow: "EXAM-READY NOTES", title: "Exam-ready notes", help: "Upload or paste your lecture notes or textbook pages. The notes use only your material unless you allow outside research. Download as Word or PDF.", placeholder: "Paste your notes here, or upload them below…", feature: "notes" },
    questions: { eyebrow: "QUESTION SETTER · YOUR COURSE'S STYLE", title: "Set exam questions", help: "Give the notes or topic to set questions on. FIRE COUNSEL finds your course, copies its past-question format, then opens a valid paper in the Exam Hall.", placeholder: "Paste the notes or topics to be examined…", feature: "questions" }
  };
  const WRITER_NAMES = { gemini: "Gemini", groq: "Groq", deepseek: "DeepSeek", openrouter: "OpenRouter" };
  const SEARCH_NAMES = { tavily: "Tavily", brave: "Brave Search", serpapi: "SerpAPI", gemini: "Google Search (Gemini)" };
  const MODE_NAMES = { chat: "Fire Counsel", case: "Case analysis", notes: "Exam notes", questions: "Question setter" };
  // Quick study tools: they use the chat allowance with a special instruction.
  const TASKS = {
    mnemonics: { label: "🧠 Mnemonics", title: "Create mnemonics", help: "Type a topic, a list of elements or cases (or upload notes) and get memorable mnemonics with authorities and a quick self-test.", placeholder: "e.g. Elements of a valid contract…" },
    flashcards: { label: "🃏 Flashcards", title: "Flashcards from my notes", help: "Paste or upload notes, or name a topic, and get 10–20 question-and-answer cards.", placeholder: "Paste notes or type a topic…" },
    summary: { label: "📄 Summary", title: "Summarise a case or notes", help: "Name a case or paste/upload material. You get facts, issues, holding, ratio and key takeaways.", placeholder: "e.g. Summarise Salomon v Salomon, or paste notes…" },
    irac: { label: "🧩 IRAC answer", title: "Solve a problem question", help: "Paste the problem question. The answer follows Issue, Rule, Application and Conclusion with authorities.", placeholder: "Paste the problem question…" },
    explain: { label: "📷 Explain simply", title: "Explain my notes simply", help: "Upload a photo of your notes or type a topic and get a simple step-by-step explanation.", placeholder: "What should be explained? (or just upload a photo)" },
    library: { label: "📚 Course library", title: "Ask my course library", help: "Answers come mainly from the books and notes your administrator uploaded, cited as [Library: title, p. N].", placeholder: "Ask about something in your course materials…" },
    compare: { label: "⚔️ Compare cases", title: "Compare & distinguish cases", help: "Name two or more cases or doctrines. You get a comparison table and how they are reconciled or distinguished.", placeholder: "e.g. Compare Carlill v Carbolic with Partridge v Crittenden…" },
    statute: { label: "📜 Explain a section", title: "Explain a section or statute", help: "Name the section and the law (e.g. Section 36 of the 1999 Constitution).", placeholder: "e.g. Section 36 of the 1999 Constitution…" },
    mock: { label: "⏱️ Mock exam", title: "Timed mock exam", help: "Type a topic or paste/upload your notes, choose the number and type of questions, then send. The paper opens in the Examiner exam hall: voice rules, countdown, then AI marking of your script.", placeholder: "e.g. Law of Torts — negligence, or paste your notes…" },
    marker: { label: "✅ Mark my answer", title: "Mark my answer", help: "Paste the exam question and your answer (or upload a photo of your handwritten script). You get a score, what was missing, and a model answer outline.", placeholder: "Paste the question, then your answer…" },
    essay: { label: "✍️ Essay plan", title: "Plan an essay answer", help: "Paste the essay question. You get a thesis, headed sections with authorities, counter-arguments and a conclusion.", placeholder: "Paste the essay question…" }
  };
  // Stop waiting (and offer a retry) a little after the server's own deadline.
  const MAX_WAIT_MS = { chat: 5.5 * 60_000, case: 15.5 * 60_000, notes: 13.5 * 60_000, questions: 11.5 * 60_000 };
  const STAGES = {
    reading: "Reading your files…",
    library: "Searching the Fire Counsel library…",
    searching: "Searching the web for trusted sources…",
    checking: "Opening and checking every source…",
    researching_case: "Researching the case…",
    detecting_course: "Finding your course and its past-question style…",
    writing: "Writing your answer…",
    finishing: "Checking the final links…"
  };

  let authClient = null;
  let user = null;
  let session = 0;
  let premiumBlocked = false;
  let mode = "chat";
  let conversationId = null;
  let messages = [];
  let files = [];
  let pollTimer = null;
  let lastRequest = null;
  let config = { configured: false, web_search: false };
  let task = null;
  let speakingId = null;
  let tickTimer = null;
  const firstSeen = new Map();
  const stalled = new Set();
  // Newly set Examiner papers are saved to Neon before showing the launch
  // button. Existing history cards continue to use the idempotent handoff API.
  const examPreparation = new Map();

  // Request ids are generated in the browser so a retry can be recognised by
  // the server even after a dropped connection (iOS Safari is common here).
  function newRequestId() {
    const random = globalThis.crypto;
    if (random?.randomUUID) return random.randomUUID();
    const bytes = new Uint8Array(16);
    if (random?.getRandomValues) random.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return `req-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  }

  function setStatus(text, state = "") {
    status.textContent = text;
    status.dataset.state = state;
  }

  async function api(path, options = {}) {
    const response = await authClient.apiRequest(path, options);
    let body = {};
    if ((response.headers.get("content-type") || "").includes("json")) {
      try { body = await response.json(); } catch { body = {}; }
    }
    return { response, body };
  }

  // ------------------------------------------------------------ allowance
  function renderAllowance(allowance) {
    const list = $("#ai-allowance-list");
    const badge = $("#ai-allowance-badge");
    const inline = $("#ai-allowance-inline");
    if (!allowance) {
      if (list) list.innerHTML = "";
      if (badge) badge.textContent = "";
      if (inline) inline.textContent = "";
      return;
    }
    if (!list || !badge) {
      if (inline) inline.textContent = "";
      return;
    }
    badge.textContent = allowance.unlimited ? "ADMIN · UNLIMITED" : !allowance.premium ? "FREE PLAN" : allowance.paused ? "PAUSED" : "PREMIUM";
    list.innerHTML = Object.entries(allowance.features).map(([key, f]) => {
      const pct = f.limit ? Math.min(100, Math.round((f.used / f.limit) * 100)) : 0;
      const value = f.limit == null ? `${f.used} used · no limit` : `${f.remaining} of ${f.limit} left`;
      return `<div class="ai-allowance-row" data-feature="${escapeHTML(key)}"><div><strong>${escapeHTML(f.label)}</strong><span>${escapeHTML(value)}</span></div><div class="ai-meter"><span style="width:${f.limit == null ? 0 : pct}%"></span></div></div>`;
    }).join("")
      + (!allowance.unlimited && !allowance.premium ? `<p class="ai-paused-note">Free plan: Fire Counsel AI is a premium feature. Ask the FIRE COUNSEL administrator to enable premium on this account.</p>` : "")
      + (allowance.paused ? `<p class="ai-paused-note">AI access is paused for this account. Contact the administrator.</p>` : "");
    const current = allowance.features[MODES[mode].feature];
    inline.textContent = !current ? "" : current.limit == null ? "No daily limit" : `${current.remaining} of ${current.limit} left today`;
  }

  async function loadMe(mySession, { announce = false } = {}) {
    const { response, body } = await api("/api/v1/ai/me");
    if (mySession !== session) return;
    if (!response.ok) {
      renderAllowance(null);
      throw new Error(body.error || `Fire Counsel AI is unavailable (${response.status}).`);
    }
    config = body.data;
    renderAllowance(body.data.allowance);
    // A warm, personal first line when the student is known. The server only
    // sends a preferred first name; nothing else about the account is shown.
    const firstName = body.data?.learner?.first_name;
    const greeting = document.querySelector("#fc-home-greeting");
    if (greeting && typeof firstName === "string" && /^[A-Za-z][A-Za-z'-]{0,23}$/.test(firstName)) {
      greeting.textContent = `Hi ${firstName}! I'm Fire Counsel`;
    } else if (greeting) {
      greeting.textContent = "Hi! I'm Fire Counsel";
    }
    // The server enforces premium on every AI request; mirror it in the UI so
    // free-plan students see why the composer is locked instead of an error.
    premiumBlocked = !config.admin && !(config.allowance && config.allowance.premium === true);
    input.disabled = premiumBlocked;
    setBusy(messages.some((message) => message.status === "pending" && !stalled.has(message.id)));
    if (premiumBlocked) {
      setStatus("Fire Counsel AI is a premium feature. Your account is on the free plan — ask the FIRE COUNSEL administrator to enable premium on it.", "error");
      return;
    }
    // Never silently uncheck a student's online-search choice just because
    // a key is missing. They may explicitly choose a non-web answer instead.
    $("#ai-web-search").disabled = false;
    if (!announce && config.configured && config.email_verified) return;
    if (!config.configured) setStatus("The AI key has not been added on the server yet. Ask the administrator to add GROQ_API_KEY or GEMINI_API_KEY on the API server.", "error");
    else if (!config.email_verified) setStatus("Verify your email address to use Fire Counsel AI: open the link we emailed you, then sign out and in again.", "error");
    else setStatus("");
  }

  async function loadCourses(mySession) {
    const { response, body } = await api("/api/v1/ai/courses");
    if (mySession !== session || !response.ok) return;
    const selected = courseSelect.value;
    courseSelect.innerHTML = `<option value="auto">Detect automatically</option>` + (body.data || []).map((c) => `<option value="${escapeHTML(c.id)}">${escapeHTML([c.course_code, c.title, c.university].filter(Boolean).join(" · "))}</option>`).join("");
    if ([...courseSelect.options].some((o) => o.value === selected)) courseSelect.value = selected;
  }

  async function loadHistory(mySession = session) {
    const { response, body } = await api(`/api/v1/ai/conversations?mode=${encodeURIComponent(mode)}`);
    if (mySession !== session || !response.ok) return;
    const conversations = body.data || [];
    if (conversationId && !conversations.some((item) => item.id === conversationId)) {
      conversations.unshift({ id: conversationId, title: "Current conversation", updated_at: new Date().toISOString() });
    }
    historyList.innerHTML = conversations.length ? conversations.map((item) => {
      const date = new Date(item.updated_at).toLocaleDateString();
      return `<button class="fc-history-item${item.id === conversationId ? " is-active" : ""}" type="button" data-conversation-id="${escapeHTML(item.id)}" aria-current="${item.id === conversationId ? "page" : "false"}"><span class="fc-history-title">${escapeHTML(item.title || "New conversation")}</span><small>${escapeHTML(date)}</small></button>`;
    }).join("") : `<p class="fc-muted">No saved conversations yet.</p>`;
    $("#ai-delete-conversation").hidden = !conversationId;
  }

  // ------------------------------------------------------------ thread
  const STATUS_LABEL = { verified: ["Checked", "Opened and mentions the case/topic"], reachable: ["Opens", "Page opens; case name not seen on it"], restricted: ["Check yourself", "Site blocks automatic checks"], broken: ["Broken", "Could not be opened; do not rely on it"] };

  function sourcesHtml(sources) {
    if (!sources?.length) return "";
    return `<details class="ai-sources"${sources.length <= 6 ? " open" : ""}><summary>Verification links (${sources.filter((s) => /^https?:/i.test(String(s.url || ""))).length})</summary><ol>${sources.map((s) => {
      const [label, title] = STATUS_LABEL[s.status] || [s.status, ""];
      // Only http(s) links are ever clickable, whatever the server sends.
      const href = /^https?:/i.test(String(s.url || "")) ? safeHref(s.url) : null;
      if (!href) return "";
      let host = "";
      try { host = new URL(href).hostname; } catch { return ""; }
      return `<li><a href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(s.title || host)}</a> <span class="ai-link-badge" data-status="${escapeHTML(s.status)}" title="${escapeHTML(title)}">${escapeHTML(label)}</span><small>${escapeHTML(host)}</small></li>`;
    }).join("")}</ol></details>`;
  }

  // Resolves the paper behind a message: a structured mock quiz from the
  // backend, or a paper the AI wrote free-hand into chat (parsed back from
  // its markdown). Cached per message because renderThread re-renders often.
  const quizCache = new WeakMap();
  function resolveQuiz(message) {
    if (!message || message.status !== "done") return null;
    if (quizCache.has(message)) return quizCache.get(message);
    let quiz = null;
    const meta = message.meta || {};
    if (meta.quiz?.questions?.length) quiz = meta.quiz;
    else quiz = parseExamMarkdown(message.content);
    quizCache.set(message, quiz);
    return quiz;
  }

  async function prepareExam(messageId) {
    const id = String(messageId);
    const current = examPreparation.get(id);
    if (!current || !["pending", "retry"].includes(current.status)) return;
    const requestSession = session;
    examPreparation.set(id, { status: "preparing" });
    renderThread({ keepScroll: true });
    try {
      const { response, body } = await api("/api/v1/exams/from-ai-message", {
        method: "POST", body: JSON.stringify({ message_id: id })
      });
      if (requestSession !== session) return;
      if (!response.ok || !body.data?.exam?.id) throw new Error(body.error || `Could not save this exam (${response.status}).`);
      examPreparation.set(id, { status: "ready", examId: body.data.exam.id });
    } catch (error) {
      if (requestSession !== session) return;
      examPreparation.set(id, { status: "failed", error: error.message || "Could not save the exam." });
    }
    renderThread({ keepScroll: true });
  }

  function messageHtml(message) {
    if (message.role === "user") {
      const attachments = (message.attachments || []).map((a) => `<span class="ai-chip">📎 ${escapeHTML(a.name)}</span>`).join("");
      return `<div class="ai-msg ai-msg-user"><div class="ai-bubble">${escapeHTML(message.content || "").replace(/\n/g, "<br>") || "<em>(files only)</em>"}${attachments ? `<div class="ai-chips">${attachments}</div>` : ""}</div></div>`;
    }
    if (message.status === "pending") {
      const fire = `<div class="fc-fire" aria-hidden="true"><i class="fl fl1"></i><i class="fl fl2"></i><i class="fl fl3"></i><i class="fl fl4"></i><i class="em em1"></i><i class="em em2"></i><i class="em em3"></i></div>`;
      if (stalled.has(message.id)) {
        return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">🔥</span><div class="ai-bubble ai-pending" data-stalled="true">${fire}<div class="fc-wait-text"><strong class="fc-wait-title">The fire is taking too long…</strong><span class="fc-wait-stage">The AI service seems overloaded. Your request was not counted if it fails.</span><div class="fc-wait-actions"><button class="button soft" type="button" data-check="true">Check again</button><button class="button primary" type="button" data-retry="${escapeHTML(message.id)}" data-fresh="true">Send again</button></div></div></div></div>`;
      }
      const meta = message.meta || {};
      if (meta.exam_hall === true) {
        return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">🔥</span><div class="ai-bubble ai-pending ai-exam-pending" role="status" aria-busy="true"><strong>Preparing your examination…</strong><p>Checking the course, approved Fire Counsel materials and question format.</p><small data-wait="${escapeHTML(message.id)}">${escapeHTML(waitText(message))}</small></div></div>`;
      }
      if (String(message.content || "").trim()) {
        // Word-by-word: show the answer as it is being written. The server never
        // sends an exam paper's text here (messageRow withholds it), so no paper prints.
        return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">🔥</span><div class="ai-bubble ai-answer ai-streaming" aria-busy="true"><div class="fc-stream-bar" role="status"><span class="fc-stream-flame" aria-hidden="true">🔥</span><strong>Writing…</strong><small data-wait="${escapeHTML(message.id)}">${escapeHTML(waitText(message))}</small></div><div class="ai-markdown">${renderMarkdown(message.content)}</div><span class="fc-caret" aria-hidden="true"></span></div></div>`;
      }
      const long = mode === "case" || mode === "notes";
      if (meta.queued === true && Number(meta.queue_position) > 0) {
        return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">🔥</span><div class="ai-bubble ai-pending" role="status" aria-busy="true">${fire}<div class="fc-wait-text"><strong class="fc-wait-title">In the queue…</strong><span class="fc-wait-stage">${Number(meta.queue_position)} answer${Number(meta.queue_position) === 1 ? "" : "s"} ahead of yours. Your question will start automatically.</span><small class="fc-wait-time" data-wait="${escapeHTML(message.id)}">${escapeHTML(waitText(message))} · you can leave this page; the answer is saved.</small></div></div></div>`;
      }
      let stage = STAGES[meta.stage] || "Getting ready…";
      if (meta.stage_detail && (meta.stage === "researching_case" || meta.stage === "checking")) stage = meta.stage === "checking" ? `Opening and checking ${meta.stage_detail}…` : `Researching case ${meta.stage_detail}…`;
      return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">🔥</span><div class="ai-bubble ai-pending" role="status">${fire}<div class="fc-wait-text"><strong class="fc-wait-title">🔥 Fire is coming…</strong><span class="fc-wait-stage">${escapeHTML(stage)}</span><small class="fc-wait-time" data-wait="${escapeHTML(message.id)}">${escapeHTML(waitText(message))}${long ? " · this can take 1–4 minutes" : ""} · you can leave this page; the answer is saved.</small></div></div></div>`;
    }
    if (message.status === "failed") {
      // The server never puts provider names or stack traces in this text; it
      // returns one friendly line plus a retry button, whatever layer failed.
      const code = message.meta?.code ? String(message.meta.code) : "";
      const canRetry = !["PREMIUM_REQUIRED", "AI_PAUSED", "LIMIT_REACHED", "ADMIN_ONLY"].includes(code);
      return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">FC</span><div class="ai-bubble ai-failed">${escapeHTML(message.content || "Fire Counsel AI could not finish this answer. Please send it again.")}<div class="fc-wait-actions fc-retry">${canRetry ? `<button class="button soft" type="button" data-retry="${escapeHTML(message.id)}">↻ Try again</button>` : ""}</div></div></div>`;
    }
    const meta = message.meta || {};
    const notes = [];
    if (WRITER_NAMES[message.provider]) notes.push(`Writer: ${WRITER_NAMES[message.provider]}`);
    if (meta.fallback) notes.push("Answered by a backup writer model");
    if (meta.web_search) {
      const names = (Array.isArray(meta.search_providers) ? meta.search_providers : []).map((name) => SEARCH_NAMES[name]).filter(Boolean);
      const time = new Date(meta.searched_at || "");
      notes.push(`${meta.search_cached ? "Reused online research" : meta.search_cache_partial ? "Online search (some research reused)" : "Online search completed"}${names.length ? " · " + names.join(" + ") : ""}${Number.isFinite(time.getTime()) ? " · retrieved " + time.toLocaleString() : ""}`);
      if (meta.search_partial) notes.push("Some case searches failed; see the per-case warnings");
    }
    if (meta.web_search === false && mode === "chat") notes.push("Not web-verified");
    if (meta.library_search === "unavailable") notes.push(meta.library_passages ? `Fire Counsel library lookup incomplete; ${meta.library_passages} excerpt${meta.library_passages === 1 ? "" : "s"} retrieved` : "Fire Counsel library lookup unavailable");
    else if (meta.library_search === "not_searched") notes.push("Fire Counsel library not searched for this request");
    else if (typeof meta.library_passages === "number") notes.push(meta.library_passages ? `Fire Counsel library: ${meta.library_passages} excerpt${meta.library_passages === 1 ? "" : "s"} retrieved` : "No matching Fire Counsel library excerpts retrieved");
    if (meta.course?.label) notes.push(`Course: ${meta.course.label}${meta.detection ? " (detected)" : ""}`);
    if (typeof meta.past_questions === "number" && (mode === "questions" || meta.exam_hall === true)) notes.push(meta.past_questions ? `${meta.past_questions} past questions used as the format` : "No past questions stored yet for this course");
    const APPROACH = { concept_explanation: "concept explanation", case_analysis: "case analysis", legal_research: "legal research", statutory_interpretation: "statutory interpretation", case_comparison: "case comparison", exam_generation: "exam questions", answer_marking: "answer marking", law_coach: "exam coaching", legal_writing: "legal writing", socratic_tutoring: "guided tutoring" };
    const approach = (Array.isArray(meta.instructions) ? meta.instructions : []).map((key) => APPROACH[key]).filter(Boolean);
    if (approach.length) notes.push(`Approach: ${approach.join(" + ")}`);
    if (meta.pending_cases?.length) notes.push(`${meta.pending_cases.length} more case(s) waiting — send “continue”`);
    const candidates = (meta.candidates || []).map((c) => `<button class="button soft" type="button" data-pick-course="${escapeHTML(c.id)}">Use ${escapeHTML(c.label)}</button>`).join("");
    // Up to four concrete next steps from the tutor. A "fill" chip puts an
    // editable sentence in the message box (used when the request was vague);
    // the others are ordinary follow-up messages in this conversation.
    const suggestions = (Array.isArray(meta.suggestions) ? meta.suggestions : [])
      .filter((item) => item && typeof item.label === "string" && typeof item.value === "string")
      .slice(0, 4)
      .map((item) => item.action === "take_exam"
        ? `<button class="button soft" type="button" data-take-exam>${escapeHTML(item.label)}</button>`
        : item.fill
          ? `<button class="button soft" type="button" data-fill="${escapeHTML(item.value)}">${escapeHTML(item.label)}</button>`
          : `<button class="button soft" type="button" data-suggest="${escapeHTML(item.value)}">${escapeHTML(item.label)}</button>`)
      .join("");
    const speakButton = `<button class="button soft" type="button" data-speak="${escapeHTML(message.id)}"${speakingId === message.id ? ' data-speaking="true"' : ""}>${speakingId === message.id ? "⏹ Stop" : "🔊 Listen"}</button>`;
    const downloads = meta.needs_course ? "" : `<div class="ai-downloads">${meta.quiz ? "" : speakButton}<button class="button soft" type="button" data-download="${escapeHTML(message.id)}" data-format="pdf">⬇ PDF</button><button class="button soft" type="button" data-download="${escapeHTML(message.id)}" data-format="docx">⬇ Word</button><button class="button soft" type="button" data-copy="${escapeHTML(message.id)}">Copy</button></div>`;
    const examCard = meta.exam_card;
    // A plain request for practice questions remains a chat answer. Only the
    // explicit server exam intent or the dedicated mock tool becomes a card.
    const quiz = examCard || meta.exam_hall === true || meta.task !== "mock" ? null : resolveQuiz(message);
    // An exam-hall answer is always shown as the exam card, never as its text,
    // even when the server sent no separate exam_card.
    if (examCard || meta.exam_hall === true || quiz?.questions?.length) {
      // The AI conversation announces the paper without exposing its questions
      // or marking guide. The server-owned Examiner Hall reveals the paper.
      const heading = examCard
        ? examCard.title || "Timed examination"
        : quiz?.course && quiz.title && quiz.course !== quiz.title ? `${quiz.course} — ${quiz.title}` : quiz?.title || (meta.course?.label ? `${meta.course.label} examination` : "Your examination");
      const details = examCard ? [
        ["Institution", examCard.institution],
        ["Course", examCard.course],
        ["Questions", `${examCard.question_count} questions · answer ${examCard.answer_count}`],
        ["Duration", `${examCard.duration_minutes} minutes`],
        ["Total marks", String(examCard.total_marks)],
        ["Mode", examCard.mode || "Theory"]
      ].filter(([, value]) => value).map(([label, value]) => `<div class="fc-exam-detail"><small>${escapeHTML(label)}</small><strong>${escapeHTML(value)}</strong></div>`).join("") : "";
      const prepared = examPreparation.get(String(message.id));
      const preparationNote = prepared?.status === "preparing" || prepared?.status === "pending"
        ? "Saving this private paper to Examiner Hall before you enter…"
        : prepared?.status === "failed" ? `The paper is ready, but could not be saved to Examiner Hall: ${prepared.error}` : "";
      const enterButton = prepared?.status === "pending" || prepared?.status === "preparing"
        ? `<button class="button primary" type="button" disabled>Saving exam…</button>`
        : prepared?.status === "failed"
          ? `<button class="button primary" type="button" data-prepare-exam="${escapeHTML(message.id)}">↻ Save exam and try again</button>`
          : `<button class="button primary" type="button" data-open-examiner="${escapeHTML(message.id)}">🏫 Open Examiner setup</button>`;
      return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">FC</span><div class="ai-bubble ai-answer fc-exam-card"><span class="fc-eyebrow">📝 EXAM READY</span><h3>${escapeHTML(heading)}</h3>${examCard ? `<div class="fc-exam-details">${details}</div><p class="fc-exam-card-note">${escapeHTML(examCard.instructions || "Review the full paper and instructions in Examiner Hall before you begin.")}</p>` : `<p class="fc-exam-card-note">Your exam is ready — open the exam hall to take it.</p>`}${preparationNote ? `<p class="fc-exam-card-note" role="status">${escapeHTML(preparationNote)}</p>` : ""}<div class="fc-exam-bar">${enterButton}</div></div></div>`;
    }
    return `<div class="ai-msg ai-msg-ai"><span class="ai-avatar">FC</span><div class="ai-bubble ai-answer"><div class="ai-markdown">${renderMarkdown(message.content)}</div>${candidates || suggestions ? `<div class="ai-candidates">${candidates}${suggestions}</div>` : ""}${sourcesHtml(message.sources)}${notes.length ? `<p class="ai-meta">${notes.map(escapeHTML).join(" · ")}</p>` : ""}${downloads}</div></div>`;
  }

  function startedAt(message) {
    if (!firstSeen.has(message.id)) firstSeen.set(message.id, Date.now());
    const server = Date.parse(message.created_at || "");
    const now = Date.now();
    // Trust the server time unless the phone clock is clearly different.
    return Number.isFinite(server) && server <= now + 60_000 && now - server < 60 * 60_000 ? Math.min(server, now) : firstSeen.get(message.id);
  }

  function waitText(message) {
    const seconds = Math.max(0, Math.round((Date.now() - startedAt(message)) / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  }

  function tick() {
    const pending = messages.filter((m) => m.status === "pending" && !stalled.has(m.id));
    if (!pending.length) { clearInterval(tickTimer); tickTimer = null; return; }
    for (const message of pending) {
      if (Date.now() - startedAt(message) > (MAX_WAIT_MS[mode] || MAX_WAIT_MS.case)) {
        stalled.add(message.id);
        stopPolling();
        setBusy(false);
        setStatus("This is taking much longer than usual. Check again in a moment or send it again.", "error");
        renderThread();
        return;
      }
      const node = thread.querySelector(`[data-wait="${CSS.escape(message.id)}"]`);
      if (node) node.textContent = node.textContent.replace(/^[^·]+/, `${waitText(message)} `);
    }
  }

  function renderThread({ keepScroll = false } = {}) {
    const workspaceView = messages.length || mode !== "chat" || task ? "chat" : "home";
    document.body.dataset.view = workspaceView;
    if (!messages.length) {
      const info = task && mode === "chat" ? TASKS[task] : MODES[mode];
      thread.innerHTML = workspaceView === "home" ? "" : `<div class="ai-empty"><span>🔥</span><strong>${escapeHTML(info.title)}</strong><p>${escapeHTML(info.help)}</p></div>`;
      return;
    }
    const scroller = workspace.scrollHeight > workspace.clientHeight ? workspace : thread;
    // While an answer is being written, only follow it if the student has not scrolled up to read.
    const follow = !keepScroll || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
    for (const message of messages) {
      if (message.role === "assistant" && message.meta?.exam_hall === true && !examPreparation.has(String(message.id))) {
        // The server has already saved the draft and returned its id: no second save.
        examPreparation.set(String(message.id), message.meta.exam_draft_id
          ? { status: "ready", examId: String(message.meta.exam_draft_id) }
          : { status: "pending" });
      }
    }
    thread.innerHTML = messages.map(messageHtml).join("");
    for (const message of messages) {
      if (message.role === "assistant" && message.status === "done" && message.meta?.exam_hall === true
          && examPreparation.get(String(message.id))?.status === "pending") void prepareExam(message.id);
    }
    const after = workspace.scrollHeight > workspace.clientHeight ? workspace : thread;
    if (follow) after.scrollTop = after.scrollHeight;
    if (messages.some((m) => m.status === "pending" && !stalled.has(m.id)) && !tickTimer) tickTimer = setInterval(tick, 1000);
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = null;
  }

  function resetWaiting() {
    stopPolling();
    clearInterval(tickTimer);
    tickTimer = null;
    stalled.clear();
  }

  async function openConversation(id, { quiet = false } = {}) {
    stopPolling();
    const mySession = session;
    conversationId = id || null;
    $("#ai-delete-conversation").hidden = !conversationId;
    if (!conversationId) { messages = []; renderThread(); return; }
    const { response, body } = await api(`/api/v1/ai/conversations/${encodeURIComponent(conversationId)}`);
    if (mySession !== session || conversationId !== id) return;
    if (!response.ok) { if (!quiet) setStatus(body.error || "Could not open that conversation.", "error"); return; }
    messages = body.data.messages;
    renderThread();
    if (messages.some((m) => m.status === "pending")) schedulePoll(mySession, id);
  }

  function schedulePoll(mySession, id, delay = 3000) {
    stopPolling();
    pollTimer = setTimeout(async () => {
      if (mySession !== session || conversationId !== id) return;
      try {
        const { response, body } = await api(`/api/v1/ai/conversations/${encodeURIComponent(id)}`);
        if (mySession !== session || conversationId !== id) return;
        if (response.ok) {
          const pending = body.data.messages.some((m) => m.status === "pending");
          const stageOf = (list) => list.map((m) => `${m.id}:${m.status}:${m.meta?.stage || ""}:${m.meta?.stage_detail || ""}:${String(m.content || "").length}`).join("|");
          const streaming = pending && body.data.messages.some((m) => m.status === "pending" && String(m.content || "").trim());
          if (!pending || stageOf(body.data.messages) !== stageOf(messages)) { messages = body.data.messages; renderThread({ keepScroll: pending }); }
          if (pending && messages.some((m) => stalled.has(m.id))) return;
          // Poll quickly while words are arriving, slower while it is still searching.
          if (pending) return schedulePoll(mySession, id, streaming ? 1500 : Math.min(delay + 1000, 6000));
          setBusy(false);
          const latest = messages.at(-1);
          setStatus(latest?.status === "failed" ? latest.content || "The request failed. Please try again." : "Answer ready.", latest?.status === "failed" ? "error" : "ok");
          if (autoRead() && latest?.role === "assistant" && latest.status === "done" && !resolveQuiz(latest)) speak(latest.id);
          loadMe(mySession).catch(() => {});
          return;
        }
      } catch { /* network blip: keep polling */ }
      schedulePoll(mySession, id, 8000);
    }, delay);
  }

  // ------------------------------------------------------------ files
  function readAsBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
      reader.onerror = () => reject(new Error("Could not read the file."));
      reader.readAsDataURL(blob);
    });
  }

  async function shrinkImage(file) {
    // Phone photos are often 4–10 MB; 2200px JPEG keeps text readable.
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.2 * 1024 * 1024 || typeof createImageBitmap !== "function") return file;
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      canvas.width = 0;
      canvas.height = 0;
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch {
      return file;
    } finally {
      bitmap?.close?.();
    }
  }

  function mimeOf(file) {
    if (file.type) return file.type === "image/jpg" ? "image/jpeg" : file.type;
    if (/\.txt$/i.test(file.name)) return "text/plain";
    if (/\.heic$/i.test(file.name)) return "image/heic";
    if (/\.heif$/i.test(file.name)) return "image/heif";
    if (/\.pdf$/i.test(file.name)) return "application/pdf";
    return "";
  }

  function renderFiles() {
    filesHolder.innerHTML = files.map((f, i) => `<span class="ai-chip">📎 ${escapeHTML(f.name)} <small>${(f.size / 1024 / 1024).toFixed(1)} MB</small><button type="button" data-remove-file="${i}" aria-label="Remove ${escapeHTML(f.name)}">×</button></span>`).join("");
  }

  async function addFiles(list) {
    for (const original of list) {
      if (files.length >= MAX_FILES) { setStatus(`You can attach up to ${MAX_FILES} files at a time.`, "error"); break; }
      const mimeType = mimeOf(original);
      if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf", "text/plain"].includes(mimeType)) {
        setStatus(`${original.name}: only photos, PDF and .txt files can be sent.`, "error");
        continue;
      }
      const file = await shrinkImage(original);
      if (file.size > MAX_FILE) { setStatus(`${original.name} is larger than 10 MB. Use a smaller photo or split the PDF.`, "error"); continue; }
      if (files.reduce((sum, f) => sum + f.size, 0) + file.size > MAX_TOTAL) { setStatus("Files are more than 18 MB in total. Send fewer pages at a time.", "error"); break; }
      files.push({ name: original.name, mimeType: file === original ? mimeType : "image/jpeg", size: file.size, blob: file });
    }
    renderFiles();
  }

  // ------------------------------------------------------------ sending
  function setBusy(busy) {
    sendButton.disabled = busy || premiumBlocked;
    sendButton.dataset.busy = String(busy);
    sendButton.setAttribute("aria-label", busy ? "Working…" : "Send");
  }

  function options() {
    const result = {};
    if (mode === "chat") result.webSearch = $("#ai-web-search").checked;
    if (mode === "chat" && task) result.task = task;
    if (mode === "chat" && task === "mock") {
      const count = Number($("#ai-quiz-count").value);
      const minutes = Number($("#ai-quiz-minutes").value);
      result.quiz = { type: $("#ai-quiz-type").value };
      if (Number.isInteger(count) && count > 0) result.quiz.count = Math.min(count, 30);
      if (Number.isInteger(minutes) && minutes > 0) result.quiz.minutes = Math.min(Math.max(minutes, 2), 180);
      delete result.webSearch;
    }
    if (mode === "case") result.caseQuery = $("#ai-case-query").value.trim();
    if (mode === "notes") {
      result.topic = $("#ai-topic").value.trim();
      result.allowResearch = $("#ai-allow-research").checked;
      result.questionBank = $("#ai-question-bank").checked;
    }
    if (mode === "notes" || mode === "questions") result.courseId = courseSelect.value || "auto";
    if (mode === "notes" && result.courseId === "auto") delete result.courseId;
    if (mode === "questions") {
      const count = Number($("#ai-question-count").value);
      if (Number.isInteger(count) && count > 0) result.count = count;
    }
    return result;
  }

  async function send(request) {
    if (!user || !authClient) { setStatus("Sign in first to use Fire Counsel AI.", "error"); return; }
    const mySession = session;
    setBusy(true);
    setStatus(request.attachments.length ? "Uploading your files…" : "Sending…");
    try {
      const attachments = [];
      for (const f of request.attachments) attachments.push({ name: f.name, mimeType: f.mimeType, data: await readAsBase64(f.blob) });
      // A stable request id makes a retried POST idempotent: the server returns
      // the existing job instead of reserving (and spending) another daily use.
      const requestId = request.requestId || newRequestId();
      lastRequest = { ...request, requestId };
      const { response, body } = await api("/api/v1/ai/messages", {
        method: "POST",
        body: JSON.stringify({ mode: request.mode, text: request.text, attachments, options: request.options, conversation_id: request.conversationId || undefined, request_id: requestId })
      });
      if (mySession !== session) return;
      if (!response.ok) {
        setBusy(false);
        setStatus(body.error || `Fire Counsel AI could not take this request (${response.status}).`, "error");
        if (response.status === 429 || response.status === 403) loadMe(mySession).catch(() => {});
        return;
      }
      lastRequest = { ...request, requestId };
      stalled.clear();
      const newConversation = conversationId !== body.data.conversation.id;
      conversationId = body.data.conversation.id;
      messages = newConversation ? body.data.messages : [...messages, ...body.data.messages];
      for (const message of body.data.messages) {
        if (message.role === "assistant" && message.meta?.exam_hall === true) examPreparation.set(String(message.id), { status: "pending" });
      }
      input.value = "";
      autosize();
      files = [];
      renderFiles();
      renderThread();
      setStatus("Fire Counsel AI is working on it…");
      loadHistory(mySession).catch(() => {});
      loadMe(mySession).catch(() => {});
      schedulePoll(mySession, conversationId, 2500);
    } catch (error) {
      if (mySession !== session) return;
      setBusy(false);
      setStatus(error.message || "Could not reach Fire Counsel AI. Check your connection and try again.", "error");
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sendButton.disabled) return;
    const text = input.value.trim();
    const opts = options();
    if (!text && !files.length && !(mode === "case" && opts.caseQuery)) {
      setStatus(mode === "case" ? "Type a case name or upload the textbook pages." : "Type a message or attach a file.", "error");
      return;
    }
    send({ mode, text, attachments: [...files], options: opts, conversationId });
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) form.requestSubmit();
  });

  fileInput.addEventListener("change", async () => {
    await addFiles([...fileInput.files]);
    fileInput.value = "";
  });

  filesHolder.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-file]");
    if (!button) return;
    files.splice(Number(button.dataset.removeFile), 1);
    renderFiles();
  });

  thread.addEventListener("click", async (event) => {
    const pick = event.target.closest("[data-pick-course]");
    if (pick && lastRequest) {
      if (![...courseSelect.options].some((o) => o.value === pick.dataset.pickCourse)) return;
      courseSelect.value = pick.dataset.pickCourse;
      send({ ...lastRequest, options: { ...lastRequest.options, courseId: pick.dataset.pickCourse }, conversationId });
      return;
    }
    const fill = event.target.closest("[data-fill]");
    if (fill) {
      input.value = fill.dataset.fill || "";
      autosize();
      input.focus();
      setStatus("Finish the sentence with your topic, then press send.");
      return;
    }
    const takeExam = event.target.closest("[data-take-exam]");
    if (takeExam) { openTakeExam(); return; }
    const suggestion = event.target.closest("[data-suggest]");
    if (suggestion && !sendButton.disabled) {
      const text = String(suggestion.dataset.suggest || "").trim();
      if (text) send({ mode, text, attachments: [], options: options(), conversationId });
      return;
    }
    const speakButton = event.target.closest("[data-speak]");
    if (speakButton) { speak(speakButton.dataset.speak); return; }
    const start = event.target.closest("[data-start-exam]");
    if (start) { startExam(start.dataset.startExam); return; }
    const prepareExamButton = event.target.closest("[data-prepare-exam]");
    if (prepareExamButton) {
      // Reset to pending so renderThread starts the save operation.
      examPreparation.set(String(prepareExamButton.dataset.prepareExam), { status: "pending" });
      renderThread({ keepScroll: true });
      return;
    }
    const openExaminerButton = event.target.closest("[data-open-examiner]");
    if (openExaminerButton) { openExaminer(openExaminerButton.dataset.openExaminer); return; }
    if (event.target.closest("[data-check]")) {
      stalled.clear();
      setStatus("Checking again…");
      openConversation(conversationId, { quiet: false }).catch(() => {});
      return;
    }
    const retry = event.target.closest("[data-retry]");
    if (retry) {
      const fresh = retry.dataset.fresh === "true";
      if (lastRequest) {
        // A request still marked "pending" blocks its conversation, so a stuck
        // one is resent in a new conversation. A plain retry of a FAILED job
        // keeps the same request id, so a slow first attempt that actually
        // succeeded is never charged twice.
        send({ ...lastRequest, conversationId: fresh ? null : (lastRequest.conversationId ?? conversationId), requestId: fresh ? null : lastRequest.requestId });
      } else {
        const index = messages.findIndex((m) => String(m.id) === String(retry.dataset.retry));
        const question = [...messages.slice(0, index >= 0 ? index : messages.length)].reverse().find((m) => m.role === "user");
        input.value = question?.content || "";
        autosize();
        if (fresh) { conversationId = null; messages = []; renderThread(); }
        input.focus();
        setStatus("Press send to try again. Re-attach any files you used.", "");
      }
      return;
    }
    const copy = event.target.closest("[data-copy]");
    if (copy) {
      const message = messages.find((m) => String(m.id) === String(copy.dataset.copy));
      try { await navigator.clipboard.writeText(message?.content || ""); setStatus("Answer copied.", "ok"); } catch { setStatus("Copy is not available in this browser.", "error"); }
      return;
    }
    const download = event.target.closest("[data-download]");
    if (!download) return;
    download.disabled = true;
    const label = download.textContent;
    download.textContent = "Preparing…";
    try {
      const response = await authClient.apiRequest(`/api/v1/ai/messages/${encodeURIComponent(download.dataset.download)}/export?format=${encodeURIComponent(download.dataset.format)}`);
      if (!response.ok) {
        const errBody = await response.json().catch(() => null);
        throw new Error(errBody?.message || `Download failed (${response.status}).`);
      }
      const blob = await response.blob();
      const name = (response.headers.get("content-disposition") || "").match(/filename="([^"]+)"/)?.[1] || `fire-counsel.${download.dataset.format}`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      setStatus(error.message || "Download failed.", "error");
    } finally {
      download.disabled = false;
      download.textContent = label;
    }
  });

  // ------------------------------------------------------------ modes & history
  function setMode(next, { task: nextTask = null, fresh = false } = {}) {
    if (!MODES[next]) return;
    nextTask = next === "chat" && TASKS[nextTask] ? nextTask : null;
    if (next !== mode || fresh) {
      resetWaiting();
      conversationId = null;
      messages = [];
      setBusy(false);
    }
    mode = next;
    task = nextTask;
    workspace.dataset.mode = mode;
    document.body.dataset.mode = mode;
    document.querySelectorAll("[data-ai-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.aiMode === mode && (b.dataset.aiTask || null) === task)));
    document.querySelectorAll(".ai-option[data-for]").forEach((o) => {
      o.hidden = !o.dataset.for.split(" ").includes(mode) || (o.dataset.task && o.dataset.task !== task) || (o.dataset.notTask && o.dataset.notTask === task);
    });
    const info = task ? TASKS[task] : MODES[mode];
    $("#ai-mode-eyebrow").textContent = task ? `FIRE COUNSEL AI · ${TASKS[task].label.replace(/^\S+\s/, "").toUpperCase()}` : MODES[mode].eyebrow;
    $("#ai-workspace-title").textContent = info.title;
    $("#ai-mode-help").textContent = info.help;
    $("#fc-mode-name").textContent = task ? TASKS[task].title : MODE_NAMES[mode];
    $("#fc-history-mode").textContent = { chat: "Chat", case: "Case analysis", notes: "Exam notes", questions: "Question setter" }[mode];
    $("#fc-task").hidden = !task;
    $("#fc-task-label").textContent = task ? TASKS[task].label : "";
    input.placeholder = mode === "chat" && !task ? "Ask me anytime…" : info.placeholder;
    renderThread();
    if (user) {
      loadHistory().catch(() => {});
      loadMe(session).catch(() => {});
    }
  }

  historyList.addEventListener("click", (event) => {
    const item = event.target.closest("[data-conversation-id]");
    if (!item) return;
    resetWaiting(); setBusy(false); openConversation(item.dataset.conversationId).catch(() => {}); closeDrawer();
  });
  $("#ai-new-conversation").addEventListener("click", () => { resetWaiting(); setBusy(false); openConversation(null); closeDrawer(); input.focus(); });
  $("#ai-delete-conversation").addEventListener("click", async () => {
    if (!conversationId || !window.confirm("Delete this conversation and its answers? This cannot be undone.")) return;
    try {
      const { response, data } = await api(`/api/v1/ai/conversations/${encodeURIComponent(conversationId)}`, { method: "DELETE" });
      if (response.ok || response.status === 404) {
        resetWaiting();
        setBusy(false);
        await openConversation(null);
        loadHistory().catch(() => {});
        setStatus("Conversation deleted.", "ok");
      } else {
        setStatus(data?.message || `Could not delete conversation (${response.status}).`, "error");
      }
    } catch (error) {
      setStatus(error?.message || "Could not delete conversation.", "error");
    }
  });

  // ------------------------------------------------------------ page controls
  function autosize() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
  }
  input.addEventListener("input", autosize);

  const drawer = $("#fc-drawer");

  // ------------------------------------------------------- what Fire remembers
  // The personalisation is transparent: every stored fact is listed here with a
  // "forget" button, and clearing removes the whole memory in one request.
  async function loadMemory(mySession = session) {
    const list = $("#ai-memory-list");
    const badge = $("#ai-memory-badge");
    const clear = $("#ai-memory-clear");
    if (!list || !badge) return;
    if (!user || !authClient) {
      badge.textContent = "0";
      clear.hidden = true;
      return;
    }
    try {
      const { response, body } = await api("/api/v1/ai/memory");
      if (mySession !== session || !response.ok) return;
      const facts = Array.isArray(body.data?.facts) ? body.data.facts : [];
      badge.textContent = String(facts.length);
      clear.hidden = facts.length === 0;
      list.replaceChildren();
      if (!facts.length) {
        const empty = document.createElement("p");
        empty.className = "ai-account-hint";
        empty.textContent = "Nothing remembered yet. Tell Fire your name, level or a topic you find hard and it will remember for next time.";
        list.append(empty);
        return;
      }
      for (const fact of facts) {
        const row = document.createElement("div");
        row.className = "ai-memory-row";
        const text = document.createElement("div");
        const label = document.createElement("strong");
        label.textContent = fact.label || fact.key;
        const value = document.createElement("span");
        value.textContent = fact.value;
        text.append(label, value);
        const forget = document.createElement("button");
        forget.type = "button";
        forget.className = "fc-link-btn fc-danger";
        forget.textContent = "Forget";
        forget.dataset.forgetMemory = fact.key;
        row.append(text, forget);
        list.append(row);
      }
    } catch {
      // Memory is an enhancement; never show an error card for it.
    }
  }

  async function forgetMemory(key) {
    const { response } = await api(key ? `/api/v1/ai/memory/${encodeURIComponent(key)}` : "/api/v1/ai/memory", { method: "DELETE" });
    if (response.ok) {
      setStatus(key ? "Forgotten. Fire will not use that again." : "All memory cleared.", "ok");
      await loadMemory();
      loadMe(session).catch(() => {});
    }
  }

  // ------------------------------------------------------- learning evidence
  // Read-only self-inspection: the student sees the same bounded evidence the
  // tutor receives. Erasure is deliberate and server-scoped to their token.
  async function loadLearning(mySession = session) {
    const list = $("#ai-learning-list");
    const badge = $("#ai-learning-badge");
    const erase = $("#ai-learning-erase");
    if (!list || !badge) return;
    if (!user || !authClient) {
      badge.textContent = "0";
      erase.hidden = true;
      return;
    }
    try {
      const { response, body } = await api("/api/v1/intelligence/overview");
      if (mySession !== session || !response.ok) return;
      const data = body.data || {};
      const mastery = Array.isArray(data.mastery) ? data.mastery : [];
      const due = Array.isArray(data.due_reviews) ? data.due_reviews : [];
      const recommendations = Array.isArray(data.recommendations) ? data.recommendations : [];
      badge.textContent = String(mastery.length + due.length);
      erase.hidden = false;
      list.replaceChildren();
      if (!mastery.length && !due.length && !recommendations.length) {
        const empty = document.createElement("p");
        empty.className = "ai-account-hint";
        empty.textContent = "No marked evidence yet. Finish a quiz or exam and Fire will build an evidence-based learning profile here.";
        list.append(empty);
        return;
      }
      for (const item of mastery.slice(0, 4)) {
        const row = document.createElement("div");
        row.className = "ai-memory-row";
        const text = document.createElement("div");
        const label = document.createElement("strong");
        label.textContent = item.topic || "Topic";
        const value = document.createElement("span");
        value.textContent = `${Math.round(Number(item.score) || 0)}% · ${item.level_label || "evidence-building"}`;
        text.append(label, value);
        row.append(text);
        list.append(row);
      }
      if (due.length) {
        const row = document.createElement("p");
        row.className = "ai-account-hint";
        row.textContent = `${due.length} retrieval card${due.length === 1 ? "" : "s"} due now.`;
        list.append(row);
      }
      for (const item of recommendations.slice(0, 2)) {
        const row = document.createElement("p");
        row.className = "ai-account-hint";
        row.textContent = item.title || item.reason || "Next learning step";
        list.append(row);
      }
    } catch {
      // Learning context is an enhancement; never block the tutor with it.
    }
  }

  async function eraseLearning() {
    if (!window.confirm("Erase your learning evidence, mastery, revision cards, recommendations and the personal facts Fire remembers? Your exam results and AI conversations are not deleted.")) return;
    const { response, body } = await api("/api/v1/intelligence/data", { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) });
    if (response.ok) {
      setStatus("Learning evidence erased. Your exam results and conversations are unchanged.", "ok");
      await loadLearning();
    } else {
      setStatus(body?.error || `Could not erase learning data (${response.status}).`, "error");
    }
  }

  $("#ai-learning-erase")?.addEventListener("click", () => { eraseLearning().catch(() => {}); });
  $("#ai-memory-clear")?.addEventListener("click", () => { forgetMemory(null).catch(() => {}); });
  $("#ai-memory-list")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-forget-memory]");
    if (button) forgetMemory(button.dataset.forgetMemory).catch(() => {});
  });
  const scrim = $("#fc-scrim");
  const menuButton = $("#fc-menu");
  function openDrawer() { drawer.hidden = false; scrim.hidden = false; menuButton.setAttribute("aria-expanded", "true"); $("#fc-drawer-close").focus(); loadMemory().catch(() => {}); loadLearning().catch(() => {}); }
  function closeDrawer() { drawer.hidden = true; scrim.hidden = true; menuButton.setAttribute("aria-expanded", "false"); }
  menuButton.addEventListener("click", openDrawer);
  $("#fc-drawer-close").addEventListener("click", () => { closeDrawer(); menuButton.focus(); });
  scrim.addEventListener("click", closeDrawer);

  const functionsSheet = $("#fc-functions");
  const researchSheet = $("#fc-research");
  let sheetOpener = null;
  function openSheet(sheet) {
    sheetOpener = document.activeElement;
    closeDrawer();
    sheet.hidden = false;
    sheet.scrollTop = 0;
    sheet.querySelector(".fc-sheet-top button")?.focus();
  }
  function closeSheet(sheet) {
    sheet.hidden = true;
    if (sheetOpener && document.contains(sheetOpener) && !sheetOpener.closest("[hidden]")) sheetOpener.focus();
  }
  for (const id of ["#fc-open-functions", "#fc-open-functions-top", "#fc-mode-switch", "#fc-drawer-functions"]) $(id).addEventListener("click", () => openSheet(functionsSheet));
  $("#fc-functions-back").addEventListener("click", () => closeSheet(functionsSheet));
  $("#fc-open-research").addEventListener("click", () => openSheet(researchSheet));
  $("#fc-research-back").addEventListener("click", () => closeSheet(researchSheet));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!examSheet.hidden) { $("#fc-exam-close").click(); return; }
    if (!takeExamSheet.hidden) { closeSheet(takeExamSheet); return; }
    if (!researchSheet.hidden) closeSheet(researchSheet);
    else if (!functionsSheet.hidden) closeSheet(functionsSheet);
    else if (!drawer.hidden) closeDrawer();
  });

  // Tabs: Must-Try / What's New / Advanced
  const tabs = [...document.querySelectorAll(".fc-tabs [role=tab]")];
  function selectTab(tab) {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      other.tabIndex = selected ? 0 : -1;
      document.getElementById(other.getAttribute("aria-controls")).hidden = !selected;
    }
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = tabs[(index + step + tabs.length) % tabs.length];
      selectTab(next);
      next.focus();
    });
  });

  // Every function row and quick-start chip.
  document.addEventListener("click", (event) => {
    const item = event.target.closest("[data-ai-mode],[data-open-research],[data-open-drawer]");
    if (!item || item.closest("#ai-thread")) return;
    if (item.dataset.openResearch) { functionsSheet.hidden = true; openSheet(researchSheet); return; }
    if (item.dataset.openDrawer) { functionsSheet.hidden = true; openDrawer(); return; }
    functionsSheet.hidden = true;
    setMode(item.dataset.aiMode, { task: item.dataset.aiTask || null, fresh: true });
    const webSearch = $("#ai-web-search");
    if (!webSearch.disabled) webSearch.checked = item.dataset.webSearch !== "false";
    if (item.dataset.prompt) {
      if (mode === "case") { $("#ai-case-query").value = item.dataset.prompt; input.value = ""; }
      else input.value = item.dataset.prompt;
      autosize();
    }
    if (item.dataset.openFiles) fileInput.click();
    else input.focus();
  });
  $("#fc-task-clear").addEventListener("click", () => { setMode("chat", { fresh: !messages.length }); input.focus(); });

  // Light / dark theme (remembered on this device only).
  const THEME_KEY = "fire-counsel-ai-theme";
  function applyTheme(theme) {
    document.body.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#07060c" : "#f3f4f8");
  }
  try { applyTheme(localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"); } catch { applyTheme("dark"); }
  $("#fc-theme").addEventListener("click", () => {
    const theme = document.body.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  });

  $("#fc-share").addEventListener("click", async () => {
    const data = { title: "Fire Counsel AI", text: "Study law faster with Fire Counsel AI", url: new URL("./ai.html", location.href).href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(data.url); setStatus("Link copied.", "ok"); }
    } catch { /* cancelled */ }
  });

  // Voice typing (Chrome on Android supports this).
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $("#fc-mic");
  if (Recognition) {
    mic.hidden = false;
    let recognizer = null;
    mic.addEventListener("click", () => {
      if (recognizer) { recognizer.stop(); return; }
      recognizer = new Recognition();
      recognizer.lang = navigator.language || "en-NG";
      recognizer.interimResults = false;
      recognizer.onresult = (event) => {
        const words = [...event.results].map((r) => r[0].transcript).join(" ").trim();
        input.value = `${input.value ? `${input.value.trimEnd()} ` : ""}${words}`;
        autosize();
      };
      recognizer.onerror = () => setStatus("Voice typing is not available right now. Please type instead.", "error");
      recognizer.onend = () => { recognizer = null; mic.dataset.listening = "false"; };
      mic.dataset.listening = "true";
      recognizer.start();
    });
  }

  // ------------------------------------------------------------ read aloud
  const READ_KEY = "fire-counsel-ai-read-aloud";
  const synth = window.speechSynthesis;
  function autoRead() { try { return localStorage.getItem(READ_KEY) === "on"; } catch { return false; } }
  function showReadState() {
    const state = $("#fc-read-state");
    state.textContent = autoRead() ? "On" : "Off";
    state.dataset.on = String(autoRead());
  }
  function plainText(markdown) {
    return String(markdown || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/^\s*\|?\s*:?-{2,}.*$/gm, " ")
      .replace(/[|#>*_`~]/g, " ")
      .replace(/\bv\.?\s(?=[A-Z])/g, "versus ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function stopSpeaking() {
    if (synth) synth.cancel();
    const previous = speakingId;
    speakingId = null;
    if (previous) updateSpeakButtons();
  }
  function updateSpeakButtons() {
    thread.querySelectorAll("[data-speak]").forEach((b) => {
      const on = b.dataset.speak === speakingId;
      b.dataset.speaking = String(on);
      b.textContent = on ? "⏹ Stop" : "🔊 Listen";
    });
  }
  function speak(id) {
    if (!synth || typeof SpeechSynthesisUtterance !== "function") { setStatus("Read-aloud is not supported in this browser. Try Google Chrome.", "error"); return; }
    if (speakingId === id) { stopSpeaking(); return; }
    stopSpeaking();
    const message = messages.find((m) => String(m.id) === String(id));
    const text = plainText(message?.content);
    if (!text) return;
    // Chrome on Android stops long utterances, so read in sentence-sized chunks.
    const chunks = text.match(/[^.!?;:]+[.!?;:]*\s*/g)?.reduce((list, sentence) => {
      const last = list.at(-1);
      if (last && (last + sentence).length < 220) list[list.length - 1] = last + sentence; else list.push(sentence);
      return list;
    }, []) || [text];
    const voices = synth.getVoices();
    const voice = voices.find((v) => /en[-_]NG/i.test(v.lang)) || voices.find((v) => /en[-_]GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
    speakingId = id;
    updateSpeakButtons();
    chunks.forEach((chunk, index) => {
      const utterance = new SpeechSynthesisUtterance(chunk.trim());
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-GB";
      utterance.rate = 1;
      if (index === chunks.length - 1) utterance.onend = () => { if (speakingId === id) { speakingId = null; updateSpeakButtons(); } };
      utterance.onerror = () => { if (speakingId === id) { speakingId = null; updateSpeakButtons(); } };
      synth.speak(utterance);
    });
  }
  showReadState();
  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-toggle-read]")) return;
    const next = autoRead() ? "off" : "on";
    try { localStorage.setItem(READ_KEY, next); } catch { /* private mode */ }
    showReadState();
    setStatus(next === "on" ? "Read-aloud is on: new answers will be read to you. Tap 🔊 Listen on any answer too." : "Read-aloud is off. You can still tap 🔊 Listen on any answer.", "ok");
    if (next === "off") stopSpeaking();
  });
  window.addEventListener("pagehide", stopSpeaking);

  // ------------------------------------------------------------ Examiner handoff
  // The Examiner portal (examiner.html) is the voice-guided exam hall: it
  // receives the full paper set by this AI (course, questions, marks, time,
  // instructions) through the shared packet, reads the rules aloud, runs the
  // countdown and sends the snapped script back for AI marking.
  function openExaminer(id) {
    const message = messages.find(item => String(item.id) === String(id));
    const quiz = resolveQuiz(message);
    if (message?.meta?.exam_hall !== true && !quiz?.questions?.length) {
      setStatus("This paper is no longer available. Ask Fire Counsel AI to set the exam again.", "error");
      return;
    }
    // The server saved the draft before the chat replied, so open that exam
    // directly. Otherwise the stored AI message is resolved into an owned exam.
    // Never pass answer keys or depend on a browser-only packet.
    const prepared = examPreparation.get(String(message.id));
    if (prepared?.status === "ready" && prepared.examId) {
      location.href = `${EXAMINER_URL}?exam_id=${encodeURIComponent(String(prepared.examId))}`;
      return;
    }
    location.href = `${EXAMINER_URL}?message_id=${encodeURIComponent(String(message.id))}`;
  }

  // ------------------------------------------------------------ timed mock exam
  const takeExamSheet = $("#fc-take-exam");
  const takeExamForm = $("#fc-take-exam-form");
  const takeExamTopic = $("#fc-take-exam-topic");
  const takeExamStatus = $("#fc-take-exam-status");
  const takeExamCustomRadio = $("#fc-take-exam-custom-radio");
  const takeExamMinutes = $("#fc-take-exam-minutes");
  const examSheet = $("#fc-exam");
  const examBody = $("#fc-exam-body");
  const examTimer = $("#fc-exam-timer");
  const examSubmit = $("#fc-exam-submit");
  const LETTERS = "ABCDEF";
  let exam = null;
  let examInterval = null;
  const examKey = (id) => `fire-counsel-exam-${id}`;
  const resultKey = (id) => `fire-counsel-exam-result-${id}`;
  function examState(id) { try { return JSON.parse(localStorage.getItem(examKey(id)) || "null"); } catch { return null; } }
  function examResult(id) { try { return localStorage.getItem(resultKey(id)); } catch { return null; } }
  function clock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = String(total % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
  }
  function saveExam() {
    if (!exam || exam.done) return;
    try { localStorage.setItem(examKey(exam.id), JSON.stringify({ endsAt: exam.endsAt, answers: exam.answers })); } catch { /* storage full */ }
  }
  function updateProgress() {
    const answered = exam.answers.filter((a) => a !== null && a !== "").length;
    $("#fc-exam-progress").textContent = `${answered} of ${exam.quiz.questions.length} answered`;
  }
  function tickExam() {
    if (!exam || exam.done) return;
    const left = exam.endsAt - Date.now();
    examTimer.textContent = clock(left);
    examTimer.dataset.warn = String(left <= 60_000);
    if (left <= 0) submitExam(true);
  }
  // The Tutor offers a Take exam action after an answer. The student chooses
  // the total time; the paper itself is generated from this conversation and
  // saved in Examiner, where the host starts one server-owned clock.
  function openTakeExam() {
    // A chip click is not the topic: skip the standard follow-up prompts so the
    // Take exam sheet pre-fills the student's own last question.
    const chipText = /^(Test my understanding|Simplify it further|Leading cases|Take exam)\.?$/i;
    const lastUser = [...messages].reverse().find((m) => m.role === "user" && String(m.content || "").trim() && !chipText.test(String(m.content || "").trim()));
    takeExamTopic.value = String(lastUser?.content || "").trim().slice(0, 300);
    takeExamStatus.textContent = "";
    takeExamMinutes.disabled = !takeExamCustomRadio.checked;
    openSheet(takeExamSheet);
    takeExamTopic.focus();
  }

  for (const radio of takeExamForm.querySelectorAll('input[name="fc-take-exam-duration"]')) {
    radio.addEventListener("change", () => {
      takeExamMinutes.disabled = !takeExamCustomRadio.checked;
      if (!takeExamCustomRadio.checked) takeExamMinutes.value = "";
      takeExamStatus.textContent = "";
    });
  }

  takeExamForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const choice = takeExamForm.querySelector('input[name="fc-take-exam-duration"]:checked')?.value || "120";
    const minutes = choice === "custom" ? Number(takeExamMinutes.value) : Number(choice);
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 180) {
      takeExamStatus.textContent = "Choose a time between 15 and 180 minutes.";
      takeExamStatus.dataset.state = "error";
      takeExamMinutes.focus();
      return;
    }
    const topic = takeExamTopic.value.trim();
    if (topic.length < 3) {
      takeExamStatus.textContent = "Tell me the topic this paper should cover.";
      takeExamStatus.dataset.state = "error";
      takeExamTopic.focus();
      return;
    }
    takeExamStatus.textContent = "";
    closeSheet(takeExamSheet);
    setStatus(`Building a ${minutes}-minute examination from this conversation…`);
    send({
      mode: "chat",
      text: `Set exam for me in ${topic}. Time it ${minutes} minutes. Base every question on the legal topics and cases we discussed in this conversation.`,
      attachments: [],
      options: { webSearch: false },
      conversationId
    });
  });

  $("#fc-take-exam-close").addEventListener("click", () => closeSheet(takeExamSheet));

  function startExam(id) {
    const message = messages.find((m) => String(m.id) === String(id));
    const quiz = message?.meta?.quiz;
    if (!quiz?.questions?.length) return;
    stopSpeaking();
    let saved = examState(id);
    if (saved && saved.endsAt <= Date.now()) saved = null;
    exam = { id, quiz, endsAt: saved?.endsAt || Date.now() + quiz.minutes * 60_000, answers: saved?.answers?.length === quiz.questions.length ? saved.answers : quiz.questions.map(() => null), done: false };
    $("#fc-exam-title").textContent = quiz.title;
    examBody.innerHTML = `<p class="fc-exam-rubric">⏱ ${escapeHTML(String(quiz.minutes))} minutes · ${escapeHTML(String(quiz.total_marks))} marks. ${escapeHTML(quiz.instructions)} Your answers are saved on this phone as you go; the exam submits itself when time runs out.</p>` +
      quiz.questions.map((q, i) => q.type === "mcq"
        ? `<fieldset class="fc-q" data-q="${i}"><legend>${i + 1}. ${escapeHTML(q.question)} <small>(${q.marks} mark${q.marks === 1 ? "" : "s"})</small></legend>${q.options.map((o, j) => `<label class="fc-opt"><input type="radio" name="fc-q-${i}" value="${j}"${exam.answers[i] === j ? " checked" : ""}><span><b>${LETTERS[j]}.</b> ${escapeHTML(o)}</span></label>`).join("")}</fieldset>`
        : `<div class="fc-q" data-q="${i}"><label class="fc-q-head" for="fc-essay-${i}">${i + 1}. ${escapeHTML(q.question)} <small>(${q.marks} marks)</small></label><textarea id="fc-essay-${i}" data-essay="${i}" placeholder="Write your answer…">${escapeHTML(exam.answers[i] || "")}</textarea></div>`).join("");
    examSubmit.hidden = false;
    examSubmit.textContent = "Submit answers";
    openSheet(examSheet);
    updateProgress();
    tickExam();
    clearInterval(examInterval);
    examInterval = setInterval(tickExam, 1000);
    saveExam();
  }
  examBody.addEventListener("change", (event) => {
    if (!exam || exam.done || event.target.type !== "radio") return;
    exam.answers[Number(event.target.name.replace("fc-q-", ""))] = Number(event.target.value);
    saveExam();
    updateProgress();
  });
  examBody.addEventListener("input", (event) => {
    if (!exam || exam.done || !event.target.dataset.essay) return;
    exam.answers[Number(event.target.dataset.essay)] = event.target.value.slice(0, 12000);
    saveExam();
    updateProgress();
  });
  function submitExam(timeUp = false) {
    if (!exam || exam.done) return;
    if (!timeUp) {
      const blank = exam.answers.filter((a) => a === null || a === "").length;
      if (blank && !window.confirm(`${blank} question${blank === 1 ? " is" : "s are"} not answered. Submit anyway?`)) return;
    }
    exam.done = true;
    clearInterval(examInterval);
    examTimer.textContent = timeUp ? "Time up" : "Done";
    examTimer.dataset.warn = "false";
    const { quiz, answers } = exam;
    const mcqs = quiz.questions.map((q, i) => ({ q, i })).filter(({ q }) => q.type === "mcq");
    const essays = quiz.questions.map((q, i) => ({ q, i })).filter(({ q }) => q.type === "essay");
    const got = mcqs.reduce((sum, { q, i }) => sum + (answers[i] === q.answer ? q.marks : 0), 0);
    const possible = mcqs.reduce((sum, { q }) => sum + q.marks, 0);
    const percent = possible ? Math.round((got / possible) * 100) : 0;
    const summary = mcqs.length ? `${got}/${possible} objective marks (${percent}%)${essays.length ? ` + ${essays.length} essay${essays.length === 1 ? "" : "s"} to mark` : ""}` : `${essays.length} essay answer${essays.length === 1 ? "" : "s"} written`;
    try { localStorage.removeItem(examKey(exam.id)); localStorage.setItem(resultKey(exam.id), summary); } catch { /* ignore */ }
    const essayAnswered = essays.some(({ i }) => String(answers[i] || "").trim());
    examBody.innerHTML = `<div class="fc-result-head"><span class="fc-eyebrow">${timeUp ? "TIME UP · AUTO-SUBMITTED" : "SUBMITTED"}</span><strong>${mcqs.length ? `${got} / ${possible}` : "✍️"}</strong><p>${escapeHTML(summary)}</p><div class="fc-result-actions">${essayAnswered ? `<button class="fc-btn" type="button" data-mark-essays="true">✅ Mark my essay answers with AI</button>` : ""}<button class="button soft" type="button" data-exam-retake="true">↻ Retake</button></div></div>` +
      quiz.questions.map((q, i) => {
        if (q.type === "mcq") {
          const chosen = answers[i];
          return `<div class="fc-q" data-result="${chosen === q.answer ? "right" : "wrong"}"><p class="fc-q-head">${i + 1}. ${escapeHTML(q.question)} <small>${chosen === q.answer ? `✔ +${q.marks}` : chosen === null ? "— not answered" : "✘ 0"}</small></p>${q.options.map((o, j) => `<div class="fc-opt"${j === q.answer ? ' data-correct="true"' : ""}${j === chosen && j !== q.answer ? ' data-chosen-wrong="true"' : ""}><span><b>${LETTERS[j]}.</b> ${escapeHTML(o)}</span></div>`).join("")}${q.explanation ? `<p class="fc-q-explain">💡 ${escapeHTML(q.explanation)}</p>` : ""}</div>`;
        }
        return `<div class="fc-q"><p class="fc-q-head">${i + 1}. ${escapeHTML(q.question)} <small>(${q.marks} marks)</small></p><p class="fc-q-answer">${escapeHTML(String(answers[i] || "").trim() || "(no answer)")}</p>${q.guide ? `<p class="fc-q-explain">📋 Marking points: ${escapeHTML(q.guide)}</p>` : ""}</div>`;
      }).join("");
    examSheet.scrollTop = 0;
    examSubmit.hidden = true;
    $("#fc-exam-progress").textContent = summary;
    renderThread();
  }
  examSubmit.addEventListener("click", () => submitExam(false));
  examBody.addEventListener("click", (event) => {
    if (event.target.closest("[data-exam-retake]")) {
      try { localStorage.removeItem(examKey(exam.id)); } catch { /* ignore */ }
      startExam(exam.id);
      return;
    }
    if (!event.target.closest("[data-mark-essays]")) return;
    const { quiz, answers } = exam;
    const parts = quiz.questions.map((q, i) => ({ q, i })).filter(({ q, i }) => q.type === "essay" && String(answers[i] || "").trim())
      .map(({ q, i }) => `QUESTION ${i + 1} (${q.marks} marks): ${q.question}\n${q.guide ? `Examiner's marking points: ${q.guide}\n` : ""}MY ANSWER:\n${String(answers[i]).trim()}`);
    const text = `Please mark my mock exam answers ("${quiz.title}"). Give a score for each question and a total.\n\n${parts.join("\n\n")}`.slice(0, 60000);
    closeSheet(examSheet);
    send({ mode: "chat", text, attachments: [], options: { webSearch: false, task: "marker" }, conversationId });
  });
  $("#fc-exam-close").addEventListener("click", () => {
    if (exam && !exam.done && !window.confirm("Leave the exam? Your answers are saved and the timer keeps running.")) return;
    clearInterval(examInterval);
    closeSheet(examSheet);
    renderThread();
  });

  const params = new URLSearchParams(location.search);
  setMode(MODES[params.get("mode")] ? params.get("mode") : "chat", { task: params.get("task") });
  // A question typed in the student workspace's "Ask Fire Counsel AI" box
  // arrives as ?q=… and is placed in the message box, ready to send.
  const preset = params.get("q");
  if (preset) {
    input.value = preset.slice(0, 4000);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    try { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); } catch { /* older browsers */ }
  }

  // ------------------------------------------------------------ sign-in
  (async () => {
    try {
      authClient = await import("./firebase/auth-client.mjs");
    } catch {
      setStatus("Sign-in is not configured on this copy of the website, so Fire Counsel AI is unavailable.", "error");
      sendButton.disabled = true;
      return;
    }
    authClient.onAuthStateChanged(authClient.firebaseAuth, (nextUser) => {
      session += 1;
      resetWaiting();
      user = nextUser;
      premiumBlocked = false;
      config = { configured: false, web_search: false };
      input.disabled = false;
      document.body.dataset.signedIn = String(Boolean(user));
      conversationId = null;
      messages = [];
      files = [];
      renderFiles();
      setBusy(false);
      renderThread();
      if (!user) {
        renderAllowance(null);
        historyList.innerHTML = `<p class="fc-muted">No saved conversations yet.</p>`;
        setStatus("Sign in to use Fire Counsel AI.");
        renderThread();
        return;
      }
      const mySession = session;
      setStatus("Connecting to Fire Counsel AI…");
      loadMe(mySession, { announce: true }).catch((error) => { if (mySession === session) setStatus(error.message, "error"); });
      loadCourses(mySession).catch(() => {});
      loadHistory(mySession).catch(() => {});
    }, () => setStatus("Firebase could not verify this session. Sign in again.", "error"));
  })();
}
