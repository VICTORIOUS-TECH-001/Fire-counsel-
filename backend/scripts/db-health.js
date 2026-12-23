// Database health check for Render Shell (or locally): proves the server can
// actually reach Neon and that the Publications tables exist. Never prints
// DATABASE_URL or any credential — only safe status words.
// Exit 0 = healthy, 1 = database unreachable, 2 = connected but schema missing.
//
//   cd backend && npm run db:health
import "dotenv/config";
import { checkDatabase, databaseErrorCode, getPool, closePool } from "../src/config/database.js";

const PUBLICATIONS_TABLES = ["publications", "publication_redirects", "publication_events"];

async function main() {
  if (!String(process.env.DATABASE_URL || "").trim()) {
    console.log("DATABASE_URL: not configured (empty in this environment)");
    console.log("RESULT: unhealthy — set DATABASE_URL in Render -> Environment");
    process.exitCode = 1;
    return;
  }
  console.log("DATABASE_URL: configured");
  try {
    const connected = await checkDatabase();
    console.log(`SELECT 1: ${connected ? "ok" : "unexpected result"}`);
    if (!connected) { console.log("RESULT: unhealthy — database did not answer SELECT 1"); process.exitCode = 1; return; }
  } catch (error) {
    console.log(`SELECT 1: FAILED (${databaseErrorCode(error)})`);
    console.log("RESULT: unhealthy — database is not responding. Check the Neon endpoint is awake and DATABASE_URL is the pooled connection string.");
    process.exitCode = 1;
    return;
  }
  try {
    const pool = getPool();
    const { rows } = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)",
      [PUBLICATIONS_TABLES]);
    const found = new Set(rows.map((row) => row.table_name));
    const missing = PUBLICATIONS_TABLES.filter((table) => !found.has(table));
    if (missing.length) {
      console.log(`Publications tables: MISSING ${missing.join(", ")}`);
      console.log("RESULT: connected, but migrations 021/022 have not been applied. Redeploy from main (startCommand runs db:migrate) or run: npm run db:migrate");
      process.exitCode = 2;
      return;
    }
    const { rows: counts } = await pool.query("SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE status = 'published')::int AS published FROM publications");
    console.log(`Publications tables: ok (${counts[0].n} articles, ${counts[0].published} published)`);
    console.log("RESULT: healthy");
  } catch (error) {
    console.log(`Publications check: FAILED (${databaseErrorCode(error)})`);
    console.log("RESULT: connected, but publications schema could not be read. Run: npm run db:migrate");
    process.exitCode = 2;
  }
}

await main();
await closePool().catch(() => {});
