// Rebuilds the FIRE COUNSEL Ai PWA icons from the owner's own flame logo
// (assets/images/fire-counsel-flame.png), the same artwork used in every
// page header. The previous icons placed that 135x161 artwork small in the
// middle of a mostly-empty 512px canvas, so the app looked like a tiny
// flame on a home screen. These rebuilds centre the trimmed artwork large
// on the near-black brand tile: ~78% of the canvas for "any" icons and
// ~70% for the maskable icon, which keeps the whole hexagon inside the
// maskable safe zone (the central circle, 80% of the canvas).
//
// Needs ImageMagick (`convert`) on PATH. Run: node tools/build-pwa-icons.mjs
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "assets/images/fire-counsel-flame.png");
if (!existsSync(source)) throw new Error(`logo artwork not found: ${source}`);

const BACKGROUND = "#08090d";
// [output path, canvas size, artwork height as a share of the canvas]
const ICONS = [
  ["assets/fire-counsel-192.png", 192, 0.78],
  ["assets/fire-counsel-512.png", 512, 0.78],
  ["assets/fire-counsel-maskable-512.png", 512, 0.7],
  ["assets/apple-touch-icon.png", 180, 0.78],
  // Google Search shows a site's favicon next to its result. Its crawler
  // looks for a root /favicon.ico and a square icon of at least 48px
  // (48 or a multiple of 48). Without these the result keeps Google's
  // generic globe even though the browser tab shows the flame.
  ["favicon-48.png", 48, 0.78]
];

for (const [relative, size, share] of ICONS) {
  const artworkHeight = Math.round(size * share);
  const output = resolve(root, relative);
  const result = spawnSync("convert", [
    source,
    "-trim", "+repage",
    "-resize", `x${artworkHeight}`,
    "-background", BACKGROUND,
    "-gravity", "center",
    "-extent", `${size}x${size}`,
    "-strip",
    output
  ], { stdio: "inherit" });
  if (result.error?.code === "ENOENT") {
    throw new Error("ImageMagick `convert` is required to rebuild the PWA icons but was not found on PATH.");
  }
  if (result.status !== 0) throw new Error(`convert failed for ${relative}`);
  console.log(`built ${relative} (${size}x${size}, artwork ${artworkHeight}px tall)`);
}

// Root favicon.ico (16/32/48) from the rebuilt 512 icon: browsers request
// /favicon.ico by default, and Google's favicon crawler checks there too.
const icoResult = spawnSync("convert", [
  resolve(root, "assets/fire-counsel-512.png"),
  "-define", "icon:auto-resize=48,32,16",
  resolve(root, "favicon.ico")
], { stdio: "inherit" });
if (icoResult.error?.code === "ENOENT") {
  throw new Error("ImageMagick `convert` is required to rebuild favicon.ico but was not found on PATH.");
}
if (icoResult.status !== 0) throw new Error("convert failed for favicon.ico");
console.log("built favicon.ico (48x48, 32x32, 16x16)");
