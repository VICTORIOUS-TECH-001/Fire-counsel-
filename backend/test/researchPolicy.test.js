import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { asksForFreshLegalResearch, countTrustedLegalEvidence, planOnlineResearch } from "../src/services/intelligence/researchPolicy.js";

const MIGRATION = readFileSync(fileURLToPath(new URL("../migrations/014_legal_status.sql", import.meta.url)), "utf8");
const NOW = new Date("2026-12-19T12:00:00.000Z");

const goodCase = (id, extra = {}) => ({
  id,
  case_name: `Synthetic Case ${id}`,
  citation: `[2020] ${id} SC 1`,
  verification_status: "verified",
  legal_status: "good_law",
  ...extra
});
const verifiedStatute = (statute_id, extra = {}) => ({
  statute_id,
  title: `Synthetic Act ${statute_id}`,
  section_number: "1",
  verification_status: "verified",
  ...extra
});

test("ordinary chat can skip live search only with two distinct verified legal authorities", () => {
  const one = planOnlineResearch("Explain the doctrine", { cases: [goodCase("a")], statutes: [] }, { now: NOW });
  assert.equal(one.shouldSearch, true);
  assert.equal(one.reason, "insufficient_verified_evidence");

  const enough = planOnlineResearch("Explain the doctrine", {
    cases: [goodCase("a")], statutes: [verifiedStatute("statute-1")]
  }, { now: NOW });
  assert.equal(enough.shouldSearch, false);
  assert.equal(enough.reason, "verified_evidence_sufficient");
  assert.deepEqual(enough.evidence, { verified_cases: 1, verified_statutes: 1, total: 2 });
});

test("unverified, disputed, overruled and unknown-standing cases do not satisfy the evidence threshold", () => {
  const evidence = {
    cases: [
      goodCase("good", { legal_status: "overruled" }),
      goodCase("unknown", { legal_status: "unverified" }),
      goodCase("pending", { verification_status: "disputed" })
    ],
    statutes: []
  };
  const plan = planOnlineResearch("Explain this doctrine", evidence, { now: NOW });
  assert.equal(plan.shouldSearch, true);
  assert.equal(plan.evidence.total, 0);
  assert.equal(countTrustedLegalEvidence({ cases: [{ ...goodCase("legacy"), legal_status: undefined }] }, { now: NOW }).total, 0);
});

test("statute sections from one act count as one authority, and inactive or future statutes do not count", () => {
  const duplicateSections = planOnlineResearch("Explain this rule", {
    cases: [], statutes: [verifiedStatute("act-1", { section_number: "1" }), verifiedStatute("act-1", { section_number: "2" })]
  }, { now: NOW });
  assert.equal(duplicateSections.shouldSearch, true);
  assert.equal(duplicateSections.evidence.verified_statutes, 1);

  const inactive = countTrustedLegalEvidence({ statutes: [
    verifiedStatute("repealed", { amendment_status: "Repealed" }),
    verifiedStatute("future", { commencement_date: "2027-01-01" }),
    verifiedStatute("expired", { effective_to: "2026-12-18" })
  ] }, { now: NOW });
  assert.equal(inactive.total, 0);
});

test("freshness and legal-status questions always request online research when it is allowed", () => {
  const sufficient = { cases: [goodCase("a"), goodCase("b")], statutes: [] };
  for (const question of [
    "What is the current law?",
    "Has this case been overruled?",
    "What is the legal status of this authority?",
    "Is this case still binding?",
    "Does section 5 remain in force?",
    "Explain the law as at 2026",
    "What changed in 2024?"
  ]) {
    assert.equal(asksForFreshLegalResearch(question, { now: NOW }), true, question);
    assert.equal(planOnlineResearch(question, sufficient, { now: NOW }).reason, "freshness_requested", question);
  }
  assert.equal(asksForFreshLegalResearch("What was the law in 1999?", { now: NOW }), false);
});

test("an explicit web-search opt-out overrides freshness and evidence decisions", () => {
  const plan = planOnlineResearch("What is the current law in 2026?", { cases: [], statutes: [] }, { allowed: false, now: NOW });
  assert.equal(plan.shouldSearch, false);
  assert.equal(plan.reason, "disabled");
  assert.equal(plan.freshnessRequested, true);
});

test("migration 014 adds a distinct legal-standing status to existing case records", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE legal_cases (
      id serial PRIMARY KEY, case_name text NOT NULL, verification_status text NOT NULL DEFAULT 'unverified'
    );
      INSERT INTO legal_cases (case_name, verification_status) VALUES ('Existing case', 'verified');`);
    await db.exec(MIGRATION);
    await db.exec(MIGRATION);
    const { rows } = await db.query("SELECT case_name, verification_status, legal_status FROM legal_cases");
    assert.deepEqual(rows, [{ case_name: "Existing case", verification_status: "verified", legal_status: "unverified" }]);
    await db.exec("INSERT INTO legal_cases (case_name, verification_status, legal_status) VALUES ('Overruled case', 'verified', 'overruled')");
    await assert.rejects(
      () => db.exec("INSERT INTO legal_cases (case_name, legal_status) VALUES ('Bad status', 'current-ish')"),
      (error) => error?.code === "23514"
    );
  } finally {
    await db.close();
  }
});

test("migration 014 is harmless when no supplied legal_cases table exists", async () => {
  const db = new PGlite();
  try {
    await db.exec(MIGRATION);
    const { rows } = await db.query("SELECT to_regclass('public.legal_cases') IS NULL AS missing");
    assert.equal(rows[0].missing, true);
  } finally {
    await db.close();
  }
});
