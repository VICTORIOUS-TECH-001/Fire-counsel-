import { isIP } from "node:net";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { isAdminApi, rateLimitReply } from "./adminRateLimit.js";

const WINDOW_MS = 15 * 60_000;
const API_LIMIT_MESSAGE = "API requests are temporarily limited. Wait for Retry-After; this is not a provider quota test.";
const LIMIT_REPLY = rateLimitReply("API_RATE_LIMIT", API_LIMIT_MESSAGE);

export const hasBearerToken = req => /^Bearer\s+\S+$/i.test(String(req.headers?.authorization || ""));

/**
 * The visitor's own address.
 *
 * On Render every public request passes through Cloudflare first, so the
 * nearest public address in X-Forwarded-For is a Cloudflare edge that many
 * unrelated visitors share. Cloudflare overwrites CF-Connecting-IP with the
 * visitor's address, so a visitor cannot choose it. An explicit
 * TRUSTED_PROXY_CIDRS list describes a different proxy path; then only the
 * address Express derived from that list counts.
 */
export function clientAddress(req, env = process.env) {
  const onRender = String(env.RENDER || "").trim().toLowerCase() === "true" && !String(env.TRUSTED_PROXY_CIDRS || "").trim();
  if (onRender && req.headers["cf-ray"]) {
    const visitor = String(req.headers["cf-connecting-ip"] || "").trim();
    if (isIP(visitor)) return visitor;
  }
  return req.ip || req.socket?.remoteAddress || "";
}

export const clientKey = (env = process.env) => req => ipKeyGenerator(clientAddress(req, env));

/** Requests with no sign-in token: public data, readiness and stray probes. */
export function createAnonymousGate({ env = process.env, limit = 100, windowMs = WINDOW_MS, skip = () => false } = {}) {
  return rateLimit({
    windowMs, limit, skip: req => isAdminApi(req) || hasBearerToken(req) || skip(req),
    standardHeaders: "draft-8", legacyHeaders: false, identifier: "anonymous",
    keyGenerator: clientKey(env), validate: { xForwardedForHeader: false }, handler: LIMIT_REPLY
  });
}

/** The published course list needs no sign-in, so a whole class may load it from one address. */
export function createPublicReadGate({ env = process.env, limit = 600, windowMs = WINDOW_MS } = {}) {
  return rateLimit({
    windowMs, limit, standardHeaders: "draft-8", legacyHeaders: false, identifier: "public-read",
    keyGenerator: clientKey(env), validate: { xForwardedForHeader: false }, handler: LIMIT_REPLY
  });
}

/**
 * Requests that present a token. Only tokens that turn out not to be a
 * signed-in account count against the address, so students who share a school
 * network never use up each other's allowance. Dropped connections and server
 * errors do not count: neither a weak network nor an outage of the sign-in
 * service may lock a class out of an exam.
 */
export function createFailedSignInGate({ env = process.env, limit = 300, windowMs = WINDOW_MS, maxAddresses = 5_000, now = Date.now } = {}) {
  const failures = new Map();
  const keyOf = clientKey(env);
  const current = key => {
    const entry = failures.get(key);
    if (entry && entry.resetAt <= now()) { failures.delete(key); return null; }
    return entry || null;
  };
  return (req, res, next) => {
    if (isAdminApi(req) || !hasBearerToken(req)) return next();
    const key = keyOf(req);
    const entry = current(key);
    if (entry && entry.count >= limit) {
      req.rateLimit = { resetTime: new Date(entry.resetAt) };
      return LIMIT_REPLY(req, res);
    }
    res.on("finish", () => {
      if (req.user?.uid || res.statusCode >= 500) return;
      const open = current(key);
      if (open) { open.count += 1; return; }
      if (failures.size >= maxAddresses) failures.delete(failures.keys().next().value);
      failures.set(key, { count: 1, resetAt: now() + windowMs });
    });
    return next();
  };
}

/** One allowance per verified account, shared by the routes without their own. */
export function createAccountGate({ limit = 600, windowMs = WINDOW_MS } = {}) {
  return rateLimit({
    windowMs, limit, standardHeaders: "draft-8", legacyHeaders: false, identifier: "account",
    keyGenerator: req => `account:${req.user.uid}`, handler: LIMIT_REPLY
  });
}

/** Runs `next` middleware only after `first` has let the request through. */
export function chain(first, second) {
  return (req, res, next) => first(req, res, error => (error ? next(error) : second(req, res, next)));
}
