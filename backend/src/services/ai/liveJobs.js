// Tells an answer that is still being written from one whose server is gone.
//
// Answers are written in the memory of one server process. While a process has
// jobs, it touches their pending rows every few seconds. A pending row nobody
// has touched for two minutes belongs to a process that restarted or crashed:
// the student can then send the question again at once, and the use is returned.
const HEARTBEAT_MS = 20_000;
export const INTERRUPTED_AFTER_SECONDS = 120;
export const INTERRUPTED_TEXT = "This request was interrupted (the server restarted). Please send it again — it was not counted.";

async function returnUses(db, rows) {
  const ids = rows.map(row => row.usage_id).filter(id => /^\d{1,18}$/.test(String(id ?? "")));
  if (!ids.length) return;
  await db.query("UPDATE ai_usage SET status = 'failed', finished_at = NOW() WHERE id = ANY($1::bigint[]) AND status = 'started'", [ids]);
}

export function createLiveJobs({ dbProvider, heartbeatMs = HEARTBEAT_MS } = {}) {
  const jobs = new Set();
  let timer = null;

  const stop = () => { clearInterval(timer); timer = null; };
  const beat = () => {
    if (!jobs.size) return stop();
    Promise.resolve().then(() => dbProvider().query("UPDATE ai_messages SET updated_at = NOW() WHERE id = ANY($1::bigint[]) AND status = 'pending'", [[...jobs]])).catch(() => {});
  };

  return {
    add(messageId) {
      jobs.add(String(messageId));
      if (!timer) { timer = setInterval(beat, heartbeatMs); timer.unref?.(); }
    },
    remove(messageId) {
      jobs.delete(String(messageId));
      if (!jobs.size) stop();
    },
    /** Closes unfinished answers in one conversation that no server is writing. */
    async failInterrupted(db, conversationId) {
      const { rows } = await db.query(
        `UPDATE ai_messages SET status = 'failed', content = $2, updated_at = NOW()
          WHERE conversation_id = $1 AND status = 'pending' AND updated_at < NOW() - ($3 * interval '1 second')
            AND NOT (id = ANY($4::bigint[]))
          RETURNING meta->>'usage_id' AS usage_id`,
        [conversationId, INTERRUPTED_TEXT, INTERRUPTED_AFTER_SECONDS, [...jobs]]);
      await returnUses(db, rows);
    },
    /** A planned restart: tell every waiting student now, and return their uses. */
    async close() {
      stop();
      const ids = [...jobs];
      jobs.clear();
      if (!ids.length) return;
      const db = dbProvider();
      const { rows } = await db.query(
        "UPDATE ai_messages SET status = 'failed', content = $2, updated_at = NOW() WHERE id = ANY($1::bigint[]) AND status = 'pending' RETURNING meta->>'usage_id' AS usage_id",
        [ids, INTERRUPTED_TEXT]);
      await returnUses(db, rows);
    }
  };
}
