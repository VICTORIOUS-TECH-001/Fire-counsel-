import { readFileSync } from "node:fs";
import { test, expect, expectNoHorizontalOverflow, stubFirestore } from "./fixtures.mjs";
import { CASE_VIDEO_ORIGIN, DEFAULT_CASE_VIDEO_URL } from "../../homepage-media.mjs";

const bundled = JSON.parse(readFileSync(new URL("../../data/site-content.json", import.meta.url), "utf8"));
const fixture = readFileSync(new URL("../fixtures/case-loop.webm", import.meta.url));
const matteFixture = readFileSync(new URL("../fixtures/learning-background.webm", import.meta.url));

async function home(page, { content = bundled, failure = false, media = fixture } = {}) {
  const requests = [];
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await stubFirestore(page, { content });
  // Exercise real decoding/looping, replacing only the external media bytes.
  // No live provider, Firebase write or R2 traffic is permitted in this suite.
  await page.route(`${CASE_VIDEO_ORIGIN}/**`, async route => {
    requests.push({ url: route.request().url(), method: route.request().method(), headers: route.request().headers() });
    await route.fulfill(failure ? { status: 404, contentType: "text/plain", body: "Not found" }
      : { status: 200, contentType: "video/webm", body: media });
  });
  await page.goto("/");
  await page.bringToFront();
  await expect.poll(() => page.locator("#cases .case-image").getAttribute("data-video-state"), { intervals: [100] }).toBe("reduced");
  await page.clock.runFor(1800);
  await expect.poll(() => page.evaluate(() => document.querySelector("#fc-preloader") === null), { intervals: [100] }).toBe(true);
  // Freeze page timers only after the real preloader finishes. HTML video
  // decoding and native looping still use the real media clock; unrelated
  // decorative canvas RAFs must not compete with virtual frame catch-up.
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
  return requests;
}
async function reveal(page) {
  await page.locator("#cases .case-image").evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
}
async function start(page) {
  await reveal(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Observe from the runner clock, independent of paused page timers/RAFs.
  await expect.poll(() => page.locator("#cases .case-image").getAttribute("data-video-state"), { intervals: [100] }).toBe("playing");
}

test("the supplied R2 clip autoplays muted and inline in the marked panel, then really loops without a replay click", async ({ page }) => {
  expect(DEFAULT_CASE_VIDEO_URL).toBe("https://pub-8f421f9b11d64c18bb8a952d99a77e62.r2.dev/hipage%20(1).mp4");
  const requests = await home(page);
  const video = page.locator("#case-video");
  expect(requests).toEqual([]);
  await expect(video).not.toHaveAttribute("src");
  await video.evaluate(element => {
    window.__caseLoopCount = 0;
    element.addEventListener("seeking", () => { window.__caseLoopCount++; });
  });
  await start(page);
  await expect(video).toHaveAttribute("src", DEFAULT_CASE_VIDEO_URL);
  const playback = await video.evaluate(element => ({ muted: element.muted, defaultMuted: element.defaultMuted, loop: element.loop, inline: element.playsInline, width: element.videoWidth, paused: element.paused, controls: element.controls }));
  expect(playback).toEqual({ muted: true, defaultMuted: true, loop: true, inline: true, width: 64, paused: false, controls: false });
  await expect.poll(() => page.evaluate(() => window.__caseLoopCount), { intervals: [100] }).toBeGreaterThanOrEqual(2);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(item => item.url === DEFAULT_CASE_VIDEO_URL && item.method === "GET" && !item.headers.authorization)).toBe(true);
  await expect(page.locator("#case-status")).toHaveText(bundled.caseNotes.status);
  await expect(page.locator("#case-image")).toHaveAttribute("src", bundled.caseNotes.image);
  await expect(page.locator("#home h1")).toHaveText("Fire Counsel Ai");
  await expect(page.locator(".home-ai-chip")).toHaveCount(6);
  expect(await page.evaluate(() => window.__firestore.writes)).toEqual([]);
});

test("the video and desk action join the same AI/ending background, retain the light overlay and fit four viewport widths", async ({ page }) => {
  await home(page);
  await start(page);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await reveal(page);
    await expect(page.locator("#case-video")).toHaveCSS("object-fit", "cover");
    const bounds = await page.locator("#cases .case-image").evaluate(panel => {
      const media = panel.querySelector("video").getBoundingClientRect(), box = panel.getBoundingClientRect();
      return { dx: media.x - box.x, dy: media.y - box.y, dw: media.width - box.width, dh: media.height - box.height, radius: getComputedStyle(panel).borderRadius };
    });
    for (const key of ["dx", "dy", "dw", "dh"]) expect(Math.abs(bounds[key])).toBeLessThanOrEqual(.1);
    expect(bounds.radius).toBe("24px");
    const theme = await page.locator("#cases").evaluate(section => {
      const panel = section.querySelector(".case-image"), action = section.querySelector("#case-cta"), ai = document.getElementById("home-ai"), ending = document.getElementById("exam-ready");
      const overlay = getComputedStyle(panel, "::after"), rect = section.getBoundingClientRect();
      const luminance = color => {
        const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => {
          value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
        });
        return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
      };
      const bg = getComputedStyle(section).backgroundColor;
      // The transparent section fill sits over the near-black fixed law
      // backdrop behind this action; judge contrast against that backdrop.
      const background = luminance("rgb(10, 8, 32)");
      return { bg, ai: getComputedStyle(ai).backgroundColor, left: rect.left, right: rect.right,
        gap: rect.top - ai.getBoundingClientRect().bottom,
        endingBg: getComputedStyle(ending).backgroundColor, endingGap: ending.getBoundingClientRect().top - rect.bottom,
        next: section.nextElementSibling.id, media: panel.getBoundingClientRect().toJSON(), action: action.getBoundingClientRect().toJSON(),
        overlay: overlay.backgroundImage, layer: overlay.zIndex, pointer: overlay.pointerEvents,
        contrasts: [action].map(element => {
          const foreground = luminance(getComputedStyle(element).color);
          return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05);
        })
      };
    });
    expect(theme.bg).toBe("rgba(0, 0, 0, 0)"); expect(theme.ai).toBe(theme.bg); expect(theme.endingBg).toBe(theme.bg);
    // The About panel now follows the case desk; the ending still closes the
    // page after it, sharing the same transparent fill.
    expect(theme.next).toBe("about-fire-counsel");
    expect(theme.action.top - theme.media.bottom).toBeGreaterThanOrEqual(20);
    expect(theme.action.height).toBeGreaterThanOrEqual(44);
    expect(theme.media.height).toBe(width <= 760 ? 320 : 450);
    expect(Math.abs(theme.media.x + theme.media.width / 2 - width / 2)).toBeLessThanOrEqual(.5);
    expect(Math.abs(theme.action.x + theme.action.width / 2 - width / 2)).toBeLessThanOrEqual(.5);
    expect(Math.abs(theme.left)).toBeLessThanOrEqual(.1); expect(Math.abs(theme.right - width)).toBeLessThanOrEqual(.1);
    expect(Math.abs(theme.gap)).toBeLessThanOrEqual(.5);
    expect(theme.overlay).toContain("rgba(10, 8, 32, 0.08)"); expect(theme.overlay).toContain("rgba(10, 8, 32, 0.18)");
    expect(theme.layer).toBe("1"); expect(theme.pointer).toBe("none");
    expect(theme.contrasts.every(value => value >= 4.5)).toBe(true);
    await expect(page.locator("#case-video")).toHaveCSS("opacity", "1");
    await expect(page.locator("#case-video")).toHaveCSS("mix-blend-mode", "screen");
    await expect(page.locator("#cases .case-image")).toHaveCSS("background-color", "rgb(10, 8, 32)");
    await expect(page.locator("#cases .case-image")).toHaveCSS("box-shadow", "none");
    await expect(page.locator("#case-image")).toBeHidden();
    await expect(page.locator("#case-status")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
});

test("reduced motion and live data-saver changes leave the original photo and do not fetch the video", async ({ page }) => {
  await page.addInitScript(() => {
    const connection = new EventTarget(); connection.saveData = true;
    Object.defineProperty(navigator, "connection", { configurable: true, value: connection });
    window.__caseConnection = connection;
  });
  const requests = await home(page);
  await reveal(page);
  await expect(page.locator("#case-video")).not.toHaveAttribute("src");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "data-saver");
  expect(requests).toEqual([]);
  await page.evaluate(() => { window.__caseConnection.saveData = false; window.__caseConnection.dispatchEvent(new Event("change")); });
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "playing");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-visible", "false");
  expect(await page.locator("#case-video").evaluate(element => element.paused)).toBe(true);
  await expect(page.locator("#case-image")).not.toHaveAttribute("aria-hidden");
});

test("real media pauses offscreen, resumes on return, and stays out of the keyboard navigation", async ({ page }) => {
  await home(page); await start(page);
  const video = page.locator("#case-video");
  // The compact join can leave a sliver of video behind the sticky header
  // when scrolling to the adjacent card. Use the footer to leave it fully out
  // of the geometric viewport, as the production IntersectionObserver sees it.
  await page.locator("#site-footer").evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect(video).not.toBeInViewport();
  await expect.poll(() => video.evaluate(element => element.paused), { intervals: [100] }).toBe(true);
  await reveal(page);
  await expect.poll(() => video.evaluate(element => element.paused), { intervals: [100] }).toBe(false);
  // An external/browser pause remains safe without exposing a hidden player UI.
  await video.evaluate(element => element.pause());
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "paused");
  await page.locator("#site-footer").evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await reveal(page);
  expect(await video.evaluate(element => element.paused)).toBe(true);
  await video.evaluate(element => element.focus()); await expect(video).not.toBeFocused();
  await page.locator("#case-cta").focus(); await expect(page.locator("#case-cta")).toBeFocused();
  await video.evaluate(element => element.play());
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "playing");
});

test("mouse hover, click and double-click cannot reveal media controls, pause playback or enter fullscreen", async ({ page }) => {
  await home(page); await start(page);
  const video = page.locator("#case-video");
  await video.evaluate(element => {
    window.__casePointerHits = 0; window.__caseLoopsAfterClick = 0;
    for (const type of ["click", "dblclick", "contextmenu", "pointerdown"]) element.addEventListener(type, () => window.__casePointerHits++);
    element.addEventListener("seeking", () => window.__caseLoopsAfterClick++);
  });
  const box = await page.locator("#cases .case-image").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(video).not.toHaveAttribute("controls");
  await expect(video).toHaveCSS("pointer-events", "none");
  await expect(video).toHaveAttribute("aria-hidden", "true");
  expect(await video.evaluate(element => ({ controls: element.controls, inert: element.inert, tab: element.tabIndex,
    pip: element.disablePictureInPicture, remote: element.disableRemotePlayback, paused: element.paused })))
    .toEqual({ controls: false, inert: true, tab: -1, pip: true, remote: true, paused: false });
  expect(await page.evaluate(() => window.__casePointerHits)).toBe(0);
  expect(await page.evaluate(() => document.fullscreenElement || document.pictureInPictureElement || null)).toBeNull();
  await expect.poll(() => page.evaluate(() => window.__caseLoopsAfterClick), { intervals: [100] }).toBeGreaterThanOrEqual(2);
});

test("autoplay rejection keeps the photograph and never offers a native play button on click", async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      return this.id === "case-video" ? Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError")) : play.apply(this, args);
    };
  });
  await home(page); await reveal(page); await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => page.locator("#cases .case-image").getAttribute("data-video-state"), { intervals: [100] }).toBe("blocked");
  const box = await page.locator("#cases .case-image").boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator("#case-video")).not.toHaveAttribute("controls");
  await expect(page.locator("#case-video")).toHaveCSS("opacity", "0");
  await expect(page.locator("#case-image")).not.toHaveAttribute("aria-hidden");
  await expect(page.locator("#case-image")).toBeVisible();
});

test.describe("decorative video on touchscreens", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("tapping the video panel cannot reveal playback controls or focus the video", async ({ page }) => {
    await home(page); await start(page);
    const box = await page.locator("#cases .case-image").boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const video = page.locator("#case-video");
    await expect(video).not.toHaveAttribute("controls");
    await expect(video).not.toBeFocused();
    expect(await video.evaluate(element => ({ paused: element.paused, inert: element.inert, controls: element.controls })))
      .toEqual({ paused: false, inert: true, controls: false });
    expect(await page.evaluate(() => document.fullscreenElement || null)).toBeNull();
  });
});

test("an unavailable R2 object restores the photo rather than leaving a broken or blank media panel", async ({ page }) => {
  await home(page, { failure: true });
  await page.emulateMedia({ reducedMotion: "no-preference" }); await reveal(page);
  await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "error");
  await expect(page.locator("#case-video")).toHaveCSS("opacity", "0");
  await expect(page.locator("#case-image")).not.toHaveAttribute("aria-hidden");
  await expect(page.locator("#case-image")).toBeVisible();
  await expect(page.locator("#case-cta")).toHaveAttribute("href", "./ai.html?mode=case");
});

for (const mode of ["old", "previous-default", "custom", "disabled"]) {
  test(`existing published content supports ${mode} video configuration without writes`, async ({ page }) => {
    const content = structuredClone(bundled);
    if (mode === "old") delete content.caseNotes.videoUrl;
    if (mode === "previous-default") content.caseNotes.videoUrl = `${CASE_VIDEO_ORIGIN}/Statue%20of%20justice%20ThemisTaken%20by%20Canon%20EOS%20R5%20with%2024.mp4`;
    if (mode === "custom") content.caseNotes.videoUrl = `${CASE_VIDEO_ORIGIN}/edited.mp4`;
    if (mode === "disabled") content.caseNotes.videoUrl = "";
    // Disabled is intentionally not the helper's initial reduced state.
    if (mode === "disabled") {
      await page.clock.install(); await page.emulateMedia({ reducedMotion: "reduce" });
      await stubFirestore(page, { content }); await page.goto("/");
      await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "disabled");
      await page.emulateMedia({ reducedMotion: "no-preference" }); await reveal(page);
      await expect(page.locator("#case-video")).not.toHaveAttribute("src");
    } else {
      const requests = await home(page, { content }); await start(page);
      expect(requests[0].url).toBe(mode === "custom" ? content.caseNotes.videoUrl : DEFAULT_CASE_VIDEO_URL);
    }
    expect(await page.evaluate(() => window.__firestore.document.caseNotes.videoUrl)).toBe(content.caseNotes.videoUrl);
    expect(await page.evaluate(() => window.__firestore.writes)).toEqual([]);
  });
}

test("a failed enhancement script leaves the original photo and case links usable", async ({ page }) => {
  await stubFirestore(page, { content: bundled });
  await page.route("**/home-case-video.mjs", route => route.abort("blockedbyclient"));
  await page.goto("/");
  await expect(page.locator("#case-image")).toHaveAttribute("src", bundled.caseNotes.image);
  await expect(page.locator("#case-video")).toHaveCSS("opacity", "0");
  await expect(page.locator("#case-video")).not.toHaveAttribute("src");
  await expect(page.locator("#case-cta")).toHaveAttribute("href", "./ai.html?mode=case");
});

test("the photo remains while the clip buffers, then yields to decoded footage without a native play surface", async ({ page }) => {
  await home(page);
  let release, requested;
  const gate = new Promise(resolve => { release = resolve; });
  const request = new Promise(resolve => { requested = resolve; });
  await page.route(url => url.href === DEFAULT_CASE_VIDEO_URL, async route => {
    requested(); await gate;
    await route.fulfill({ status: 200, contentType: "video/webm", body: fixture });
  });
  try {
    await reveal(page); await page.emulateMedia({ reducedMotion: "no-preference" }); await request;
    await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "loading");
    await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-visible", "false");
    await expect(page.locator("#case-image")).toBeVisible();
    await expect(page.locator("#case-video")).toHaveCSS("opacity", "0");
    release();
    await expect(page.locator("#cases .case-image")).toHaveAttribute("data-video-state", "playing");
    await expect(page.locator("#case-image")).toBeHidden();
    await expect(page.locator("#case-video")).not.toHaveAttribute("controls");
  } finally { release(); }
});

test("black footage blends into midnight instead of the judge photo, bright footage remains visible and the stamp stays readable", async ({ page }) => {
  await home(page, { media: matteFixture }); await start(page);
  const panel = page.locator("#cases .case-image");
  const { x, y, width, height } = await panel.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + scrollX, y: rect.top + scrollY, width: Math.floor(rect.width), height: Math.floor(rect.height) };
  });
  const images = [];
  // Native media keeps playing on its own clock. Thin compositor samples avoid
  // stability RAFs on this test's frozen unrelated canvas clock.
  for (const clip of [{ x, y: y + height / 2, width, height: 1 }, { x: x + Math.floor(width * .75), y, width: 1, height }]) {
    images.push((await page.screenshot({ clip, fullPage: true, animations: "disabled" })).toString("base64"));
  }
  const pixels = await page.evaluate(async images => {
    const readers = await Promise.all(images.map(async base64 => {
      const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(bitmap, 0, 0);
      return { width: canvas.width, height: canvas.height, at: (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3) };
    }));
    const [row, edge] = readers;
    return { black: row.at(Math.floor(row.width * .35), 0), white: row.at(Math.floor(row.width * .75), 0),
      top: edge.at(0, 0), bottom: edge.at(0, edge.height - 1) };
  }, images);
  await test.info().attach("case-video-matte-pixels", { body: JSON.stringify(pixels), contentType: "application/json" });
  for (const color of [pixels.black, pixels.top, pixels.bottom]) {
    for (const [i, channel] of color.entries()) expect(Math.abs(channel - [10, 8, 32][i]), JSON.stringify(pixels)).toBeLessThanOrEqual(1);
  }
  for (const channel of pixels.white) { expect(channel).toBeGreaterThanOrEqual(200); expect(channel).toBeLessThanOrEqual(240); }
  const contrast = await page.locator("#case-status").evaluate(element => {
    const values = color => color.match(/[\d.]+/g).map(Number);
    const luminance = channels => channels.slice(0, 3).map(value => {
      value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
    const style = getComputedStyle(element), background = values(style.backgroundColor), text = values(style.color);
    // Conservative worst case: white frame under the lightest (8%) wash,
    // then the original translucent pill. No text/style replacement is needed.
    const brightest = [10, 8, 32].map(channel => channel * .08 + 255 * .92);
    const composed = brightest.map((channel, i) => background[i] * background[3] + channel * (1 - background[3]));
    return (luminance(text) + .05) / (luminance(composed) + .05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator("#case-image")).toBeHidden();
  await expect(page.locator("#case-status")).toHaveText(bundled.caseNotes.status);
});
