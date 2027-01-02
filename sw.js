const CACHE_NAME = "fire-counsel-shell-v83";
const APP_CACHE_PREFIX = "fire-counsel-shell-";
// The engines are large, so a new version of the site keeps them. The name holds
// their package versions: change it when backend/package.json changes one.
const ENGINE_CACHE = "fire-counsel-engines-pdfjs6.5.438-jszip3.10.2-mammoth1.13.0-ort1.31.1-phonemizer1.2.1-tesseract7.0.0";
const ENGINE_CACHE_PREFIX = "fire-counsel-engines-";
const APP_SHELL = [
  "./", "./", "./ai", "./examiner",
  "./site.css", "./home-hero.css", "./home-learning.css", "./home-ai.css", "./home-case-video.css", "./home-ending.css", "./public-pages.css", "./about", "./features", "./home-ending.mjs", "./branding.css", "./site.js", "./home-hero.mjs", "./home-learning-video.mjs", "./home-ai.mjs", "./home-ai-access.mjs", "./homepage-copy.mjs", "./homepage-media.mjs", "./home-case-video.mjs", "./integrations.css", "./auth-gate.css",
  "./research-search.mjs", "./installation.mjs", "./request-scope.mjs", "./auth-gate.mjs", "./registration-gate.mjs",
  "./auth", "./auth.css", "./auth-page.mjs", "./complete-profile", "./complete-profile.css", "./complete-profile.mjs",
  "./ai-studio.css", "./ai-page.css", "./ai-voice.css", "./ai-studio.mjs", "./ai-voice.mjs", "./ai-markdown.mjs", "./admin-escape.mjs", "./presence.mjs", "./pdf-reader.mjs",
  "./examiner.css", "./examiner-home.css", "./examiner.mjs", "./examiner-home.mjs", "./examiner-voice.mjs", "./examiner-packet.mjs",
  "./assets/images/examiner-globe.jpg",
  "./preloader.css", "./preloader.js",
  "./library", "./library.css", "./library.mjs", "./library-core.mjs", "./library-dom.mjs", "./library-store.mjs", "./library-bridge.mjs", "./library-shelf.mjs", "./library-reader.mjs", "./library-extract.mjs", "./library-formats.mjs", "./library-mp3.mjs", "./library-voice.mjs", "./library-voice-worker.mjs", "./library-kokoro.mjs", "./library-pronounce.mjs",
  "./data/site-content.json", "./manifest.webmanifest", "./pwa-install.css", "./pwa-install.mjs",
  "./assets/fire-counsel-192.png", "./assets/fire-counsel-512.png", "./assets/fire-counsel-maskable-512.png", "./assets/apple-touch-icon.png",
  "./assets/images/fire-counsel-flame.png", "./assets/images/pexels-law-judge.jpg",
  "./assets/images/library-hero.jpg", "./assets/images/library-flame.svg", "./assets/fonts/figtree.woff2",
  "./assets/images/law-bg-dark.jpg", "./assets/images/law-bg-dark-portrait.jpg",
  "./assets/images/flame-shape-mask.png"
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

// The student workspace is the way into the Library for a signed-in student, so
// its own shell is kept too: a phone with no connection can still open the
// workspace and read the documents already saved in the browser's library.
const WORKSPACE_PATH = /^\/(?:student-workspace(?:\/|$)|assets\/student-workspace\/)/;

function cacheKey(request, url) {
  // The fingerprint in a bundle name changes with every build, so the full path
  // is safe to keep. Query strings are not.
  return request.mode === "navigate" ? url.pathname : url.href;
}

async function workspaceResponse(request, url) {
  const cache = await caches.open(CACHE_NAME);
  const key = cacheKey(request, url);
  const cached = await cache.match(key);
  const network = fetch(request).then(async response => {
    if (response && response.status === 200 && response.type === "basic") await cache.put(key, response.clone());
    return response;
  });
  if (!cached) return network;
  // A cached shell opens at once; the newer one is kept for the next visit.
  network.catch(() => {});
  return cached;
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "GET" && url.origin === self.location.origin && WORKSPACE_PATH.test(url.pathname)) {
    event.respondWith(workspaceResponse(request, url));
    return;
  }
  // Never cache authenticated replies, runtime Firebase config, admin pages, or
  // arbitrary same-origin responses. Only the explicit public app shell is cached.
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname === "/api" || url.pathname.startsWith("/api/") || request.headers.has("authorization") || request.headers.has("x-fire-counsel-installation") || request.cache === "no-store" || request.headers.get("cache-control")?.includes("no-store") || !(SHELL_PATHS.has(url.pathname) || ENGINE_PATHS.has(url.pathname))) return;

  // HTML, JSON, styles and shell scripts revalidate online. Offline requests
  // still use the cached copy; the engines remain cache-first.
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

// Exam-invitation push: the server sends a small JSON payload when a host
// invites this student (services/exams/pushNotify.js). Show it as a phone
// notification and open the Examiner when tapped.
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = payload.title || "Exam invitation waiting";
  const options = {
    body: payload.body || "You have been invited to sit an examination. Open Fire Counsel Ai Examiner to accept.",
    icon: payload.icon || "./assets/fire-counsel-192.png",
    badge: payload.badge || "./assets/fire-counsel-192.png",
    tag: payload.tag || "exam-invitation",
    data: { url: payload.url || "./examiner" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "./examiner", self.location.href).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ("focus" in client) {
          if ("navigate" in client) client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
