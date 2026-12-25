// One question, asked once per database pool: does the live database already
// have the Case Portal columns (migration 025)?
//
// The search engine and the AI read legal_cases on every request. They must
// keep working on a database where migration 025 has not run yet, so they ask
// this helper and fall back to the original (verified-only) case query instead
// of failing with "column does not exist".
const cache = new WeakMap();

export function portalColumnsReady(db) {
  if (!db || typeof db.query !== "function") return Promise.resolve(false);
  const cached = cache.get(db);
  if (cached) return cached;
  const promise = db.query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'legal_cases' AND column_name = 'portal_status' LIMIT 1"
  ).then((result) => result.rows.length > 0).catch(() => false);
  cache.set(db, promise);
  return promise;
}
