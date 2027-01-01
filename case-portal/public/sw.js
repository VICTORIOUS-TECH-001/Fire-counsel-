/* Offline shell for the Fire Counsel Case Portal. Text cases live in IndexedDB. */
const SHELL_CACHE = 'fire-counsel-case-portal-shell-v2';
const RUNTIME_CACHE = 'fire-counsel-case-portal-runtime-v2';
const scope = self.registration.scope;
const scopePath = new URL(scope).pathname;
const shellUrl = (file) => new URL(file, scope).href;
const shellFiles = [
  './',
  './index.html',
  './assets/case-portal.js',
  './assets/index.css',
  './manifest.webmanifest',
  './pwa-install.css',
  './pwa-install.mjs',
  './apple-touch-icon.png',
  './assets/fire-counsel-512.png',
  './case-placeholder.svg',
  './icons/fire-counsel-192.png',
  './icons/fire-counsel-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(shellFiles.map(async (file) => {
      try { await cache.add(shellUrl(file)); } catch { /* optional during a partial build */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => (key.startsWith('fire-counsel-case-portal-shell-') && key !== SHELL_CACHE)
        || (key.startsWith('fire-counsel-case-portal-runtime-') && key !== RUNTIME_CACHE))
      .map((key) => caches.delete(key)));
    // Do not delete the image or PDF caches: downloaded cases stay offline.
    await self.clients.claim();
  })());
});

function isPortalRequest(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname === '/cases' || url.pathname.startsWith('/cases/')) return true;
  if (scopePath !== '/') return url.pathname.startsWith(scopePath);
  // Standalone development/preview uses the root scope without caching APIs.
  return url.pathname === '/' || url.pathname === '/index.html'
    || url.pathname === '/manifest.webmanifest' || url.pathname === '/case-placeholder.svg'
    || url.pathname === '/pwa-install.mjs' || url.pathname === '/pwa-install.css'
    || url.pathname === '/apple-touch-icon.png'
    || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/src/assets/')
    || url.pathname.startsWith('/icons/');
}

function shouldRevalidate(request, url) {
  return request.cache === 'no-store'
    || request.mode === 'navigate'
    || url.pathname.endsWith('.html')
    || url.pathname.endsWith('.js')
    || url.pathname.endsWith('.css')
    || url.pathname.endsWith('.webmanifest')
    // A judgment can be replaced by the administrator without changing its
    // slug. Revalidate PDFs online, but retain the cached copy for offline use.
    || url.pathname.endsWith('.pdf');
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!isPortalRequest(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const isShell = url.pathname === '/cases' || url.pathname === '/cases/'
        || url.pathname === '/cases.html' || url.pathname === '/'
        || url.pathname === '/index.html';
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(RUNTIME_CACHE);
          // A server-rendered /cases/<slug> page is not the React shell. Cache
          // it under its own URL instead of replacing the offline app entry.
          await cache.put(isShell ? shellUrl('./index.html') : request, response.clone());
        }
        return response;
      } catch {
        return (isShell
          ? (await caches.match(shellUrl('./index.html'))) || (await caches.match(shellUrl('./')))
          : await caches.match(request))
          || (isShell ? Response.error() : await caches.match(shellUrl('./index.html')))
          || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    const revalidate = shouldRevalidate(request, url);
    if (cached && !revalidate) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(RUNTIME_CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      if (cached) return cached;
      return Response.error();
    }
  })());
});
