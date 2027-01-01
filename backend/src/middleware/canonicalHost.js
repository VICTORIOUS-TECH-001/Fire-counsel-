export const CANONICAL_ORIGIN = "https://firecounselai.com.ng";
export const LEGACY_RENDER_HOST = "fire-counsel-2.onrender.com";

/**
 * Render's legacy onrender.com address must never serve a second copy of the
 * site. Keep the fixed production origin here: a request Host header is not a
 * safe redirect target. Express' originalUrl retains the path and query string.
 */
export function redirectLegacyRenderHost(req, res, next) {
  const host = String(req.headers?.host || "").trim().toLowerCase();
  // Render/proxy Host values may carry a port, a final DNS dot or another
  // suffix. Match the legacy prefix as requested; the destination is fixed,
  // so the incoming Host can never choose the redirect target.
  if (!host.startsWith(LEGACY_RENDER_HOST)) return next();

  const originalUrl = String(req.originalUrl || req.url || "/");
  const pathAndQuery = originalUrl.startsWith("/") ? originalUrl : `/${originalUrl}`;
  return res.redirect(301, `${CANONICAL_ORIGIN}${pathAndQuery}`);
}
