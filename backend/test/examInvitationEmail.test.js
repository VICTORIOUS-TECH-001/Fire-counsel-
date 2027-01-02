import assert from "node:assert/strict";
import test from "node:test";

import {
  examInvitationMail, invitationUrl, sendExamInvitationEmails
} from "../src/services/exams/invitationEmail.js";
import { mailTransportConfigured } from "../src/services/ai/incidents.js";

const ENV = { DATABASE_URL: "test", PUBLIC_BASE_URL: "https://fire.example.test" };
const TOKEN = "a".repeat(43);
const invitation = (overrides = {}) => ({
  invitee_email: "candidate@example.test",
  invite_path: `./examiner?invite=${TOKEN}`,
  expires_at: "2099-01-15T00:00:00.000Z",
  ...overrides
});

test("invitationUrl builds an absolute examiner link on the canonical site origin", () => {
  assert.equal(
    invitationUrl(ENV, `./examiner?invite=${TOKEN}`),
    `https://fire.example.test/examiner?invite=${TOKEN}`
  );
  assert.equal(
    invitationUrl(ENV, `/examiner?invite=${TOKEN}`),
    `https://fire.example.test/examiner?invite=${TOKEN}`
  );
  assert.equal(invitationUrl(ENV, "https://other.example.test/examiner?invite=x"), "https://other.example.test/examiner?invite=x");
  assert.equal(invitationUrl(ENV, ""), null);
  // Without an explicit base the production domain is used, never a staging host.
  assert.match(invitationUrl({}, `./examiner?invite=${TOKEN}`), /^https:\/\/firecounselai\.com\.ng\/examiner\?invite=/);
});

test("the invitation mail names the exam and inviter, carries the link and expiry, and escapes HTML", () => {
  const url = `https://fire.example.test/examiner?invite=${TOKEN}`;
  const mail = examInvitationMail({
    title: `Contract <script>alert(1)</script> paper`,
    inviterName: "Ada <b>Examiner</b>",
    inviteeEmail: "candidate@example.test",
    inviteUrl: url,
    expiresAt: "2099-01-15T00:00:00.000Z"
  });
  assert.match(mail.subject, /Contract/);
  assert.ok(mail.subject.endsWith('paper" on Fire Counsel Ai'), "subject names the exam without markup interpretation");
  assert.ok(mail.text.includes(url), "plain text carries the opening link");
  assert.ok(mail.text.includes("candidate@example.test"), "text says which account must sign in");
  assert.match(mail.text, /valid until 15 January 2099/);
  assert.ok(mail.html.includes(`href="${url}"`), "HTML links the invitation");
  assert.doesNotMatch(mail.html, /<script>|<b>Examiner<\/b>/, "title and inviter are escaped in HTML");
  assert.match(mail.html, /&lt;script&gt;/);
});

test("each candidate is emailed their own link; a failure for one never stops the others", async () => {
  const sent = [];
  const deliver = async (_env, recipients, mail) => {
    if (recipients[0] === "bad@example.test") throw new Error("mailbox rejected");
    sent.push({ to: recipients[0], subject: mail.subject, text: mail.text });
    return "resend";
  };
  const report = await sendExamInvitationEmails({
    env: { ...ENV, RESEND_API_KEY: "re_test" },
    invitations: [
      invitation(),
      invitation({ invitee_email: "bad@example.test", invite_path: `./examiner?invite=${"b".repeat(43)}` }),
      invitation({ invitee_email: "second@example.test", invite_path: `./examiner?invite=${"c".repeat(43)}` })
    ],
    title: "Contract law paper",
    inviterName: "Ada Examiner",
    deliver
  });
  assert.deepEqual(report, { attempted: 3, delivered: 2, skipped: 1, channel: "resend" });
  assert.deepEqual(sent.map((mail) => mail.to), ["candidate@example.test", "second@example.test"]);
  assert.ok(sent[0].text.includes(`invite=${TOKEN}`));
  assert.ok(sent[1].text.includes(`invite=${"c".repeat(43)}`));
  assert.ok(!sent[1].text.includes(TOKEN), "each student only receives their own link");
});

test("with no mail transport configured nothing is attempted and nothing throws", async () => {
  assert.equal(mailTransportConfigured({}), false);
  assert.equal(mailTransportConfigured({ RESEND_API_KEY: "  " }), false);
  assert.equal(mailTransportConfigured({ RESEND_API_KEY: "re_test" }), true);
  assert.equal(mailTransportConfigured({ SMTP_HOST: "smtp.example.test" }), true);
  // Real deliverEmailTo with no transport: short-circuited before any network.
  const report = await sendExamInvitationEmails({
    env: ENV,
    invitations: [invitation()],
    title: "Contract law paper"
  });
  assert.deepEqual(report, { attempted: 0, delivered: 0, skipped: 1, channel: null });
});

test("the Resend transport sends to the invited address from FIRE_COUNSEL_FROM with the absolute link", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { ok: true };
  };
  const report = await sendExamInvitationEmails({
    env: {
      ...ENV,
      RESEND_API_KEY: "re_test_key",
      FIRE_COUNSEL_FROM: "Fire Counsel Ai <invites@fire.example.test>"
    },
    invitations: [invitation()],
    title: "Contract law paper",
    inviterName: "Ada Examiner",
    fetchImpl
  });
  assert.deepEqual(report, { attempted: 1, delivered: 1, skipped: 0, channel: "resend" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].options.headers.Authorization, "Bearer re_test_key");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.from, "Fire Counsel Ai <invites@fire.example.test>");
  assert.deepEqual(body.to, ["candidate@example.test"]);
  assert.match(body.subject, /Contract law paper/);
  assert.ok(body.text.includes(`https://fire.example.test/examiner?invite=${TOKEN}`));
  assert.ok(body.html.includes(`https://fire.example.test/examiner?invite=${TOKEN}`));
});

test("malformed invitation rows are skipped, not emailed", async () => {
  const sent = [];
  const report = await sendExamInvitationEmails({
    env: { ...ENV, RESEND_API_KEY: "re_test" },
    invitations: [{ invitee_email: "", invite_path: "" }, null, invitation({ invitee_email: "ok@example.test" })],
    title: "Paper",
    deliver: async (_env, recipients) => { sent.push(recipients[0]); return "smtp"; }
  });
  // null rows are filtered before counting; the empty row is skipped.
  assert.equal(report.delivered, 1);
  assert.equal(report.skipped, 1);
  assert.deepEqual(sent, ["ok@example.test"]);
});
