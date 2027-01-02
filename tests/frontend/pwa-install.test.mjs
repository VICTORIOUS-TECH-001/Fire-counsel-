import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import {
  PWA_DISMISSED_KEY,
  PWA_INSTALLED_KEY,
  PWA_SNOOZE_MS,
  detectStandalone,
  isAppleMobile,
  isSnoozed
} from "../../pwa-install.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

// Every student-facing landing page carries the install sheet and the
// rebuilt manifest; the staff suites (admin.html, sas.html) never do.
const mountedPages = [
  "index.html", "about.html", "features.html", "terms.html", "privacy.html",
  "auth.html", "complete-profile.html", "ai.html", "examiner.html",
  "library.html", "cases.html", "cases/index.html", "exam-results.html"
];

test("the rebuilt manifest names Fire Counsel Ai and installs with our own flame icons", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.name, "Fire Counsel Ai");
  assert.equal(manifest.short_name, "Fire Counsel Ai");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./index.html");
  assert.equal(manifest.id, "./index.html");
  assert.equal(manifest.background_color, "#08090d");

  const purposes = manifest.icons.map(icon => `${icon.sizes}:${icon.purpose}`);
  assert.deepEqual(purposes, ["192x192:any", "512x512:any", "512x512:maskable"]);
  for (const icon of manifest.icons) {
    const file = resolve(root, icon.src.replace(/^\.\//, ""));
    assert.ok(existsSync(file), `${icon.src} exists`);
    const png = readFileSync(file);
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    const [width, height] = icon.sizes.split("x").map(Number);
    assert.equal(png.readUInt32BE(16), width, `${icon.src} width`);
    assert.equal(png.readUInt32BE(20), height, `${icon.src} height`);
  }
  const appleTouch = readFileSync(resolve(root, "assets/apple-touch-icon.png"));
  assert.equal(appleTouch.readUInt32BE(16), 180);
  assert.equal(appleTouch.readUInt32BE(20), 180);
});

test("the install sheet is mounted on the home screen and the student pages, with our own logo", () => {
  for (const page of mountedPages) {
    const html = read(page);
    assert.match(html, /pwa-install\.css/, `${page} loads the install sheet styles`);
    assert.match(html, /pwa-install\.mjs/, `${page} loads the install sheet module`);
    assert.match(html, /rel="manifest"/, `${page} links the manifest`);
    assert.match(html, /rel="apple-touch-icon"/, `${page} links the apple touch icon`);
    assert.ok(existsSync(resolve(root, "assets/apple-touch-icon.png")));
  }
  for (const page of ["admin.html", "sas.html"]) {
    assert.doesNotMatch(read(page), /pwa-install/, `${page} is a staff tool, not an install landing page`);
  }

  const moduleSource = read("pwa-install.mjs");
  assert.match(moduleSource, /Install Fire Counsel Ai\?/);
  assert.match(moduleSource, /This will install the Fire Counsel Ai app on your device\./);
  assert.match(moduleSource, /assets\/fire-counsel-512\.png/, "the sheet uses our own logo (the rebuilt icon built from the flame artwork)");
  assert.match(moduleSource, /Study Smart\. Succeed More\./);
});

test("the sheet stops for good once the app is installed", () => {
  const moduleSource = read("pwa-install.mjs");
  assert.match(moduleSource, /beforeinstallprompt/);
  assert.match(moduleSource, /appinstalled/);
  assert.match(moduleSource, new RegExp(PWA_INSTALLED_KEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  // Once installed (flag or standalone) the show path refuses and hides.
  assert.match(moduleSource, /if \(isInstalled\(\)\) \{ hideSheet\(\); return false; \}/);
  assert.match(moduleSource, /window\.addEventListener\("appinstalled"/);
  // Launching from the home-screen icon persists the installed marker.
  assert.match(moduleSource, /if \(standalone\) \{[\s\S]*?writeFlag\(PWA_INSTALLED_KEY, "1"\)/);

  const publicFiles = JSON.parse(read("public-files.json"));
  assert.ok(publicFiles.files.includes("pwa-install.mjs"), "the module is served publicly");
  assert.ok(publicFiles.files.includes("pwa-install.css"), "the styles are served publicly");

  const worker = read("sw.js");
  assert.match(worker, /fire-counsel-shell-v83/);
  for (const asset of ["./pwa-install.css", "./pwa-install.mjs", "./assets/fire-counsel-maskable-512.png", "./assets/apple-touch-icon.png"]) {
    assert.ok(worker.includes(`"${asset}"`), `${asset} is in the offline shell`);
  }
});

test("standalone and platform detection cover Chromium, iOS Safari and Android launches", () => {
  const standaloneMedia = query => ({ matches: query === "(display-mode: standalone)" });
  assert.equal(detectStandalone({ matchMedia: standaloneMedia }), true);
  assert.equal(detectStandalone({ matchMedia: () => ({ matches: false }), navigatorObj: { standalone: true } }), true);
  assert.equal(detectStandalone({ matchMedia: () => ({ matches: false }), referrer: "android-app://com.example.app" }), true);
  assert.equal(detectStandalone({ matchMedia: () => ({ matches: false }), navigatorObj: {}, referrer: "" }), false);
  assert.equal(detectStandalone({}), false);

  assert.equal(isAppleMobile({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }), true);
  assert.equal(isAppleMobile({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }), true);
  assert.equal(isAppleMobile({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 }), false);
  assert.equal(isAppleMobile({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36" }), false);
});

test("dismissing the sheet snoozes it for a week, independently of the installed marker", () => {
  const now = 1_700_000_000_000;
  assert.equal(isSnoozed(String(now), now), true);
  assert.equal(isSnoozed(String(now - PWA_SNOOZE_MS - 1), now), false);
  assert.equal(isSnoozed(null, now), false);
  assert.equal(isSnoozed("not-a-number", now), false);
  assert.ok(PWA_DISMISSED_KEY.includes("dismissed"));
});
