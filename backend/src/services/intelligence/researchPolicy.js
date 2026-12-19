// Evidence-aware policy for live legal research. Course notes and unverified
// case records never satisfy this policy: only verified statutes and cases
// explicitly assessed as good law can replace an ordinary web lookup.

const MINIMUM_TRUSTED_AUTHORITIES = 2;

const FRESHNESS_CUES = /\b(?:current(?:ly)?|current\s+version|up[ -]to[ -]date|latest|most recent|recent(?:ly)?|as\s+(?:at|of)|today|now|this\s+year|in\s+(?:force|effect)|operative|binding(?:\s+status)?|enforceab(?:le|ility)|applicab(?:le|ility)|remain(?:s|ed)?\s+(?:in\s+(?:force|effect)|binding|valid|effective|operative|applicable)|amend(?:ment|ed|ing)?|repeal(?:ed|ing)?|overruled|overrule|reversed|reversal|distinguished|followed|applied|criticis(?:ed|ing)|criticiz(?:ed|ing)|still\s+(?:good\s+law|binding|valid|effective|operative|applicable)|good\s+law|legal\s+status|case\s+status|later\s+treatment|subsequent\s+treatment|validity)\b/i;
const CLEARLY_INACTIVE_STATUTE = /\b(?:repealed|revoked|expired|superseded|not\s+(?:currently\s+)?in\s+force|no\s+longer\s+in\s+force)\b/i;

function hasFutureStart(row, now) {
  const value = row?.effective_from ?? row?.commencement_date;
  if (!value) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp > now.getTime();
}

function hasExpired(row, now) {
  if (!row?.effective_to) return false;
  const timestamp = Date.parse(row.effective_to);
  return Number.isFinite(timestamp) && timestamp < now.getTime();
}

function distinctKey(row, fallback) {
  const id = row?.id ?? row?.case_id ?? row?.statute_id;
  return id == null ? fallback : String(id);
}

/** Return the curated, current-law evidence that is allowed to avoid a web search. */
export function countTrustedLegalEvidence(evidence = {}, { now = new Date() } = {}) {
  const cases = new Set();
  for (const row of Array.isArray(evidence.cases) ? evidence.cases : []) {
    if (row?.verification_status !== "verified" || row?.legal_status !== "good_law") continue;
    cases.add(distinctKey(row, `${row.case_name || ""}|${row.citation || ""}`));
  }

  const statutes = new Set();
  for (const row of Array.isArray(evidence.statutes) ? evidence.statutes : []) {
    if (row?.verification_status !== "verified" || hasFutureStart(row, now) || hasExpired(row, now)) continue;
    if (CLEARLY_INACTIVE_STATUTE.test(String(row.amendment_status || ""))) continue;
    // Multiple section rows from the same statute are one authority, not
    // several independent sources for the sufficiency threshold.
    statutes.add(distinctKey(row, `${row.title || ""}|${row.jurisdiction || ""}`));
  }

  return { verified_cases: cases.size, verified_statutes: statutes.size, total: cases.size + statutes.size };
}

/** Current-year and near-current-year references are treated as freshness requests. */
export function asksForFreshLegalResearch(question = "", { now = new Date() } = {}) {
  const text = String(question || "");
  if (FRESHNESS_CUES.test(text)) return true;
  const year = now.getUTCFullYear();
  const recentYears = [year, year - 1, year - 2].join("|");
  return new RegExp(`\\b(?:${recentYears})\\b`).test(text);
}

/**
 * Plan web retrieval without letting a model decide whether it is needed.
 * `allowed` represents the student's explicit web-search setting; turning it
 * off always wins, including for questions about current law.
 */
export function planOnlineResearch(question, evidence = {}, { allowed = true, now = new Date() } = {}) {
  const counts = countTrustedLegalEvidence(evidence, { now });
  const freshnessRequested = asksForFreshLegalResearch(question, { now });

  if (!allowed) {
    return { shouldSearch: false, reason: "disabled", freshnessRequested, evidence: counts };
  }
  if (freshnessRequested) {
    return { shouldSearch: true, reason: "freshness_requested", freshnessRequested, evidence: counts };
  }
  if (counts.total < MINIMUM_TRUSTED_AUTHORITIES) {
    return { shouldSearch: true, reason: "insufficient_verified_evidence", freshnessRequested, evidence: counts };
  }
  return { shouldSearch: false, reason: "verified_evidence_sufficient", freshnessRequested, evidence: counts };
}
