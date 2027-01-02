import "dotenv/config";
import { createApp } from "./app.js";
import { closePool, getPool } from "./config/database.js";
import { runMigrations } from "../scripts/migrate.js";
import { startChatRetention } from "./services/ai/retention.js";
import { importStarterCasesOnStartup } from "./services/cases/starterImport.js";
import { attachCoachSignaling } from "./services/coachSignaling.js";

// Render's proxy keeps idle connections open longer than Node's default 5 s
// keep-alive, so Node could close a socket the proxy was about to reuse and the
// visitor got a random "502". Keep sockets open longer than the proxy does
// (Render troubleshooting guide), and headers timeout must exceed keep-alive.
export const KEEP_ALIVE_TIMEOUT_MS = 120_000;
export const HEADERS_TIMEOUT_MS = 125_000;
export const SHUTDOWN_TIMEOUT_MS = 15_000;

export function applyServerTimeouts(server) {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  return server;
}

export function createShutdownHandler(server, { closeDb = closePool, exit = (code) => process.exit(code), timeoutMs = SHUTDOWN_TIMEOUT_MS, releaseJobs = () => {} } = {}) {
  let shuttingDown = false;
  return function shutdown(signal, code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; closing HTTP server and database pool…`);
    const force = setTimeout(() => {
      console.error(`Forced exit after ${timeoutMs} ms shutdown timeout.`);
      exit(1);
    }, timeoutMs);
    force.unref?.();
    // Unfinished answers and marking jobs are handed back straight away, while
    // the database is still open, so nobody waits for work that has stopped.
    const released = Promise.resolve().then(() => releaseJobs()).catch((error) => {
      console.error("Unfinished jobs could not be released:", error?.code || error?.message || error);
    });
    server.close(async (closeError) => {
      try {
        await released;
        await closeDb();
      } catch (dbError) {
        console.error("Error closing PostgreSQL pool:", dbError?.message || dbError);
      } finally {
        clearTimeout(force);
        exit(closeError ? 1 : code);
      }
    });
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether this process should apply the reviewed Neon migrations before it
 * starts accepting traffic. Deploying the code must be enough to fix a
 * database that is behind it, nobody should need a laptop and a shell just
 * to run the migration once, but preview deployments still must not mutate
 * the shared production database, and an operator can always opt out with
 * FIRE_COUNSEL_AUTO_MIGRATE=false (or force it on with =true).
 */
export function shouldAutoMigrate(env = process.env) {
  if (!String(env.DATABASE_URL || "").trim()) return false;
  const flag = String(env.FIRE_COUNSEL_AUTO_MIGRATE ?? "").trim().toLowerCase();
  if (["0", "false", "off", "no"].includes(flag)) return false;
  if (["1", "true", "on", "yes"].includes(flag)) return true;
  const branch = String(env.RENDER_GIT_BRANCH || "").trim();
  return !branch || branch === "main";
}

/**
 * Applies pending migrations (and repairs recorded-but-missing schema) before
 * the server listens. Retries briefly so a cold/suspended Neon endpoint wake
 * does not fail the deploy, then gives up loudly but still starts: a database
 * hiccup must not take the whole site down, and the affected routes already
 * answer 503 SCHEMA_NOT_READY until a later boot succeeds.
 */
export async function migrateOnStartup({
  env = process.env,
  migrate = runMigrations,
  poolProvider = getPool,
  delays = [2_000, 5_000],
  wait = sleep,
  log = console
} = {}) {
  if (!shouldAutoMigrate(env)) {
    log.log?.("Startup migrations skipped (no DATABASE_URL, disabled, or a non-main preview deploy).");
    return { skipped: true };
  }
  let lastError;
  for (let attempt = 1; attempt <= delays.length + 1; attempt += 1) {
    try {
      const result = await migrate({ pool: poolProvider() });
      log.log?.(
        `Database migrations checked on startup: ${result?.applied?.length || 0} applied, ${result?.repaired?.length || 0} repaired.`
      );
      if (result?.missing?.length) {
        log.warn?.(`Database tables still missing after startup migrations: ${result.missing.join(", ")}`);
      }
      return { skipped: false, ...result };
    } catch (error) {
      lastError = error;
      const delay = delays[attempt - 1];
      if (delay === undefined) break;
      log.warn?.(
        `Startup migration attempt ${attempt} failed (${error?.code || error?.message || error}); retrying in ${delay} ms…`
      );
      await wait(delay);
    }
  }
  log.error?.(
    "Startup migrations failed; starting the API anyway so the site stays online. " +
      "Fix Neon/DATABASE_URL and redeploy.",
    lastError?.code || lastError?.message || lastError
  );
  return { skipped: false, failed: true, error: lastError };
}

// Tests import this file for the helpers above without starting a server.
const underTest = Boolean(process.env.NODE_TEST_CONTEXT) || process.env.FIRE_COUNSEL_NO_LISTEN === "1";

if (!underTest) {
  const port = Number(process.env.PORT || 4000);
  // Render routes traffic to every interface of the service, so bind to all of them.
  const host = "0.0.0.0";
  const app = createApp();
  // Self-healing boot: apply any migrations this code needs (idempotent and
  // advisory-locked in the runner) before accepting traffic, so a plain
  // deploy is the whole fix when Neon is behind the code.
  await migrateOnStartup();
  await importStarterCasesOnStartup();
  const server = app.listen(port, host, () => {
    console.log(`FIRE COUNSEL Ai API listening on ${host}:${port}`);
    app.locals.onServerReady?.();
  });
  applyServerTimeouts(server);
  // Study Coach / Tutor live call signalling on the same Fire Counsel origin.
  attachCoachSignaling(server);
  // Student chats are removed after AI_CHAT_RETENTION_DAYS of inactivity.
  if (process.env.DATABASE_URL) startChatRetention({ poolProvider: getPool });
  const shutdown = createShutdownHandler(server, { releaseJobs: () => app.locals.releaseJobs?.() });
  process.on("SIGTERM", () => shutdown("SIGTERM", 0));
  process.on("SIGINT", () => shutdown("SIGINT", 0));
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection:", reason?.stack || reason?.code || reason?.message || reason);
  });
  process.on("uncaughtException", (error) => {
    console.error("Uncaught exception:", error?.stack || error?.message || error);
    shutdown("uncaughtException", 1);
  });
}
