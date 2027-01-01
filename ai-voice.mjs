// FIRE COUNSEL Ai voice conversation (ai.html).
//
// The Discuss button opens a hands-free conversation. The browser's speech
// recognition hears the student; each finished question is sent through the
// same composer as typed text, so the existing AI routes, legal retrieval,
// daily allowances and saved conversations are used unchanged. The answer is
// read aloud with the browser's speech synthesis. No audio leaves the browser
// except through the browser's own speech service, and no audio is stored.
//
// Echo control: browser speech recognition cannot be given a filtered audio
// stream, so a single microphone cannot truly know who is talking. The voice
// layer therefore combines four guards so the AI cannot hear or interrupt
// itself:
//   1. An echo-cancelled microphone stream (getUserMedia + Web Audio) drives
//      a voice-activity gate. Recognised text and interruptions are trusted
//      only when that gate confirms the student is speaking, so room noise,
//      TV audio and the AI's own speaker output are ignored. If the gate is
//      unavailable — or it never sees a usable signal, or the analyser fails —
//      the conversation degrades to echo-filtering only (the AI still will not
//      hear itself) instead of going deaf, and automatic barge-in is disabled
//      rather than risking self-interruption.
//   2. Recognised text is dropped while speech synthesis plays and for an
//      echo tail after it ends.
//   3. Recognised words are compared with the words the AI just spoke; heavy
//      overlap is treated as echo, never as a question or an interruption.
//   4. Barge-in requires sustained, non-echo student speech after a grace
//      period, and the chat's independent read-aloud is suppressed while the
//      voice conversation is active so two speakers never play at once.
//
// The conversation lives in this page: minimising the panel keeps the session
// running in a mini bar, and ending it stops the microphone for good.

export const SILENCE_MS = 1300;          // wait this long after the last words before sending
export const HOLD_MS = 4000;             // "let me finish" gives the student longer
export const BARGE_IN_MIN_WORDS = 2;     // interrupt only on real speech, not a cough
export const BARGE_IN_GRACE_MS = 1200;   // ignore the first moments of AI speech (echo)
export const BARGE_IN_CONFIRM_MS = 350;  // sustained user speech before interrupting the AI
export const ECHO_TAIL_MS = 1500;        // drop recognised text that starts as the AI stops
export const ECHO_SIMILARITY = 0.55;     // fraction of understood words matching AI speech = echo
export const VAD_RMS = 0.025;            // minimum RMS energy that counts as a voice
export const VAD_NOISE_FACTOR = 2.5;     // voice must exceed the learned noise floor by this much
export const VAD_START_MS = 90;          // speech must last this long to open the gate
export const VAD_HANGOVER_MS = 400;      // keep the gate open through short word gaps
export const VAD_RESULT_GRACE_MS = 900;  // accept final results just after VAD closes
export const BARGE_IN_BOOST = 5;         // during AI speech the gate needs a much louder voice
const CHUNK_CHARS = 220;                 // Chrome stops long utterances, so speak in pieces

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

// Small function words carry little speaker identity; legal terms do.
const ECHO_STOP_WORDS = new Set(`
  a an the and or but of to in on for is are was were be been being it its that this
  with as at by from have has had do does did you your i me my we our he she they them
  will would can could should may might must not no so if then than there here what
  when where who whom which why how about into over after before please just
`.trim().split(/\s+/));

const UNKNOWN = new Set(["", "uh", "um", "er", "ah"]);

export function speechWords(text) {
  return String(text || "").toLowerCase().match(/[a-z0-9']+/g) || [];
}

export function contentWords(text) {
  return speechWords(text).filter(word => word.length >= 3 && !ECHO_STOP_WORDS.has(word) && !UNKNOWN.has(word));
}

// How much of the heard phrase consists of words the AI has just said?
// Used only while the AI is speaking or inside its echo tail, and compared
// against the current utterance rather than the whole answer, so a student
// repeating a legal term in a later question is never blocked.
export function echoOverlap(heard, aiSpoken) {
  const sample = contentWords(heard);
  if (!sample.length) return 0;
  const recent = new Set(contentWords(aiSpoken));
  if (!recent.size) return 0;
  return sample.filter(word => recent.has(word)).length / sample.length;
}

export function isEcho(heard, aiSpoken) {
  return echoOverlap(heard, aiSpoken) >= ECHO_SIMILARITY;
}

// A single acoustic rule set for interrupting the AI. Without a verified voice
// gate, barge-in is off: the AI would otherwise hear its own speakers and cut
// itself off mid-sentence.
export function shouldBargeIn({ heard, aiSpoken = "", speakingMs = 0, voiceActive = false, echoTail = false }) {
  if (!voiceActive || echoTail) return false;
  if (speakingMs < BARGE_IN_GRACE_MS) return false;
  if (wordCount(heard) < BARGE_IN_MIN_WORDS) return false;
  if (isEcho(heard, aiSpoken)) return false;
  return true;
}

export function rms(timeDomain) {
  if (!timeDomain || !timeDomain.length) return 0;
  let sum = 0;
  for (let i = 0; i < timeDomain.length; i += 1) sum += timeDomain[i] * timeDomain[i];
  return Math.sqrt(sum / timeDomain.length);
}

export function peak(timeDomain) {
  if (!timeDomain || !timeDomain.length) return 0;
  let max = 0;
  for (let i = 0; i < timeDomain.length; i += 1) {
    const value = Math.abs(timeDomain[i]);
    if (value > max) max = value;
  }
  return max;
}

// A unified loudness score. Speech is peaky even when quiet, so a peak-weighted
// score keeps the gate from going deaf on a low microphone.
export function signalStrength(timeDomain) {
  return Math.max(rms(timeDomain), peak(timeDomain) * 0.4);
}

// Voice-activity gate with an adaptive noise floor and hysteresis. Room noise
// lifts the threshold; only a sustained rise above it opens the microphone.
// During AI speech the gate uses a much boosted threshold instead of opening
// on the AI's own bleed, and it never learns from it. In the echo tail the
// gate is inhibited completely.
export class VoiceGate {
  constructor({ threshold = VAD_RMS, noiseFactor = VAD_NOISE_FACTOR, startMs = VAD_START_MS,
    hangoverMs = VAD_HANGOVER_MS, noiseFloor = 0.008 } = {}) {
    this.threshold = threshold;
    this.noiseFactor = noiseFactor;
    this.startMs = startMs;
    this.hangoverMs = hangoverMs;
    this.noiseFloor = noiseFloor;
    this.open = false;
    this.since = 0;
    this.lastVoiceAt = 0;
  }

  get level() {
    return Math.max(this.threshold, this.noiseFloor * this.noiseFactor);
  }

  update(energy, now = Date.now(), { inhibited = false, boost = 1 } = {}) {
    if (inhibited) {
      this.open = false;
      this.since = 0;
      return false;
    }
    const rmsValue = Number(energy) || 0;
    const boosted = Math.max(1, Number(boost) || 1);
    const level = this.level * boosted;
    if (rmsValue >= level) {
      if (!this.since) this.since = now;
      this.lastVoiceAt = now;
      if (now - this.since >= this.startMs) this.open = true;
    } else {
      this.since = 0;
      // Learn the quiet background level slowly, and never from loud sounds
      // or while the AI is audible (its bleed would inflate the floor).
      if (boosted === 1 && rmsValue < this.noiseFloor * 2) {
        this.noiseFloor = Math.min(0.03, Math.max(0.001, this.noiseFloor * 0.98 + rmsValue * 0.02));
      }
      if (this.open && now - this.lastVoiceAt > this.hangoverMs) this.open = false;
    }
    return this.open;
  }

  reset() {
    this.open = false;
    this.since = 0;
    this.lastVoiceAt = 0;
  }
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
  <p class="fcv-note" id="fcv-note">Your browser turns speech into text. Answers come from Fire Counsel’s legal database and may need checking. Use headphones for the clearest voice detection.</p>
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
    note: el("fcv-note"),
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
    echoUntil: 0,          // ignore recognition results captured in the AI's echo tail
    aiWindow: "",          // recent words the AI spoke, for echo similarity
    generation: 0,         // bumps whenever speech is cancelled, so stale ends are ignored
    echoTimer: null,       // lifts the echo gate after the tail decays
    bargeCandidateSince: 0,
    vadAvailable: false,   // echo-cancelled mic stream + voice gate is working
    vadStream: null,
    audioContext: null,
    vadTimer: null,
    vadSignalSeen: false,
    vadSilentTicks: 0,
    vadGate: new VoiceGate(),
    voiceActive: false,    // acoustic gate currently hears the student
    lastVoiceAt: 0,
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

  // ------------------------------------------------------------ acoustic voice gate
  // The speech recogniser cannot be fed a filtered stream, so this parallel
  // microphone path (echo cancellation + noise suppression requested) measures
  // how loud the room is. Recognition results and interruptions are trusted
  // only when this gate confirms the student is speaking.
  function stopVad() {
    clearInterval(session.vadTimer);
    session.vadTimer = null;
    if (session.audioContext) {
      session.audioContext.close().catch(() => {});
      session.audioContext = null;
    }
    if (session.vadStream) {
      for (const track of session.vadStream.getTracks()) track.stop();
      session.vadStream = null;
    }
    session.vadAvailable = false;
    session.voiceActive = false;
    session.vadGate.reset();
  }

  async function startVad() {
    const getUserMedia = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (!getUserMedia) { noteUnavailable(); return false; }
    let stream;
    try {
      stream = await getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      noteUnavailable();
      return false;
    }
    if (!session.active) {
      for (const track of stream.getTracks()) track.stop();
      return false;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) {
      for (const track of stream.getTracks()) track.stop();
      noteUnavailable();
      return false;
    }
    try {
      const audioContext = new AudioCtor();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      session.vadStream = stream;
      session.audioContext = audioContext;
      session.vadAvailable = true;
      session.vadSignalSeen = false;
      session.vadSilentTicks = 0;
      session.vadGate = new VoiceGate();
      session.voiceActive = false;
      ui.note.textContent = "The AI only responds to your voice, not to noise or its own playback. Headphones make voice detection even sharper.";
      session.vadTimer = setInterval(() => {
        try {
          if (typeof analyser.getFloatTimeDomainData === "function") {
            analyser.getFloatTimeDomainData(data);
          } else {
            // Browsers like Safari expose only byte time-domain data.
            const bytes = new Uint8Array(analyser.fftSize);
            analyser.getByteTimeDomainData(bytes);
            for (let i = 0; i < bytes.length; i += 1) data[i] = (bytes[i] - 128) / 128;
          }
          const inTail = !session.speaking && Date.now() < session.echoUntil;
          const boost = session.speaking ? BARGE_IN_BOOST : 1;
          const active = session.vadGate.update(signalStrength(data), Date.now(), { inhibited: inTail, boost });
          session.voiceActive = active;
          if (active) {
            session.lastVoiceAt = Date.now();
            session.vadSignalSeen = true;
            session.vadSilentTicks = 0;
          } else if (!session.vadSignalSeen) {
            // If the detector never fires for ~12 seconds it is almost
            // certainly receiving nothing usable (muted device, conflicting
            // capture, wrong input). Degrade to echo-filtering instead of
            // deafening the conversation.
            session.vadSilentTicks += 1;
            if (session.vadSilentTicks >= 200) {
              stopVad();
              ui.note.textContent = "Voice detection could not find your voice, so automatic interruptions are off. Headphones or a different microphone will restore them. Echo filtering is still active.";
              syncListening();
              return;
            }
          }
        } catch {
          // A dying analyser (unplugged headset, suspended context) must not
          // take recognition down with it.
          stopVad();
          noteUnavailable();
        }
        // A gate transition can close or open the recogniser, so re-evaluate.
        syncListening();
      }, 60);
      return true;
    } catch {
      for (const track of stream.getTracks()) track.stop();
      noteUnavailable();
      return false;
    }
  }

  function noteUnavailable() {
    session.vadAvailable = false;
    ui.note.textContent = "Microphone voice detection is unavailable, so automatic interruptions are off. Tap the round button to interrupt the AI, and use headphones so it does not hear itself.";
  }

  // Recognition stays on so the student can talk over the AI, but while the
  // AI is audible every result is dropped or screened for barge-in evidence
  // before it is trusted.
  function wantsRecognition() {
    return canListen();
  }

  function syncListening() {
    if (wantsRecognition()) listen();
    else stopListening();
  }

  // Trust a final result only when it plausibly came from the student.
  function userVoiceRecent() {
    if (!session.vadAvailable) return true;
    return session.voiceActive || (Date.now() - session.lastVoiceAt) <= VAD_RESULT_GRACE_MS;
  }

  function aiRecentlySpoke(text) {
    if (!isEcho(text, session.aiWindow)) return false;
    return session.speaking || Date.now() < session.echoUntil;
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
      } else if (code === "network") {
        setPhase("reconnecting");
      } else if (code === "audio-capture") {
        // Most often a microphone conflict (for example, the voice-detection
        // stream competing on Android/Windows). Fall back to speech
        // recognition alone, which still enforces the echo filters.
        stopVad();
        noteUnavailable();
        setPhase("reconnecting");
      }
    };
    recognizer.onend = () => {
      // An old recognizer can end after a newer one has started, so only the
      // current one clears the reference.
      if (session.recognizer === recognizer) session.recognizer = null;
      if (session.recognizer) return;
      // Browsers stop recognition after silence; start it again while the session runs.
      session.restartTimer = setTimeout(syncListening, 250);
    };
    try {
      recognizer.start();
    } catch {
      session.recognizer = null;
      setPhase("reconnecting");
      session.restartTimer = setTimeout(syncListening, 800);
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
    const nowMs = Date.now();
    const aiAudible = session.speaking || nowMs < session.echoUntil;

    // Barge-in: the student talks over the AI, so the AI stops at once. This
    // needs the acoustic gate to confirm sustained student speech, needs the
    // grace period to pass, and drops anything that sounds like the AI's own
    // words. Without a working voice gate there is no automatic interruption.
    if (session.speaking && heard) {
      const candidate = session.bargeCandidateSince;
      if (!candidate) session.bargeCandidateSince = nowMs;
      const sustained = nowMs - (session.bargeCandidateSince || nowMs) >= BARGE_IN_CONFIRM_MS;
      if (shouldBargeIn({ heard, aiSpoken: session.aiWindow, speakingMs: nowMs - session.speakingSince, voiceActive: session.voiceActive && sustained, echoTail: false })) {
        session.bargeCandidateSince = 0;
        stopSpeaking({ tailMs: 1200 });
        addLog("you", "(interrupted)");
        setPhase("listening");
        syncListening();
      }
    } else {
      session.bargeCandidateSince = 0;
    }
    if (heard && !session.speaking && session.phase !== "thinking" && userVoiceRecent() && !aiRecentlySpoke(heard)) {
      setPhase("listening");
      setCaption(heard, "You");
    }

    // Recognised words while the AI is audible are usually its own voice
    // coming back through the microphone, so they are not sent as questions.
    // The acoustic gate drops recognised noise the student never said.
    if (finalText.trim()) {
      if (aiAudible) return;
      if (aiRecentlySpoke(finalText)) return;
      if (!userVoiceRecent()) return;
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
    session.bargeCandidateSince = 0;
    setPhase("speaking");
    chunks.forEach((chunk, index) => {
      const utterance = new Utterance(chunk);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-GB";
      utterance.rate = 1;
      // Remember the AI's recent words so recognised audio that matches them
      // is recognised as its own echo, never as a question or an interruption.
      session.aiWindow = `${session.aiWindow} ${chunk}`.split(/\s+/).filter(Boolean).slice(-80).join(" ");
      const finish = () => {
        if (generation !== session.generation) return;
        if (index !== chunks.length - 1) return;
        session.speaking = false;
        // Keep the echo gate shut while the room rings with the answer.
        session.echoUntil = Date.now() + ECHO_TAIL_MS;
        clearTimeout(session.echoTimer);
        session.echoTimer = setTimeout(() => { session.echoUntil = 0; syncListening(); }, ECHO_TAIL_MS + 50);
        if (!session.active) return;
        setPhase(session.pendingSend ? "thinking" : "listening");
        syncListening();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      synth.speak(utterance);
    });
  }

  function stopSpeaking({ tailMs = 800 } = {}) {
    const wasSpeaking = session.speaking;
    session.generation += 1;
    if (synth.speaking || synth.pending) synth.cancel();
    session.speaking = false;
    session.bargeCandidateSince = 0;
    // When speech is cut short, keep ignoring recognition briefly: the tail of
    // the AI's own voice is still in the room and in the browser's buffers.
    if (wasSpeaking) {
      session.echoUntil = Date.now() + tailMs;
      clearTimeout(session.echoTimer);
      session.echoTimer = setTimeout(() => { session.echoUntil = 0; syncListening(); }, tailMs + 50);
    }
    syncListening();
  }

  // ------------------------------------------------------------ session control
  // Lets the chat know a voice session owns the speakers, so its separate
  // auto read-aloud stays quiet instead of double-reading the answer.
  function announceVoiceSession(active) {
    document.dispatchEvent(new CustomEvent("fc:voice-session", { detail: { active } }));
  }

  function startSession() {
    if (session.active) { showPanel(); return; }
    session.active = true;
    session.fatal = false;
    session.buffer = "";
    session.holdUsed = false;
    session.interimNow = false;
    session.muted = false;
    session.echoUntil = 0;
    session.aiWindow = "";
    startTimer();
    showPanel();
    setPhase("connecting");
    setCaption("", "");
    renderLog();
    announceVoiceSession(true);
    startVad().catch(noteUnavailable);
    listen();
    if (session.phase === "connecting") setTimeout(() => {
      if (session.active && session.phase === "connecting" && !session.recognizer) setPhase("reconnecting");
    }, 4000);
    if (session.log.length === 0) {
      const hello = "I am listening. Ask a question, or tap the round button to stop me.";
      setCaption(hello, "Fire Counsel AI");
    }
  }

  function endSession(message = "") {
    session.active = false;
    session.fatal = Boolean(message);
    session.generation += 1;
    clearTimeout(session.silenceTimer);
    clearTimeout(session.echoTimer);
    clearInterval(session.timer);
    stopListening();
    stopSpeaking();
    stopVad();
    session.echoUntil = 0;
    session.buffer = "";
    session.pendingSend = false;
    session.queued = null;
    announceVoiceSession(false);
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
      // Release the microphone entirely while muted: the VAD stream included.
      stopVad();
      setPhase(session.speaking ? "speaking" : "listening");
    } else {
      startVad().catch(noteUnavailable);
      setPhase(session.speaking ? "speaking" : "listening");
    }
    syncListening();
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
    stopSpeaking({ tailMs: 1000 });
    addLog("you", "(interrupted)");
    setPhase("listening");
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
    if (!document.hidden) syncListening();
  });

  setPhase("ended");
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") showMini();
  });
  window.addEventListener("pagehide", () => {
    if (session.active) endSession();
  });
}
