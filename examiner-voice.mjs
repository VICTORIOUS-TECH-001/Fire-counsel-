// FIRE COUNSEL Ai Examiner voice — free, limit-free spoken prompts for the exam.
//
// Two engines, no API keys and no usage quotas:
//   1. Web Speech API (default): built into the phone/browser, works offline,
//      unlimited — the same engine Fire Counsel Ai's read-aloud already uses.
//   2. Kokoro (opt-in): the open Apache-2.0 Kokoro-82M model running 100%
//      locally in the browser through kokoro-js. One-time voice-model download
//      (cached by the browser), then completely offline and unlimited. If the
//      model or CDN cannot load, every utterance falls back to the device
//      voice automatically — the Examiner never goes silent.
//
// Hosted Kokoro/other TTS APIs are deliberately not used: they need keys and
// hit rate limits, which fails the "run without hitting limits" requirement.

export const VOICE_PREF_KEY = "fire-counsel-examiner-voice-v1";
const KOKORO_MODULE_URL = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";
const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const KOKORO_VOICE = "af_heart";

const DEFAULT_PREFS = { engine: "web", muted: false };

let events = { onState: null, onFallback: null };
let aborted = false;
let speaking = false;
let activeSource = null;
let audioContext = null;
let kokoroLoading = null;
let kokoroTts = null;

function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readVoicePref(storage = defaultStorage()) {
  if (!storage) return { ...DEFAULT_PREFS };
  try {
    const raw = JSON.parse(storage.getItem(VOICE_PREF_KEY) || "null");
    return {
      engine: raw?.engine === "kokoro" ? "kokoro" : "web",
      muted: Boolean(raw?.muted)
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveVoicePref(patch, storage = defaultStorage()) {
  const next = { ...readVoicePref(storage), ...patch };
  if (storage) {
    try {
      storage.setItem(VOICE_PREF_KEY, JSON.stringify(next));
    } catch {
      /* private mode: prefs last for this session only */
    }
  }
  return next;
}

/** UI hook: onState(text) for status lines, onFallback(error) when Kokoro hands over to the device voice. */
export function setVoiceEvents(handlers = {}) {
  events = { onState: handlers.onState || null, onFallback: handlers.onFallback || null };
}

export function webSpeechSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
}

export function isSpeaking() {
  return speaking;
}

function emitState(text) {
  if (events.onState) {
    try {
      events.onState(text);
    } catch {
      /* ignore listener errors */
    }
  }
}

function emitFallback(error) {
  if (events.onFallback) {
    try {
      events.onFallback(error);
    } catch {
      /* ignore listener errors */
    }
  }
}

/** Splits text into speakable chunks: sentence-sized, capped at `max` chars. */
export function splitForSpeech(text, max = 220) {
  const source = String(text || "").replace(/\s+/g, " ").trim();
  if (!source) return [];
  const sentences = source.match(/[^.!?]+[.!?]+["')\]]*|\S[^.!?]*$/g) || [source];
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (`${current} ${piece}`.trim().length > max && current) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
    while (current.length > max) {
      const cut = current.lastIndexOf(" ", max);
      const index = cut > Math.floor(max / 2) ? cut : max;
      chunks.push(current.slice(0, index).trim());
      current = current.slice(index).trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pickVoice() {
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const english = voices.filter(voice => /^en(-|_)?/i.test(voice.lang || ""));
  const preferred = english.find(voice => /natural|google|enhanced|samantha|serena|karen|moira/i.test(voice.name))
    || english.find(voice => /en-(ng|gb|za)/i.test(voice.lang))
    || english[0];
  return preferred || voices[0];
}

function speakWithDevice(text) {
  return new Promise(resolve => {
    const synth = window.speechSynthesis;
    const chunks = splitForSpeech(text);
    let index = 0;
    let keepAlive = null;

    const finish = () => {
      if (keepAlive) clearInterval(keepAlive);
      synth.cancel();
      resolve();
    };
    const next = () => {
      if (aborted || index >= chunks.length) {
        finish();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[index++]);
      const voice = pickVoice();
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-US";
      utterance.rate = 0.98;
      utterance.pitch = 1;
      utterance.onend = next;
      utterance.onerror = next;
      synth.speak(utterance);
    };

    synth.cancel();
    // Chrome can stall long utterances; a gentle resume keeps them moving.
    keepAlive = setInterval(() => {
      if (!aborted && synth.speaking) synth.resume();
    }, 8000);
    next();
  });
}

function getAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) audioContext = new Ctor();
  return audioContext;
}

async function ensureKokoro(onProgress) {
  if (kokoroTts) return kokoroTts;
  if (!kokoroLoading) {
    kokoroLoading = (async () => {
      emitState("Loading the Kokoro natural voice…");
      const module = await import(/* @vite-ignore */ KOKORO_MODULE_URL);
      const tts = await module.KokoroTTS.from_pretrained(KOKORO_MODEL, {
        dtype: "q8",
        device: "wasm",
        progress_callback: progress => {
          if (!onProgress) return;
          if (progress?.status === "progress" && progress.total) {
            const pct = Math.max(0, Math.min(100, Math.round((progress.loaded / progress.total) * 100)));
            emitState(`Downloading Kokoro voice model — ${pct}%`);
          } else if (progress?.status === "ready") {
            emitState("Kokoro voice ready.");
          }
        }
      });
      kokoroTts = tts;
      return tts;
    })().catch(error => {
      kokoroLoading = null;
      throw error;
    });
  }
  return kokoroLoading;
}

/** Preloads the Kokoro model (one-time download) so the first prompt is instant. */
export function prepareKokoro(onProgress) {
  return ensureKokoro(onProgress);
}

export function kokoroReady() {
  return Boolean(kokoroTts);
}

function playRawAudio(raw) {
  const ctx = getAudioContext();
  if (!ctx) return Promise.reject(new Error("Audio playback is not supported in this browser."));
  const data = raw?.audio;
  const sampleRate = raw?.sampling_rate || 24000;
  const channels = data instanceof Float32Array ? [data]
    : Array.isArray(data) && data[0] instanceof Float32Array ? data
    : data ? [Float32Array.from(data)] : null;
  const frames = channels?.[0]?.length || 0;
  if (!frames) return Promise.reject(new Error("The voice model returned no audio."));
  return ctx.resume().catch(() => {}).then(() => new Promise((resolve, reject) => {
    const buffer = ctx.createBuffer(channels.length, frames, sampleRate);
    channels.forEach((channel, i) => buffer.copyToChannel(channel, i));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    activeSource = source;
    source.onended = () => {
      if (activeSource === source) activeSource = null;
      resolve();
    };
    try {
      source.start();
    } catch (error) {
      activeSource = null;
      reject(error);
    }
  }));
}

async function speakWithKokoro(text, onProgress) {
  const tts = await ensureKokoro(onProgress);
  const chunks = splitForSpeech(text, 240);
  for (const chunk of chunks) {
    if (aborted) return;
    const raw = await tts.generate(chunk, { voice: KOKORO_VOICE, speed: 1 });
    if (aborted) return;
    await playRawAudio(raw);
  }
}

/**
 * Speaks `text` with the selected engine. Resolves when the utterance ends.
 * Muted preference, an empty string or a missing engine resolve immediately.
 */
export async function speak(text, { onProgress } = {}) {
  const content = String(text || "").trim();
  cancelSpeech();
  if (!content) return;
  const pref = readVoicePref();
  if (pref.muted) return;
  speaking = true;
  aborted = false;
  try {
    if (pref.engine === "kokoro" && webSpeechSupported()) {
      try {
        await speakWithKokoro(content, onProgress);
        return;
      } catch (error) {
        emitFallback(error);
      }
    }
    if (webSpeechSupported()) {
      await speakWithDevice(content);
    } else {
      emitState("Voice is not supported in this browser.");
    }
  } catch (error) {
    // A broken engine must never reject into the page: log and move on.
    console.warn("Voice prompt failed:", error);
  } finally {
    speaking = false;
  }
}

/** Stops any current speech (voice prompts and Kokoro playback). */
export function cancelSpeech() {
  aborted = true;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  if (activeSource) {
    try {
      activeSource.stop();
    } catch {
      /* already stopped */
    }
    activeSource = null;
  }
}
