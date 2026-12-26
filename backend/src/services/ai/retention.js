// Student chat retention: a conversation is deleted when it has had no activity
// for AI_CHAT_RETENTION_DAYS (default 30). Its messages are removed by the
// ON DELETE CASCADE on ai_messages. Learner memory (the tutor's silent notes)
// is deliberately not affected: it is kept.

const DEFAULT_DAYS = 30;
const MIN_DAYS = 1;
const MAX_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export function chatRetentionDays(env = process.env) {
  const raw = String(env.AI_CHAT_RETENTION_DAYS ?? "").trim();
  if (raw === "") return DEFAULT_DAYS;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_DAYS;
  return Math.min(Math.max(Math.floor(value), MIN_DAYS), MAX_DAYS);
}

/** Deletes conversations inactive for longer than `days`. Returns the count. */
export async function purgeExpiredChats(db, { days = DEFAULT_DAYS, now = new Date() } = {}) {
  const cutoff = new Date(now.getTime() - days * DAY_MS).toISOString();
  const result = await db.query("DELETE FROM ai_conversations WHERE updated_at < $1::timestamptz", [cutoff]);
  return result.rowCount ?? 0;
}

/**
 * Runs the purge once now and then every `intervalMs`. The timer does not keep
 * the process alive. Failures are logged, never thrown into the server.
 */
export function startChatRetention({ poolProvider, env = process.env, intervalMs = DAY_MS, log = console } = {}) {
  const days = chatRetentionDays(env);
  const run = async () => {
    try {
      const removed = await purgeExpiredChats(poolProvider(), { days });
      if (removed) log.log(`[AI] chat retention removed ${removed} conversation(s) older than ${days} day(s).`);
    } catch (error) {
      log.error("[AI] chat retention failed:", error?.code || error?.name || "unknown");
    }
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return timer;
}
