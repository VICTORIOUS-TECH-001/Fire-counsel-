const CACHE_NAME = "fire-counsel-shell-v75";
const APP_CACHE_PREFIX = "fire-counsel-shell-";
// The engines are large, so a new version of the site keeps them. The name holds
// their package versions: change it when backend/package.json changes one.
const ENGINE_CACHE = "fire-counsel-engines-pdfjs6.5.438-jszip3.10.2-mammoth1.13.0-ort1.31.1-phonemizer1.2.1-tesseract7.0.0";
const ENGINE_CACHE_PREFIX = "fire-counsel-engines-";
const APP_SHELL = [
  "./", "./index.html", "./study.html", "./ai.html", "./examiner.html", "./student-dashboard.html", "./student-dashboard.css", "./student-dashboard.mjs", "./complete-profile.html", "./complete-profile.css", "./complete-profile.mjs", "./auth.html", "./auth.css", "./auth-page.mjs",
  "./site.css", "./home-hero.css", "./home-learning.css", "./home-ai.css", "./home-case-video.css", "./home-ending.css", "./public-pages.css", "./about.html", "./features.html", "./home-ending.mjs", "./branding.css", "./site.js", "./home-hero.mjs", "./home-learning-video.mjs", "./home-ai.mjs", "./home-ai-access.mjs", "./homepage-copy.mjs", "./homepage-media.mjs", "./home-case-video.mjs", "./styles.css", "./app.js", "./integrations.css", "./auth-gate.css",
  "./study-materials.mjs", "./research-search.mjs", "./student-profile.mjs", "./installation.mjs", "./request-scope.mjs", "./auth-gate.mjs", "./registration-gate.mjs",
  "./ai-studio.css", "./ai-page.css", "./ai-studio.mjs", "./ai-markdown.mjs", "./presence.mjs", "./pdf-reader.mjs",
  "./examiner.css", "./examiner.mjs", "./examiner-voice.mjs", "./examiner-packet.mjs",
  "./preloader.css", "./preloader.js", "./workspace.css", "./workspace.mjs", "./workspace-config.mjs",
  "./library.html", "./library.css", "./library.mjs", "./library-core.mjs", "./library-dom.mjs", "./library-store.mjs", "./library-shelf.mjs", "./library-reader.mjs", "./library-extract.mjs", "./library-formats.mjs", "./library-mp3.mjs", "./library-voice.mjs", "./library-voice-worker.mjs", "./library-kokoro.mjs", "./library-pronounce.mjs",
  "./data/site-content.json", "./manifest.webmanifest",
  "./assets/fire-counsel-192.png", "./assets/fire-counsel-512.png",
  "./assets/images/fire-counsel-flame.png", "./assets/images/pexels-law-judge.jpg",
  "./assets/images/library-hero.jpg", "./assets/images/library-flame.svg", "./assets/fonts/figtree.woff2",
  "./assets/images/law-bg-dark.jpg", "./assets/images/law-bg-dark-portrait.jpg",
  "./assets/images/flame-shape-mask.png",
  "./assets/images/workspace-hero.jpg", "./assets/images/workspace-quote.jpg"
];
const SHELL_PATHS = new Set(APP_SHELL.map(path => new URL(path, self.location.href).pathname));
// The Kokoro model, its 15 MB engine and its voices are not here: the Library
// downloads and keeps those itself (library-voice-worker.mjs).
// The engines that open files, read pictures and speak are cached the first time
// they are used (not at install: they are large, and static copies of the site
// do not have them), so saved documents open and can be read aloud offline.
const ENGINE_PATHS = new Set([
  "./vendor/pdfjs/build/pdf.min.mjs", "./vendor/pdfjs/build/pdf.worker.min.mjs", "./vendor/jszip/jszip.min.js", "./vendor/lamejs/lame.min.js", "./vendor/mammoth/mammoth.browser.min.js",
  "./vendor/ort/ort.wasm.min.mjs", "./vendor/ort/ort-wasm-simd-threaded.mjs", "./vendor/phonemizer/phonemizer.js",
  "./vendor/tesseract/tesseract.esm.min.js", "./vendor/tesseract/worker.min.js", "./vendor/tesseract/lang/eng.traineddata.gz",
  "./vendor/tesseract/core/tesseract-core-lstm.wasm.js", "./vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js", "./vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js"
].map(path => new URL(path, self.location.href).pathname));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  // Remove only older FIRE COUNSEL Ai app-shell caches. Never clear IndexedDB or localStorage.
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => (key.startsWith(APP_CACHE_PREFIX) && key !== CACHE_NAME) || (key.startsWith(ENGINE_CACHE_PREFIX) && key !== ENGINE_CACHE)).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  // Never cache authenticated replies, runtime Firebase config, admin pages, or
  // arbitrary same-origin responses. Only the explicit public/study shell is cached.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/") || request.headers.has("authorization") || request.cache === "no-store" || !(SHELL_PATHS.has(url.pathname) || ENGINE_PATHS.has(url.pathname))) return;

  // HTML, JSON, styles and shell scripts revalidate online. In particular, an old
  // examiner.mjs must not keep redirecting submissions with the exam ID instead
  // of the session/attempt ID required by Results Centre, and a cached stylesheet
  // must never repaint a page in the previous design. Offline requests still use
  // the cached copy; the engines remain cache-first.
  const networkFirst = request.mode === "navigate"
    || url.pathname.endsWith(".html")
    || url.pathname.endsWith(".json")
    || url.pathname.endsWith(".css")
    || (SHELL_PATHS.has(url.pathname) && /\.(?:js|mjs)$/.test(url.pathname));

  async function updateFromNetwork() {
    const response = await fetch(request, { cache: networkFirst ? "no-store" : "default" });
    if (response && response.status === 200 && response.type === "basic") {
      const cache = await caches.open(ENGINE_PATHS.has(url.pathname) ? ENGINE_CACHE : CACHE_NAME);
      // Query strings must not grow the app cache without bound.
      await cache.put(url.pathname, response.clone());
    }
    return response;
  }

  event.respondWith((async () => {
    const cached = await caches.match(url.pathname);
    if (cached && !networkFirst) return cached;
    try {
      return await updateFromNetwork();
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
