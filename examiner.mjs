// FIRE COUNSEL EXAMINER (examiner.html) — the voice-guided theory exam hall.
//
// Fire Counsel AI sets the paper (course, questions, marks, time, instructions)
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
if (document.querySelector("#ex-briefing")) initExaminer();

function initExaminer() {
  const views = {
    waiting: $("#ex-waiting"),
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
  let answerSaveChain = Promise.resolve();
  let answerSaveError = null;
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

  function show(name) {
    state = name;
    for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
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

  function persistAnswers() {
    if (!serverMode || !packet) return;
    const question = packet.questions[qi];
    if (!question?.id || !serverExam?.session?.id) return;
    const payload = { answer_text: question.type === "mcq" ? "" : String(editor.innerText || ""), selected_option: question.type === "mcq" ? answers[qi] : null };
    setAutosave("saving");
    answerSaveChain = answerSaveChain.catch(() => {}).then(async () => {
      await examApi(`/${serverExam.id}/answers/${question.id}`, "PUT", payload);
      savedQuestionIds.add(question.id);
      answerSaveError = null;
      setAutosave("saved");
    }).catch(error => {
      answerSaveError = error;
      setAutosave("error");
      toast(`Answer not saved: ${error.message}`);
    });
  }

  function scheduleSave() {
    setAutosave("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistAnswers, 450);
  }

  function setAutosave(mode) {
    const box = $("#ex-autosave");
    box.dataset.state = mode === "saving" ? "saving" : mode === "error" ? "error" : "idle";
    $("#ex-autosave-text").textContent = mode === "saving" ? "Saving…" : mode === "error" ? "Save failed" : mode === "saved" ? "Saved" : "Auto save on";
  }

  // ------------------------------------------------------------- briefing
  function renderInvitation() {
    const format = serverExam.format;
    $("#ex-top-title").textContent = "Examination invitation";
    setTopProgress(durationClock(format.duration_seconds));
    const inviteSub = $("#ex-invite-sub");
    if (inviteSub) inviteSub.textContent = [serverExam.institution || "Fire Counsel", serverExam.examination_type || "Theory"].join(" · ");
    $("#ex-invite-title").textContent = packet.title;
    $("#ex-invite-facts").innerHTML = [
      fact("Institution", serverExam.institution || "Fire Counsel"),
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
      fact("Institution", serverExam.institution || "Fire Counsel"),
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
      fact("Institution", serverExam.institution || "Fire Counsel"),
      fact("Course", packet.course || "General law examination"),
      fact("Duration", `${packet.minutes} minutes`),
      fact("Total marks", String(packet.totalMarks)),
      fact("Available questions", String(format.question_count ?? packet.questions.length)),
      fact("Questions to answer", String(format.answer_count ?? packet.questions.length))
    ].join("");
    $("#ex-brief-instructions").textContent = packet.instructions;
    $("#ex-brief-questions").innerHTML = packet.questions.map((question, index) => `
      <li><span class="ex-qno">${index + 1}</span><span>${escapeHTML(question.question)}</span><span class="ex-qmarks">${question.marks} mark${question.marks === 1 ? "" : "s"}</span></li>`).join("");
    const inviteCard = $("#ex-brief-invite-card");
    if (inviteCard) inviteCard.hidden = !serverExam.can_invite;
    void renderParticipants();
  }

  function fact(label, value) {
    return `<div class="ex-fact"><span>${escapeHTML(label)}</span><b>${escapeHTML(value)}</b></div>`;
  }

  function formatLabel() {
    const mcqs = packet.questions.filter(question => question.type === "mcq").length;
    if (mcqs === packet.questions.length) return "Objective (MCQ)";
    if (!mcqs) return "Essay / theory";
    return "Mixed";
  }

  function truncate(text, max) {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  function briefingScript() {
    const parts = [
      `Welcome to the Examiner.`,
      packet.course ? `Course: ${packet.course}.` : "",
      `You are about to sit ${packet.title}.`,
      packet.instructions,
      `You have ${packet.minutes} minutes and ${packet.totalMarks} marks across ${packet.questions.length} question${packet.questions.length === 1 ? "" : "s"}.`,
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
      $("#ex-paper-sub").textContent = "Write your answer in the answer sheet — or snap your handwritten script below.";
      pane.hidden = false;
      options.innerHTML = "";
      if (serverMode) editor.textContent = typeof answers[qi] === "string" ? answers[qi] : "";
      else editor.innerHTML = typeof answers[qi] === "string" ? answers[qi] : "";
      updateWordCount();
    }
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
    if (question && question.type !== "mcq") answers[qi] = serverMode ? String(editor.innerText || "") : editor.innerHTML;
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
    const left = Math.max(0, run.endsAt - (Date.now() - (serverMode ? serverOffsetMs : 0)));
    value.textContent = formatClock(left);
    if (serverMode && state === "selection") $("#ex-select-clock").textContent = `Time remaining · ${formatClock(left)}`;
    if (serverMode && state === "review") {
      const reviewClock = $("#ex-review-clock");
      reviewClock.hidden = false;
      reviewClock.textContent = left ? `Server deadline · ${formatClock(left)}` : "Official deadline reached";
    }
    clock.dataset.urgent = String(left > 0 && left <= 60_000);
    clock.dataset.done = String(left <= 0);
    if (left <= 0 && !timeUp) enterTimeUp();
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
    run && (run.timeUp = true);
    $("#ex-timeup-banner").hidden = false;
    if (serverMode) {
      editor.contentEditable = "false";
      document.querySelectorAll('#ex-paper-options input, #ex-upload-input, #ex-camera-input').forEach(input => { input.disabled = true; });
    }
    $("#ex-selection-confirm").disabled = true;
    $("#ex-clock").dataset.urgent = "false";
    $("#ex-clock").dataset.done = "true";
    $("#ex-clock-value").textContent = "00:00";
    if (announce) {
      speak("The official time has ended. New edits and uploads are locked. Review and submit the answers already saved to Fire Counsel.");
    }
  }

  function beginExam(resumed = false) {
    show("exam");
    renderExam();
    startTimerLoop();
    if (!resumed) speak("Your exam has started. Read each question carefully and write your answers. Good luck.");
  }

  // ------------------------------------------------------------- uploads
  function readAsBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
      reader.onerror = () => reject(new Error("Could not read the file."));
      reader.readAsDataURL(blob);
    });
  }

  async function addFiles(fileList) {
    // Preserve the candidate's original scan/photo bytes and MIME type. Never
    // recompress or rewrite handwriting before it reaches the examiner.
    const files = [...fileList];
    if (!files.length) return;
    let total = uploads.reduce((sum, item) => sum + Number(item.size_bytes || Math.ceil((item.data?.length || 0) * .75)), 0);
    const question = packet.questions[qi];
    const questionId = question?.id || String(qi);
    for (const file of files) {
      if (uploads.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} pages per submission.`); break; }
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) { toast(`${file.name}: only JPG, PNG, WEBP photos or PDFs.`); continue; }
      if (file.size > MAX_FILE_BYTES) { toast(`${file.name} is larger than 10 MB.`); continue; }
      let data = "";
      try { data = await readAsBase64(file); } catch { toast(`${file.name} could not be read.`); continue; }
      total += file.size;
      if (total > MAX_TOTAL_BYTES) { toast("Photos are larger than 18 MB together — send fewer pages."); break; }
      const pageNumber = Math.max(0, ...uploads.filter(item => item.question_id === questionId).map(item => Number(item.page_number) || 0)) + 1;
      $("#ex-upload-note").textContent = `Uploading page ${pageNumber} for Question ${question.number || qi + 1}…`;
      const item = { question_id: questionId, page_number: pageNumber, name: file.name.slice(0, 120), mimeType: file.type, size_bytes: file.size, data, preview: URL.createObjectURL(file) };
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
    uploadsHolder.innerHTML = pages.map(({ item, index }, order) => {
      const number = Number(item.page_number) || order + 1;
      const questionNumber = question.number || qi + 1;
      const preview = item.preview
        ? item.mimeType === "application/pdf"
          ? `<a class="ex-page-preview ex-page-pdf" href="${escapeHTML(item.preview)}" target="_blank" rel="noopener" aria-label="Preview Question ${questionNumber}, page ${number}">PDF</a>`
          : `<a class="ex-page-preview" href="${escapeHTML(item.preview)}" target="_blank" rel="noopener" aria-label="Preview Question ${questionNumber}, page ${number}"><img src="${escapeHTML(item.preview)}" alt="Question ${questionNumber}, page ${number} preview"></a>`
        : `<span class="ex-page-preview ex-page-pdf" aria-hidden="true">${item.previewFailed ? "!" : "…"}</span>`;
      return `<article class="ex-upload-chip">${preview}<span class="ex-upload-name"><strong>Question ${questionNumber} · Page ${number}</strong><small>${escapeHTML(item.name)}</small></span><span class="ex-upload-actions"><button type="button" data-move-upload="${index}" data-direction="-1" aria-label="Move page ${number} earlier"${order === 0 ? " disabled" : ""}>↑</button><button type="button" data-move-upload="${index}" data-direction="1" aria-label="Move page ${number} later"${order === pages.length - 1 ? " disabled" : ""}>↓</button><button type="button" data-remove-upload="${index}" aria-label="Remove Question ${questionNumber}, page ${number}">×</button></span></article>`;
    }).join("");
    $("#ex-upload-note").textContent = pages.length
      ? `${pages.length} page${pages.length === 1 ? "" : "s"} for Question ${question.number || qi + 1}. Original files are preserved; scans are sent to OCR.space when configured.`
      : "Attach up to 6 pages to this question. Original JPG, PNG, WebP and PDF files are preserved. If OCR is configured, scans are sent to OCR.space; low-confidence text needs human review.";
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
      const saveState = savedQuestionIds.has(question.id) ? "Saved to server" : hasAnswer ? "Waiting for server save" : "Blank";
      return `<article class="ex-selection-card"><span class="ex-qno">${question.number || index + 1}</span><span><strong>Question ${question.number || index + 1} · ${saveState} · ${workType}</strong><p class="ex-review-answer">${escapeHTML(truncate(preview, 450))}</p>${pagePreview}</span><span class="ex-review-actions"><button class="ex-btn" type="button" data-review-question="${index}">Edit</button></span></article>`;
    }).join("");
    show("review");
  }

  function confirmSubmit() {
    storeCurrentAnswer();
    persistAnswers();
    const total = packet.questions.length;
    const answered = answeredCount();
    $("#ex-confirm-text").textContent = timeUp
      ? `Time is up. You answered ${answered} of ${total} question${total === 1 ? "" : "s"}. Submit your script for marking?`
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
    savedQuestionIds = new Set([...savedAnswers.keys()]);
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
    $("#ex-selection-instructions").textContent = `${format.instructions} Select exactly ${limit} questions. Your selection locks when you continue.`;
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
    $("#ex-selection-count").textContent = `${count} of ${required} questions selected`;
    $("#ex-selection-confirm").disabled = count !== required;
  }

  function startSelectionClock() {
    const deadline = Date.parse(serverExam?.session?.deadline_at || "");
    run = Number.isFinite(deadline) ? { startedAt: Date.now(), endsAt: deadline, done: false, timeUp: false } : null;
    const clock = $("#ex-select-clock");
    clock.hidden = !run;
    if (run) {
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
    $("#ex-grade-status").textContent = "Submission received. Fire Counsel is preparing the examiner's report…";
    $("#ex-grade-progress").style.width = "62%";
    await pollServerResult();
  }

  async function pollServerResult() {
    const deadline = Date.now() + MARKING_TIMEOUT_MS;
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
    const target = new URL("./examiner.html", location.href);
    const invite = query.get("invite");
    const messageId = query.get("message_id");
    const examId = query.get("exam_id");
    if (invite && /^[A-Za-z0-9_-]{40,48}$/.test(invite)) target.searchParams.set("invite", invite);
    else if (messageId && /^\d{1,18}$/.test(messageId)) target.searchParams.set("message_id", messageId);
    else if (examId && /^[0-9a-f-]{36}$/i.test(examId)) target.searchParams.set("exam_id", examId);
    const next = `${target.pathname.split("/").filter(Boolean).at(-1) || "examiner.html"}${target.search}`;
    const signIn = new URL("./auth.html", location.href);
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
    const next = new URL("./examiner.html", location.href);
    if (token && /^[A-Za-z0-9_-]{40,48}$/.test(token)) next.searchParams.set("invite", token);
    const signIn = new URL("./auth.html", location.href);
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
    if (setupSub) setupSub.textContent = [serverExam.course || "General law examination", serverExam.institution || "Fire Counsel"].join(" · ");
    const setupPreview = $("#ex-setup-instructions-preview");
    if (setupPreview) setupPreview.textContent = serverExam.instructions || format.instructions || "No candidate instructions have been added yet.";
    setTopProgress(durationClock(format.duration_seconds || 7200));
    $("#ex-setup-facts").innerHTML = [
      fact("Institution", serverExam.institution || "Fire Counsel"),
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
    const totalMinutes = Math.max(2, Math.round(Number(serverExam?.format?.duration_seconds || 7200) / 60));
    const writingMinutes = Math.min(totalMinutes - 1, Math.max(1, Math.round(totalMinutes * 100 / 120)));
    $("#ex-host-wait-note").textContent = host
      ? `Students cannot enter until you start the examination. Starting it sets the official clock on the server: ${writingMinutes} minutes to write, then ${totalMinutes - writingMinutes} minutes to upload, closing at ${totalMinutes} minutes.`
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
      if (!id) throw new Error("Open a valid examination invitation link or return to Fire Counsel AI.");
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
      $("#ex-waiting-note").textContent = error.message || "This paper could not be opened. Return to Fire Counsel AI and try again.";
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

  async function submitServerExam() {
    storeCurrentAnswer();
    clearTimeout(saveTimer);
    persistAnswers();
    await answerSaveChain;
    if (answerSaveError) { toast(`Your latest answer is not saved yet: ${answerSaveError.message}`); return; }
    closeConfirm();
    $("#ex-confirm-go").disabled = true;
    try {
      const response = await examApi(`/${serverExam.id}/submit`, "POST", { confirm_incomplete: true });
      const submission = response.submission;
      if (submission?.receipt_code) {
        $("#ex-receipt").hidden = false;
        $("#ex-receipt").textContent = `Receipt ${submission.receipt_code} · submitted ${new Date(submission.submitted_at).toLocaleString()}`;
      }
      run && (run.done = true);
      clearInterval(timerId);
      timerId = null;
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
    } finally { $("#ex-confirm-go").disabled = false; }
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
    location.href = "./ai.html";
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
        }).join("");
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
        speak(`Choose Question ${serverExam.format.required_question_number} and ${serverExam.format.answer_count - 1} other questions. Your official examination clock is now running.`);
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
    $("#ex-save").addEventListener("click", () => {
      storeCurrentAnswer();
      persistAnswers();
      toast("Answer saved.");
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
      storeCurrentAnswer();
      scheduleSave();
      updateWordCount();
    });

    editor.addEventListener("input", () => {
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
      await addFiles(event.target.files);
      event.target.value = "";
    });
    $("#ex-camera-input").addEventListener("change", async event => {
      await addFiles(event.target.files);
      event.target.value = "";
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

    window.addEventListener("beforeunload", () => {
      storeCurrentAnswer();
      persistAnswers();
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
    show("waiting");
  }

  boot();
}
