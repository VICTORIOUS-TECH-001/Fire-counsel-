// Web Push delivery for examination invitations ("notify the student's phone").
//
// Subscriptions are stored per Firebase uid (migration
// 032_exam_push_subscriptions.sql). Sending is best-effort by design: when
// VAPID keys are not configured, the table is missing, or a subscription has
// expired, the invitation itself must never fail. The student still gets the
// in-app bell notification, and the browser Notification API covers devices
// where push is not set up.
import * as webPush from "web-push";

const isSchemaError = (error) => ["42P01", "42703"].includes(String(error?.code || ""));

export function pushConfigured(env = process.env) {
  return Boolean(
    String(env.VAPID_PUBLIC_KEY || "").trim()
    && String(env.VAPID_PRIVATE_KEY || "").trim()
  );
}

export function vapidPublicKey(env = process.env) {
  return pushConfigured(env) ? String(env.VAPID_PUBLIC_KEY).trim() : null;
}

function configureVapid(env) {
  if (!pushConfigured(env)) return false;
  try {
    webPush.setVapidDetails(
      String(env.VAPID_SUBJECT || "mailto:admin@firecounsel.example").trim(),
      String(env.VAPID_PUBLIC_KEY).trim(),
      String(env.VAPID_PRIVATE_KEY).trim()
    );
    return true;
  } catch {
    return false;
  }
}

/** Store or refresh one browser push subscription for a signed-in student. */
export async function storePushSubscription(db, uid, subscription) {
  const endpoint = String(subscription?.endpoint || "").trim();
  const keys = subscription?.keys || {};
  if (!endpoint.startsWith("https://") || !String(keys.p256dh || "").trim() || !String(keys.auth || "").trim()) {
    throw Object.assign(new Error("This browser push subscription is incomplete. Please enable notifications again."), { status: 400, code: "PUSH_SUBSCRIPTION_INVALID" });
  }
  await db.query(
    `INSERT INTO exam_push_subscriptions (user_uid, endpoint, subscription)
     VALUES ($1,$2,$3::jsonb)
     ON CONFLICT (endpoint) DO UPDATE SET user_uid=EXCLUDED.user_uid, subscription=EXCLUDED.subscription, updated_at=NOW()`,
    [uid, endpoint, JSON.stringify({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } })]
  );
  return { stored: true };
}

export async function deletePushSubscription(db, uid, endpoint) {
  const cleanEndpoint = String(endpoint || "").trim();
  if (!cleanEndpoint) return { deleted: false };
  const result = await db.query(
    "DELETE FROM exam_push_subscriptions WHERE user_uid=$1 AND endpoint=$2",
    [uid, cleanEndpoint]
  );
  return { deleted: Boolean(result.rowCount) };
}

/**
 * Notify invited students' phones that an examination invitation is waiting.
 * Resolves a small report; never throws for per-recipient failures.
 */
export async function notifyExamInvitation({ db, env = process.env, emails = [], examId = "", title = "Examination" } = {}) {
  const report = { attempted: 0, delivered: 0, skipped: 0 };
  if (!configureVapid(env) || !emails.length) {
    report.skipped = emails.length;
    return report;
  }
  const payload = JSON.stringify({
    title: "Exam invitation waiting",
    body: `You have been invited to sit "${String(title).slice(0, 120)}". Open Fire Counsel Ai Examiner to accept.`,
    icon: "/assets/fire-counsel-192.png",
    badge: "/assets/fire-counsel-192.png",
    tag: `exam-invite-${examId}`,
    url: "./examiner"
  });
  for (const email of [...new Set(emails.map((value) => String(value || "").trim().toLowerCase()).filter(Boolean))]) {
    try {
      const user = await db.query("SELECT firebase_uid FROM app_users WHERE lower(email)=$1", [email]);
      const uid = user.rows[0]?.firebase_uid;
      if (!uid) { report.skipped += 1; continue; }
      const subscriptions = await db.query(
        "SELECT endpoint, subscription FROM exam_push_subscriptions WHERE user_uid=$1",
        [uid]
      );
      if (!subscriptions.rows.length) { report.skipped += 1; continue; }
      for (const row of subscriptions.rows) {
        report.attempted += 1;
        try {
          await webPush.sendNotification(row.subscription, payload, { TTL: 60 * 60 * 24, urgency: "high" });
          report.delivered += 1;
        } catch (error) {
          // 410/404: the browser dropped the subscription for good.
          if (["410", "404"].includes(String(error?.statusCode || ""))) {
            await db.query("DELETE FROM exam_push_subscriptions WHERE endpoint=$1", [row.endpoint]).catch(() => {});
          } else {
            report.skipped += 1;
          }
        }
      }
    } catch (error) {
      if (isSchemaError(error)) { report.skipped += 1; return report; }
      report.skipped += 1;
    }
  }
  return report;
}
