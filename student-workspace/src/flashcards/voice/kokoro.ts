/**
 * The flashcards read with the same voice as the Library.
 *
 * No cloud service is called and no text leaves the phone: `/library-voice-worker.mjs`
 * (the Library's own worker) downloads the Kokoro model once, keeps it in the
 * browser's cache, and turns a line of a card into sound. The worker is shared,
 * so a student who has listened in the Library already has the voice and a
 * flashcard starts reading immediately. Offline is the normal case once the
 * files are on the device, which is why the device's own robotic voice is only
 * a fallback for a first read without a connection.
 *
 * The words are made by the same rules as the Library — citations, Latin
 * maxims, Nigerian names and markdown are all read as the Library reads them,
 * because the worker runs them through `library-kokoro.mjs` itself.
 */
import { KOKORO_BYTES, KOKORO_SAMPLE_RATE, KOKORO_VOICES, splitForSpeech, wavBytes } from "../../../../library-kokoro.mjs";

/** The voices a student can choose from, in the Library's order (British first). */
export const FLASHCARD_VOICES = KOKORO_VOICES.map(({ id, name, detail }: { id: string; name: string; detail: string }) => ({
  id,
  name,
  detail,
}));

/** The voice heard before a student chooses one: the closest to Nigerian English. */
export const DEFAULT_FLASHCARD_VOICE = KOKORO_VOICES[0].id as string;

export type VoiceStage = "off" | "downloading" | "starting" | "ready" | "failed";

export interface VoiceStatus {
  stage: VoiceStage;
  loaded: number;
  total: number;
  webgpu: boolean | null;
  error: string;
}

/** Where the Library's worker lives: the site's root, not this bundle's folder. */
const WORKER_URL = new URL("library-voice-worker.mjs", new URL("../", new URL(import.meta.env.BASE_URL, window.location.origin))).href;

/**
 * Threads the engine may use. The workspace page is not cross-origin isolated
 * (an iframe cannot be), so the shared-memory build of the engine is not
 * allowed there and one thread is the honest number — the same single thread
 * the Library tab itself gets.
 */
const threadsHere = () => (globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1);

/** Silence put between two breaths of one card, in seconds. */
const BREATH = 0.22;
/** A sentence that takes longer than this is not coming; the device voice reads instead. */
const PATIENCE = 45_000;

interface Job {
  resolve: (samples: Float32Array) => void;
  reject: (error: Error) => void;
  timer: number;
}

class KokoroReader {
  #worker: Worker | null = null;
  #starting: Promise<void> | null = null;
  #start: { resolve: () => void; reject: (error: Error) => void } | null = null;
  #jobs = new Map<number, Job>();
  #next = 1;
  #voice = DEFAULT_FLASHCARD_VOICE;
  #status: VoiceStatus = { stage: "off", loaded: 0, total: KOKORO_BYTES, webgpu: null, error: "" };
  #watchers = new Set<(status: VoiceStatus) => void>();

  get status(): VoiceStatus {
    return this.#status;
  }

  get ready(): boolean {
    return this.#status.stage === "ready";
  }

  /** Runs `run` whenever the download or the engine moves on. Returns a stop function. */
  watch(run: (status: VoiceStatus) => void): () => void {
    this.#watchers.add(run);
    run(this.#status);
    return () => {
      this.#watchers.delete(run);
    };
  }

  #announce(): void {
    for (const run of [...this.#watchers]) run(this.#status);
  }

  /** Downloads and starts the voice. Safe to call on every read: only the first does work. */
  prepare(voice: string = this.#voice): Promise<void> {
    this.#voice = voice;
    if (this.#status.stage === "ready") return Promise.resolve();
    if (this.#starting) return this.#starting;
    this.#starting = new Promise<void>((resolve, reject) => {
      this.#start = { resolve, reject };
      this.#status = { ...this.#status, stage: "downloading", loaded: 0, total: KOKORO_BYTES, error: "" };
      this.#announce();
      let worker: Worker;
      try {
        worker = new Worker(WORKER_URL, { type: "module" });
      } catch (error) {
        this.#fail(error instanceof Error ? error.message : "The voice could not start");
        return;
      }
      this.#worker = worker;
      worker.onmessage = ({ data }: MessageEvent) => this.#receive(data);
      worker.onerror = (event: ErrorEvent) => this.#fail(event.message || "The voice could not start");
      worker.postMessage({ type: "load", threads: threadsHere(), voice, webgpu: "gpu" in navigator });
    });
    // A rejection is reported to whoever asked first; this only stops the
    // browser reporting an unhandled rejection for a download nobody awaited.
    this.#starting.catch(() => {});
    return this.#starting;
  }

  #receive(data: { type?: string; loaded?: number; starting?: boolean; id?: number; samples?: Float32Array; message?: string; webgpu?: boolean }): void {
    switch (data.type) {
      case "plan":
        this.#status = { ...this.#status, webgpu: Boolean(data.webgpu) };
        this.#announce();
        break;
      case "progress":
        if (typeof data.loaded === "number") this.#status = { ...this.#status, loaded: Math.min(data.loaded, this.#status.total) };
        if (data.starting) this.#status = { ...this.#status, stage: "starting" };
        this.#announce();
        break;
      case "ready":
        this.#status = { ...this.#status, stage: "ready", loaded: this.#status.total };
        this.#announce();
        this.#start?.resolve();
        this.#start = null;
        break;
      case "audio": {
        const job = typeof data.id === "number" ? this.#jobs.get(data.id) : undefined;
        if (!job) break;
        window.clearTimeout(job.timer);
        this.#jobs.delete(data.id as number);
        job.resolve(Float32Array.from(data.samples || []));
        break;
      }
      case "failed": {
        const message = data.message || "The voice could not read this card";
        const job = typeof data.id === "number" ? this.#jobs.get(data.id) : undefined;
        if (job && typeof data.id === "number") {
          window.clearTimeout(job.timer);
          this.#jobs.delete(data.id);
          job.reject(new Error(message));
          break;
        }
        this.#fail(message);
        break;
      }
      default:
        break;
    }
  }

  #fail(message: string): void {
    this.#status = { ...this.#status, stage: "failed", error: message };
    this.#announce();
    this.#start?.reject(new Error(message));
    this.#start = null;
    this.#starting = null;
    for (const job of this.#jobs.values()) {
      window.clearTimeout(job.timer);
      job.reject(new Error(message));
    }
    this.#jobs.clear();
    this.#worker?.terminate();
    this.#worker = null;
  }

  /** One sentence, as samples. */
  #sentence(text: string, voice: string, speed: number): Promise<Float32Array> {
    const worker = this.#worker;
    if (!worker) return Promise.reject(new Error("The voice is not ready"));
    const id = this.#next++;
    return new Promise<Float32Array>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.#jobs.delete(id);
        reject(new Error("The voice took too long"));
      }, PATIENCE);
      this.#jobs.set(id, { resolve, reject, timer });
      worker.postMessage({ type: "speak", id, text, voice, speed });
    });
  }

  /**
   * A card, read in whole breaths: the text is cut where a voice would pause,
   * the pieces are made one after another, and they arrive as one WAV file the
   * player can pause, resume and seek.
   */
  async speak(text: string, { voice = this.#voice, speed = 1, signal }: { voice?: string; speed?: number; signal?: AbortSignal } = {}): Promise<Blob> {
    await this.prepare(voice);
    const units = splitForSpeech(text);
    if (!units.length) throw new Error("There is nothing to read");
    const pieces: Float32Array[] = [];
    for (const unit of units) {
      if (signal?.aborted) throw new Error("stopped");
      pieces.push(await this.#sentence(unit, voice, speed));
    }
    const gap = Math.round(BREATH * KOKORO_SAMPLE_RATE);
    const total = pieces.reduce((sum, piece) => sum + piece.length, 0) + gap * Math.max(0, pieces.length - 1);
    const joined = new Float32Array(total);
    let at = 0;
    for (const piece of pieces) {
      joined.set(piece, at);
      at += piece.length + gap;
    }
    return new Blob([wavBytes(joined)], { type: "audio/wav" });
  }

  /** Stops the sentence being made and everything queued behind it. */
  stop(): void {
    this.#worker?.postMessage({ type: "cancel" });
    for (const job of this.#jobs.values()) {
      window.clearTimeout(job.timer);
      job.reject(new Error("stopped"));
    }
    this.#jobs.clear();
  }
}

/** One engine for the page: the download, the worker and the cache are shared. */
export const flashcardVoice = new KokoroReader();
