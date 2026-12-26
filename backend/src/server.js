import "dotenv/config";
import { createApp } from "./app.js";
import { closePool, getPool } from "./config/database.js";
import { startChatRetention } from "./services/ai/retention.js";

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

// Tests import this file for the helpers above without starting a server.
const underTest = Boolean(process.env.NODE_TEST_CONTEXT) || process.env.FIRE_COUNSEL_NO_LISTEN === "1";

if (!underTest) {
  const port = Number(process.env.PORT || 4000);
  // Render routes traffic to every interface of the service, so bind to all of them.
  const host = "0.0.0.0";
  const app = createApp();
  const server = app.listen(port, host, () => {
    console.log(`FIRE COUNSEL Ai API listening on ${host}:${port}`);
    app.locals.onServerReady?.();
  });
  applyServerTimeouts(server);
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
