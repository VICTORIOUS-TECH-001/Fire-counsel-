// Examination invitation emails: "send the invitation link to the student's
// email".
//
// When an examiner issues (or reissues) invitations, each candidate receives
// their own single-use link at the invited address, delivered through the
// shared Resend/SMTP transport (services/ai/incidents.js). Sending is
// best-effort by design, exactly like the phone push in pushNotify.js: with
// no mail transport configured, the invitation itself must never fail — the
// examiner still sees every link in the Examiner and can share it manually.
//
// The mailed link is usable only while signed in with the invited email
// account, which is the same binding the accept endpoint already enforces.
import { deliverEmailTo, mailTransportConfigured } from "../ai/incidents.js";
import { escapeHtml, publicBaseUrl } from "../publications/core.js";

/** Absolute examiner URL for a stored relative invite path (`./examiner?invite=…`). */
export function invitationUrl(env, invitePath) {
  const path = String(invitePath || "").trim();
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.startsWith(".") ? path.slice(1) : path;
  return `${publicBaseUrl(env)}${clean.startsWith("/") ? clean : `/${clean}`}`;
}

function expiryText(expiresAt) {
  if (!expiresAt) return "";
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "";
  return `This single-use link is valid until ${date.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}.`;
}

/** The invitation email for one candidate. Pure, so it can be tested without mail. */
export function examInvitationMail({ title, inviterName = "", inviteeEmail = "", inviteUrl, expiresAt = null } = {}) {
  const examTitle = String(title || "Examination").trim().slice(0, 200) || "Examination";
  const inviter = String(inviterName || "").trim().slice(0, 120);
  const invitedBy = inviter
    ? `${inviter} has invited you to sit the examination "${examTitle}"`
    : `You have been invited to sit the examination "${examTitle}"`;
  const expiry = expiryText(expiresAt);
  const accountLine = inviteeEmail
    ? `Sign in with that email account (${inviteeEmail}) to accept — the link only works for the invited account.`
    : "Sign in with the invited email account to accept — the link only works for that account.";
  const subject = `You are invited to sit "${examTitle}" on Fire Counsel Ai`;
  const text = [
    "Hello,",
    "",
    `${invitedBy} on FIRE COUNSEL Ai.`,
    "",
    "Open your single-use invitation link:",
    String(inviteUrl || ""),
    "",
    accountLine,
    expiry,
    "",
    "If you were not expecting this invitation, ignore this email or ask the examiner to send a new link.",
    "",
    "FIRE COUNSEL Ai — Ignite your legal intelligence"
  ].filter((line) => line !== "").join("\n");
  const html = `<p>Hello,</p>`
    + `<p>${escapeHtml(invitedBy)} on <strong>FIRE COUNSEL Ai</strong>.</p>`
    + `<p><a href="${escapeHtml(inviteUrl)}">Open my examination invitation</a></p>`
    + `<p><small>${escapeHtml(inviteUrl)}</small></p>`
    + `<p>${escapeHtml(accountLine)}${expiry ? ` ${escapeHtml(expiry)}` : ""}</p>`
    + `<p>If you were not expecting this invitation, ignore this email or ask the examiner to send a new link.</p>`;
  return { subject, text, html };
}

/**
 * Email every issued invitation to its candidate. Resolves a small report
 * ({ attempted, delivered, skipped, channel }); never throws, so a mail
 * outage can never fail or delay the invitations themselves.
 */
export async function sendExamInvitationEmails({
  env = process.env,
  invitations = [],
  title = "Examination",
  inviterName = "",
  fetchImpl = fetch,
  deliver = deliverEmailTo
} = {}) {
  const list = (Array.isArray(invitations) ? invitations : []).filter(Boolean);
  const report = { attempted: 0, delivered: 0, skipped: 0, channel: null };
  if (!list.length) return report;
  if (!mailTransportConfigured(env)) {
    report.skipped = list.length;
    return report;
  }
  for (const invitation of list) {
    const email = String(invitation.invitee_email || invitation.email || "").trim().toLowerCase();
    const url = invitationUrl(env, invitation.invite_path);
    if (!email || !url) { report.skipped += 1; continue; }
    report.attempted += 1;
    try {
      const channel = await deliver(env, [email], examInvitationMail({
        title, inviterName, inviteeEmail: email, inviteUrl: url, expiresAt: invitation.expires_at
      }), { fetchImpl });
      if (channel) { report.delivered += 1; report.channel = channel; }
      else report.skipped += 1;
    } catch {
      // One failed address never stops the rest of the class being emailed.
      report.skipped += 1;
    }
  }
  return report;
}
