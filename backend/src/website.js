import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import helmet from "helmet";

// Repository root (backend/src -> backend -> repo). The website files live there.
export const DEFAULT_WEBSITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Single shared allowlist loaded from public-files.json (also used by
// tools/dev_server.py and .github/workflows/pages.yml). Backend code, .env
// files, Git metadata, package files, tests, rules and public-files.json itself
// are never served.
const MANIFEST = JSON.parse(readFileSync(path.join(DEFAULT_WEBSITE_ROOT, "public-files.json"), "utf8"));
export const PUBLIC_FILES = new Set(MANIFEST.files);
// Friendly sign-in addresses (mirrors the Netlify _redirects file).
export const REDIRECTS = new Map(Object.entries(MANIFEST.redirects));
const ASSET_EXTENSIONS = new Set(MANIFEST.assetExtensions);
const STUDENT_WORKSPACE_BUNDLE = MANIFEST.studentWorkspaceBundle || "assets/student-workspace";
const STUDENT_WORKSPACE_EXTENSIONS = new Set(MANIFEST.studentWorkspaceExtensions || [".html", ".js", ".mjs", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".woff2"]);

// pdf.js (the PDF reader) is served from the backend's own pdfjs-dist package
// at /vendor/pdfjs/… — only these folders and file types.
const MODULES_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "node_modules");
const PDFJS_FILES = new Map(Object.entries(MANIFEST.pdfjsFiles).map(([dir, pattern]) => [dir, new RegExp(pattern)]));

// Other browser libraries the site serves from its own packages, listed one by one.
const VENDOR_FILES = new Map(Object.entries(MANIFEST.vendorFiles));

// The Library's Kokoro voices make speech several times faster with more than
// one thread, which browsers only allow on a page that shares its process with
// no other site. Everything the Library loads comes from here or allows it
// (CORS). Workers need the same header, so the engines in /vendor get it too.
const ISOLATED_FILES = new Set(MANIFEST.isolatedFiles);
const isolate = (res) => res.set({ "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" });

/** Returns the path inside pdfjs-dist for /vendor/pdfjs/<folder>/<file>, or null. */
export function resolvePdfjsFile(urlPath) {
  const match = /^\/vendor\/pdfjs\/([a-z_]+)\/([^/]+)$/.exec(urlPath);
  if (!match || !PDFJS_FILES.get(match[1])?.test(match[2])) return null;
  return match[1] === "build" ? `legacy/build/${match[2]}` : `${match[1]}/${match[2]}`;
}

function resolveVendorFile(urlPath) {
  const pdfjs = resolvePdfjsFile(urlPath);
  return pdfjs ? `pdfjs-dist/${pdfjs}` : VENDOR_FILES.get(urlPath) || null;
}

// /reader/<id> opens a Library document. The id only means something in the
// browser that stores the document; the server never sees one.
const READER_LINK = new RegExp(MANIFEST.readerLink);

export function resolveRedirect(urlPath) {
  const reader = READER_LINK.exec(urlPath);
  return reader ? `/library?view=reader&doc=${reader[1]}` : REDIRECTS.get(urlPath) || null;
}

export function resolvePublicFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const trimmed = decoded.replace(/^\/+/, "");
  if (trimmed === "student-workspace" || trimmed === "student-workspace/") return `${STUDENT_WORKSPACE_BUNDLE}/index.html`;
  const relative = path.posix.normalize(decoded).replace(/^\/+/, "").replace(/\/+$/, "");
  if (relative === "" || relative === ".") return "index.html";
  // Static hosts without the Express case handler use the React shell as their
  // clean-URL fallback. Express registers the dynamic detail route before this
  // fallback, so server-rendered case metadata remains available there.
  if (relative === "cases" || /^cases\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(relative)) {
    return "cases/index.html";
  }
  if (relative === "publications" || /^publications\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(relative)) {
    return "publications/index.html";
  }
  const parts = relative.split("/");
  if (parts.some((part) => part === ".." || part.startsWith("."))) return null;
  if (PUBLIC_FILES.has(relative)) return relative;
  // Clean page addresses: /library serves library.html in place (no redirect),
  // while the .html address above keeps working for old links and bookmarks.
  if (parts.length === 1 && !relative.includes(".") && PUBLIC_FILES.has(`${relative}.html`)) return `${relative}.html`;
  if (parts.length > 1 && parts[0] === "student-workspace") {
    const inner = parts.slice(1).join("/");
    if (!inner || !STUDENT_WORKSPACE_EXTENSIONS.has(path.posix.extname(inner).toLowerCase())) return null;
    return `${STUDENT_WORKSPACE_BUNDLE}/${inner}`;
  }
  if (parts.length > 1 && parts[0] === "assets" && ASSET_EXTENSIONS.has(path.posix.extname(relative).toLowerCase())) {
    return relative;
  }
  return null;
}

// Article photos are uploaded to this project's Supabase Storage when it is set
// (services/publications/storage.js), so pages must be allowed to show them.
function supabaseOrigin(env) {
  try {
    const url = new URL(String(env.SUPABASE_URL || "").trim());
    return url.protocol === "https:" ? [url.origin] : [];
  } catch { return []; }
}

// The Kokoro voice files: a copy on jsDelivr, or the official one on Hugging
// Face, which redirects downloads to its own storage hosts.
const KOKORO_FILES = [
  "https://cdn.jsdelivr.net/npm/kokoro-q8-shards@1.0.0/",
  "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/voices/",
  "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/",
  "https://*.huggingface.co",
  "https://*.hf.co"
];

/**
 * Origins the browser may load public R2 media from. Only an explicitly
 * configured public domain is allowed: a bucket host is never guessed or
 * hard-coded, so an unconfigured deployment cannot leak a CSP entry (or load
 * media) from a bucket this deployment does not own.
 */
function r2PublicOrigins(env) {
  const origins = [];
  try {
    const custom = String(env.R2_PUBLIC_MEDIA_DOMAIN || "").trim();
    if (custom) origins.push(new URL(custom).origin);
  } catch {
    // Ignore malformed R2_PUBLIC_MEDIA_DOMAIN.
  }
  return origins;
}

function r2ApiOrigin(env) {
  try {
    const endpoint = String(env.R2_ENDPOINT || "").trim();
    if (endpoint) return [new URL(endpoint).origin];
    const accountId = String(env.R2_ACCOUNT_ID || "").trim();
    if (accountId) return [`https://${accountId}.r2.cloudflarestorage.com`];
  } catch {
    // Ignore malformed endpoint.
  }
  return [];
}

// Strict CSP tailored to the six HTML pages (zero inline scripts or event
// handlers). Allows the pinned Firebase gstatic SDK, Google Sign-In popup,
// Firebase Storage images, pdf.js WASM/worker and the homepage R2 video host.
export const createWebsiteHeaders = (env = process.env) => helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'", "https://www.gstatic.com", "https://apis.google.com"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "blob:", "https://firebasestorage.googleapis.com", "https://*.googleusercontent.com", ...supabaseOrigin(env), ...r2PublicOrigins(env)],
      mediaSrc: ["'self'", "blob:", ...r2PublicOrigins(env)],
      connectSrc: [
        "'self'",
        "https://www.gstatic.com",
        "https://*.googleapis.com",
        "https://*.firebaseio.com",
        "https://*.firebaseapp.com",
        "https://securetoken.googleapis.com",
        "https://identitytoolkit.googleapis.com",
        "https://firestore.googleapis.com",
        "https://api.dictionaryapi.dev", // "Define" in the Library reader
        ...KOKORO_FILES,
        ...r2PublicOrigins(env),
        ...r2ApiOrigin(env)
      ],
      frameSrc: ["'self'", "blob:", "https://*.firebaseapp.com", "https://accounts.google.com"],
      workerSrc: ["'self'", "blob:"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      upgradeInsecureRequests: null
    }
  },
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  crossOriginResourcePolicy: { policy: "same-origin" },
  referrerPolicy: { policy: "same-origin" }
});

export function createWebsiteHandler({ root = DEFAULT_WEBSITE_ROOT, websiteHeaders = createWebsiteHeaders() } = {}) {
  return function serveWebsite(req, res, next) {
    const servePublicFile = (file) => websiteHeaders(req, res, () => {
      // Always revalidate HTML so a new deploy is picked up; hashed workspace bundle assets are immutable.
      const immutableBundle = file.startsWith(`${STUDENT_WORKSPACE_BUNDLE}/bundle/`);
      res.set("Cache-Control", immutableBundle ? "public, max-age=31536000, immutable" : "no-cache");
      if (file === "sw.js") res.set("Service-Worker-Allowed", "/");
      if (ISOLATED_FILES.has(file)) isolate(res);
      res.sendFile(file, { root, dotfiles: "deny" }, (error) => {
        if (error && !res.headersSent) next();
      });
    });
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path === "/api" || req.path.startsWith("/api/") || req.path === "/healthz") return next();
    const redirect = resolveRedirect(req.path);
    if (redirect) {
      const [targetPath, targetQuery] = redirect.split("?");
      const targetFile = targetPath.replace(/^\//, "");
      // A friendly address for a page file (/library, /login, /about) serves
      // that page in place, so the address bar keeps the clean URL. Targets
      // carrying a query (reader deep links) still redirect, to the clean
      // form; non-page targets redirect unchanged.
      if (PUBLIC_FILES.has(targetFile)) {
        if (!targetQuery) return servePublicFile(targetFile);
        return res.redirect(301, `${targetPath.replace(/\.html$/, "")}?${targetQuery}`);
      }
      return res.redirect(301, redirect);
    }
    const vendor = resolveVendorFile(req.path);
    if (vendor) {
      return websiteHeaders(req, res, () => {
        res.set("Cache-Control", "public, max-age=604800");
        isolate(res);
        res.sendFile(vendor, { root: MODULES_ROOT, dotfiles: "deny" }, (error) => {
          if (error && !res.headersSent) next();
        });
      });
    }
    const file = resolvePublicFile(req.path);
    if (!file) return next();
    return servePublicFile(file);
  };
}
