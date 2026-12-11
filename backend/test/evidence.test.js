import test from "node:test";
import assert from "node:assert/strict";
import { buildEvidenceBundle, checkCitations, extractLibraryCitations, sourceIdFor } from "../src/services/intelligence/evidence.js";

const rows = [
  { material_id: "m1", title: "Contract Law notes", page_number: 12, content: "Offer and acceptance must match.", material_type: "lecture_note" },
  { material_id: "m1", title: "Contract Law notes", page_number: 12, content: "Duplicate passage from the same page.", material_type: "lecture_note" },
  { material_id: "m2", title: "Constitution extract", page_number: null, content: "Rule of law.", material_type: "textbook" }
];

test("bundle keeps one stable source ID per material page and reports evidence strength", () => {
  const bundle = buildEvidenceBundle({ question: "offer", rows });
  assert.equal(bundle.retrievedSources.length, 2, "duplicates from one page are merged");
  assert.deepEqual(bundle.allowedSourceIds, ["lib:m1:12", "lib:m2:0"]);
  assert.equal(bundle.evidenceStatus, "sufficient");
  assert.equal(buildEvidenceBundle({ rows: rows.slice(0, 1) }).evidenceStatus, "partial");
  assert.equal(buildEvidenceBundle({ rows: [] }).evidenceStatus, "insufficient");
  assert.equal(sourceIdFor(rows[0]), "lib:m1:12");
});

test("citations are extracted with optional page numbers", () => {
  const found = extractLibraryCitations("Offer [Library: Contract Law notes, p. 12] and [Library: Constitution extract].");
  assert.deepEqual(found.map(item => [item.title, item.page]), [["Contract Law notes", 12], ["Constitution extract", null]]);
});

test("a citation to a passage that was not retrieved is unverified", () => {
  const bundle = buildEvidenceBundle({ rows });
  const check = checkCitations("[Library: Contract Law notes, p. 12] and [Library: Invented case report, p. 3]", bundle);
  assert.equal(check.cited, 2);
  assert.equal(check.ok, false);
  assert.deepEqual(check.verified, ["lib:m1:12"]);
  assert.deepEqual(check.unverified.map(item => item.title), ["Invented case report"]);
});

test("a wrong page for a real title is not accepted", () => {
  const check = checkCitations("[Library: Contract Law notes, p. 99]", buildEvidenceBundle({ rows }));
  assert.equal(check.ok, false);
});

test("text with no citations passes but reports zero verified", () => {
  const check = checkCitations("A plain answer.", buildEvidenceBundle({ rows }));
  assert.deepEqual([check.cited, check.ok], [0, true]);
});
