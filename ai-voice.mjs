// FIRE COUNSEL Ai voice conversation (ai.html).
//
// The Discuss button opens a hands-free conversation. The browser's speech
// recognition hears the student; each finished question is sent through the
// same composer as typed text, so the existing AI routes, legal retrieval,
// daily allowances and saved conversations are used unchanged. The answer is
// read aloud with the browser's speech synthesis. No audio leaves the browser
// except through the browser's own speech service, and no audio is stored.
//
// The conversation lives in this page: minimising the panel keeps the session
// running in a mini bar, and ending it stops the microphone for good.

export const SILENCE_MS = 1300;        // wait this long after the last words before sending
export const HOLD_MS = 4000;           // "let me finish" gives the student longer
export const BARGE_IN_MIN_WORDS = 2;   // interrupt only on real speech, not a cough
export const BARGE_IN_GRACE_MS = 700;  // ignore the first moments of AI speech (echo)
export const ECHO_TAIL_MS = 600;       // drop recognised text that starts as the AI stops
const CHUNK_CHARS = 220;               // Chrome stops long utterances, so speak in pieces

// Strip markdown and links so the voice reads words, not syntax.
export function spokenText(markdown) {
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

// Split an answer into sentence-sized pieces no longer than CHUNK_CHARS.
export function speechChunks(text) {
  const source = String(text || "").trim();
  if (!source) return [];
  const sentences = source.match(/[^.!?;:]+[.!?;:]*\s*/g) || [source];
  const chunks = [];
  for (const sentence of sentences) {
    const last = chunks.at(-1);
    if (last !== undefined && (last + sentence).length < CHUNK_CHARS) chunks[chunks.length - 1] = last + sentence;
    else chunks.push(sentence);
  }
  return chunks.map((chunk) => chunk.trim()).filter(Boolean);
}

// Spoken control words. Anything else is a question for Fire Counsel Ai.
export function voiceCommand(text) {
  const word = String(text || "").trim().toLowerCase().replace(/[.!?,]+$/g, "").replace(/\s+/g, " ");
  if (/^(stop|wait|hold on|pause|enough|be quiet|quiet)$/.test(word)) return "stop";
  if (/^(repeat that|repeat|say that again|say it again|come again|pardon)$/.test(word)) return "repeat";
  if (/^let me (finish|talk|speak|answer)\b/.test(word)) return "hold";
  return null;
}

export function wordCount(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

function pickVoice(voices) {
  return voices.find((v) => /en[-_]NG/i.test(v.lang))
    || voices.find((v) => /en[-_]GB/i.test(v.lang))
    || voices.find((v) => /^en/i.test(v.lang))
    || null;
}

const PHASE_TEXT = {
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking",
  reconnecting: "Reconnecting…",
  muted: "Muted",
  ended: "Ended",
};

const $ = (selector) => (typeof document === "undefined" ? null : document.querySelector(selector));

const PANEL_HTML = `
<div class="fcv-glow" aria-hidden="true"></div>
<header class="fcv-top">
  <div class="fcv-brand">
    <svg class="fcv-emblem" viewBox="0 0 36 36" aria-hidden="true"><polygon points="18,2 32,10 32,26 18,34 4,26 4,10" fill="#1B1C24" stroke="rgba(255,255,255,0.14)" stroke-width="1.2"/><path d="M18 27 C13 27 11 22 11 19 C11 15 16 11 18.4 9 C21 11 25 15 25 19 C25 22 23 27 18 27 Z" fill="#FF5714"/><path d="M17.2 27 C14 27 12.8 23.5 12.8 20.5 C12.8 17.5 15.5 14.5 16.8 12.5 C18.8 14.5 21.2 17.5 21.2 20.5 C21.2 23.5 20 27 17.2 27 Z" fill="#FFA52C"/><circle cx="18" cy="23" r="3" fill="#FFF2A6"/></svg>
    <div><strong>FIRE COUNSEL AI</strong><small>Your Legal Companion</small></div>
  </div>
  <div class="fcv-pill fcv-timer"><span class="fcv-live" aria-hidden="true"></span><span id="fcv-time">00:00</span></div>
</header>
<main class="fcv-stage">
  <div class="fcv-hearth" id="fcv-hearth" data-phase="connecting" aria-hidden="true">
    <svg viewBox="0 0 36 36">
      <polygon class="fcv-hex" points="18,2 32,10 32,26 18,34 4,26 4,10"/>
      <path class="fcv-flame-outer" d="M18 27 C13 27 11 22 11 19 C11 15 16 11 18.4 9 C21 11 25 15 25 19 C25 22 23 27 18 27 Z" fill="#FF5714"/>
      <path class="fcv-flame-inner" d="M17.2 27 C14 27 12.8 23.5 12.8 20.5 C12.8 17.5 15.5 14.5 16.8 12.5 C18.8 14.5 21.2 17.5 21.2 20.5 C21.2 23.5 20 27 17.2 27 Z" fill="#FFA52C"/>
      <circle class="fcv-core" cx="18" cy="23" r="3" fill="#FFF2A6"/>
    </svg>
  </div>
  <div class="fcv-pill fcv-status-pill" role="status" aria-live="polite">
    <span class="fcv-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    <span id="fcv-status">Connecting…</span>
  </div>
  <p class="fcv-caption" id="fcv-caption" aria-live="polite"></p>
  <ol class="fcv-log" id="fcv-log" hidden aria-label="Voice transcript"></ol>
  <p class="fcv-note">Your browser turns speech into text. Answers come from Fire Counsel’s legal database and may need checking. Use headphones if the AI hears itself.</p>
</main>
<footer class="fcv-dock">
  <button class="fcv-btn" id="fcv-mute" type="button" aria-label="Mute microphone" title="Mute microphone (M)"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
  <button class="fcv-btn" id="fcv-interrupt" type="button" aria-label="Interrupt the AI" title="Interrupt and speak"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
  <button class="fcv-btn" id="fcv-captions" type="button" aria-label="Toggle live captions" title="Live captions" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 11h3M13 11h3M8 15h8"/></svg></button>
  <button class="fcv-btn" id="fcv-transcript" type="button" aria-label="Show transcript" title="Transcript" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/></svg></button>
  <button class="fcv-btn" id="fcv-text" type="button" aria-label="Switch to text" title="Switch to text"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg></button>
  <button class="fcv-btn" id="fcv-min" type="button" aria-label="Minimise voice conversation" title="Minimise"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
  <span class="fcv-divider" aria-hidden="true"></span>
  <button class="fcv-btn fcv-end" id="fcv-end" type="button" aria-label="End voice conversation" title="End conversation"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14c4.5-4 13.5-4 18 0l-2.5 3.2-3.6-1.6v-2.3c-2.3-.7-4.5-.7-6.8 0v2.3l-3.6 1.6z"/></svg></button>
</footer>`;

const MINI_HTML = `
<span class="fcv-mini-emblem" aria-hidden="true"><svg viewBox="0 0 36 36"><path d="M18 27 C13 27 11 22 11 19 C11 15 16 11 18.4 9 C21 11 25 15 25 19 C25 22 23 27 18 27 Z" fill="#FF5714"/><path d="M17.2 27 C14 27 12.8 23.5 12.8 20.5 C12.8 17.5 15.5 14.5 16.8 12.5 C18.8 14.5 21.2 17.5 21.2 20.5 C21.2 23.5 20 27 17.2 27 Z" fill="#FFA52C"/><circle cx="18" cy="23" r="3" fill="#FFF2A6"/></svg></span>
<div class="fcv-mini-copy"><strong>Fire Counsel AI</strong><small id="fcv-mini-status">Listening</small></div>
<span class="fcv-mini-time" id="fcv-mini-time">00:00</span>
<button class="fcv-mini-btn" id="fcv-mini-mute" type="button" aria-label="Mute microphone">Mute</button>
<button class="fcv-mini-btn" id="fcv-mini-expand" type="button" aria-label="Expand voice conversation">Expand</button>
<button class="fcv-mini-btn fcv-mini-end" id="fcv-mini-end" type="button" aria-label="End voice conversation">End</button>`;

const mic = $("#fc-mic");
const form = $("#ai-form");
const input = $("#ai-input");
const sendButton = $("#ai-send");
const thread = $("#ai-thread");
if (mic && form && input && sendButton && thread && typeof window !== "undefined") initVoice();

function initVoice() {
  const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;

  if (!RecognitionCtor || !synth || typeof Utterance !== "function") {
    // Without speech recognition there is no voice conversation to offer.
    // The composer still works by typing.
    mic.hidden = true;
    return;
  }
  mic.hidden = false;

  const panel = document.createElement("section");
  panel.className = "fcv";
  panel.id = "fcv-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Voice conversation with Fire Counsel AI");
  panel.hidden = true;
  panel.innerHTML = PANEL_HTML;
  const mini = document.createElement("aside");
  mini.className = "fcv-mini";
  mini.id = "fcv-mini";
  mini.setAttribute("aria-label", "Voice conversation controls");
  mini.hidden = true;
  mini.innerHTML = MINI_HTML;
  document.body.append(panel, mini);

  const el = (id) => document.getElementById(id);
  const ui = {
    time: el("fcv-time"), status: el("fcv-status"), caption: el("fcv-caption"), hearth: el("fcv-hearth"),
    log: el("fcv-log"), mute: el("fcv-mute"), interrupt: el("fcv-interrupt"), captions: el("fcv-captions"),
    transcript: el("fcv-transcript"), text: el("fcv-text"), min: el("fcv-min"), end: el("fcv-end"),
    miniStatus: el("fcv-mini-status"), miniTime: el("fcv-mini-time"), miniMute: el("fcv-mini-mute"),
    miniExpand: el("fcv-mini-expand"), miniEnd: el("fcv-mini-end"),
  };

  const session = {
    active: false,          // a voice conversation is running (panel or mini bar)
    minimised: false,
    muted: false,
    phase: "ended",
    startedAt: 0,
    timer: null,
    recognizer: null,
    restartTimer: null,
    buffer: "",
    interimNow: false,
    silenceTimer: null,
    holdUsed: false,
    speaking: false,
    speakingSince: 0,
    speechEndedAt: 0,
    generation: 0,         // bumps whenever speech is cancelled, so stale ends are ignored
    pendingSend: false,    // a voice question is waiting for its answer
    queued: null,          // a question finished while the AI was still answering
    draft: null,           // text the student had typed before a voice question
    voiceText: "",          // the question the voice layer placed in the composer
    lastAnswer: "",
    log: [],
    captionsOn: true,
    transcriptOn: false,
    fatal: false,
  };

  // ------------------------------------------------------------ display
  function setPhase(phase) {
    session.phase = phase;
    const shown = session.muted && phase === "listening" ? "muted" : phase;
    panel.dataset.phase = shown;
    ui.hearth.dataset.phase = shown;
    ui.status.textContent = PHASE_TEXT[shown] || PHASE_TEXT.listening;
    ui.miniStatus.textContent = PHASE_TEXT[shown] || PHASE_TEXT.listening;
    ui.mute.setAttribute("aria-label", session.muted ? "Unmute microphone" : "Mute microphone");
    ui.mute.title = session.muted ? "Unmute microphone (M)" : "Mute microphone (M)";
    ui.mute.classList.toggle("is-muted", session.muted);
    ui.miniMute.textContent = session.muted ? "Unmute" : "Mute";
    ui.interrupt.disabled = !session.speaking;
  }

  function setCaption(text, who = "") {
    ui.caption.textContent = text ? (who ? `${who}: ${text}` : text) : "";
    ui.caption.dataset.who = who;
    ui.caption.hidden = !session.captionsOn;
  }

  function renderLog() {
    ui.log.hidden = !session.transcriptOn;
    ui.log.replaceChildren(...session.log.map((entry) => {
      const item = document.createElement("li");
      item.className = `fcv-log-item fcv-log-${entry.who}`;
      const who = document.createElement("span");
      who.className = "fcv-log-who";
      who.textContent = entry.who === "ai" ? "Fire Counsel AI" : "You";
      const text = document.createElement("p");
      text.textContent = entry.text;
      item.append(who, text);
      return item;
    }));
    ui.log.scrollTop = ui.log.scrollHeight;
  }

  function addLog(who, text) {
    session.log.push({ who, text: String(text).slice(0, 4000) });
    if (session.log.length > 200) session.log.splice(0, session.log.length - 200);
    renderLog();
  }

  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function tick() {
    const text = formatTime(Date.now() - session.startedAt);
    ui.time.textContent = text;
    ui.miniTime.textContent = text;
  }

  function startTimer() {
    clearInterval(session.timer);
    session.startedAt = Date.now();
    tick();
    session.timer = setInterval(tick, 1000);
  }

  function showPanel() {
    session.minimised = false;
    panel.hidden = false;
    mini.hidden = true;
    ui.min.focus({ preventScroll: true });
  }

  function showMini() {
    session.minimised = true;
    panel.hidden = true;
    mini.hidden = !session.active;
  }

  // ------------------------------------------------------------ listening
  function canListen() {
    return session.active && !session.muted && !session.fatal;
  }

  function listen() {
    if (!canListen() || session.recognizer) return;
    clearTimeout(session.restartTimer);
    const recognizer = new RecognitionCtor();
    session.recognizer = recognizer;
    recognizer.continuous = true;
    recognizer.interimResults = true;
    recognizer.maxAlternatives = 1;
    recognizer.lang = navigator.language || "en-NG";
    recognizer.onstart = () => {
      if (!session.speaking && session.phase !== "thinking") setPhase("listening");
    };
    recognizer.onresult = onResult;
    recognizer.onerror = (event) => {
      const code = event?.error || "";
      if (code === "not-allowed" || code === "service-not-allowed") {
        endSession("Microphone access is blocked. Allow the microphone for this site, then press Discuss again.");
      } else if (code === "network" || code === "audio-capture") {
        setPhase("reconnecting");
      }
    };
    recognizer.onend = () => {
      // An old recognizer can end after a newer one has started, so only the
      // current one clears the reference.
      if (session.recognizer === recognizer) session.recognizer = null;
      if (!canListen() || session.recognizer) return;
      // Browsers stop recognition after silence; start it again while the session runs.
      session.restartTimer = setTimeout(listen, 250);
    };
    try {
      recognizer.start();
    } catch {
      session.recognizer = null;
      setPhase("reconnecting");
      session.restartTimer = setTimeout(listen, 800);
    }
  }

  function stopListening() {
    clearTimeout(session.restartTimer);
    const recognizer = session.recognizer;
    session.recognizer = null;
    try { recognizer?.abort(); } catch { /* already stopped */ }
  }

  function onResult(event) {
    if (session.muted) return;
    let interim = "";
    let finalText = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) finalText += result[0].transcript;
      else interim += result[0].transcript;
    }
    const heard = interim.trim();
    session.interimNow = Boolean(heard);

    // Barge-in: the student talks over the AI, so the AI stops at once.
    if (session.speaking && heard && wordCount(heard) >= BARGE_IN_MIN_WORDS
      && Date.now() - session.speakingSince > BARGE_IN_GRACE_MS) {
      stopSpeaking();
      addLog("you", "(interrupted)");
      setPhase("listening");
    }
    if (heard && !session.speaking && session.phase !== "thinking") {
      setPhase("listening");
      setCaption(heard, "You");
    }

    // Recognised words while the AI is speaking are usually its own voice
    // coming back through the microphone, so they are not sent as questions.
    const echo = session.speaking || Date.now() - session.speechEndedAt < ECHO_TAIL_MS;
    if (finalText.trim() && !echo) {
      session.buffer = `${session.buffer} ${finalText}`.trim();
      session.holdUsed = false;
      scheduleFlush(SILENCE_MS);
    }
  }

  function scheduleFlush(delay) {
    clearTimeout(session.silenceTimer);
    session.silenceTimer = setTimeout(flush, delay);
  }

  function flush() {
    if (session.interimNow) return scheduleFlush(500); // still speaking
    const text = session.buffer.trim();
    session.buffer = "";
    if (!text) return;
    const command = voiceCommand(text);
    if (command === "hold") {
      // "Let me finish": keep the floor a little longer, then send what is there.
      session.buffer = text;
      if (!session.holdUsed) {
        session.holdUsed = true;
        return scheduleFlush(HOLD_MS);
      }
      session.buffer = "";
      return sendQuestion(text);
    }
    if (command === "stop") {
      stopSpeaking();
      setPhase("listening");
      return;
    }
    if (command === "repeat") {
      if (session.lastAnswer) speak(session.lastAnswer);
      else setCaption("There is no answer to repeat yet.", "Fire Counsel AI");
      return;
    }
    sendQuestion(text);
  }

  // ------------------------------------------------------------ sending
  function sendQuestion(text) {
    if (sendButton.disabled) {
      if (session.pendingSend) {
        // Still answering the last voice question: ask this one when it is done.
        session.queued = session.queued ? `${session.queued} ${text}` : text;
        setCaption("Got it. I will ask this when the answer is ready.", "You");
        return;
      }
      // The composer is unavailable (for example, not signed in). Say why
      // instead of holding the question.
      const reason = $("#ai-status")?.textContent || "Fire Counsel AI is not available right now.";
      setCaption(reason, "Fire Counsel AI");
      setPhase("listening");
      return;
    }
    session.draft = input.value.trim() ? input.value : null;
    session.voiceText = text.slice(0, 60000);
    input.value = session.voiceText;
    session.pendingSend = true;
    addLog("you", text);
    setCaption(text, "You");
    setPhase("thinking");
    form.requestSubmit();
  }

  // The composer (ai-studio.mjs) reports what happened to a submitted message.
  document.addEventListener("fc:ai-update", (event) => {
    const detail = event.detail || {};
    if (detail.state === "sent") {
      if (session.draft !== null) { input.value = session.draft; session.draft = null; }
      return;
    }
    if (detail.state !== "answer" && detail.state !== "failed") return;
    if (!session.pendingSend) return; // typed questions are read in the chat as usual
    session.pendingSend = false;
    // A question that was not accepted stays out of the composer, so it cannot be sent by accident.
    if (detail.state === "failed" && input.value === session.voiceText) input.value = "";
    if (session.draft !== null) { input.value = session.draft; session.draft = null; }
    session.voiceText = "";
    const answer = detail.examHall
      ? "Your exam paper is ready. Open the exam hall when you are ready to begin."
      : spokenText(detail.text);
    if (detail.state === "failed") {
      const message = answer || "I could not finish that answer. Please ask again.";
      addLog("ai", message);
      setCaption(message, "Fire Counsel AI");
    } else {
      session.lastAnswer = answer;
      addLog("ai", answer || "(no text)");
      setCaption(answer, "Fire Counsel AI");
    }
    if (!session.active) return;
    if (answer) speak(answer);
    else setPhase("listening");
    if (session.queued) {
      const next = session.queued;
      session.queued = null;
      setTimeout(() => { if (session.active) sendQuestion(next); }, 300);
    }
  });

  // ------------------------------------------------------------ speaking
  function pickSpeechVoice() {
    return pickVoice(synth.getVoices());
  }

  function speak(text) {
    const chunks = speechChunks(text);
    if (!chunks.length) { setPhase(session.pendingSend ? "thinking" : "listening"); return; }
    stopSpeaking();
    const generation = session.generation;
    const voice = pickSpeechVoice();
    session.speaking = true;
    session.speakingSince = Date.now();
    setPhase("speaking");
    chunks.forEach((chunk, index) => {
      const utterance = new Utterance(chunk);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-GB";
      utterance.rate = 1;
      const finish = () => {
        if (generation !== session.generation) return;
        if (index !== chunks.length - 1) return;
        session.speaking = false;
        session.speechEndedAt = Date.now();
        if (!session.active) return;
        setPhase(session.pendingSend ? "thinking" : "listening");
        listen();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      synth.speak(utterance);
    });
  }

  function stopSpeaking() {
    session.generation += 1;
    if (synth.speaking || synth.pending) synth.cancel();
    session.speaking = false;
  }

  // ------------------------------------------------------------ session control
  function startSession() {
    if (session.active) { showPanel(); return; }
    session.active = true;
    session.fatal = false;
    session.buffer = "";
    session.holdUsed = false;
    session.interimNow = false;
    session.muted = false;
    startTimer();
    showPanel();
    setPhase("connecting");
    setCaption("", "");
    renderLog();
    listen();
    if (session.phase === "connecting") setTimeout(() => {
      if (session.active && session.phase === "connecting" && !session.recognizer) setPhase("reconnecting");
    }, 4000);
    if (session.log.length === 0) {
      const hello = "I am listening. Ask a question, or say stop to interrupt me.";
      setCaption(hello, "Fire Counsel AI");
    }
  }

  function endSession(message = "") {
    session.active = false;
    session.fatal = Boolean(message);
    session.generation += 1;
    clearTimeout(session.silenceTimer);
    clearInterval(session.timer);
    stopListening();
    stopSpeaking();
    session.buffer = "";
    session.pendingSend = false;
    session.queued = null;
    setPhase("ended");
    session.minimised = false;
    mini.hidden = true;
    // A failure (for example a blocked microphone) keeps the panel open so the
    // student can read why; a normal end closes it.
    panel.hidden = !message;
    if (message) {
      setCaption(message, "Fire Counsel AI");
      ui.status.textContent = "Ended";
    } else {
      setCaption("", "");
    }
  }

  function setMuted(muted) {
    session.muted = muted;
    if (muted) {
      clearTimeout(session.silenceTimer);
      session.buffer = "";
      stopListening();
      setPhase("listening");
    } else {
      listen();
      setPhase(session.speaking ? "speaking" : "listening");
    }
  }

  function textMode() {
    // Switching to text stops the microphone and leaves the conversation in
    // the mini bar, so the student can resume with one tap.
    setMuted(true);
    showMini();
    input.focus();
  }

  mic.addEventListener("click", () => {
    if (!session.active || session.phase === "ended") startSession();
    else showPanel();
  });

  ui.mute.addEventListener("click", () => setMuted(!session.muted));
  ui.miniMute.addEventListener("click", () => setMuted(!session.muted));
  ui.interrupt.addEventListener("click", () => {
    if (!session.speaking) return;
    stopSpeaking();
    addLog("you", "(interrupted)");
    setPhase("listening");
    listen();
  });
  ui.captions.addEventListener("click", () => {
    session.captionsOn = !session.captionsOn;
    ui.captions.setAttribute("aria-pressed", String(session.captionsOn));
    ui.caption.hidden = !session.captionsOn;
  });
  ui.transcript.addEventListener("click", () => {
    session.transcriptOn = !session.transcriptOn;
    ui.transcript.setAttribute("aria-pressed", String(session.transcriptOn));
    renderLog();
  });
  ui.text.addEventListener("click", textMode);
  ui.min.addEventListener("click", () => showMini());
  ui.end.addEventListener("click", () => endSession());
  ui.miniExpand.addEventListener("click", () => showPanel());
  ui.miniEnd.addEventListener("click", () => endSession());

  document.addEventListener("keydown", (event) => {
    if (panel.hidden || event.key.toLowerCase() !== "m") return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    setMuted(!session.muted);
  });

  // Browsers pause recognition when the tab is hidden. Resume when it returns.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && canListen() && !session.recognizer) listen();
  });

  setPhase("ended");
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") showMini();
  });
  window.addEventListener("pagehide", () => {
    if (session.active) endSession();
  });
}
