// Personal identifiers never reach third-party web-search services.
import assert from "node:assert/strict";
import { test } from "node:test";
import { redactPersonalData } from "../src/services/privacy/redact.js";
import { searchTavily } from "../src/services/ai/providers.js";

test("emails, phone numbers and student IDs are removed", () => {
  assert.equal(redactPersonalData("write to ada.lovelace@mail.com"), "write to [email removed]");
  assert.equal(redactPersonalData("call +234 803 123 4567 today"), "call [phone removed] today");
  assert.equal(redactPersonalData("number 08031234567 is mine"), "number [phone removed] is mine");
  assert.equal(redactPersonalData("my id FC-2026-AB12CD34"), "my id [student ID removed]");
});

test("ordinary study text, years and section numbers are kept", () => {
  const text = "Section 15 of the Evidence Act 2011, 2024/2025 session, Contract law";
  assert.equal(redactPersonalData(text), text);
});

test("web-search queries are redacted before they leave the server", async () => {
  let sent = null;
  const fetchImpl = async (_url, init) => {
    sent = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ results: [] }), text: async () => "{}" };
  };
  await searchTavily("negligence case for ada.lovelace@mail.com phone 08031234567", { key: "tvly-test-key-000", fetchImpl })
    .catch(() => {}); // no results is fine: the outgoing body is what matters
  assert.ok(sent, "the search request was sent");
  assert.doesNotMatch(sent.query, /@|08031234567/);
  assert.match(sent.query, /negligence case/);
});
