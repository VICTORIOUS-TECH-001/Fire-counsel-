// FIRE COUNSEL Case Portal PWA install sheet - "Install Fire Counsel Case Portal?" with our
// own flame logo, shown on the home screen (and the other student pages)
// until the app is installed. Once the user has installed it, the sheet
// stops for good: it never shows in standalone display mode, and the
// `appinstalled` event (and standalone detection) persists an installed
// marker that suppresses it on every later visit. Cancelling or closing
// the sheet snoozes it for a week instead of nagging on every visit.
//
// Chromium fires `beforeinstallprompt` when the PWA is installable; that
// prompt is captured and deferred to the Install button. iOS Safari never
// fires it, so there the sheet explains Share -> Add to Home Screen.

export const PWA_INSTALLED_KEY = "fire-counsel-pwa-installed-v1";
export const PWA_DISMISSED_KEY = "fire-counsel-pwa-dismissed-v1";
export const PWA_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export const PWA_SHEET_ID = "fc-pwa-install";

// True when the page is already running as the installed app: the standard
// display-mode media query, the iOS `navigator.standalone` flag, or an
// Android `android-app://` referrer from the installed home-screen app.
export function detectStandalone({ matchMedia = null, navigatorObj = null, referrer = "" } = {}) {
  try {
    if (matchMedia?.("(display-mode: standalone)")?.matches) return true;
    if (matchMedia?.("(display-mode: fullscreen)")?.matches) return true;
    if (matchMedia?.("(display-mode: minimal-ui)")?.matches) return true;
  } catch { /* older engines without matchMedia */ }
  if (navigatorObj?.standalone === true) return true;
  return typeof referrer === "string" && referrer.startsWith("android-app://");
}

// iOS / iPadOS Safari has no install prompt API. iPadOS reports a desktop
// Macintosh user agent, so touch support distinguishes it there.
export function isAppleMobile({ userAgent = "", maxTouchPoints = 0 } = {}) {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function isSnoozed(storedValue, now = Date.now()) {
  const dismissedAt = Number(storedValue);
  return Number.isFinite(dismissedAt) && dismissedAt > 0 && now - dismissedAt < PWA_SNOOZE_MS;
}

function readFlag(key) {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}
function writeFlag(key, value) {
  try { globalThis.localStorage?.setItem(key, value); } catch { /* private mode: the sheet simply returns next visit */ }
}
function clearFlag(key) {
  try { globalThis.localStorage?.removeItem(key); } catch { /* ignore */ }
}

function boot() {
  if (document.querySelector(`#${PWA_SHEET_ID}`)) return;

  const standalone = detectStandalone({
    matchMedia: query => window.matchMedia(query),
    navigatorObj: navigator,
    referrer: document.referrer
  });
  // Launched from the home-screen icon: the user has installed it, so the
  // sheet stops permanently (persisted in case they later open the site
  // in a browser tab, where standalone no longer applies).
  if (standalone) {
    writeFlag(PWA_INSTALLED_KEY, "1");
    clearFlag(PWA_DISMISSED_KEY);
  }
  const isInstalled = () => standalone || readFlag(PWA_INSTALLED_KEY) === "1";
  const snoozed = () => isSnoozed(readFlag(PWA_DISMISSED_KEY));

  // --- Build the sheet (our own flame logo, never the mockup artwork) ---
  const asset = path => new URL(path, import.meta.url).href;
  const backdrop = document.createElement("div");
  backdrop.className = "fc-pwa-backdrop";
  backdrop.id = PWA_SHEET_ID;
  backdrop.hidden = true;

  const sheet = document.createElement("div");
  sheet.className = "fc-pwa-sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", "fc-pwa-title");
  sheet.setAttribute("aria-describedby", "fc-pwa-desc");

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "fc-pwa-close";
  closeButton.setAttribute("aria-label", "Close install prompt");
  closeButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19"/></svg>';

  const brand = document.createElement("div");
  brand.className = "fc-pwa-brand";
  const logoTile = document.createElement("span");
  logoTile.className = "fc-pwa-logo";
  logoTile.setAttribute("aria-hidden", "true");
  const logo = document.createElement("img");
  // The rebuilt 512px PWA icon (tools/build-pwa-icons.mjs): our own flame
  // artwork large on its black tile, exactly as it appears on the home
  // screen once installed.
  logo.src = asset("./assets/fire-counsel-512.png");
  logo.alt = "";
  logo.width = 512;
  logo.height = 512;
  logoTile.append(logo);
  const brandCopy = document.createElement("div");
  brandCopy.className = "fc-pwa-brand-copy";
  const appName = document.createElement("p");
  appName.className = "fc-pwa-name";
  const fireWord = document.createElement("span");
  fireWord.textContent = "Fire ";
  const counselWord = document.createElement("span");
  counselWord.className = "fc-pwa-name-accent";
  counselWord.textContent = "Counsel Case Portal";
  appName.append(fireWord, counselWord);
  const tagline = document.createElement("p");
  tagline.className = "fc-pwa-tagline";
  tagline.textContent = "Study Smart. Succeed More.";
  brandCopy.append(appName, tagline);
  brand.append(logoTile, brandCopy);

  const title = document.createElement("h2");
  title.className = "fc-pwa-title";
  title.id = "fc-pwa-title";
  title.textContent = "Install Fire Counsel Case Portal?";

  const description = document.createElement("p");
  description.className = "fc-pwa-desc";
  description.id = "fc-pwa-desc";
  description.textContent = "This will install the Fire Counsel Case Portal app on your device.";

  const help = document.createElement("p");
  help.className = "fc-pwa-help";
  help.id = "fc-pwa-help";
  help.hidden = true;

  const actions = document.createElement("div");
  actions.className = "fc-pwa-actions";
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "fc-pwa-cancel";
  cancelButton.textContent = "Cancel";
  const installButton = document.createElement("button");
  installButton.type = "button";
  installButton.className = "fc-pwa-install";
  installButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 21h16"/></svg>';
  const installLabel = document.createElement("span");
  installLabel.textContent = "Install";
  installButton.append(installLabel);
  actions.append(cancelButton, installButton);

  sheet.append(closeButton, brand, title, description, help, actions);
  backdrop.append(sheet);
  document.body.append(backdrop);

  // --- Show / hide -------------------------------------------------------
  let deferredPrompt = null;
  let previouslyFocused = null;

  const appleMobile = isAppleMobile({
    userAgent: navigator.userAgent ?? "",
    maxTouchPoints: navigator.maxTouchPoints ?? 0
  });
  if (appleMobile) sheet.dataset.platform = "ios";

  function showSheet() {
    if (!backdrop.hidden) return;
    previouslyFocused = document.activeElement;
    backdrop.hidden = false;
    document.documentElement.classList.add("fc-pwa-open");
    cancelButton.focus();
  }

  function hideSheet() {
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    document.documentElement.classList.remove("fc-pwa-open");
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
    previouslyFocused = null;
  }

  function showInstallPrompt({ force = false } = {}) {
    // Installed (or running standalone from the home screen): never again.
    if (isInstalled()) { hideSheet(); return false; }
    if (!force && snoozed()) return false;
    showSheet();
    return true;
  }

  function dismissSheet() {
    writeFlag(PWA_DISMISSED_KEY, String(Date.now()));
    hideSheet();
  }

  function showHelp() {
    help.textContent = appleMobile
      ? "Tap the Share button in Safari, then choose “Add to Home Screen” to install Fire Counsel Case Portal on this device."
      : "Open your browser menu (⋮), then choose “Install app” or “Add to Home screen” to install Fire Counsel Case Portal on this device.";
    help.hidden = false;
    installLabel.textContent = "Got it";
  }

  async function onInstall() {
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try { promptEvent.prompt(); } catch { /* browser refused: fall through to help */ }
      let outcome = "dismissed";
      try { outcome = (await promptEvent.userChoice)?.outcome ?? outcome; } catch { /* keep dismissed */ }
      hideSheet();
      // Accepted installs are confirmed permanently by `appinstalled`
      // (and, when launched, by standalone detection). A dismissal just
      // snoozes the sheet, exactly like Cancel.
      if (outcome !== "accepted") writeFlag(PWA_DISMISSED_KEY, String(Date.now()));
      return;
    }
    if (!help.hidden) { dismissSheet(); return; }
    showHelp();
    cancelButton.focus();
  }

  installButton.addEventListener("click", onInstall);
  cancelButton.addEventListener("click", dismissSheet);
  closeButton.addEventListener("click", dismissSheet);
  backdrop.addEventListener("pointerdown", event => {
    if (event.target === backdrop) dismissSheet();
  });
  document.addEventListener("keydown", event => {
    if (backdrop.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); dismissSheet(); return; }
    if (event.key !== "Tab") return;
    const focusable = [closeButton, cancelButton, installButton];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  // Capture Chromium's install prompt and present our branded sheet
  // instead of the browser's mini-infobar.
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallPrompt();
  });

  // The install finished: stop permanently, on this and every later visit.
  window.addEventListener("appinstalled", () => {
    writeFlag(PWA_INSTALLED_KEY, "1");
    clearFlag(PWA_DISMISSED_KEY);
    deferredPrompt = null;
    hideSheet();
  });

  window.addEventListener("fire-counsel:show-install", () => showInstallPrompt({ force: true }));

  // iOS Safari never fires beforeinstallprompt; offer the sheet there too
  // (unless already installed or recently dismissed).
  if (appleMobile) setTimeout(() => showInstallPrompt(), 1600);

  // Register the worker beside this module. In the production portal this
  // module is /cases/pwa-install.mjs, so the worker and scope stay under
  // /cases/ instead of accidentally replacing the site's root worker.
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    const scope = new URL("./", import.meta.url).pathname;
    navigator.serviceWorker.register(asset("./sw.js"), { scope }).catch(() => {});
  }

  window.FireCounselPWA = {
    showInstallPrompt,
    hideInstallPrompt: hideSheet,
    isInstalled,
    hasDeferredPrompt: () => deferredPrompt !== null
  };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.body) boot();
  else document.addEventListener("DOMContentLoaded", boot, { once: true });
}
