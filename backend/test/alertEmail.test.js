import assert from "node:assert/strict";
import net from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { deliverAlertEmail } from "../src/services/ai/incidents.js";

// A synthetic SMTP server on loopback. It records every line the client sends,
// so the tests can prove what was (and was not) transmitted.
async function fakeSmtp(t, { offerStartTls = false } = {}) {
  const received = [];
  const server = net.createServer((socket) => {
    let mode = "command";
    let buffer = "";
    socket.on("error", () => {});
    socket.write("220 fake.example ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
        received.push(line);
        if (mode === "data") {
          if (line === ".") {
            mode = "command";
            socket.write("250 queued\r\n");
          }
          continue;
        }
        if (/^EHLO /i.test(line)) {
          socket.write(offerStartTls ? "250-fake.example\r\n250 STARTTLS\r\n" : "250-fake.example\r\n250 SIZE 1000000\r\n");
        } else if (/^AUTH /i.test(line)) {
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (line === "DATA") {
          mode = "data";
          socket.write("354 go ahead\r\n");
        } else if (/^QUIT/i.test(line)) {
          socket.end("221 bye\r\n");
        } else {
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { port: server.address().port, received };
}

const SYNTHETIC_PASSWORD = "synthetic-smtp-password";
const mail = { subject: "Alert", text: "Synthetic alert text." };

test("SMTP credentials are never sent to a server that offers no STARTTLS", async (t) => {
  const smtp = await fakeSmtp(t);
  await assert.rejects(
    deliverAlertEmail({
      SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_USER: "alerts@example.invalid",
      SMTP_PASS: SYNTHETIC_PASSWORD, AI_ALERT_EMAIL: "ops@example.invalid", SMTP_EHLO_NAME: "test.local"
    }, mail),
    /does not offer STARTTLS, so the mail password was not sent/
  );
  assert.equal(smtp.received.some((line) => /^AUTH/i.test(line)), false, "AUTH was not attempted");
  const encodedPassword = Buffer.from(SYNTHETIC_PASSWORD).toString("base64");
  assert.equal(smtp.received.some((line) => line.includes(encodedPassword) || line.includes(SYNTHETIC_PASSWORD)), false);
  assert.equal(smtp.received.some((line) => line.startsWith("MAIL FROM")), false, "no message was sent");
});

test("a server that offers STARTTLS is asked to upgrade before any credential is sent", async (t) => {
  const smtp = await fakeSmtp(t, { offerStartTls: true });
  // The synthetic server does not accept STARTTLS, so the upgrade must fail
  // before AUTH. The point is that the client never falls back to plaintext AUTH.
  await assert.rejects(
    deliverAlertEmail({
      SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_USER: "alerts@example.invalid",
      SMTP_PASS: SYNTHETIC_PASSWORD, AI_ALERT_EMAIL: "ops@example.invalid", SMTP_EHLO_NAME: "test.local"
    }, mail),
    /SMTP STARTTLS failed/
  );
  assert.equal(smtp.received.includes("STARTTLS"), true);
  assert.equal(smtp.received.some((line) => /^AUTH/i.test(line)), false);
});

test("an unauthenticated relay on loopback still receives the alert", async (t) => {
  const smtp = await fakeSmtp(t);
  const channel = await deliverAlertEmail({
    SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), AI_ALERT_EMAIL: "ops@example.invalid", SMTP_EHLO_NAME: "test.local"
  }, mail);
  assert.equal(channel, "smtp");
  assert.equal(smtp.received.some((line) => line.startsWith("MAIL FROM:")), true);
  assert.equal(smtp.received.some((line) => line === "RCPT TO:<ops@example.invalid>"), true);
});
