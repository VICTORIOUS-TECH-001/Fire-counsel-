// Verification-link checker. Every source link the AI returns is opened by the
// server before it is shown: broken or invented links are labelled, never
// presented as verified. Private/internal addresses are refused (SSRF guard)
// and the verified IP is pinned on the socket to prevent DNS rebinding.
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

const MAX_BYTES = 600_000;
const URL_RE = /https?:\/\/[^\s<>()"'\]\[]+[^\s<>()"'\]\[.,;:!?]/gi;

export function extractUrls(text) {
  const found = new Set();
  for (const match of String(text || "").matchAll(URL_RE)) {
    const url = match[0].replace(/[)*_]+$/, "");
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") found.add(parsed.href);
    } catch { /* ignore */ }
  }
  return [...found];
}

function ipv4Private(ip) {
  const [a, b, c] = ip.split(".").map(Number);
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // CGNAT (RFC 6598)
    || (a === 169 && b === 254)           // link-local
    || (a === 172 && b >= 16 && b <= 31)  // private
    || (a === 192 && b === 0)             // IETF protocol / TEST-NET-1 (192.0.2.0/24)
    || (a === 192 && b === 88 && c === 99) // 6to4 relay anycast
    || (a === 192 && b === 168)           // private
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || (a === 198 && b === 51 && c === 100)  // TEST-NET-2
    || (a === 203 && b === 0 && c === 113)   // TEST-NET-3
    || a >= 224;                          // multicast / reserved / broadcast
}

/** Expand any valid IPv6 address string (without brackets/zone) into 8 16-bit ints. */
function parseIPv6Groups(raw) {
  const clean = raw.split("%")[0].toLowerCase();
  // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1 or 64:ff9b::10.0.0.1) into two hex groups.
  let normalized = clean;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.includes(".")) {
    const v4 = normalized.slice(lastColon + 1);
    if (isIP(v4) !== 4) return null;
    const [a, b, c, d] = v4.split(".").map(Number);
    normalized = `${normalized.slice(0, lastColon)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const parts = [...left, ...Array(Math.max(0, missing)).fill("0"), ...right];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.map((p) => parseInt(p, 16));
}

const ipv4FromGroups = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function isPrivateAddress(address) {
  const clean = String(address || "").split("%")[0];
  const version = isIP(clean);
  if (version === 4) return ipv4Private(clean);
  if (version === 6) {
    const g = parseIPv6Groups(clean);
    if (!g) return true;
    const allZeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
    // :: (unspecified), ::1 (loopback), and deprecated IPv4-compatible ::w.x.y.z
    if (allZeroPrefix && g[5] === 0) {
      if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
      return true; // reject all deprecated ::/96 IPv4-compatible addresses
    }
    // IPv4-mapped ::ffff:0:0/96
    if (allZeroPrefix && g[5] === 0xffff) return ipv4Private(ipv4FromGroups(g[6], g[7]));
    // IPv4-translated ::ffff:0:0:0/96
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
      return ipv4Private(ipv4FromGroups(g[6], g[7]));
    }
    // NAT64 well-known 64:ff9b::/96 (check embedded IPv4) and local-use 64:ff9b:1::/48
    if (g[0] === 0x0064 && g[1] === 0xff9b) {
      if (g[2] === 0x0001) return true;
      if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return ipv4Private(ipv4FromGroups(g[6], g[7]));
    }
    // Discard-only 100::/64
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    // Teredo 2001::/32 (can tunnel arbitrary IPv4 destinations)
    if (g[0] === 0x2001 && g[1] === 0x0000) return true;
    // Benchmarking 2001:2::/48
    if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0x0000) return true;
    // ORCHID / ORCHIDv2 2001:10::/28 and 2001:20::/28
    if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0010) return true;
    if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return true;
    // Documentation 2001:db8::/32
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    // 6to4 2002::/16 (embeds IPv4 in groups 1 and 2)
    if (g[0] === 0x2002) return true;
    // Unique local fc00::/7
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    // Deprecated site-local fec0::/10
    if ((g[0] & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function resolvePublicUrl(raw, lookup = dnsLookup) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("invalid URL"); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("unsupported protocol");
  if (url.username || url.password) throw new Error("credentials in URL");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("non-standard port");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error("internal host");
  const literalFamily = isIP(host);
  const addresses = literalFamily
    ? [{ address: host, family: literalFamily }]
    : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error("private address");
  const pinned = addresses[0];
  return { url, address: pinned.address, family: pinned.family || isIP(pinned.address) };
}

export async function assertPublicUrl(raw, lookup = dnsLookup) {
  return (await resolvePublicUrl(raw, lookup)).url;
}

function pageText(html) {
  return html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").toLowerCase();
}

async function readLimited(response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (size < MAX_BYTES) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  try { await reader.cancel(); } catch { /* ignore */ }
  return text;
}

/** Performs an HTTP(S) GET pinned to the already-validated IP address. */
function pinnedFetch(url, { address, family, headers, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const pinnedLookup = (_hostname, options, callback) => {
      if (typeof options === "function") return options(null, address, family);
      if (options?.all) return callback(null, [{ address, family }]);
      return callback(null, address, family);
    };
    const req = transport.request({
      protocol: url.protocol,
      hostname: host,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers,
      lookup: pinnedLookup,
      ...(url.protocol === "https:" && !isIP(host) ? { servername: host } : {}),
      timeout: Math.max(1, timeoutMs)
    }, (res) => {
      const responseHeaders = {
        get(name) {
          const val = res.headers[String(name).toLowerCase()];
          return Array.isArray(val) ? val.join(", ") : (val ?? null);
        }
      };
      const readText = () => new Promise((done, fail) => {
        const decoder = new TextDecoder();
        let size = 0;
        let text = "";
        let finished = false;
        const stop = () => {
          if (finished) return;
          finished = true;
          res.destroy();
          done(text);
        };
        res.on("data", (chunk) => {
          if (finished) return;
          size += chunk.byteLength;
          text += decoder.decode(chunk, { stream: true });
          if (size >= MAX_BYTES) stop();
        });
        res.on("end", () => {
          if (finished) return;
          finished = true;
          text += decoder.decode();
          done(text);
        });
        res.on("error", (error) => {
          if (finished) return;
          finished = true;
          fail(error);
        });
      });
      resolve({
        status: res.statusCode || 0,
        headers: responseHeaders,
        cancel: () => { res.destroy(); },
        readText
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

// Words that identify a case/topic on a page (e.g. party names).
export function termsFrom(...values) {
  const stop = new Set(["the", "and", "of", "in", "re", "ltd", "limited", "plc", "nigeria", "state", "attorney", "general", "federal", "republic", "company", "case", "law", "court", "v", "vs"]);
  const terms = new Set();
  for (const value of values) {
    for (const part of String(value || "").split(/\s+(?:v\.?|vs\.?|versus|&|and)\s+/i)) {
      const words = part.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length > 3 && !stop.has(w.toLowerCase()));
      words.sort((a, b) => b.length - a.length);
      if (words[0]) terms.add(words[0].toLowerCase());
    }
  }
  return [...terms].slice(0, 8);
}

const CHECK_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; FIRE-COUNSEL-LinkCheck/1.0)",
  Accept: "text/html,application/pdf;q=0.9,*/*;q=0.5"
};

export async function checkLink(raw, { terms = [], fetchImpl = fetch, lookup = dnsLookup, timeoutMs = 9000 } = {}) {
  const result = { url: raw, final_url: null, status: "broken", http_status: null, page_title: null, mentions: false };
  const deadline = Date.now() + Math.max(1, Number(timeoutMs) || 9000);
  const usePinned = fetchImpl === fetch;
  let current = raw;
  try {
    for (let hop = 0; hop < 6; hop += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return result;
      const { url, address, family } = await resolvePublicUrl(current, lookup);
      const afterDns = deadline - Date.now();
      if (afterDns <= 0) return result;

      let status;
      let headers;
      let cancel;
      let readText;
      if (usePinned) {
        ({ status, headers, cancel, readText } = await pinnedFetch(url, { address, family, headers: CHECK_HEADERS, timeoutMs: afterDns }));
      } else {
        const response = await fetchImpl(url.href, {
          method: "GET",
          redirect: "manual",
          headers: CHECK_HEADERS,
          signal: AbortSignal.timeout(afterDns)
        });
        status = response.status;
        headers = response.headers;
        cancel = async () => { try { await response.body?.cancel(); } catch { /* ignore */ } };
        readText = () => readLimited(response);
      }

      result.http_status = status;
      if (status >= 300 && status < 400 && headers.get("location")) {
        current = new URL(headers.get("location"), url).href;
        await cancel();
        continue;
      }
      result.final_url = url.href;
      if (status >= 400) {
        // Many legal sites block automated checks (401/403/429) but exist.
        result.status = [401, 403, 429].includes(status) ? "restricted" : "broken";
        await cancel();
        return result;
      }
      const type = headers.get("content-type") || "";
      if (type.includes("pdf")) {
        await cancel();
        result.status = "reachable";
        return result;
      }
      const html = await readText();
      const title = html.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i)?.[1];
      if (title) result.page_title = title.replace(/\s+/g, " ").trim();
      const text = pageText(html);
      result.mentions = terms.length > 0 && terms.some((term) => text.includes(term));
      result.status = result.mentions ? "verified" : "reachable";
      return result;
    }
    result.status = "broken";
    return result;
  } catch {
    return result;
  }
}

/** Check up to `limit` links in parallel batches. */
// Recently checked links (1 hour). Popular cases share the same sources, so a
// second student asking about the same case does not wait for the checks again.
const LINK_CACHE = new Map();
const LINK_CACHE_MS = 60 * 60_000;
export function clearLinkCache() { LINK_CACHE.clear(); }

export async function verifySources(sources, { terms = [], limit = 20, fetchImpl = fetch, lookup = dnsLookup, concurrency = 8, cache = fetchImpl === fetch } = {}) {
  const unique = [];
  const seen = new Set();
  for (const source of sources) {
    if (!source?.url || seen.has(source.url)) continue;
    seen.add(source.url);
    unique.push(source);
    if (unique.length >= limit) break;
  }
  const termsKey = terms.map((term) => String(term).toLowerCase()).sort().join(",");
  const checked = new Array(unique.length);
  let next = 0;
  // A small worker pool: a slow site no longer holds up a whole batch.
  async function worker() {
    while (next < unique.length) {
      const index = next++;
      const source = unique[index];
      const key = `${source.url}|${termsKey}`;
      const hit = cache ? LINK_CACHE.get(key) : null;
      let result;
      if (hit && hit.until > Date.now()) result = hit.result;
      else {
        result = await checkLink(source.url, { terms, fetchImpl, lookup });
        if (cache && result.status !== "broken") {
          if (LINK_CACHE.size > 2000) LINK_CACHE.delete(LINK_CACHE.keys().next().value);
          LINK_CACHE.set(key, { until: Date.now() + LINK_CACHE_MS, result });
        }
      }
      checked[index] = {
        url: result.final_url || source.url,
        title: (source.title || result.page_title || "").slice(0, 300),
        origin: source.origin || "answer",
        status: result.status,
        http_status: result.http_status
      };
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));
  return checked;
}
