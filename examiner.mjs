// FIRE COUNSEL EXAMINER (examiner.html) — the voice-guided theory exam hall.
//
// Fire Counsel AI sets the paper (course, questions, marks, time, instructions)
// and hands it over through examiner-packet.mjs. The Examiner then:
//   1. reads the instructions aloud and asks the student to start when ready;
//   2. runs the AI-set countdown from the moment Start is pressed;
//   3. announces "time is up" and requests the answers;
//   4. accepts typed answers plus snapped photos of the handwritten script;
//   5. marks through the site's own /api/v1/ai marker (vision + course
//      materials in the database), with an offline preview fallback;
//   6. shows the score, correct answers with authorities and improvement
//      advice, then asks the student to close the section.
//
// Same-origin API only: the server holds the AI keys and the daily allowance.
import { escapeHTML, renderMarkdown } from "./ai-markdown.mjs";
import { clearExaminerPacket, readExaminerPacket } from "./examiner-packet.mjs";
import {
  cancelSpeech, kokoroReady, prepareKokoro, readVoicePref, saveVoicePref,
  setVoiceEvents, speak, webSpeechSupported
} from "./examiner-voice.mjs";

const $ = selector => document.querySelector(selector);
const LETTERS = "ABCDEFGH";
const RUN_KEY = id => `fire-counsel-examiner-run-${id}`;
const ANSWERS_KEY = id => `fire-counsel-examiner-answers-${id}`;
const RESULT_KEY = id => `fire-counsel-examiner-result-${id}`;
const MAX_FILES = 6;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 18 * 1024 * 1024;
const MARKING_DEADLINE_MS = 5 * 60_000;

if (document.querySelector("#ex-briefing")) initExaminer();

function initExaminer() {
  const views = {
    waiting: $("#ex-waiting"),
    briefing: $("#ex-briefing"),
    exam: $("#ex-exam"),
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
  let grading = false;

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

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }
  function storageRemove(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }

  function loadAnswers() {
    const raw = storageGet(ANSWERS_KEY(packet.id));
    let saved = null;
    try { saved = raw ? JSON.parse(raw) : null; } catch { saved = null; }
    return packet.questions.map((question, index) => {
      if (Array.isArray(saved) && saved.length === packet.questions.length) {
        const value = saved[index];
        if (question.type === "mcq") return Number.isInteger(value) && value >= 0 && value < (question.options?.length || 0) ? value : null;
        return typeof value === "string" ? value : "";
      }
      return question.type === "mcq" ? null : "";
    });
  }

  function persistAnswers() {
    if (!packet) return;
    storageSet(ANSWERS_KEY(packet.id), JSON.stringify(answers));
    setAutosave("saved");
  }

  function scheduleSave() {
    setAutosave("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistAnswers, 450);
  }

  function setAutosave(mode) {
    const box = $("#ex-autosave");
    box.dataset.state = mode === "saving" ? "saving" : "idle";
    $("#ex-autosave-text").textContent = mode === "saving" ? "Saving…" : "Auto save on";
  }

  function loadRun() {
    const raw = storageGet(RUN_KEY(packet.id));
    try { return raw ? JSON.parse(raw) : null; } catch { return null; }
  }

  function persistRun() {
    if (!packet || !run) return;
    storageSet(RUN_KEY(packet.id), JSON.stringify(run));
  }

  function loadResult() {
    const raw = storageGet(RESULT_KEY(packet.id));
    try { return raw ? JSON.parse(raw) : null; } catch { return null; }
  }

  // ------------------------------------------------------------- briefing
  function renderBriefing() {
    $("#ex-top-title").textContent = packet.title;
    $("#ex-brief-title").textContent = packet.title;
    const courseTag = $("#ex-brief-course");
    courseTag.hidden = !packet.course;
    courseTag.textContent = packet.course;
    $("#ex-brief-facts").innerHTML = [
      fact("⏱ Time allowed", `${packet.minutes} minutes`),
      fact("📝 Questions", String(packet.questions.length)),
      fact("🎯 Total marks", String(packet.totalMarks)),
      fact("📘 Format", formatLabel())
    ].join("");
    $("#ex-brief-instructions").textContent = packet.instructions;
    $("#ex-brief-questions").innerHTML = packet.questions.map((question, index) => `
      <li><span class="ex-qno">${index + 1}</span><span>${escapeHTML(truncate(question.question, 130))}</span><span class="ex-qmarks">${question.marks} mark${question.marks === 1 ? "" : "s"}</span></li>`).join("");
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
    note.textContent = "🔊 Reading the instructions aloud…";
    speak(briefingScript()).finally(() => {
      if (state === "briefing") {
        note.dataset.state = "idle";
        note.textContent = readVoicePref().muted ? "🔇 Voice muted — tap the speaker in the header." : "✓ Instructions read — press start when ready.";
      }
    });
  }

  // ----------------------------------------------------------- exam hall
  function renderExam() {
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
    $("#ex-badge").textContent = `Question ${qi + 1} of ${packet.questions.length}`;
    $("#ex-paper-no").textContent = `${qi + 1}.`;
    $("#ex-paper-title").textContent = question.question;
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
      editor.innerHTML = typeof answers[qi] === "string" ? answers[qi] : "";
      updateWordCount();
    }
    $("#ex-prev").disabled = qi === 0;
    $("#ex-next").textContent = qi === packet.questions.length - 1 ? "Finish & submit →" : "Next →";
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
    if (question && question.type !== "mcq") answers[qi] = editor.innerHTML;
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
    confirmSubmit();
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
    const left = Math.max(0, run.endsAt - Date.now());
    value.textContent = formatClock(left);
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
    persistRun();
    $("#ex-timeup-banner").hidden = false;
    $("#ex-next").disabled = true;
    $("#ex-clock").dataset.urgent = "false";
    $("#ex-clock").dataset.done = "true";
    $("#ex-clock-value").textContent = "00:00";
    if (announce) {
      speak("Time is up. The exam is over. Please submit your answers now: type them into the answer sheet, or take a photo of your script, then press submit for marking.");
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

  async function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.2 * 1024 * 1024 || typeof createImageBitmap !== "function") return file;
    try {
      const bitmap = await createImageBitmap(file);
      const max = 2200;
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      if (scale === 1) { bitmap.close?.(); return file; }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob) return file;
      return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
    } catch {
      return file;
    }
  }

  async function addFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    let total = uploads.reduce((sum, item) => sum + item.data.length, 0);
    for (const raw of files) {
      if (uploads.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} pages per submission.`); break; }
      const file = await shrinkImage(raw).catch(() => raw);
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) { toast(`${file.name}: only JPG, PNG, WEBP photos or PDFs.`); continue; }
      if (file.size > MAX_FILE_BYTES) { toast(`${file.name} is larger than 10 MB.`); continue; }
      let data = "";
      try { data = await readAsBase64(file); } catch { toast(`${file.name} could not be read.`); continue; }
      total += data.length;
      if (total > MAX_TOTAL_BYTES) { toast("Photos are larger than 18 MB together — send fewer pages."); break; }
      uploads.push({ name: file.name.slice(0, 120), mimeType: file.type, data, preview: file.type === "application\/pdf" ? null : URL.createObjectURL(file) });
    }
    renderUploads();
  }

  function renderUploads() {
    uploadsHolder.innerHTML = uploads.map((item, index) => `
      <span class="ex-upload-chip">${item.preview ? `<img src="${item.preview}" alt="">` : "<span aria-hidden=\"true\">📄</span>"}<span class="ex-upload-name">${escapeHTML(item.name)}</span><button type="button" data-remove-upload="${index}" aria-label="Remove ${escapeHTML(item.name)}">×</button></span>`).join("");
    $("#ex-upload-note").textContent = uploads.length
      ? `${uploads.length} page${uploads.length === 1 ? "" : "s"} attached — read by Fire Counsel AI at marking.`
      : "Photos stay on this device until you submit — up to 6 pages, read by Fire Counsel AI at marking.";
  }

  // --------------------------------------------------------- submitting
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

  // ------------------------------------------------------------- marking
  function buildMarkingText() {
    const lines = [
      "Mark this timed FIRE COUNSEL theory examination. Attached photo(s) show the student's handwritten script — read them carefully, even if the handwriting is faint.",
      "",
      `EXAM: ${packet.title}`
    ];
    if (packet.course) lines.push(`COURSE: ${packet.course}`);
    lines.push(`TIME ALLOWED: ${packet.minutes} minutes · TOTAL: ${packet.totalMarks} marks`);
    lines.push(`INSTRUCTIONS: ${packet.instructions}`);
    lines.push("", "QUESTIONS, OFFICIAL ANSWER MATERIAL, AND THE STUDENT'S ANSWERS:");
    packet.questions.forEach((question, index) => {
      lines.push("", `Q${index + 1} (${question.marks} marks): ${question.question}`);
      if (question.type === "mcq" && question.options?.length) {
        lines.push(`Options: ${question.options.map((option, letter) => `${LETTERS[letter]}. ${option}`).join(" | ")}`);
        if (Number.isInteger(question.answer)) lines.push(`Official answer: ${LETTERS[question.answer]}${question.explanation ? ` — ${question.explanation}` : ""}`);
      }
      if (question.guide) lines.push(`Marking guide: ${question.guide}`);
      const answer = answers[index];
      const typed = question.type === "mcq"
        ? (Number.isInteger(answer) ? `Option ${LETTERS[answer]}` : "(not answered)")
        : (String(answer || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || "(nothing typed)");
      lines.push(`Student's answer: ${typed}`);
    });
    lines.push(
      "",
      "For every question give the score earned and the correct answer with the case or statutory authority it must cite. Then give the overall line exactly as **Score: X / Y** with the grade band, what was missing or wrong, a model answer outline, and three specific tips to improve. Be fair, specific and encouraging."
    );
    return lines.join("\n");
  }

  function api(path, options = {}) {
    return import("./firebase/auth-client.mjs").then(authClient => authClient.apiRequest(path, options));
  }

  async function readJson(response) {
    try { return await response.json(); } catch { return {}; }
  }

  const STAGE_TEXT = {
    reading: "Reading your script photos…",
    library: "Checking your course materials…",
    searching: "Checking trusted sources…",
    checking: "Verifying the authorities…",
    writing: "Writing the examiner's report…",
    finishing: "Finishing the report…"
  };

  async function requestAiMarking() {
    const response = await api("/api/v1/ai/messages", {
      method: "POST",
      body: JSON.stringify({
        mode: "chat",
        text: buildMarkingText(),
        attachments: uploads.map(({ name, mimeType, data }) => ({ name, mimeType, data })),
        options: { task: "marker", webSearch: false }
      })
    });
    const body = await readJson(response);
    if (!response.ok) throw new Error(body.error || `Marking failed (${response.status}).`);
    const conversationId = body?.data?.conversation?.id;
    if (!conversationId) throw new Error("The marker did not accept this script.");
    const deadline = Date.now() + MARKING_DEADLINE_MS;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 3000));
      const poll = await api(`/api/v1/ai/conversations/${encodeURIComponent(conversationId)}`);
      const pollBody = await readJson(poll);
      if (!poll.ok) continue;
      const messages = pollBody?.data?.messages || [];
      const assistant = messages.find(message => message.role === "assistant");
      if (!assistant) continue;
      const stage = STAGE_TEXT[assistant.meta?.stage];
      if (stage) $("#ex-grade-status").textContent = stage;
      if (assistant.status === "done" && String(assistant.content || "").trim()) return assistant.content;
      if (assistant.status === "failed") throw new Error(String(assistant.content || "The marker failed on this script."));
    }
    throw new Error("Marking took too long. Check your connection and try again.");
  }

  function demoMarking() {
    let score = 0;
    let possible = 0;
    let mcqTotal = 0;
    let mcqGot = 0;
    const rows = packet.questions.map((question, index) => {
      possible += question.marks;
      const answer = answers[index];
      if (question.type === "mcq") {
        mcqTotal += question.marks;
        const right = Number.isInteger(question.answer) && answer === question.answer;
        if (right) { score += question.marks; mcqGot += question.marks; }
        return `- **Q${index + 1}** — ${right ? `correct ✓ (${LETTERS[question.answer]})` : `not correct — official answer ${Number.isInteger(question.answer) ? LETTERS[question.answer] : "—"}`}${question.explanation ? `: ${escapeHTML(question.explanation)}` : ""}`;
      }
      const typed = String(answer || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      return `- **Q${index + 1}** — essay answer received (${typed ? typed.split(/\s+/).length : 0} words). Awaiting AI marking for full marks and authorities.`;
    });
    const essayCount = packet.questions.filter(question => question.type === "essay").length;
    const lines = [
      `### Score: ${mcqTotal ? score : "—"} / ${mcqTotal || possible}`,
      "",
      "**Offline preview marking** — the connection to Fire Counsel AI's marker is unavailable, so objective questions were marked on the device with the official answer key.",
      "",
      "#### Per question",
      ...rows
    ];
    if (essayCount) {
      lines.push("", `#### What to do next`, `Reconnect and press **Mark again with AI** so your ${essayCount} essay question${essayCount === 1 ? "" : "s"} and any script photos are read by the examiner, with case authorities and a model answer outline.`);
    } else {
      lines.push("", "#### How to improve", "Review every option you missed against the official answer above, then ask Fire Counsel AI to explain the authorities behind each one.");
    }
    return {
      content: lines.join("\n"),
      score: mcqTotal ? score : null,
      total: mcqTotal || possible,
      note: essayCount ? `${mcqGot} of ${mcqTotal} objective marks earned on-device · essays need AI marking` : "Marked on-device with the official answer key",
      demo: true
    };
  }

  function parseScore(content) {
    const match = String(content).match(/score:\s*\**\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+)/i);
    if (!match) return { score: null, total: null };
    return { score: Number(match[1]), total: Number(match[2]) };
  }

  async function gradeSubmission() {
    if (grading) return;
    grading = true;
    closeConfirm();
    clearInterval(timerId);
    timerId = null;
    cancelSpeech();
    run && (run.done = true);
    persistRun();
    show("result");
    $("#ex-grade-result").hidden = true;
    $("#ex-retry-mark").hidden = true;
    $("#ex-grade-progress").style.width = "10%";
    $("#ex-grade-status").textContent = uploads.length ? "Reading your script photos…" : "Sending your answers to the examiner…";
    $("#ex-close").hidden = true;

    let result = null;
    let failure = null;
    try {
      const content = await requestAiMarking();
      const { score, total } = parseScore(content);
      result = { content, score, total, note: "Marked by Fire Counsel AI against your question paper and course materials.", demo: false };
      $("#ex-grade-progress").style.width = "100%";
    } catch (error) {
      failure = error;
      result = demoMarking();
      $("#ex-grade-progress").style.width = "70%";
    }

    storageSet(RESULT_KEY(packet.id), JSON.stringify({ ...result, at: Date.now() }));
    finishGrading(result, failure);
  }

  function finishGrading(result, failure = null) {
    grading = false;
    $("#ex-grade-progress").style.width = "100%";
    $("#ex-grade-status").textContent = result.demo ? "Offline preview report ready" : "Examiner's report ready";
    $("#ex-grade-result").hidden = false;
    $("#ex-close").hidden = false;
    $("#ex-score").textContent = result.score == null ? "—" : `${result.score} / ${result.total}`;
    $("#ex-score-note").textContent = result.note;
    $("#ex-feedback").innerHTML = renderMarkdown(result.content);
    const remarks = [];
    if (failure) remarks.push(`AI marking unavailable: ${escapeHTML(failure.message)} Showing an offline preview instead — reconnect and press “Mark again with AI” for the full report with authorities.`);
    if (result.demo && !failure) remarks.push("Offline preview marking — reconnect for full AI marking of your script photos and essay answers.");
    if (!result.demo) remarks.push("Scores are AI-generated from your question paper and course materials; review the authorities cited before relying on them.");
    $("#ex-remark").textContent = remarks.join(" ");
    $("#ex-retry-mark").hidden = !result.demo;
    const script = result.score != null
      ? `Your script has been marked. Score ${result.score} out of ${result.total}. Read the examiner's feedback and advice, then close the section.`
      : "Your examiner's report is ready. Read the feedback and advice, then close the section.";
    speak(script);
  }

  function retryMarking() {
    if (grading) return;
    storageRemove(RESULT_KEY(packet.id));
    gradeSubmission();
  }

  function closeSection() {
    cancelSpeech();
    const id = packet?.id;
    // Drop in-memory state first so the unload handler cannot re-persist it.
    packet = null;
    run = null;
    answers = [];
    if (id) {
      storageRemove(RUN_KEY(id));
      storageRemove(ANSWERS_KEY(id));
      storageRemove(RESULT_KEY(id));
    }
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
          note.textContent = `🔊 ${text}`;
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
    $("#ex-start").addEventListener("click", () => {
      run = { startedAt: Date.now(), endsAt: Date.now() + packet.minutes * 60_000, done: false, timeUp: false };
      persistRun();
      beginExam(false);
    });

    $("#ex-prev").addEventListener("click", goPrev);
    $("#ex-next").addEventListener("click", goNext);
    $("#ex-save").addEventListener("click", () => {
      storeCurrentAnswer();
      persistAnswers();
      toast("Answer saved.");
    });
    $("#ex-submit").addEventListener("click", confirmSubmit);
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
    uploadsHolder.addEventListener("click", event => {
      const button = event.target.closest("[data-remove-upload]");
      if (!button) return;
      const index = Number(button.dataset.removeUpload);
      const [removed] = uploads.splice(index, 1);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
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
      persistRun();
    });
  }

  function boot() {
    wireVoice();
    wireEvents();
    updateVoiceUi();
    packet = readExaminerPacket();
    if (!packet) {
      show("waiting");
      return;
    }
    answers = loadAnswers();
    const savedResult = loadResult();
    if (savedResult?.content) {
      show("result");
      finishGrading(savedResult);
      return;
    }
    const savedRun = loadRun();
    if (savedRun && !savedRun.done) {
      run = savedRun;
      if (run.endsAt > Date.now()) {
        beginExam(true);
        speak("Welcome back. Your exam is still running.");
        return;
      }
      show("exam");
      renderExam();
      enterTimeUp({ announce: true });
      return;
    }
    renderBriefing();
    show("briefing");
    announceBriefing();
  }

  boot();
}
