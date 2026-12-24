// Fire Counsel Library — the MP3 file: the sentences already made become one
// MP3 with lamejs (LAME, LGPL-3.0), loaded like the other engines — the site's
// own copy first, then the package CDN where a static copy has no /vendor
// folder. The encoding happens in this page: text never leaves the device.

const ENCODER = [
  "/vendor/lamejs/lame.min.js",
  "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js",
];

let loading = null;

/** The encoder, loaded once as the classic script that defines `lamejs`. */
export function loadEncoder() {
  if (!loading) {
    loading = (async () => {
      for (const src of ENCODER) {
        try {
          if (!globalThis.lamejs?.Mp3Encoder) {
            await new Promise((resolve, reject) => {
              const tag = document.createElement("script");
              tag.src = src;
              tag.onload = resolve;
              tag.onerror = () => reject(new Error(`The encoder at ${src} did not load`));
              document.head.append(tag);
            });
          }
          if (globalThis.lamejs?.Mp3Encoder) return globalThis.lamejs;
        } catch (error) {
          if (src === ENCODER[ENCODER.length - 1]) { loading = null; throw error; }
        }
      }
      loading = null;
      throw new Error("The MP3 encoder did not load");
    })();
  }
  return loading;
}

/** The PCM out of a WAV the reader itself made: a 44-byte header, then samples. */
export async function pcmOf(wav) {
  const bytes = new Uint8Array(await wav.arrayBuffer());
  const head = String.fromCharCode(...bytes.subarray(0, 4));
  if (bytes.byteLength < 44 || head !== "RIFF") throw new Error("The sentences did not join into a WAV file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    samples: new Int16Array(bytes.buffer, bytes.byteOffset + 44, (bytes.byteLength - 44) / 2),
    sampleRate: view.getUint32(24, true),
  };
}

/**
 * The PCM as one MP3: mono, the rate the voice made it at, 64 kbps — small
 * enough for a phone to keep a whole book. `onprogress` runs with 0..1 between
 * chunks so the meter keeps moving; `signal` stops it between chunks too.
 */
export async function encodeSamples(samples, sampleRate, lame, { onprogress, signal } = {}) {
  const encoder = new lame.Mp3Encoder(1, sampleRate, 64);
  const parts = [];
  const size = 1152 * 64; // about a second and a half between breaths
  for (let at = 0; at < samples.length; at += size) {
    if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
    const chunk = samples.subarray(at, Math.min(at + size, samples.length));
    const out = encoder.encodeBuffer(chunk);
    if (out.length) parts.push(new Int8Array(out));
    onprogress?.(Math.min(1, (at + chunk.length) / samples.length));
    if (at + size < samples.length) await new Promise((resolve) => setTimeout(resolve, 0)); // let the page paint
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(new Int8Array(tail));
  return parts;
}

/** The joined WAV as one MP3 file (`audio/mpeg`), ready to keep. */
export async function encodeMp3(wav, { onprogress, signal } = {}) {
  const lame = await loadEncoder();
  const { samples, sampleRate } = await pcmOf(wav);
  const parts = await encodeSamples(samples, sampleRate, lame, { onprogress, signal });
  return new Blob(parts, { type: "audio/mpeg" });
}
