// FIRE COUNSEL Ai EXAMINER (examiner.html) — the voice-guided theory exam hall.
//
// Fire Counsel Ai sets the paper (course, questions, marks, time, instructions)
// and hands it over through examiner-packet.mjs. The Examiner then:
//   1. reads the instructions aloud and asks the student to start when ready;
//   2. runs the AI-set countdown from the moment Start is pressed;
//   3. announces "time is up" and requests the answers;
//   4. accepts typed answers plus snapped photos of the handwritten script;
//   5. submits saved work to the authenticated Examiner API for server-side marking;
//   6. shows the server-owned result and asks the student to close the section.
//
// Same-origin API only: the server holds the AI keys and the daily allowance.
import { escapeHTML, renderMarkdown } from "./ai-markdown.mjs";
import { clearExaminerPacket } from "./examiner-packet.mjs";
import {
  cancelSpeech, kokoroReady, prepareKokoro, readVoicePref, saveVoicePref,
  setVoiceEvents, speak, webSpeechSupported
} from "./examiner-voice.mjs";

const $ = selector => document.querySelector(selector);
const LETTERS = "ABCDEFGH";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILES = 6;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 18 * 1024 * 1024;
// How long this page waits for a report before it says "come back later".
const RESULT_WAIT_MS = 10 * 60_000;
// Autosave: after a short pause, and at least this often while typing on.
const SAVE_PAUSE_MS = 1_200;
const SAVE_AT_LEAST_MS = 6_000;
const SAVE_RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
// Once writing has closed the server refuses every later answer.
const WRITING_OVER = new Set(["EXAM_WRITING_CLOSED", "EXAM_CLOSED", "EXAM_NOT_IN_PROGRESS", "EXAM_DEADLINE_PASSED"]);
// These refusals are about the answer itself, so sending it again cannot help.
const ANSWER_REFUSED = new Set([400, 403, 404, 413]);
if (document.querySelector("#ex-briefing")) initExaminer();

function initExaminer() {
  const views = {
    waiting: $("#ex-waiting"),
    create: $("#ex-create"),
    hostWait: $("#ex-host-wait"),
    setup: $("#ex-setup"),
    invitation: $("#ex-invitation"),
    briefing: $("#ex-briefing"),
    launch: $("#ex-launch"),
    selection: $("#ex-selection"),
    exam: $("#ex-exam"),
    review: $("#ex-review"),
    result: $("#ex-result")
  };
  const editor = $("#ex-editor");
  const uploadsHolder = $("#ex-uploads");
  const toastNode = $("#ex-toast");

  let packet = null;
  let state = "waiting";
  let qi = 0;
  let answers = [];
  let uploads = [];
  let run = null;
  let timerId = null;
  let timeUp = false;
  let saveTimer = null;
  let toastTimer = null;
  let serverMode = false;
  let serverExam = null;
  let serverOffsetMs = 0;
  let selectedQuestionIds = new Set();
  let savedQuestionIds = new Set();
  // Answers by question ID: `unsaved` still has to reach the server, `refused`
  // was turned down for good, `confirmed` is what the server holds.
  const unsaved = new Map();
  const refused = new Map();
  let confirmed = new Map();
  let saving = null;
  let savingId = null;
  let saveError = null;
  let saveFailures = 0;
  let firstUnsavedAt = 0;
  let writingRefused = false;
  let editorTouched = false;
  let hallPhase = null;
  // Presentation-only echo of invitations created during this visit. The
  // server stays the owner of every invitation; this list is never persisted.
  const invitedEmails = [];

  // ------------------------------------------------------------- helpers
  function toast(message) {
    toastNode.textContent = message;
    toastNode.dataset.show = "true";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastNode.dataset.show = "false"; }, 3200);
  }

  function isFromStudentDashboard() {
    const params = new URLSearchParams(location.search);
    return params.get("from") === "student" || params.get("create") === "1" || params.get("create") === "true";
  }

  function show(name) {
    state = name;
    for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
    const topCreate = $("#ex-top-create");
    if (topCreate) topCreate.hidden = !["waiting", "create", "setup", "invitation", "briefing", "result"].includes(name);
    window.scrollTo({ top: 0 });
  }

  // Compact header status: the time allowed in the hall, then Q1 / N while writing.
  function setTopProgress(text) {
    const node = $("#ex-top-progress");
    if (!node) return;
    node.hidden = !text;
    node.textContent = text || "";
  }

  function durationClock(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`;
  }

  function initials(value) {
    const text = String(value || "").trim();
    const local = text.includes("@") ? text.split("@")[0] : text;
    const parts = local.split(/[.\s_-]+/).filter(Boolean);
    return `${parts[0]?.[0] || "?"}${parts[1]?.[0] || parts[0]?.[1] || ""}`.toUpperCase();
  }

  async function signedInAccount() {
    try {
      const auth = await import("./firebase/auth-client.mjs");
      const user = auth.firebaseAuth.currentUser;
      return user ? { name: user.displayName || "", email: user.email || "" } : null;
    } catch { return null; }
  }

  // Displays the real signed-in account and any invitations created in this
  // visit. Pending, disconnected and completed states have no server feed on
  // this page, so they are never fabricated here.
  async function renderParticipants() {
    const host = Boolean(serverExam?.is_host);
    const account = await signedInAccount();
    const email = account?.email || "";
    const name = account?.name || (email ? email.split("@")[0] : "");
    const people = [];
    if (name || email) {
      people.push({ name: name || email, detail: host ? "Host · you" : "Candidate · you", state: "active", label: "Active" });
    }
    const seen = new Set(people.map(person => person.name.toLowerCase()));
    for (const invited of invitedEmails) {
      if (seen.has(invited.toLowerCase())) continue;
      people.push({ name: invited, detail: "Invitation sent", state: "invited", label: "Invited" });
      seen.add(invited.toLowerCase());
    }
    const active = people.filter(person => person.state === "active").length;
    const rows = people.map(person => `
      <li class="ex-person" data-state="${person.state}">
        <span class="ex-avatar" aria-hidden="true">${escapeHTML(initials(person.name))}</span>
        <span class="ex-person-copy"><strong>${escapeHTML(person.name)}</strong><small>${escapeHTML(person.detail)}</small></span>
        <span class="ex-person-state">${person.label}</span>
      </li>`).join("");
    document.querySelectorAll("[data-ex-people]").forEach(node => {
      node.innerHTML = `
        <div class="ex-section-head">
          <h2>Examination participants</h2>
          <span class="ex-people-count">${active} online${people.length > active ? ` · ${people.length - active} invited` : ""}</span>
        </div>
        <ul class="ex-people-list">${rows || `<li class="ex-people-empty">No participants to show yet.</li>`}</ul>
        ${host ? `<p class="ex-people-note">Invited candidates appear here after accepting their single-use link.</p>` : ""}`;
    });
  }

  // ------------------------------------------------------- official time
  const serverNow = () => Date.now() - serverOffsetMs;
  const clockTime = serverMs => new Date(serverMs + serverOffsetMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  // A synchronized examination has a writing period and then a final period,
  // both fixed by the host's start. Typed answers lock when writing ends, but
  // handwritten pages can be photographed and uploaded at any time until the
  // examination closes: a candidate writing on paper snaps each page as they
  // finish it. An older paper with its own timer accepts answers and pages
  // until its single deadline.
  function examWindow() {
    const now = serverNow();
    const schedule = serverExam?.schedule;
    if (!schedule) {
      const endsAt = Date.parse(serverExam?.session?.deadline_at || "");
      const open = !Number.isFinite(endsAt) || now < endsAt;
      return { phase: open ? "open" : "closed", writable: open && !writingRefused, uploadable: open, endsAt };
    }
    const writingEndsAt = Date.parse(schedule.writingEndsAt);
    const closesAt = Date.parse(schedule.closesAt);
    if (now >= closesAt) return { phase: "closed", writable: false, uploadable: false, endsAt: closesAt, writingEndsAt, closesAt };
    if (now >= writingEndsAt || writingRefused) return { phase: "upload", writable: false, uploadable: true, endsAt: closesAt, writingEndsAt, closesAt };
    return { phase: "writing", writable: true, uploadable: true, endsAt: writingEndsAt, writingEndsAt, closesAt };
  }

  // The same five-to-one split the server applies to a synchronized examination.
  function timePlan() {
    const total = Math.max(2, Math.round(Number(serverExam?.schedule?.totalMinutes) || Number(serverExam?.format?.duration_seconds || 7200) / 60));
    const writing = Number(serverExam?.schedule?.writingMinutes) || Math.min(total - 1, Math.max(1, Math.round(total * 100 / 120)));
    return { total, writing, upload: total - writing };
  }

  // Locks and opens the answer sheet and the upload buttons to match the
  // server's rules, so the page never offers what the server would refuse.
  function applyWindow() {
    const hall = examWindow();
    editor.contentEditable = String(hall.writable);
    editor.setAttribute("aria-readonly", String(!hall.writable));
    document.querySelectorAll(".ex-toolbar button, #ex-save").forEach(button => { button.disabled = !hall.writable; });
    document.querySelectorAll("#ex-paper-options input").forEach(input => { input.disabled = !hall.writable; });
    document.querySelectorAll("#ex-upload-input, #ex-camera-input").forEach(input => { input.disabled = !hall.uploadable; });
    $("#ex-clock-label").textContent = hall.phase === "writing" ? "Writing time left" : hall.phase === "upload" ? "Upload time left" : "Time remaining";
    const banner = $("#ex-timeup-banner");
    banner.hidden = !["upload", "closed"].includes(hall.phase);
    banner.textContent = hall.phase === "upload"
      ? `Writing time has ended and your saved answers are locked. Add photos or PDFs of handwritten pages until ${clockTime(hall.closesAt)}, then submit.`
      : "Official time has ended. Editing and new uploads are locked. Fire Counsel Ai submits the answers and pages already saved; select Submit answer to open your receipt and result.";
    if (state === "selection") updateSelectionCount();
    return hall;
  }

  // ------------------------------------------------------------- autosave
  const answerPayload = (question, answer) => question.type === "mcq"
    ? { answer_text: "", selected_option: Number.isInteger(answer) ? answer : null }
    : { answer_text: String(answer || ""), selected_option: null };
  const payloadKey = payload => JSON.stringify([payload.answer_text, payload.selected_option]);
  const BLANK_ANSWER = payloadKey({ answer_text: "", selected_option: null });

  // Remembers the current answer when it differs from what the server holds.
  function noteAnswer() {
    const question = packet?.questions[qi];
    if (!serverMode || !question?.id || !serverExam?.session?.id || !examWindow().writable) return;
    const payload = answerPayload(question, answers[qi]);
    const key = payloadKey(payload);
    if (refused.has(question.id) && payloadKey(refused.get(question.id)) === key) return;
    refused.delete(question.id);
    if (savingId !== question.id && key === (confirmed.get(question.id) ?? BLANK_ANSWER)) unsaved.delete(question.id);
    // An objective question with nothing chosen has no answer to save.
    else if (question.type !== "mcq" || payload.selected_option !== null) unsaved.set(question.id, payload);
    if (!unsaved.size) { saveError = null; saveFailures = 0; }
  }

  function persistAnswers() {
    noteAnswer();
    if (unsaved.size) void flushAnswers();
    else showSaveState();
  }

  function scheduleSave() {
    noteAnswer();
    if (!unsaved.size) { showSaveState(); return; }
    if (!saveError) setAutosave("saving");
    firstUnsavedAt ||= Date.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushAnswers, saveError ? retryDelay() : Math.max(0, Math.min(SAVE_PAUSE_MS, firstUnsavedAt + SAVE_AT_LEAST_MS - Date.now())));
  }

  function retryDelay() {
    const asked = Number(saveError?.payload?.retry_after_seconds) * 1000;
    const usual = SAVE_RETRY_MS[Math.min(Math.max(saveFailures - 1, 0), SAVE_RETRY_MS.length - 1)];
    return Number.isFinite(asked) ? Math.min(Math.max(asked, usual), 60_000) : usual;
  }

  /** Sends what is unsaved now. Resolves true when the server has taken all of it. */
  function flushAnswers() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (saving) return saving;
    firstUnsavedAt = 0;
    saving = sendAnswers(serverExam?.id, [...unsaved.keys()]).finally(() => {
      saving = null;
      // A failed answer is tried again; words typed meanwhile get their own save.
      if (unsaved.size && !saveTimer) saveTimer = setTimeout(flushAnswers, saveError ? retryDelay() : SAVE_PAUSE_MS);
    });
    return saving;
  }

  async function sendAnswers(examId, questionIds) {
    if (!saveError) setAutosave("saving");
    for (const id of questionIds) {
      const payload = unsaved.get(id);
      if (!payload) continue;
      savingId = id;
      try {
        await examApi(`/${examId}/answers/${id}`, "PUT", payload);
      } catch (error) {
        return answerNotSaved(id, payload, error);
      } finally { savingId = null; }
      saveError = null;
      saveFailures = 0;
      savedQuestionIds.add(id);
      confirmed.set(id, payloadKey(payload));
      if (unsaved.get(id) === payload) unsaved.delete(id);
    }
    showSaveState();
    return true;
  }

  function answerNotSaved(id, payload, error) {
    if (WRITING_OVER.has(error?.code)) {
      const count = unsaved.size;
      unsaved.clear();
      saveError = null;
      writingRefused = true;
      toast(`Writing has closed, so your last change to ${count === 1 ? "one answer" : `${count} answers`} was not saved. Everything saved before that is safe.`);
      tickClock();
    } else if (ANSWER_REFUSED.has(error?.status)) {
      refused.set(id, payload);
      if (unsaved.get(id) === payload) unsaved.delete(id);
      toast(`Answer not saved: ${error.message}`);
    } else {
      if (!saveError) toast(`Answer not saved yet: ${error.message} Fire Counsel Ai keeps trying.`);
      saveError = error;
      saveFailures += 1;
    }
    showSaveState();
    return false;
  }

  /** Saves the latest words of every answer. False means the server does not have them all. */
  async function saveEverything() {
    storeCurrentAnswer();
    noteAnswer();
    for (let round = 0; round < 6 && unsaved.size; round += 1) {
      if (!(await flushAnswers())) return false;
    }
    return !unsaved.size && !refused.size;
  }

  function saveStateText(questionId) {
    if (unsaved.has(questionId)) return saveError ? "Not saved yet — trying again" : "Waiting for server save";
    if (refused.has(questionId)) return "Not saved";
    return savedQuestionIds.has(questionId) ? "Saved to server" : "Blank";
  }

  function showSaveState() {
    const failing = Boolean(saveError) || refused.size > 0;
    setAutosave(writingRefused ? "closed" : failing ? "error" : unsaved.size ? "saving" : savedQuestionIds.size ? "saved" : "idle");
    const banner = $("#ex-save-banner");
    banner.hidden = !failing;
    banner.textContent = refused.size
      ? "One answer was not accepted, so its latest version is not saved. Shorten or correct it and save again."
      : "Your latest answer has not reached Fire Counsel Ai yet. Keep this page open; it is being sent again.";
    if (state === "review") document.querySelectorAll("[data-save-state]").forEach(node => { node.textContent = saveStateText(node.dataset.saveState); });
  }

  function setAutosave(mode) {
    const box = $("#ex-autosave");
    box.dataset.state = ["saving", "error"].includes(mode) ? mode : "idle";
    $("#ex-autosave-text").textContent = { saving: "Saving…", error: "Not saved", saved: "Saved", closed: "Answers locked" }[mode] || "Auto save on";
  }

  // ------------------------------------------------------------- briefing
  function renderInvitation() {
    const format = serverExam.format;
    $("#ex-top-title").textContent = "Examination invitation";
    setTopProgress(durationClock(format.duration_seconds));
    const inviteSub = $("#ex-invite-sub");
    if (inviteSub) inviteSub.textContent = [serverExam.institution || "Fire Counsel Ai", serverExam.examination_type || "Theory"].join(" · ");
    $("#ex-invite-title").textContent = packet.title;
    $("#ex-invite-facts").innerHTML = [
      fact("Institution", serverExam.institution || "Fire Counsel Ai"),
      fact("Course", packet.course || "General law examination"),
      fact("Examination", serverExam.examination_type || "Theory"),
      fact("Duration", `${Math.ceil(format.duration_seconds / 60)} minutes`),
      fact("Questions", `${format.question_count} available · answer ${format.answer_count}`),
      fact("Marks", `${format.total_marks} total`)
    ].join("");
    $("#ex-invite-preview").textContent = format.instructions;
    $("#ex-invite-form").hidden = !serverExam.can_invite;
    // Before the host starts, the host reviews here and goes back to setup; candidates cannot begin yet.
    const beforeStart = Boolean(serverExam.synchronized && !serverExam.schedule && serverExam.is_host);
    $("#ex-review-instructions").hidden = beforeStart;
    $("#ex-invite-back").hidden = !beforeStart;
    void renderParticipants();
  }

  function renderLaunch() {
    const format = serverExam.format;
    $("#ex-top-title").textContent = packet.title;
    setTopProgress(`${format.answer_count} / ${format.question_count}`);
    $("#ex-launch-facts").innerHTML = [
      fact("Course", packet.course || "General law examination"),
      fact("Institution", serverExam.institution || "Fire Counsel Ai"),
      fact("Duration", `${Math.ceil(format.duration_seconds / 60)} minutes`),
      fact("Selection", `${format.answer_count} of ${format.question_count} questions`),
      fact("Marks", `${format.total_marks} total`)
    ].join("");
  }

  function renderBriefing() {
    const format = serverExam.format || {};
    $("#ex-top-title").textContent = packet.title;
    $("#ex-brief-title").textContent = packet.title;
    const briefSub = $("#ex-brief-sub");
    if (briefSub) briefSub.textContent = [packet.course || "General law examination", `${packet.minutes} minutes`].join(" · ");
    setTopProgress(durationClock(format.duration_seconds || packet.minutes * 60));
    const courseTag = $("#ex-brief-course");
    courseTag.hidden = !packet.course;
    courseTag.textContent = packet.course;
    $("#ex-brief-facts").innerHTML = [
      fact("Institution", serverExam.institution || "Fire Counsel Ai"),
      fact("Course", packet.course || "General law examination"),
      fact("Duration", `${packet.minutes} minutes`),
      ...(serverExam.synchronized ? [fact("Timing", `${timePlan().writing} min writing · handwritten pages can be added at any time, closing at ${timePlan().total} min`)] : []),
      fact("Total marks", String(packet.totalMarks)),
      fact("Available questions", String(format.question_count ?? packet.questions.length)),
      fact("Questions to answer", String(format.answer_count ?? packet.questions.length))
    ].join("");
    $("#ex-brief-instructions").textContent = packet.instructions;
    // The server keeps the questions of a candidate's paper until the examination opens.
    $("#ex-brief-questions").innerHTML = packet.questions.map((question, index) => `
      <li><span class="ex-qno">${index + 1}</span><span>${escapeHTML(question.question)}</span><span class="ex-qmarks">${question.marks} mark${question.marks === 1 ? "" : "s"}</span></li>`).join("")
      || `<li><span class="ex-qno" aria-hidden="true">–</span><span>The questions appear when your examination starts.</span></li>`;
    const inviteCard = $("#ex-brief-invite-card");
    if (inviteCard) inviteCard.hidden = !serverExam.can_invite;
    void renderParticipants();
  }

  function fact(label, value) {
    return `<div class="ex-fact"><span>${escapeHTML(label)}</span><b>${escapeHTML(value)}</b></div>`;
  }

  function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  function briefingScript() {
    const format = serverExam?.format || {};
    const count = Number(format.question_count) || packet.questions.length;
    const answerCount = Number(format.answer_count) || count;
    const plan = timePlan();
    const parts = [
      `Welcome to the Examiner.`,
      packet.course ? `Course: ${packet.course}.` : "",
      `You are about to sit ${packet.title}.`,
      packet.instructions,
      `You have ${packet.minutes} minutes for ${packet.totalMarks} marks. The paper has ${count} question${count === 1 ? "" : "s"}; answer ${answerCount === count ? "all of them" : answerCount}.`,
      serverExam?.synchronized ? `Write your answers in the first ${plan.writing} minutes. The last ${plan.upload} minutes are only for uploading photos of handwritten pages.` : "",
      `When you are ready, press the start button to begin.`
    ];
    return parts.filter(Boolean).join(" ");
  }

  function announceBriefing() {
    const note = $("#ex-brief-voice");
    note.dataset.state = "live";
    note.textContent = "Reading the instructions aloud…";
    speak(briefingScript()).finally(() => {
      if (state === "briefing") {
        note.dataset.state = "idle";
        note.textContent = readVoicePref().muted ? "Voice muted — tap the speaker in the header." : "Instructions read — press start when ready.";
      }
    });
  }

  // ----------------------------------------------------------- exam hall
  function renderExam() {
    $("#ex-top-title").textContent = packet.title;
    $("#ex-stat-course").textContent = packet.course || "General";
    $("#ex-stat-marks").textContent = String(packet.totalMarks);
    $("#ex-stat-time").textContent = `${packet.minutes} min`;
    $("#ex-paper-instructions").textContent = packet.instructions;
    renderQuestion();
    tickClock();
    updateProgress();
  }

  function renderQuestion() {
    const question = packet.questions[qi];
    const questionNumber = Number(question.number) || qi + 1;
    const questionText = String(question.question || "").replace(new RegExp(`^\\s*${questionNumber}\\s*[.)]\\s*`), "");
    $("#ex-badge").textContent = `Question ${qi + 1} of ${packet.questions.length}`;
    setTopProgress(`Q${qi + 1} / ${packet.questions.length}`);
    $("#ex-paper-no").textContent = `${questionNumber}.`;
    $("#ex-paper-title").textContent = questionText;
    $("#ex-paper-marks").textContent = `(${question.marks} mark${question.marks === 1 ? "" : "s"})`;
    const options = $("#ex-paper-options");
    const pane = $("#ex-editor-pane");
    if (question.type === "mcq") {
      $("#ex-paper-sub").textContent = "Select one option.";
      pane.hidden = true;
      options.innerHTML = question.options.map((option, index) => `
        <label class="ex-option"><input type="radio" name="ex-mcq" value="${index}"${answers[qi] === index ? " checked" : ""}><span><b>${LETTERS[index]}.</b> ${escapeHTML(option)}</span></label>`).join("");
    } else {
      $("#ex-paper-sub").textContent = serverExam?.schedule
        ? "Write your answer in the answer sheet, or snap handwritten pages below at any time."
        : "Write your answer in the answer sheet — or snap your handwritten script below.";
      pane.hidden = false;
      options.innerHTML = "";
      if (serverMode) editor.textContent = typeof answers[qi] === "string" ? answers[qi] : "";
      else editor.innerHTML = typeof answers[qi] === "string" ? answers[qi] : "";
      updateWordCount();
    }
    editorTouched = false;
    applyWindow();
    $("#ex-prev").disabled = qi === 0;
    $("#ex-next").textContent = qi === packet.questions.length - 1 ? "Finish & submit →" : "Next →";
    renderUploads();
  }

  function updateWordCount() {
    const text = (editor.innerText || "").trim();
    const words = text ? text.split(/\s+/).length : 0;
    $("#ex-word-count").textContent = `${words} word${words === 1 ? "" : "s"}`;
  }

  function answeredCount() {
    return answers.filter((answer, index) => {
      const question = packet.questions[index];
      return question.type === "mcq" ? Number.isInteger(answer) : Boolean(String(answer || "").replace(/<[^>]+>/g, " ").trim());
    }).length;
  }

  function updateProgress() {
    const pct = Math.round((answeredCount() / packet.questions.length) * 100);
    $("#ex-progress").style.width = `${pct}%`;
  }

  function storeCurrentAnswer() {
    if (!packet) return;
    const question = packet.questions[qi];
    // Read the sheet only after a real edit: showing an answer never changes it.
    if (question && question.type !== "mcq" && editorTouched) answers[qi] = serverMode ? String(editor.innerText || "") : editor.innerHTML;
  }

  function goNext() {
    storeCurrentAnswer();
    persistAnswers();
    if (qi < packet.questions.length - 1) {
      qi += 1;
      renderQuestion();
      updateProgress();
      return;
    }
    renderReview();
  }

  function goPrev() {
    storeCurrentAnswer();
    persistAnswers();
    if (qi > 0) {
      qi -= 1;
      renderQuestion();
      updateProgress();
    }
  }

  function tickClock() {
    const clock = $("#ex-clock");
    const value = $("#ex-clock-value");
    if (!run) return;
    const hall = examWindow();
    const left = Math.max(0, (Number.isFinite(hall.endsAt) ? hall.endsAt : run.endsAt) - serverNow());
    // The last words typed before the deadline must not wait for a pause.
    if (hall.writable && left <= 4_000 && unsaved.size && !saveError) void flushAnswers();
    if (hall.phase !== hallPhase) enterPhase(hall);
    value.textContent = formatClock(left);
    if (serverMode && state === "selection") $("#ex-select-clock").textContent = `Time remaining · ${formatClock(left)}`;
    if (serverMode && state === "review") {
      const reviewClock = $("#ex-review-clock");
      reviewClock.hidden = false;
      const label = hall.phase === "writing" ? "Writing closes in" : hall.phase === "upload" ? "Uploads close in" : "Server deadline";
      reviewClock.textContent = left ? `${label} · ${formatClock(left)}` : "Official deadline reached";
    }
    clock.dataset.urgent = String(left > 0 && left <= 60_000);
    clock.dataset.done = String(left <= 0);
    if (hall.phase === "closed" && !timeUp) enterTimeUp();
  }

  // The writing period has ended: typed answers lock (page uploads stay open
  // until the examination closes), and the student is told what is left.
  function enterPhase(hall) {
    hallPhase = hall.phase;
    applyWindow();
    renderUploads();
    if (hall.phase !== "upload" || !["exam", "review", "selection"].includes(state)) return;
    const minutes = Math.max(1, Math.round((hall.endsAt - serverNow()) / 60_000));
    speak(`Writing time has ended. Your saved answers are locked. You have ${minutes} minute${minutes === 1 ? "" : "s"} left to add any remaining photos of handwritten pages, then submit.`);
  }

  function formatClock(ms) {
    const total = Math.floor(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = n => String(n).padStart(2, "0");
    return hours ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  }

  function startTimerLoop() {
    clearInterval(timerId);
    timerId = setInterval(tickClock, 1000);
  }

  function enterTimeUp({ announce = true } = {}) {
    timeUp = true;
    clearInterval(timerId);
    timerId = null;
    if (run) run.timeUp = true;
    applyWindow();
    $("#ex-selection-confirm").disabled = true;
    $("#ex-clock").dataset.urgent = "false";
    $("#ex-clock").dataset.done = "true";
    $("#ex-clock-value").textContent = "00:00";
    if (announce) {
      speak("The official time has ended. New edits and uploads are locked. Fire Counsel Ai submits the answers already saved. Select submit to open your receipt and result.");
    }
  }

  function beginExam(resumed = false) {
    hallPhase = examWindow().phase;
    show("exam");
    renderExam();
    if (!timeUp) startTimerLoop();
    if (!resumed) speak("Your exam has started. Read each question carefully and write your answers. Good luck.");
  }

  // ------------------------------------------------------------- uploads
  const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
  // Longest side of a page photo after conversion. A phone camera page at
  // this size stays plainly legible to handwriting OCR and the marking
  // vision model, while shrinking a 5–10 MB photo to a size that uploads
  // reliably on a slow connection and fits the server's per-file limits.
  const CONVERTED_MAX_EDGE = 2048;

  function readAsBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
      reader.onerror = () => reject(new Error("Could not read the file."));
      reader.readAsDataURL(blob);
    });
  }

  // Cameras and file pickers do not always label their files: the type can
  // be empty, the non-standard "image/jpg", or missing altogether. Fall back
  // to the file-name extension; the server still sniffs the real bytes.
  function resolvedFileType(file) {
    const declared = String(file?.type || "").toLowerCase().trim();
    if (declared === "image/jpg") return "image/jpeg";
    if (declared) return declared;
    const extension = String(file?.name || "").toLowerCase().split(".").pop();
    return {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
      heic: "image/heic", heif: "image/heif", pdf: "application/pdf"
    }[extension] || "";
  }

  // A supported file chosen from storage is uploaded with its original bytes
  // untouched. A camera photo is always normalised to an upright JPEG:
  // phones save HEIC by default, embed EXIF rotation the marking model may
  // ignore, and produce files several megabytes each — all three made
  // "Use camera" fail or mark sideways. The same rescue applies to any
  // upload whose type the server cannot store, or that is over the limit.
  function shouldConvertImage(mimeType, size, fromCamera) {
    if (mimeType === "application/pdf") return false;
    if (!mimeType.startsWith("image/") && mimeType !== "") return false;
    if (fromCamera) return true;
    return !SUPPORTED_IMAGE_TYPES.has(mimeType) || size > MAX_FILE_BYTES;
  }

  // Decodes an image (applying EXIF orientation) and re-encodes it as a
  // bounded JPEG. Browsers that cannot decode the source format at all
  // (for example HEIC outside Safari) reject here and the caller explains
  // how to take a JPG instead, rather than failing silently.
  async function convertImageToJpeg(file) {
    let source = null;
    let revoke = null;
    try {
      if (typeof createImageBitmap === "function") {
        try { source = await createImageBitmap(file, { imageOrientation: "from-image" }); }
        catch {
          try { source = await createImageBitmap(file); }
          catch { source = null; } // fall through to the <img> decode below
        }
      }
      if (!source) {
        const objectUrl = URL.createObjectURL(file);
        revoke = objectUrl;
        source = await new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("This browser could not read the photo."));
          image.src = objectUrl;
        });
      }
      const width = source.naturalWidth || source.width;
      const height = source.naturalHeight || source.height;
      if (!width || !height) throw new Error("This browser could not read the photo.");
      const scale = Math.min(1, CONVERTED_MAX_EDGE / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not read the photo.");
      context.fillStyle = "rgb(255, 255, 255)";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          value => (value ? resolve(value) : reject(new Error("This browser could not read the photo."))),
          "image/jpeg", 0.88
        );
      });
      const baseName = String(file.name || "camera-page").replace(/\.[^.]+$/, "") || "camera-page";
      return new File([blob], `${baseName.slice(0, 116)}.jpg`, { type: "image/jpeg", lastModified: file.lastModified || Date.now() });
    } finally {
      if (typeof source?.close === "function") source.close();
      if (revoke) URL.revokeObjectURL(revoke);
    }
  }

  async function addFiles(fileList, { fromCamera = false } = {}) {
    // Files picked from storage keep their original scan/photo bytes and
    // MIME type. Only camera photos — and uploads the server would refuse
    // outright — are normalised above, so handwriting is never rewritten
    // without a reason.
    const files = [...fileList];
    if (!files.length) return;
    if (serverMode && !examWindow().uploadable) { toast(uploadNote()); return; }
    let total = uploads.reduce((sum, item) => sum + Number(item.size_bytes || Math.ceil((item.data?.length || 0) * .75)), 0);
    const question = packet?.questions?.[qi];
    const questionId = question?.id || String(qi);
    for (const originalFile of files) {
      if (uploads.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} pages per submission.`); break; }
      let file = originalFile;
      if (shouldConvertImage(resolvedFileType(file), file.size, fromCamera)) {
        try {
          file = await convertImageToJpeg(file);
        } catch {
          toast(`${originalFile.name}: this photo could not be read by this browser. Take the photo again as a JPG, or upload a JPG, PNG, WebP or PDF instead.`);
          continue;
        }
      }
      const mimeType = resolvedFileType(file);
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mimeType)) { toast(`${file.name}: only JPG, PNG, WEBP photos or PDFs.`); continue; }
      if (file.size > MAX_FILE_BYTES) { toast(`${file.name} is larger than 10 MB.`); continue; }
      let data = "";
      try { data = await readAsBase64(file); } catch { toast(`${file.name} could not be read.`); continue; }
      total += file.size;
      if (total > MAX_TOTAL_BYTES) { toast("Photos are larger than 18 MB together — send fewer pages."); break; }
      const pageNumber = Math.max(0, ...uploads.filter(item => item.question_id === questionId).map(item => Number(item.page_number) || 0)) + 1;
      $("#ex-upload-note").textContent = `Uploading page ${pageNumber} for Question ${question.number || qi + 1}…`;
      const item = { question_id: questionId, page_number: pageNumber, name: file.name.slice(0, 120), mimeType, size_bytes: file.size, data, preview: URL.createObjectURL(file) };
      if (serverMode) {
        try {
          const result = await examApi(`/${serverExam.id}/uploads`, "POST", { file_name: item.name, mime_type: item.mimeType, question_id: questionId, data: item.data });
          Object.assign(item, result.upload, { id: result.upload.id, data: "" });
        } catch (error) {
          if (item.preview) URL.revokeObjectURL(item.preview);
          toast(`Upload failed: ${error.message}`);
          continue;
        }
      }
      uploads.push(item);
    }
    renderUploads();
  }

  async function loadUploadPreview(item) {
    if (!serverMode || !item?.id || item.preview || item.previewLoading || item.previewFailed) return false;
    item.previewLoading = true;
    let loaded = false;
    try {
      const response = await api(`/api/v1/exams/${encodeURIComponent(serverExam.id)}/uploads/${encodeURIComponent(item.id)}/content`);
      if (!response.ok) throw new Error("Page preview unavailable.");
      item.preview = URL.createObjectURL(await response.blob());
      loaded = true;
    } catch {
      item.previewFailed = true;
    } finally {
      item.previewLoading = false;
    }
    return loaded;
  }

  // Says when pages can be added, whenever they cannot be added now.
  function uploadNote() {
    const hall = examWindow();
    if (hall.phase === "writing") return `Photos and PDF pages can be added at any time until ${clockTime(hall.closesAt)}. Typed answers lock at ${clockTime(hall.writingEndsAt)}.`;
    return "Uploads have closed. Pages already saved are part of your submission.";
  }

  function renderUploads() {
    const question = packet?.questions?.[qi];
    if (!question) { uploadsHolder.innerHTML = ""; return; }
    const currentId = question.id || String(qi);
    const pages = uploads.map((item, index) => ({ item, index }))
      .filter(({ item }) => item.question_id === currentId)
      .sort((a, b) => Number(a.item.page_number || 0) - Number(b.item.page_number || 0));
    for (const { item } of pages) void loadUploadPreview(item).then(loaded => {
      if (loaded && packet?.questions?.[qi]?.id === currentId) renderUploads();
    });
    const locked = !examWindow().uploadable;
    uploadsHolder.innerHTML = pages.map(({ item, index }, order) => {
      const number = Number(item.page_number) || order + 1;
      const questionNumber = question.number || qi + 1;
      const preview = item.preview
        ? item.mimeType === "application/pdf"
          ? `<a class="ex-page-preview ex-page-pdf" href="${escapeHTML(item.preview)}" target="_blank" rel="noopener" aria-label="Preview Question ${questionNumber}, page ${number}">PDF</a>`
          : `<a class="ex-page-preview" href="${escapeHTML(item.preview)}" target="_blank" rel="noopener" aria-label="Preview Question ${questionNumber}, page ${number}"><img src="${escapeHTML(item.preview)}" alt="Question ${questionNumber}, page ${number} preview"></a>`
        : `<span class="ex-page-preview ex-page-pdf" aria-hidden="true">${item.previewFailed ? "!" : "…"}</span>`;
      return `<article class="ex-upload-chip">${preview}<span class="ex-upload-name"><strong>Question ${questionNumber} · Page ${number}</strong><small>${escapeHTML(item.name)}</small></span><span class="ex-upload-actions"><button type="button" data-move-upload="${index}" data-direction="-1" aria-label="Move page ${number} earlier"${locked || order === 0 ? " disabled" : ""}>↑</button><button type="button" data-move-upload="${index}" data-direction="1" aria-label="Move page ${number} later"${locked || order === pages.length - 1 ? " disabled" : ""}>↓</button><button type="button" data-remove-upload="${index}" aria-label="Remove Question ${questionNumber}, page ${number}"${locked ? " disabled" : ""}>×</button></span></article>`;
    }).join("");
    $("#ex-upload-note").textContent = locked ? uploadNote() : pages.length
      ? `${pages.length} page${pages.length === 1 ? "" : "s"} for Question ${question.number || qi + 1}. Pages can be added at any time until the examination closes; scans are sent to OCR.space when configured.`
      : "Attach handwritten pages at any time — up to 6 pages in total across your selected questions. Camera photos are converted to JPG automatically; original JPG, PNG, WebP and PDF uploads are preserved. If OCR is configured, scans are sent to OCR.space; low-confidence text needs human review.";
  }

  async function moveUpload(index, direction) {
    const item = uploads[index];
    if (!item) return;
    const questionId = item.question_id;
    const group = uploads.map((upload, uploadIndex) => ({ upload, uploadIndex }))
      .filter(({ upload }) => upload.question_id === questionId)
      .sort((a, b) => Number(a.upload.page_number || 0) - Number(b.upload.page_number || 0));
    const at = group.findIndex(entry => entry.uploadIndex === index);
    const next = at + direction;
    if (next < 0 || next >= group.length) return;
    [group[at], group[next]] = [group[next], group[at]];
    const orderedIds = group.map(entry => entry.upload.id).filter(Boolean);
    if (serverMode) {
      try {
        await examApi(`/${serverExam.id}/uploads/order`, "PUT", { question_id: questionId, upload_ids: orderedIds });
      } catch (error) { toast(`Could not reorder pages: ${error.message}`); return; }
    }
    group.forEach((entry, pageIndex) => { entry.upload.page_number = pageIndex + 1; });
    renderUploads();
  }

  // --------------------------------------------------------- submitting
  function renderReview() {
    storeCurrentAnswer();
    if (serverMode) persistAnswers();
    const writable = examWindow().writable;
    setTopProgress("Review");
    const holder = $("#ex-review-list");
    holder.innerHTML = packet.questions.map((question, index) => {
      const answer = answers[index];
      const hasAnswer = question.type === "mcq" ? Number.isInteger(answer) : Boolean(String(answer || "").trim());
      const preview = question.type === "mcq"
        ? (Number.isInteger(answer) ? `${LETTERS[answer]}. ${question.options[answer] || ""}` : "No option selected")
        : (String(answer || "").trim() || "No written answer yet");
      const questionPages = uploads.filter(item => item.question_id === question.id)
        .sort((a, b) => Number(a.page_number || 0) - Number(b.page_number || 0));
      for (const item of questionPages) void loadUploadPreview(item).then(loaded => {
        if (loaded && state === "review") renderReview();
      });
      const workType = hasAnswer && questionPages.length ? "Typed answer + scans"
        : hasAnswer ? "Typed answer" : questionPages.length ? "Uploaded scans" : "Blank";
      const pagePreview = questionPages.length ? `<div class="ex-review-pages"><strong>${questionPages.length} uploaded page${questionPages.length === 1 ? "" : "s"}</strong>${questionPages.map((item, pageIndex) => item.preview
        ? `<a href="${escapeHTML(item.preview)}" target="_blank" rel="noopener" aria-label="Preview Question ${question.number || index + 1}, page ${pageIndex + 1}">${item.mimeType === "application/pdf" ? "📄" : `<img src="${escapeHTML(item.preview)}" alt="Question ${question.number || index + 1}, page ${pageIndex + 1}">`} Page ${pageIndex + 1}</a>`
        : `<span>Page ${pageIndex + 1} · loading preview</span>`).join("")}</div>` : "";
      return `<article class="ex-selection-card"><span class="ex-qno">${question.number || index + 1}</span><span><strong>Question ${question.number || index + 1} · <span data-save-state="${escapeHTML(question.id)}">${escapeHTML(saveStateText(question.id))}</span> · ${workType}</strong><p class="ex-review-answer">${escapeHTML(truncate(preview, 450))}</p>${pagePreview}</span><span class="ex-review-actions"><button class="ex-btn" type="button" data-review-question="${index}">${writable ? "Edit" : "Open"}</button></span></article>`;
    }).join("");
    show("review");
  }

  function confirmSubmit() {
    storeCurrentAnswer();
    persistAnswers();
    const hall = examWindow();
    const total = packet.questions.length;
    const answered = answeredCount();
    $("#ex-confirm-text").textContent = timeUp
      ? `Time is up. You answered ${answered} of ${total} question${total === 1 ? "" : "s"}. Submit your script for marking?`
      : hall.phase === "upload" ? `Writing time has ended. You typed answers to ${answered} of ${total} question${total === 1 ? "" : "s"} and added ${uploads.length} page${uploads.length === 1 ? "" : "s"}. No page can be added after you submit — send it now?`
      : `You have answered ${answered} of ${total} question${total === 1 ? "" : "s"}. You can still review before submitting — send it now?`;
    $("#ex-confirm").hidden = false;
    $("#ex-confirm-go").focus();
  }

  function closeConfirm() {
    $("#ex-confirm").hidden = true;
  }

  function api(path, options = {}) {
    return import("./firebase/auth-client.mjs").then(authClient => authClient.apiRequest(path, options));
  }

  async function readJson(response) {
    try { return await response.json(); } catch { return {}; }
  }

  async function examApi(path, method = "GET", body) {
    const response = await api(`/api/v1/exams${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const payload = await readJson(response);
    if (!response.ok) throw Object.assign(new Error(payload.error || `Exam Hall request failed (${response.status}).`), { code: payload.code, status: response.status, payload });
    return payload.data || {};
  }

  function applyServerExam(exam) {
    serverExam = exam;
    const format = exam.format || {};
    packet = {
      id: exam.id,
      createdAt: Date.parse(exam.created_at) || Date.now(),
      course: exam.course || "",
      title: exam.title || "Examination",
      minutes: Math.ceil(Number(format.duration_seconds || 3600) / 60),
      totalMarks: Number(format.total_marks || 0),
      instructions: exam.instructions || format.instructions || "Read all questions and follow the stated answer selection.",
      questions: (exam.questions || []).map(question => ({
        id: question.id, number: Number(question.number), type: question.type === "mcq" ? "mcq" : "essay",
        // The question-number chip already labels the paper; drop a leading
        // "Question 1:" / "1." from the displayed text only.
        question: String(question.text || "").replace(/^\s*(?:question\s*)?\d{1,2}\s*[.):]\s+/i, ""),
        marks: Number(question.marks), options: question.options || [],
        required: Boolean(question.required), answer: null, guide: ""
      }))
    };
    const savedAnswers = new Map((exam.session?.answers || []).map(answer => [answer.question_id, answer]));
    savedQuestionIds = new Set([...savedAnswers.values()].filter(answer => answer.saved_at).map(answer => answer.question_id));
    confirmed = new Map(packet.questions.map(question => {
      const saved = savedAnswers.get(question.id);
      return [question.id, payloadKey(answerPayload(question, question.type === "mcq" ? saved?.selected_option : saved?.text))];
    }));
    answers = packet.questions.map(question => {
      const saved = savedAnswers.get(question.id);
      return question.type === "mcq" ? (saved?.selected_option ?? null) : (saved?.text || "");
    });
    const remoteUploads = exam.session?.uploads || [];
    uploads = remoteUploads.map(file => ({ id: file.id, question_id: file.question_id, page_number: Number(file.page_number) || 1, name: file.file_name, mimeType: file.mime_type, size_bytes: file.size_bytes, ocr_text: file.ocr_text || "", ocr_confidence: file.ocr_confidence == null ? null : Number(file.ocr_confidence), ocr_status: file.ocr_status || "not_processed", ocr_provider: file.ocr_provider || null, preview: null, data: "" }));
    selectedQuestionIds = new Set(exam.session?.selected_question_ids || []);
    renderUploads();
  }

  function updateServerClock(serverTime) {
    if (serverTime) serverOffsetMs = Date.now() - Date.parse(serverTime);
  }

  function renderSelection() {
    if (!packet || !serverExam) return;
    const format = serverExam.format;
    $("#ex-top-title").textContent = packet.title;
    const limit = Number(format.answer_count || 1);
    const required = format.required_question_number == null ? null : Number(format.required_question_number);
    const holder = $("#ex-selection-list");
    const requiredQuestion = packet.questions.find(question => question.number === required);
    if (requiredQuestion) selectedQuestionIds.add(requiredQuestion.id);
    // A paper without a choice (a mock exam) has nothing to pick.
    const answerAll = limit >= packet.questions.length;
    if (answerAll) for (const question of packet.questions) selectedQuestionIds.add(question.id);
    $("#ex-selection-instructions").textContent = answerAll
      ? `${format.instructions} This paper has no choice of questions, so all ${limit} are selected.`
      : `${format.instructions} Select exactly ${limit} questions. Your selection locks when you continue.`;
    holder.innerHTML = packet.questions.map(question => `
      <label class="ex-selection-card">
        <input type="checkbox" value="${escapeHTML(question.id)}"${selectedQuestionIds.has(question.id) ? " checked" : ""}${question.number === required ? " checked disabled" : ""}>
        <span><strong>Question ${question.number}${question.number === required ? " · Required" : ""}</strong><p>${escapeHTML(question.question)}</p></span>
        <em>${question.marks} marks</em>
      </label>`).join("");
    updateSelectionCount();
  }

  function updateSelectionCount() {
    const required = Number(serverExam?.format?.answer_count || 1);
    const count = selectedQuestionIds.size;
    setTopProgress(`${count} / ${required}`);
    const open = examWindow().writable;
    $("#ex-selection-count").textContent = open ? `${count} of ${required} questions selected` : "Writing time has ended, so questions can no longer be selected.";
    $("#ex-selection-confirm").disabled = !open || count !== required;
  }

  function startSelectionClock() {
    const deadline = Date.parse(serverExam?.session?.deadline_at || "");
    run = Number.isFinite(deadline) ? { startedAt: Date.now(), endsAt: deadline, done: false, timeUp: false } : null;
    const clock = $("#ex-select-clock");
    clock.hidden = !run;
    if (run) {
      hallPhase = examWindow().phase;
      startTimerLoop();
      tickClock();
    }
  }

  function applySelectedQuestions() {
    const allQuestions = packet.questions;
    const allAnswers = new Map(allQuestions.map((question, index) => [question.id, answers[index]]));
    packet.questions = allQuestions.filter(question => selectedQuestionIds.has(question.id));
    answers = packet.questions.map(question => allAnswers.get(question.id) ?? (question.type === "mcq" ? null : ""));
    qi = 0;
    uploads = (serverExam.session?.uploads || []).map(file => ({ id: file.id, question_id: file.question_id, page_number: Number(file.page_number) || 1, name: file.file_name, mimeType: file.mime_type, size_bytes: file.size_bytes, ocr_text: file.ocr_text || "", ocr_confidence: file.ocr_confidence == null ? null : Number(file.ocr_confidence), ocr_status: file.ocr_status || "not_processed", ocr_provider: file.ocr_provider || null, preview: null, data: "" }));
    renderUploads();
  }

  function renderOcrReview() {
    const holder = $("#ex-scan-review-list");
    const container = $("#ex-scan-review");
    const files = uploads;
    container.hidden = files.length === 0;
    if (!files.length) { holder.innerHTML = ""; return; }
    for (const file of files) void loadUploadPreview(file).then(loaded => {
      if (loaded && state === "result") renderOcrReview();
    });
    holder.innerHTML = files.map(file => {
      const confidence = file.ocr_confidence == null ? "Not returned" : `${Number(file.ocr_confidence).toFixed(2)}% word-average`;
      const page = Number(file.page_number) || 1;
      const questionNumber = packet.questions.find(question => question.id === file.question_id)?.number || "—";
      const original = file.preview
        ? `<a href="${escapeHTML(file.preview)}" target="_blank" rel="noopener">Open original ${file.mimeType === "application/pdf" ? "PDF" : "scan"}</a>`
        : "Original retained";
      const status = String(file.ocr_status || "not_processed").replaceAll("_", " ");
      return `<article class="ex-ocr-item"><header><strong>Question ${escapeHTML(String(questionNumber))} · Page ${page}</strong><span>OCR: ${escapeHTML(status)} · ${escapeHTML(confidence)}</span><span>${original}</span></header><pre>${escapeHTML(file.ocr_text || "No OCR text was saved for this page.")}</pre></article>`;
    }).join("");
  }

  async function enterServerResult() {
    show("result");
    setTopProgress("Result");
    const receipt = serverExam?.session?.receipt;
    if (receipt?.receipt_code) {
      $("#ex-receipt").hidden = false;
      $("#ex-receipt").textContent = `Receipt ${receipt.receipt_code} · submitted ${new Date(receipt.submitted_at).toLocaleString()}`;
    }
    const result = serverExam?.session?.result;
    renderOcrReview();
    if (result && ["marked", "needs_review"].includes(result.status)) {
      const reason = result.result_data?.review_reason;
      const reviewNote = reason === "uncertain_scan_text" || reason === "ocr_low_confidence"
        ? "OCR found uncertain handwriting or low confidence. Score withheld pending human review; original uploads and separate OCR text are preserved."
        : reason === "ocr_file_too_large" || reason === "ocr_unavailable" || reason === "ocr_failed"
          ? "OCR could not reliably process every scan. Score withheld pending human review; original uploads are preserved."
          : result.status === "needs_review" ? "AI report needs an examiner review." : "Marked against the submitted paper and saved course material.";
      finishGrading({ content: result.report || "The examiner's report is unavailable.", score: result.score == null ? null : Number(result.score), total: Number(result.total_marks), note: reviewNote });
      return;
    }
    if (result?.status === "failed") {
      $("#ex-grade-status").textContent = "Your submission is safely stored; automatic marking needs a retry.";
      $("#ex-grade-progress").style.width = "100%";
      $("#ex-grade-result").hidden = true;
      $("#ex-retry-mark").hidden = false;
      $("#ex-close").hidden = false;
      return;
    }
    $("#ex-grade-result").hidden = true;
    $("#ex-retry-mark").hidden = true;
    $("#ex-close").hidden = true;
    $("#ex-grade-status").textContent = "Submission received. Fire Counsel Ai is preparing the examiner's report…";
    $("#ex-grade-progress").style.width = "62%";
    await pollServerResult();
  }

  async function pollServerResult() {
    const deadline = Date.now() + RESULT_WAIT_MS;
    while (Date.now() < deadline && serverMode && serverExam) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      try {
        const data = await examApi(`/${serverExam.id}`);
        updateServerClock(data.server_time);
        applyServerExam(data.exam);
        const result = serverExam.session?.result;
        if (result && ["marked", "needs_review", "failed"].includes(result.status)) return enterServerResult();
      } catch { /* retain the receipt and retry during the current report wait */ }
    }
    $("#ex-grade-status").textContent = "Your submission is saved. The examiner's report is still processing; you can return later and reopen this paper.";
    $("#ex-close").hidden = false;
  }

  function redirectToExamSignIn() {
    // Preserve only the supported, validated launch handle across Google sign-in.
    // Never put an auth token, exam contents or answer key in the URL.
    const query = new URLSearchParams(location.search);
    const target = new URL("./examiner", location.href);
    const invite = query.get("invite");
    const messageId = query.get("message_id");
    const examId = query.get("exam_id");
    const create = query.get("create");
    const from = query.get("from");
    if (invite && /^[A-Za-z0-9_-]{40,48}$/.test(invite)) target.searchParams.set("invite", invite);
    else if (messageId && /^\d{1,18}$/.test(messageId)) target.searchParams.set("message_id", messageId);
    else if (examId && /^[0-9a-f-]{36}$/i.test(examId)) target.searchParams.set("exam_id", examId);
    else if (create === "1" || create === "true") target.searchParams.set("create", "1");
    if (from === "student") target.searchParams.set("from", "student");
    const next = `${target.pathname.split("/").filter(Boolean).at(-1) || "examiner"}${target.search}`;
    const signIn = new URL("./auth", location.href);
    signIn.searchParams.set("next", next);
    location.replace(signIn.href);
  }

  const INVITATION_TITLES = {
    INVITATION_NOT_FOUND: "This invitation link is not valid",
    INVITATION_EMAIL_MISMATCH: "This invitation is for another account",
    INVITATION_EXPIRED: "This invitation has expired",
    INVITATION_ALREADY_USED: "This invitation was already used"
  };

  // The signed-in Firebase email, read only for display on the invitation error screen.
  async function signedInEmail() {
    try {
      const auth = await import("./firebase/auth-client.mjs");
      return auth.firebaseAuth.currentUser?.email || "";
    } catch { return ""; }
  }

  // Sign out of the wrong account, then return to this same invitation link after sign-in.
  async function switchInvitationAccount(token) {
    const auth = await import("./firebase/auth-client.mjs");
    await auth.signOut(auth.firebaseAuth);
    const next = new URL("./examiner", location.href);
    if (token && /^[A-Za-z0-9_-]{40,48}$/.test(token)) next.searchParams.set("invite", token);
    const signIn = new URL("./auth", location.href);
    signIn.searchParams.set("next", `${next.pathname.split("/").filter(Boolean).at(-1)}${next.search}`);
    location.replace(signIn.href);
  }

  // Host review screen before the start: saved paper, editable title and candidate instructions.
  function renderSetup() {
    const format = serverExam.format || {};
    $("#ex-top-title").textContent = packet.title;
    $("#ex-setup-title").value = serverExam.title || "";
    $("#ex-setup-instructions").value = serverExam.instructions || "";
    const setupSub = $("#ex-setup-sub");
    if (setupSub) setupSub.textContent = [serverExam.course || "General law examination", serverExam.institution || "Fire Counsel Ai"].join(" · ");
    const setupPreview = $("#ex-setup-instructions-preview");
    if (setupPreview) setupPreview.textContent = serverExam.instructions || format.instructions || "No candidate instructions have been added yet.";
    setTopProgress(durationClock(format.duration_seconds || 7200));
    $("#ex-setup-facts").innerHTML = [
      fact("Institution", serverExam.institution || "Fire Counsel Ai"),
      fact("Course", serverExam.course || "General law examination"),
      fact("Duration", `${Math.ceil(Number(format.duration_seconds || 7200) / 60)} minutes`),
      fact("Total marks", String(format.total_marks || 0)),
      fact("Available questions", String(format.question_count || (serverExam.questions || []).length)),
      fact("Questions to answer", String(format.answer_count || 1))
    ].join("");
    $("#ex-setup-questions").innerHTML = (serverExam.questions || []).map(question => `
      <li><span class="ex-qno">${question.number}</span><span>${escapeHTML(question.text)}</span><span class="ex-qmarks">${question.marks} mark${question.marks === 1 ? "" : "s"}${question.required ? " · required" : ""}</span></li>`).join("");
    void renderParticipants();
  }

  function renderHostWait() {
    const host = Boolean(serverExam?.is_host);
    if (packet) $("#ex-top-title").textContent = packet.title;
    const { total: totalMinutes, writing: writingMinutes } = timePlan();
    $("#ex-host-wait-note").textContent = host
      ? `Students cannot enter until you start the examination. Starting it sets the official clock on the server: ${writingMinutes} minutes to write (handwritten pages can be added at any time), closing at ${totalMinutes} minutes.`
      : "The host has not started this examination yet. The official clock starts when the host starts it. Check again in a moment.";
    $("#ex-host-start").hidden = !host;
  }

  async function bootServerExam({ messageId = null, invitationToken = null, examId = null } = {}) {
    serverMode = true;
    try {
      let id = examId;
      if (invitationToken) {
        const accepted = await examApi("/invitations/accept", "POST", { token: invitationToken });
        id = accepted.exam_id;
        history.replaceState(null, "", `${location.pathname}?exam_id=${encodeURIComponent(id)}`);
      } else if (messageId) {
        const created = await examApi("/from-ai-message", "POST", { message_id: messageId });
        id = created.exam.id;
      }
      if (!id) throw new Error("Open a valid examination invitation link or return to Fire Counsel Ai.");
      const data = await examApi(`/${id}`);
      updateServerClock(data.server_time);
      applyServerExam(data.exam);
      renderBriefing();
      // A synchronized exam is not open until its host starts it; no one writes before that.
      if (serverExam.synchronized && !serverExam.schedule) {
        if (serverExam.is_host) {
          renderSetup();
          show("setup");
        } else {
          renderHostWait();
          show("hostWait");
        }
        return;
      }
      if (serverExam.session.status === "instructions") {
        renderInvitation();
        show("invitation");
      } else if (serverExam.session.status === "selecting") {
        renderSelection();
        show("selection");
        startSelectionClock();
      } else if (serverExam.session.status === "in_progress") {
        applySelectedQuestions();
        run = { startedAt: Date.parse(serverExam.session.started_at) || Date.now(), endsAt: Date.parse(serverExam.session.deadline_at), done: false, timeUp: false };
        beginExam(true);
        tickClock();
      } else if (["submitted", "marking", "marked"].includes(serverExam.session.status)) {
        await enterServerResult();
      } else {
        show("result");
        $("#ex-grade-status").textContent = "This examination session has expired.";
        $("#ex-grade-result").hidden = true;
        $("#ex-close").hidden = false;
      }
    } catch (error) {
      if (error?.status === 401 || error?.code === "auth/google-sign-in-required"
          || /Sign in with Firebase Auth before managing your account/i.test(error?.message || "")) {
        redirectToExamSignIn();
        return;
      }
      show("waiting");
      const heading = $("#ex-waiting h1");
      const schemaError = error?.code === "EXAM_SCHEMA_NOT_READY" || error?.code === "EXAM_SCHEMA_OUTDATED";
      const invitationError = String(error?.code || "").startsWith("INVITATION_");
      if (heading) heading.textContent = schemaError ? "Exam Hall setup needed" : invitationError ? (INVITATION_TITLES[error.code] || "Invitation could not be opened") : "Examination could not be opened";
      $("#ex-waiting-note").textContent = error.message || "This paper could not be opened. Return to Fire Counsel Ai and try again.";
      // An invitation problem is fixed on this page (switch account, ask for a new link), not in the AI chat.
      const goButton = $("#ex-waiting .ex-btn-go");
      if (goButton) goButton.hidden = invitationError;
      const switchButton = $("#ex-invite-switch");
      if (switchButton) {
        switchButton.hidden = error?.code !== "INVITATION_EMAIL_MISMATCH";
        switchButton.onclick = () => switchInvitationAccount(invitationToken);
      }
      const accountLine = $("#ex-waiting-account");
      if (accountLine) {
        const email = invitationError ? await signedInEmail() : "";
        accountLine.hidden = !email;
        accountLine.textContent = email ? `Signed in as ${email}.` : "";
      }
    }
  }

  // The server may be closing this script at the same moment; its receipt is
  // ready a second or two later.
  async function sendSubmission() {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await examApi(`/${serverExam.id}/submit`, "POST", { confirm_incomplete: true });
      } catch (error) {
        if (!["EXAM_DEADLINE_PASSED", "SUBMISSION_CONFLICT"].includes(error?.code) || attempt >= 4) throw error;
        await new Promise(resolve => setTimeout(resolve, 1_500));
      }
    }
  }

  async function submitServerExam() {
    const button = $("#ex-confirm-go");
    button.disabled = true;
    try {
      // While writing is open, the latest words must reach the server first.
      // Once it has closed nothing more can be saved, and what the server
      // already holds is exactly what is submitted.
      if (examWindow().writable && !(await saveEverything()) && examWindow().writable) {
        closeConfirm();
        toast(refused.size ? "One answer was not accepted by the server. Correct it, then submit again."
          : `Your latest answer is not saved yet: ${saveError?.message || "the connection was interrupted."} Try submitting again in a moment.`);
        return;
      }
      closeConfirm();
      const response = await sendSubmission();
      const submission = response.submission;
      if (submission?.receipt_code) {
        $("#ex-receipt").hidden = false;
        $("#ex-receipt").textContent = `Receipt ${submission.receipt_code} · submitted ${new Date(submission.submitted_at).toLocaleString()}`;
      }
      run && (run.done = true);
      clearInterval(timerId);
      timerId = null;
      clearTimeout(saveTimer);
      unsaved.clear();
      cancelSpeech();
      show("result");
      $("#ex-grade-result").hidden = true;
      $("#ex-retry-mark").hidden = true;
      $("#ex-close").hidden = true;
      $("#ex-grade-status").textContent = "Your answers and any uploaded scans are safely submitted. Opening the Examination Marking Centre…";
      const attemptId = response.attempt_id || submission?.session_id || serverExam?.session?.id;
      if (!UUID_RE.test(String(attemptId || ""))) throw new Error("The saved submission receipt is missing a valid examination session ID. Your answers remain safely stored; reopen this examination to continue.");
      // Results are keyed by the student's session/attempt ID, never the exam ID.
      window.location.assign("/exam-results/" + encodeURIComponent(attemptId));
      return;
    } catch (error) {
      toast(error.message);
      show("exam");
    } finally { button.disabled = false; }
  }

  function gradeSubmission() {
    return submitServerExam();
  }

  function finishGrading(result) {
    $("#ex-grade-progress").style.width = "100%";
    $("#ex-grade-status").textContent = "Examiner's report ready";
    $("#ex-grade-result").hidden = false;
    $("#ex-close").hidden = false;
    $("#ex-score").textContent = result.score == null ? "—" : `${result.score} / ${result.total}`;
    $("#ex-score-note").textContent = result.note;
    $("#ex-feedback").innerHTML = renderMarkdown(result.content);
    $("#ex-remark").textContent = "AI-assisted feedback is advisory. Please review any legal authorities cited before relying on them.";
    $("#ex-retry-mark").hidden = true;
    const script = result.score != null
      ? `Your script has been marked. Score ${result.score} out of ${result.total}. Read the examiner's feedback and advice, then close the section.`
      : "Your examiner's report is ready. Read the feedback and advice, then close the section.";
    speak(script);
  }

  async function retryMarking() {
    $("#ex-retry-mark").disabled = true;
    try {
      await examApi(`/${serverExam.id}/retry-marking`, "POST", {});
      $("#ex-retry-mark").hidden = true;
      $("#ex-close").hidden = true;
      $("#ex-grade-status").textContent = "Your saved submission is queued for marking again…";
      await pollServerResult();
    } catch (error) { toast(error.message); }
    finally { $("#ex-retry-mark").disabled = false; }
  }

  function closeSection() {
    cancelSpeech();
    packet = null;
    serverExam = null;
    run = null;
    answers = [];
    clearExaminerPacket();
    uploads.forEach(item => item.preview && URL.revokeObjectURL(item.preview));
    location.href = isFromStudentDashboard() ? "./student-workspace" : "./ai";
  }

  function openCreateView() {
    serverMode = true;
    setTopProgress("");
    const topTitle = $("#ex-top-title");
    if (topTitle) topTitle.textContent = "Create examination";
    const statusNode = $("#ex-create-status");
    if (statusNode) { statusNode.hidden = true; statusNode.textContent = ""; delete statusNode.dataset.kind; }
    show("create");
    void loadSavedExamsForHall();
  }

  function renderSavedExamRows(exams) {
    const fromSuffix = isFromStudentDashboard() ? "&from=student" : "";
    return exams.map(item => {
      const status = String(item.session_status || item.status || "ready").replaceAll("_", " ");
      const when = item.created_at ? new Date(item.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
      const href = `./examiner.html?exam_id=${encodeURIComponent(item.id)}${fromSuffix}`;
      const actionLabel = ["in_progress", "selecting"].includes(status) ? "Resume in Exam Hall" : ["marked", "submitted", "marking"].includes(status) ? "View in Exam Hall" : "Open in Exam Hall";
      // History rows read like the home card: course, "Objective · 10 questions",
      // and the score (8/10) in orange at the right.
      const heading = item.course || item.title || "Examination";
      const typeLabel = item.examination_type || "Theory";
      const count = Number(item.question_count) || 0;
      const subline = `${typeLabel}${count ? ` · ${count} questions` : ` · ${item.duration_minutes || 60} mins`}${when ? ` · ${when}` : ""}`;
      const score = item.score != null ? `${Math.round(Number(item.score))}/${Math.round(Number(item.total_marks) || 100)}` : "";
      return `<article class="ex-saved-item">
        <div class="ex-saved-meta">
          <strong>${escapeHTML(heading)}</strong>
          <small>${escapeHTML(subline)}</small>
          ${score ? `<span class="ex-history-score">${escapeHTML(score)}</span>` : ""}
          <span class="ex-saved-pill">${escapeHTML(status)}</span>
        </div>
        <a class="ex-btn ex-btn-go" href="${escapeHTML(href)}">${escapeHTML(actionLabel)} →</a>
        <button type="button" class="ex-btn ex-btn-danger" data-exam-delete="${escapeHTML(item.id)}" data-exam-host="${item.is_host ? "1" : ""}" data-exam-title="${escapeHTML(item.title || "Examination")}" aria-label="Delete ${escapeHTML(item.is_host ? "examination" : "my take of this examination")}">Delete</button>
      </article>`;
    }).join("");
  }

  async function loadSavedExamsForHall() {
    try {
      const data = await examApi("/mine");
      const exams = Array.isArray(data?.exams) ? data.exams : [];
      const html = exams.length ? renderSavedExamRows(exams) : "";
      const waitSection = $("#ex-saved-exams-section");
      const waitList = $("#ex-saved-exams-list");
      if (waitSection && waitList) {
        waitList.innerHTML = html;
        waitSection.hidden = !exams.length;
      }
      const createSection = $("#ex-create-saved-section");
      const createList = $("#ex-create-saved-list");
      if (createSection && createList) {
        createList.innerHTML = html;
        createSection.hidden = !exams.length;
      }
    } catch {
      // Unauthenticated or isolated browser previews keep the clean waiting hall.
    }
  }

  // Students can delete an examination (host) or their own take (invited
  // candidate), and clear their whole Exam Hall history, at any time. The
  // server scopes the deletion; the confirm text says which one will happen.
  async function deleteSavedExam(button) {
    const id = button.dataset.examDelete;
    if (!id || button.disabled) return;
    const title = button.dataset.examTitle || "this examination";
    const message = button.dataset.examHost
      ? `Delete "${title}"? This removes the examination and every student's take on it. This cannot be undone.`
      : `Delete your take of "${title}"? The examination itself stays for its setter. This cannot be undone.`;
    if (!window.confirm(message)) return;
    button.disabled = true;
    try {
      await examApi(`/${id}`, "DELETE");
      await loadSavedExamsForHall();
    } catch (error) {
      button.disabled = false;
      toast(error.message || "Could not delete that examination. Please try again.");
    }
  }

  async function clearExamHistory() {
    if (!window.confirm("Delete ALL your examination history? Every examination you set and every take you made in the Exam Hall will be removed. This cannot be undone.")) return;
    try {
      await examApi("/mine/history", "DELETE");
      await loadSavedExamsForHall();
      toast("Your exam history has been cleared.");
    } catch (error) {
      toast(error.message || "Could not clear your exam history. Please try again.");
    }
  }

  document.addEventListener("click", (event) => {
    const deleteButton = event.target.closest?.("[data-exam-delete]");
    if (deleteButton) { void deleteSavedExam(deleteButton); return; }
    if (event.target.closest?.("[data-exam-clear-history]")) void clearExamHistory();
  });

  async function submitCreateExam(event) {
    event.preventDefault();
    const button = $("#ex-create-submit");
    const statusNode = $("#ex-create-status");
    const courseSelect = $("#ex-create-course");
    const customCourse = $("#ex-create-custom-course");
    const chosenCourse = courseSelect?.value === "__custom__"
      ? String(customCourse?.value || "").trim()
      : String(courseSelect?.value || "").trim();
    const title = String($("#ex-create-title")?.value || "").trim();
    const topics = String($("#ex-create-topics")?.value || "").trim();
    const authorities = String($("#ex-create-authorities")?.value || "").trim();
    const studyNotes = String($("#ex-create-notes")?.value || "").trim();
    // Text read from the student's uploaded PDF/photos (PyMuPDF/OCR), the
    // source mode chosen on the home cards, and their own marking scheme.
    const sourceText = String($("#ex-create-source-text")?.value || "").trim();
    const markingScheme = String($("#ex-create-marking-scheme")?.value || "").trim();
    const sourceMode = String($("#ex-create-source-mode")?.value || "ai").trim().toLowerCase();
    const questionCount = Math.min(15, Math.max(1, Math.floor(Number($("#ex-create-count")?.value) || 5)));
    const questionType = String($("#ex-create-type")?.value || "essay");
    const durationMinutes = Math.min(180, Math.max(2, Math.round(Number($("#ex-create-duration")?.value) || 60)));
    const totalMarks = Math.min(200, Math.max(10, Math.round(Number($("#ex-create-marks")?.value) || 100)));
    const instructions = String($("#ex-create-instructions")?.value || "").trim();
    const synchronized = String($("#ex-create-mode")?.value || "individual") === "hosted";

    if (!chosenCourse && !title && !topics && studyNotes.length < 5 && sourceText.length < 5) {
      if (statusNode) {
        statusNode.hidden = false;
        statusNode.dataset.kind = "error";
        statusNode.textContent = "Enter a course, topic, or syllabus notes so Victorious AI can create your examination.";
      }
      return;
    }

    button.disabled = true;
    if (statusNode) {
      statusNode.hidden = false;
      delete statusNode.dataset.kind;
      statusNode.textContent = "Victorious AI is generating your examination questions and marking rubrics…";
    }
    try {
      const created = await examApi("/create-with-ai", "POST", {
        courseName: chosenCourse || "Nigerian Law",
        title,
        topics,
        authorities,
        studyNotes,
        sourceText,
        markingScheme,
        sourceMode: ["upload", "past", "hybrid"].includes(sourceMode) ? sourceMode : "ai",
        questionCount,
        questionType,
        durationMinutes,
        totalMarks,
        instructions,
        synchronized
      });
      if (!created?.exam?.id) throw new Error("The examination could not be created. Please try again.");
      if (statusNode) statusNode.textContent = "Examination saved — opening the built-in Examination Hall…";
      const suffix = isFromStudentDashboard() ? "&from=student" : "";
      history.replaceState(null, "", `${location.pathname}?exam_id=${encodeURIComponent(created.exam.id)}${suffix}`);
      serverMode = true;
      updateServerClock(created.server_time);
      applyServerExam(created.exam);
      renderBriefing();
      if (serverExam.synchronized && !serverExam.schedule) {
        if (serverExam.is_host) {
          renderSetup();
          show("setup");
        } else {
          renderHostWait();
          show("hostWait");
        }
      } else {
        renderInvitation();
        show("invitation");
      }
    } catch (error) {
      if (error?.status === 401 || error?.code === "auth/google-sign-in-required"
          || /Sign in with Firebase Auth before managing your account/i.test(error?.message || "")) {
        redirectToExamSignIn();
        return;
      }
      if (statusNode) {
        statusNode.hidden = false;
        statusNode.dataset.kind = "error";
        statusNode.textContent = error?.message || "Victorious AI could not create this examination right now. Please try again.";
      }
    } finally {
      button.disabled = false;
    }
  }

  // --------------------------------------------------------------- voice
  function updateVoiceUi() {
    const pref = readVoicePref();
    const toggle = $("#ex-voice-toggle");
    toggle.dataset.muted = String(pref.muted);
    toggle.setAttribute("aria-label", pref.muted ? "Unmute voice prompts" : "Mute voice prompts");
    const chip = $("#ex-voice-open");
    chip.dataset.muted = String(pref.muted);
    $("#ex-voice-engine-label").textContent = pref.muted ? "Voice muted" : pref.engine === "kokoro" ? "Kokoro voice" : "Device voice";
    $("#ex-engine-web").checked = pref.engine === "web";
    $("#ex-engine-kokoro").checked = pref.engine === "kokoro";
    $("#ex-voice-mute").checked = pref.muted;
  }

  function wireVoice() {
    setVoiceEvents({
      onState: text => {
        $("#ex-voice-status").textContent = text;
        if (state === "briefing") {
          const note = $("#ex-brief-voice");
          note.dataset.state = "live";
          note.textContent = text;
        }
      },
      onFallback: error => {
        console.warn("Kokoro voice unavailable, using the device voice:", error);
        toast("Kokoro voice unavailable — using your device voice.");
        $("#ex-voice-status").textContent = "Kokoro could not load — using the device voice instead.";
      }
    });

    $("#ex-voice-toggle").addEventListener("click", () => {
      const pref = saveVoicePref({ muted: !readVoicePref().muted });
      if (pref.muted) cancelSpeech();
      updateVoiceUi();
      toast(pref.muted ? "Voice muted." : "Voice on.");
    });

    $("#ex-voice-open").addEventListener("click", () => {
      // The chip lives inside the menu drawer; close it so the sheet is not
      // opened behind it.
      const drawer = $("#ex-home-drawer");
      if (drawer) drawer.hidden = true;
      $("#ex-home-menu")?.setAttribute("aria-expanded", "false");
      updateVoiceUi();
      $("#ex-voice-status").textContent = webSpeechSupported() ? "Device voice ready." : "This browser has no device voice.";
      $("#ex-voice-sheet").hidden = false;
    });

    $("#ex-voice-close").addEventListener("click", () => { $("#ex-voice-sheet").hidden = true; });

    $("#ex-engine-web").addEventListener("change", () => {
      saveVoicePref({ engine: "web" });
      updateVoiceUi();
      $("#ex-voice-status").textContent = "Using your device's built-in voice — free and unlimited.";
    });

    $("#ex-engine-kokoro").addEventListener("change", () => {
      saveVoicePref({ engine: "kokoro" });
      updateVoiceUi();
      $("#ex-voice-status").textContent = kokoroReady() ? "Kokoro natural voice ready." : "Kokoro will download its voice model on first use (about 100 MB), then run offline.";
      prepareKokoro().catch(error => {
        console.warn(error);
        $("#ex-voice-status").textContent = "Kokoro could not be downloaded here — the device voice will be used.";
      });
    });

    $("#ex-voice-mute").addEventListener("change", event => {
      saveVoicePref({ muted: event.target.checked });
      if (event.target.checked) cancelSpeech();
      updateVoiceUi();
    });

    $("#ex-voice-test").addEventListener("click", () => {
      speak("This is your Examiner speaking. I will read your instructions, tell you when to start, and announce when your time is up.");
    });
  }

  // --------------------------------------------------------------- boot
  function wireEvents() {
    $("#ex-open-create")?.addEventListener("click", () => openCreateView());
    $("#ex-top-create")?.addEventListener("click", () => openCreateView());
    $("#ex-create-cancel")?.addEventListener("click", () => {
      setTopProgress("");
      const topTitle = $("#ex-top-title");
      if (topTitle) topTitle.textContent = "Voice-guided examination hall";
      history.replaceState(null, "", isFromStudentDashboard() ? "./examiner.html?from=student" : "./examiner");
      show("waiting");
      void loadSavedExamsForHall();
    });
    $("#ex-create-course")?.addEventListener("change", () => {
      const isCustom = $("#ex-create-course").value === "__custom__";
      const customWrap = $("#ex-create-custom-wrap");
      const titleWrap = $("#ex-create-title-wrap");
      if (customWrap) customWrap.hidden = !isCustom;
      if (titleWrap) titleWrap.classList.toggle("ex-create-span-2", !isCustom);
    });
    $("#ex-create-form")?.addEventListener("submit", submitCreateExam);

    $("#ex-invite-form").addEventListener("submit", async event => {
      event.preventDefault();
      const emails = $("#ex-invite-emails").value.split(/[;,\s]+/).map(value => value.trim()).filter(Boolean);
      const button = $("#ex-invite-form button[type=submit]");
      button.disabled = true;
      try {
        const data = await examApi(`/${serverExam.id}/invitations`, "POST", { emails });
        const links = $("#ex-invite-links");
        links.hidden = false;
        links.innerHTML = `<p class="ex-footnote">A new link replaces the earlier link for that email; the earlier link stops working.</p>` + data.invitations.map(item => {
          const href = new URL(item.invite_path, location.href).href;
          return `<div class="ex-invite-link"><strong>${escapeHTML(item.invitee_email)}</strong> <button class="ex-btn" type="button" data-reinvite="${escapeHTML(item.invitee_email)}">New link</button><br><a href="${escapeHTML(href)}">${escapeHTML(href)}</a></div>`;
        }).join("") + (data.already_accepted?.length ? `<p class="ex-footnote">Already accepted, so their place is unchanged: ${data.already_accepted.map(escapeHTML).join(", ")}.</p>` : "");
        for (const item of data.invitations) {
          if (item?.invitee_email && !invitedEmails.includes(item.invitee_email)) invitedEmails.push(item.invitee_email);
        }
        void renderParticipants();
        toast("Single-use invitation links created. Share each link with the invited email account.");
      } catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    });

    $("#ex-invite-links").addEventListener("click", event => {
      const button = event.target.closest("[data-reinvite]");
      if (!button) return;
      $("#ex-invite-emails").value = button.dataset.reinvite || "";
      $("#ex-invite-form").requestSubmit();
    });

    $("#ex-review-instructions").addEventListener("click", () => {
      renderBriefing();
      show("briefing");
      announceBriefing();
    });

    async function startHostedExam(button) {
      button.disabled = true;
      try {
        await examApi(`/${serverExam.id}/host-start`, "POST", {});
        await bootServerExam({ examId: serverExam.id });
      } catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    }
    $("#ex-host-start").addEventListener("click", event => startHostedExam(event.currentTarget));
    $("#ex-setup-start").addEventListener("click", event => startHostedExam(event.currentTarget));
    $("#ex-setup-form").addEventListener("submit", async event => {
      event.preventDefault();
      const button = $("#ex-setup-form button[type=submit]");
      button.disabled = true;
      try {
        const saved = await examApi(`/${serverExam.id}/details`, "PUT", { title: $("#ex-setup-title").value, instructions: $("#ex-setup-instructions").value });
        applyServerExam(saved.exam);
        renderSetup();
        toast("Details saved.");
      } catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    });
    $("#ex-setup-invite").addEventListener("click", () => { renderInvitation(); show("invitation"); });
    $("#ex-brief-invite").addEventListener("click", () => { renderInvitation(); show("invitation"); });
    $("#ex-invite-back").addEventListener("click", () => { renderSetup(); show("setup"); });
    $("#ex-host-recheck").addEventListener("click", () => { if (serverExam) bootServerExam({ examId: serverExam.id }); });

    $("#ex-start").addEventListener("click", async () => {
      if (!serverMode) return;
      const button = $("#ex-start");
      button.disabled = true;
      try {
        const acknowledged = await examApi(`/${serverExam.id}/acknowledge`, "POST", {});
        applyServerExam(acknowledged.exam);
        renderLaunch();
        show("launch");
      } catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    });

    $("#ex-launch-confirm").addEventListener("click", async () => {
      const button = $("#ex-launch-confirm");
      button.disabled = true;
      try {
        const launched = await examApi(`/${serverExam.id}/launch`, "POST", {});
        updateServerClock(launched.server_time);
        applyServerExam(launched.exam);
        selectedQuestionIds = new Set(serverExam.session.selected_question_ids || []);
        renderSelection();
        show("selection");
        startSelectionClock();
        const { required_question_number: requiredNumber, answer_count: answerCount, question_count: questionCount } = serverExam.format;
        const choice = answerCount >= questionCount ? "Answer every question on this paper."
          : requiredNumber == null ? `Choose any ${answerCount} questions.`
            : `Choose Question ${requiredNumber} and ${answerCount - 1} other question${answerCount === 2 ? "" : "s"}.`;
        speak(`${choice} Your official examination clock is now running.`);
      } catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    });

    $("#ex-selection-list").addEventListener("change", event => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "checkbox") return;
      const question = packet?.questions.find(item => item.id === input.value);
      if (question?.required) { input.checked = true; return; }
      if (input.checked) selectedQuestionIds.add(input.value);
      else selectedQuestionIds.delete(input.value);
      const max = Number(serverExam?.format?.answer_count || 1);
      if (selectedQuestionIds.size > max) {
        selectedQuestionIds.delete(input.value);
        input.checked = false;
        toast(`Select exactly ${max} questions.`);
      }
      updateSelectionCount();
    });

    $("#ex-selection-confirm").addEventListener("click", async () => {
      const button = $("#ex-selection-confirm");
      button.disabled = true;
      try {
        const result = await examApi(`/${serverExam.id}/selection`, "PUT", { question_ids: [...selectedQuestionIds] });
        applyServerExam(result.exam);
        applySelectedQuestions();
        run = { startedAt: Date.parse(serverExam.session.started_at) || Date.now(), endsAt: Date.parse(serverExam.session.deadline_at), done: false, timeUp: false };
        beginExam(false);
      } catch (error) {
        toast(error.message);
        button.disabled = selectedQuestionIds.size !== Number(serverExam?.format?.answer_count || 1);
      }
    });

    $("#ex-review-return").addEventListener("click", () => { show("exam"); renderQuestion(); });
    $("#ex-review-submit").addEventListener("click", confirmSubmit);
    $("#ex-review-list").addEventListener("click", event => {
      const button = event.target.closest("[data-review-question]");
      if (!button) return;
      qi = Number(button.dataset.reviewQuestion);
      show("exam");
      renderQuestion();
    });

    $("#ex-prev").addEventListener("click", goPrev);
    $("#ex-next").addEventListener("click", goNext);
    $("#ex-save").addEventListener("click", async () => {
      if (await saveEverything()) toast("Answer saved.");
      else if (examWindow().writable && !refused.size) toast("Not saved yet. Fire Counsel Ai keeps trying — keep this page open.");
    });
    $("#ex-submit").addEventListener("click", renderReview);
    $("#ex-confirm-keep").addEventListener("click", closeConfirm);
    $("#ex-confirm-go").addEventListener("click", gradeSubmission);
    $("#ex-close").addEventListener("click", closeSection);
    $("#ex-retry-mark").addEventListener("click", retryMarking);

    $(".ex-toolbar")?.addEventListener("click", event => {
      const button = event.target.closest("[data-cmd]");
      if (!button) return;
      editor.focus();
      document.execCommand(button.dataset.cmd, false, null);
      editorTouched = true;
      storeCurrentAnswer();
      scheduleSave();
      updateWordCount();
    });

    editor.addEventListener("input", () => {
      editorTouched = true;
      storeCurrentAnswer();
      scheduleSave();
      updateWordCount();
      updateProgress();
    });

    $("#ex-paper-options").addEventListener("change", event => {
      if (event.target.name !== "ex-mcq") return;
      answers[qi] = Number(event.target.value);
      persistAnswers();
      updateProgress();
    });

    $("#ex-upload-input").addEventListener("change", async event => {
      try { await addFiles(event.target.files); }
      finally { event.target.value = ""; }
    });
    $("#ex-camera-input").addEventListener("change", async event => {
      try { await addFiles(event.target.files, { fromCamera: true }); }
      finally { event.target.value = ""; }
    });
    uploadsHolder.addEventListener("click", async event => {
      const move = event.target.closest("[data-move-upload]");
      if (move) {
        await moveUpload(Number(move.dataset.moveUpload), Number(move.dataset.direction));
        return;
      }
      const button = event.target.closest("[data-remove-upload]");
      if (!button) return;
      const index = Number(button.dataset.removeUpload);
      const removed = uploads[index];
      if (serverMode && removed?.id) {
        try { await examApi(`/${serverExam.id}/uploads/${removed.id}`, "DELETE"); }
        catch (error) { toast(`Could not remove upload: ${error.message}`); return; }
      }
      uploads.splice(index, 1);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      uploads.filter(item => item.question_id === removed?.question_id)
        .sort((a, b) => Number(a.page_number || 0) - Number(b.page_number || 0))
        .forEach((item, pageIndex) => { item.page_number = pageIndex + 1; });
      renderUploads();
    });

    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      if (!$("#ex-confirm").hidden) closeConfirm();
      else if (!$("#ex-voice-sheet").hidden) $("#ex-voice-sheet").hidden = true;
    });

    // Phones may close a hidden page without warning, so save on the way out.
    document.addEventListener("visibilitychange", () => {
      if (!["exam", "review"].includes(state)) return;
      if (document.visibilityState === "hidden") { storeCurrentAnswer(); persistAnswers(); } else tickClock();
    });
    window.addEventListener("online", () => { if (unsaved.size) void flushAnswers(); });
    window.addEventListener("beforeunload", event => {
      if (!["exam", "review"].includes(state)) return;
      storeCurrentAnswer();
      persistAnswers();
      // The browser asks "Leave site?" only while an answer is still unsaved.
      if (unsaved.size) event.preventDefault();
    });
  }

  function boot() {
    wireVoice();
    wireEvents();
    updateVoiceUi();
    const params = new URLSearchParams(location.search);
    const messageId = params.get("message_id");
    const invitationToken = params.get("invite");
    const examId = params.get("exam_id");
    const createParam = params.get("create");
    if (isFromStudentDashboard()) {
      const back = $("#ex-back");
      if (back) {
        back.setAttribute("href", "./student-workspace");
        back.setAttribute("aria-label", "Back to Student Dashboard");
      }
      const closeBtn = $("#ex-close");
      if (closeBtn) closeBtn.textContent = "Close section & return to Student Dashboard";
    }
    if (invitationToken && /^[A-Za-z0-9_-]{40,48}$/.test(invitationToken)) {
      void bootServerExam({ invitationToken });
      return;
    }
    if (messageId && /^\d{1,18}$/.test(messageId)) {
      void bootServerExam({ messageId });
      return;
    }
    if (examId && /^[0-9a-f-]{36}$/i.test(examId)) {
      void bootServerExam({ examId });
      return;
    }
    if (createParam === "1" || createParam === "true") {
      openCreateView();
      return;
    }
    show("waiting");
    void loadSavedExamsForHall();
  }

  boot();
}
