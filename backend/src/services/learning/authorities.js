// Legal authority intelligence: detect, normalise, queue and approve. A
// student can never publish directly into the shared repository. Automatic
// matching is only a duplicate check; an administrator must supply/confirm at
// least one source before an authority becomes shared knowledge.
import { cleanText, safeQuery, withTransaction } from "./shared.js";
import { recordAudit } from "./consolidation.js";

const CASE_RE = /\b([A-Z][A-Za-z'&.-]+(?:\s+[A-Z][A-Za-z'&.-]+){0,6})\s+v\.?s?\.?\s+([A-Z][A-Za-z'&.-]+(?:\s+[A-Z][A-Za-z'&.-]+){0,6})\b/g;
const CITATION_RE = /\[\d{4}\]\s*(?:[A-Z]{2,8}\s*)?\d+(?:\s*\([A-Za-z0-9]+\))?|\b\d+\s+[A-Z]{2,8}\s+\d+\b/g;
const STATUTE_RE = /\b(?:section|sections|s\.|ss\.|article)\s*\d+[A-Za-z()0-9-]*/gi;

export function normalizeCaseName(value = "") {
  return cleanText(value, 300)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalKey(value = "") {
  return normalizeCaseName(value).replace(/\s+/g, "-").slice(0, 300);
}

export function normalizeCitation(value = "") {
  return cleanText(value, 200)
    .toLowerCase()
    .replace(/[^a-z0-9\[\]()\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CASE_LEADING_WORDS = new Set([
  "see", "cf", "in", "under", "applying", "following", "compare", "consider",
  "held", "but", "and", "where", "when", "if", "this", "that"
]);

function trimCaseLead(value = "") {
  const words = cleanText(value, 300).split(/\s+/);
  while (words.length > 1 && CASE_LEADING_WORDS.has(words[0].toLowerCase())) words.shift();
  return words.join(" ");
}

export function extractAuthorityMentions(text = "") {
  const source = cleanText(text, 30000);
  const cases = [];
  const citations = [];
  const statutes = [];
  for (const match of source.matchAll(CASE_RE)) {
    const name = cleanText(`${trimCaseLead(match[1])} v ${match[2]}`, 300);
    if (name.length >= 5 && !cases.includes(name)) cases.push(name);
    if (cases.length >= 10) break;
  }
  for (const match of source.matchAll(CITATION_RE)) {
    const citation = cleanText(match[0], 200);
    if (!citations.includes(citation)) citations.push(citation);
    if (citations.length >= 10) break;
  }
  for (const match of source.matchAll(STATUTE_RE)) {
    const statute = cleanText(match[0], 120);
    if (!statutes.includes(statute)) statutes.push(statute);
    if (statutes.length >= 10) break;
  }
  return { cases, citations, statutes };
}

export class AuthorityError extends Error {
  constructor(status, message, code = "AUTHORITY_INVALID") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function normalizeSources(sources = []) {
  const allowed = new Set(["case_report", "statute", "textbook", "court_record", "official_website", "other"]);
  return (Array.isArray(sources) ? sources : []).slice(0, 10).map(source => {
    if (!source || typeof source !== "object") return null;
    const title = cleanText(source.title, 300);
    if (!title) return null;
    return {
      source_type: allowed.has(source.source_type) ? source.source_type : "other",
      title,
      citation: cleanText(source.citation, 300),
      url: /^https?:\/\//i.test(String(source.url || "")) ? cleanText(source.url, 1000) : "",
      locator: cleanText(source.locator, 200),
      quote: cleanText(source.quote, 4000),
      verified: source.verified === true
    };
  }).filter(Boolean);
}

function publicAuthority(row) {
  return {
    id: row.id,
    case_name: row.case_name,
    canonical_name: row.canonical_name,
    alternative_names: Array.isArray(row.alternative_names) ? row.alternative_names : [],
    citation: row.citation || "",
    court: row.court || "",
    jurisdiction: row.jurisdiction || "",
    decision_year: row.decision_year || null,
    legal_topic: row.legal_topic || "",
    legal_principle: row.legal_principle || "",
    ratio: row.ratio || "",
    statutory_references: Array.isArray(row.statutory_references) ? row.statutory_references : [],
    source_references: Array.isArray(row.source_references) ? row.source_references : [],
    verification_status: row.verification_status,
    verification_method: row.verification_method,
    verified_at: row.verified_at,
    last_reviewed_at: row.last_reviewed_at,
    version: Number(row.version) || 1,
    updated_at: row.updated_at
  };
}

function publicCandidate(row) {
  return {
    id: row.id,
    supplied_case_name: row.supplied_case_name,
    supplied_citation: row.supplied_citation || "",
    supplied_principle: row.supplied_principle || "",
    normalized_case_name: row.normalized_case_name,
    normalized_citation: row.normalized_citation || "",
    status: row.status,
    match_authority_id: row.match_authority_id,
    confidence: Number(row.confidence) || 0,
    verification_notes: row.verification_notes || "",
    source_type: row.source_type || "student",
    captured_from: row.source_type === "ai" ? "ai_tutor" : row.source_type || "student",
    provenance: row.provenance && typeof row.provenance === "object" ? row.provenance : {},
    reviewed_at: row.reviewed_at,
    created_at: row.created_at
  };
}

export async function submitAuthorityCandidate(db, uid, input = {}) {
  if (!db || !uid) throw new AuthorityError(503, "Authority storage is unavailable.", "AUTHORITY_UNAVAILABLE");
  const suppliedCaseName = cleanText(input.case_name, 300);
  const suppliedCitation = cleanText(input.citation, 200);
  const suppliedPrinciple = cleanText(input.principle, 4000);
  if (suppliedCaseName.length < 3) throw new AuthorityError(400, "Give the case name you want Fire Counsel Ai to check.");
  const normalizedName = normalizeCaseName(suppliedCaseName);
  const canonical = canonicalKey(suppliedCaseName);
  const normalizedCitation = normalizeCitation(suppliedCitation);
  try {
    const exact = await db.query(
      `SELECT * FROM legal_authorities WHERE canonical_key = $1 LIMIT 1`, [canonical]);
    const candidateDuplicate = await db.query(
      `SELECT * FROM legal_authority_candidates
        WHERE normalized_case_name = $1 AND normalized_citation = $2 AND status IN ('pending','requires_review','conflict')
        LIMIT 1`, [normalizedName, normalizedCitation]);
    let status = "pending";
    let match = exact.rows[0] || null;
    let confidence = match ? 0.75 : 0.2;
    let notes = match
      ? "A matching authority already exists. An administrator must confirm the attributed principle and sources before this submission is considered verified."
      : "No matching approved authority was found. This submission is queued for administrator review; it is not legal knowledge yet.";
    if (match && suppliedPrinciple && match.legal_principle) {
      const a = normalizeCaseName(suppliedPrinciple);
      const b = normalizeCaseName(match.legal_principle);
      const overlap = a.split(" ").filter(word => word.length > 4 && b.includes(word)).length;
      if (overlap === 0) {
        status = "conflict";
        notes = "The case name matches an approved authority, but the attributed principle does not match the stored principle. Administrator review is required.";
        confidence = 0.4;
      } else {
        status = "verified_match";
        confidence = 0.8;
      }
    } else if (match) {
      status = "verified_match";
    }
    if (candidateDuplicate.rows[0]) {
      return { candidate: publicCandidate(candidateDuplicate.rows[0]), duplicate: true };
    }
    const sourceType = ["student", "admin", "import", "ai"].includes(input.source_type) ? input.source_type : "student";
    const provenance = input.provenance && typeof input.provenance === "object" && !Array.isArray(input.provenance)
      ? JSON.parse(JSON.stringify(input.provenance))
      : { source: sourceType === "ai" ? "ai_tutor" : "student_submission", extracted: Boolean(input.extracted) };
    const saved = await withTransaction(db, async tx => {
      const inserted = await tx.query(
        `INSERT INTO legal_authority_candidates
           (firebase_uid, source_type, source_id, supplied_case_name, supplied_citation, supplied_principle,
            normalized_case_name, normalized_citation, status, match_authority_id, confidence,
            verification_notes, provenance)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
         RETURNING *`,
        [uid, sourceType, cleanText(input.source_id, 200), suppliedCaseName, suppliedCitation, suppliedPrinciple,
          normalizedName, normalizedCitation, status, match?.id || null, confidence, notes,
          JSON.stringify(provenance)]
      );
      const candidate = inserted.rows[0];
      await tx.query(
        `INSERT INTO knowledge_approval_queue (candidate_id, status)
         VALUES ($1,'pending') ON CONFLICT (candidate_id) DO NOTHING`, [candidate.id]);
      await tx.query(
        `INSERT INTO authority_verification_history
           (candidate_id, authority_id, status, method, evidence)
         VALUES ($1,$2,$3,'deterministic_match',$4::jsonb)`,
        [candidate.id, match?.id || null, status,
          JSON.stringify({ matched: Boolean(match), normalized_name: normalizedName, normalized_citation: normalizedCitation })]);
      return candidate;
    });
    await recordAudit(db, { uid, actorUid: uid, action: "authority_candidate_submitted",
      resourceType: "authority_candidate", resourceId: saved.id,
      metadata: { status: saved.status, matched: Boolean(saved.match_authority_id) } }).catch(() => {});
    return { candidate: publicCandidate(saved), duplicate: false };
  } catch (error) {
    if (error instanceof AuthorityError) throw error;
    if (["42P01", "42703"].includes(String(error?.code || ""))) {
      throw new AuthorityError(503, "Authority review needs the latest database migration.", "AUTHORITY_SCHEMA_NOT_READY");
    }
    throw error;
  }
}

export async function listAuthorities(db, { query = "", limit = 20 } = {}) {
  if (!db) return [];
  const term = cleanText(query, 200);
  const rows = await safeQuery(db,
    `SELECT * FROM legal_authorities
      WHERE verification_status IN ('verified','verified_with_corrections')
        AND ($1 = '' OR case_name ILIKE '%' || $1 || '%' OR citation ILIKE '%' || $1 || '%'
             OR legal_topic ILIKE '%' || $1 || '%' OR legal_principle ILIKE '%' || $1 || '%')
      ORDER BY canonical_name LIMIT $2`,
    [term, Math.min(Math.max(Number(limit) || 20, 1), 50)]);
  return rows.map(publicAuthority);
}

export async function listCandidates(db, { status = "pending", limit = 50, sourceType = null } = {}) {
  if (!db) return [];
  const allowed = new Set(["pending", "requires_review", "verified_match", "approved", "rejected", "duplicate", "conflict"]);
  const filter = allowed.has(status) ? status : null;
  const sources = new Set(["student", "admin", "import", "ai"]);
  const sourceFilter = sources.has(sourceType) ? sourceType : null;
  const rows = await safeQuery(db,
    `SELECT * FROM legal_authority_candidates
      WHERE ($1::text IS NULL OR status = $1)
        AND ($2::text IS NULL OR source_type = $2)
      ORDER BY created_at DESC LIMIT $3`,
    [filter, sourceFilter, Math.min(Math.max(Number(limit) || 50, 1), 100)]);
  return rows.map(publicCandidate);
}

/**
 * Capture authorities that an AI answer mentioned. This is a review queue
 * producer only: it never writes to legal_authorities. Known approved
 * authorities are skipped; new/unknown names become administrator candidates
 * labelled `source_type = 'ai'`. A failed capture must never affect the answer.
 */
export async function captureAuthorityMentions(db, uid, {
  text = "", messageId = null, conversationId = null, limit = 3
} = {}) {
  if (!db || !uid) return [];
  const source = cleanText(text, 30000);
  if (!source) return [];
  const mentions = extractAuthorityMentions(source);
  const saved = [];
  for (const caseName of mentions.cases.slice(0, Math.min(Math.max(Number(limit) || 3, 1), 5))) {
    try {
      const canonical = canonicalKey(caseName);
      const known = await safeQuery(db,
        `SELECT id FROM legal_authorities
          WHERE canonical_key = $1 AND verification_status IN ('verified','verified_with_corrections') LIMIT 1`,
        [canonical]);
      if (known.length) continue;
      const near = source.slice(Math.max(0, source.toLowerCase().indexOf(caseName.toLowerCase())), Math.max(0, source.toLowerCase().indexOf(caseName.toLowerCase())) + 700);
      const citation = cleanText((near.match(CITATION_RE) || [])[0] || "", 200);
      const result = await submitAuthorityCandidate(db, uid, {
        case_name: caseName,
        citation,
        principle: "",
        source_type: "ai",
        source_id: messageId == null ? "" : String(messageId),
        extracted: true,
        provenance: {
          source: "ai_answer",
          conversation_id: conversationId == null ? null : String(conversationId),
          message_id: messageId == null ? null : String(messageId),
          context: cleanText(source, 1000)
        }
      });
      if (result?.candidate) saved.push(result.candidate);
    } catch {
      // One unparseable mention must not prevent the rest of the capture.
    }
  }
  return saved;
}

/** A student sees only their own submissions, without any contributor UID. */
export async function listOwnCandidates(db, uid, { limit = 20 } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT * FROM legal_authority_candidates WHERE firebase_uid = $1
      ORDER BY created_at DESC LIMIT $2`,
    [uid, Math.min(Math.max(Number(limit) || 20, 1), 50)]);
  return rows.map(publicCandidate);
}

export async function getCandidate(db, id) {
  if (!db || !id) return null;
  const rows = await safeQuery(db, `SELECT * FROM legal_authority_candidates WHERE id = $1 LIMIT 1`, [id]);
  return rows[0] || null;
}

export async function reviewCandidate(db, adminUid, id, input = {}) {
  if (!db || !adminUid) throw new AuthorityError(503, "Authority storage is unavailable.", "AUTHORITY_UNAVAILABLE");
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) throw new AuthorityError(400, "That authority candidate reference is invalid.");
  const decision = input.decision === "approve" ? "approve" : input.decision === "reject" ? "reject" : null;
  if (!decision) throw new AuthorityError(400, "Choose approve or reject.");
  const candidate = await getCandidate(db, id);
  if (!candidate) throw new AuthorityError(404, "Authority candidate not found.", "AUTHORITY_NOT_FOUND");
  if (candidate.status === "approved" || candidate.status === "rejected") {
    throw new AuthorityError(409, "This candidate has already been decided.", "AUTHORITY_ALREADY_DECIDED");
  }
  const note = cleanText(input.note, 2000);
  if (decision === "reject") {
    await withTransaction(db, async tx => {
      await tx.query(`UPDATE legal_authority_candidates SET status='rejected', reviewed_by=$2, reviewed_at=NOW(),
                        verification_notes=$3, updated_at=NOW() WHERE id=$1`, [id, adminUid, note || "Rejected by administrator."]);
      await tx.query(`UPDATE knowledge_approval_queue SET status='rejected', decided_by=$2, decided_at=NOW(), decision_note=$3
                       WHERE candidate_id=$1`, [id, adminUid, note]);
      await tx.query(`INSERT INTO authority_verification_history (candidate_id,status,method,evidence,actor_uid)
                       VALUES ($1,'rejected','administrator_review',$2::jsonb,$3)`,
        [id, JSON.stringify({ note }), adminUid]);
    });
    await recordAudit(db, { uid: candidate.firebase_uid, actorUid: adminUid, action: "authority_rejected",
      resourceType: "authority_candidate", resourceId: id }).catch(() => {});
    return { candidate: publicCandidate(await getCandidate(db, id)) };
  }

  const sources = normalizeSources(input.sources);
  const existingSources = candidate.match_authority_id
    ? await safeQuery(db, `SELECT * FROM legal_authority_sources WHERE authority_id = $1 AND verified = true LIMIT 1`, [candidate.match_authority_id])
    : [];
  // A source object is not enough. The administrator must mark at least one
  // source as verified; otherwise this is still an unverified student claim.
  if (!sources.some(source => source.verified === true) && !existingSources.length) {
    throw new AuthorityError(400, "Add at least one verified source before approving an authority. AI matching alone is not proof.", "AUTHORITY_SOURCE_REQUIRED");
  }
  const caseName = cleanText(input.case_name, 300) || candidate.supplied_case_name;
  const citation = cleanText(input.citation, 200) || candidate.supplied_citation;
  const principle = cleanText(input.principle, 4000) || candidate.supplied_principle;
  const canonical = canonicalKey(caseName);
  const saved = await withTransaction(db, async tx => {
    let authority = null;
    if (candidate.match_authority_id) {
      const updated = await tx.query(
        `UPDATE legal_authorities SET case_name=$2, canonical_name=$2, citation=CASE WHEN $3 <> '' THEN $3 ELSE citation END,
           legal_principle=CASE WHEN $4 <> '' THEN $4 ELSE legal_principle END,
           source_references=$5::jsonb, verification_status='verified', verification_method='administrator_review',
           verified_by=$6, verified_at=NOW(), last_reviewed_at=NOW(), version=version+1, updated_at=NOW()
         WHERE id=$1 RETURNING *`,
        [candidate.match_authority_id, caseName, citation, principle,
          JSON.stringify(sources), adminUid]);
      authority = updated.rows[0];
    } else {
      const inserted = await tx.query(
        `INSERT INTO legal_authorities
           (canonical_key, case_name, canonical_name, citation, jurisdiction, legal_principle,
            source_references, verification_status, verification_method, verified_by, verified_at, last_reviewed_at)
         VALUES ($1,$2,$3,$4,'Nigeria',$5,$6::jsonb,'verified','administrator_review',$7,NOW(),NOW())
         ON CONFLICT (canonical_key) DO UPDATE SET
           case_name=EXCLUDED.case_name, canonical_name=EXCLUDED.canonical_name,
           citation=CASE WHEN EXCLUDED.citation <> '' THEN EXCLUDED.citation ELSE legal_authorities.citation END,
           legal_principle=CASE WHEN EXCLUDED.legal_principle <> '' THEN EXCLUDED.legal_principle ELSE legal_authorities.legal_principle END,
           source_references=EXCLUDED.source_references, verification_status='verified',
           verification_method='administrator_review', verified_by=EXCLUDED.verified_by,
           verified_at=NOW(), last_reviewed_at=NOW(), version=legal_authorities.version+1, updated_at=NOW()
         RETURNING *`,
        [canonical, caseName, caseName, citation, principle, JSON.stringify(sources), adminUid]);
      authority = inserted.rows[0];
    }
    for (const source of sources) {
      await tx.query(
        `INSERT INTO legal_authority_sources
           (authority_id, source_type, title, citation, url, locator, quote, verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [authority.id, source.source_type, source.title, source.citation, source.url,
          source.locator, source.quote, source.verified]);
    }
    await tx.query(
      `UPDATE legal_authority_candidates SET status='approved', reviewed_by=$2, reviewed_at=NOW(),
         match_authority_id=$3, verification_notes=$4, updated_at=NOW() WHERE id=$1`,
      [id, adminUid, authority.id, note || "Approved with an administrator-confirmed source."]);
    await tx.query(
      `UPDATE knowledge_approval_queue SET status='approved', decided_by=$2, decided_at=NOW(), decision_note=$3
       WHERE candidate_id=$1`, [id, adminUid, note]);
    await tx.query(
      `INSERT INTO authority_verification_history (candidate_id, authority_id, status, method, evidence, actor_uid)
       VALUES ($1,$2,'approved','administrator_review',$3::jsonb,$4)`,
      [id, authority.id, JSON.stringify({ sources: sources.length, note }), adminUid]);
    return authority;
  });
  await recordAudit(db, { uid: candidate.firebase_uid, actorUid: adminUid, action: "authority_approved",
    resourceType: "authority_candidate", resourceId: id,
    metadata: { source_count: sources.length, authority_id: saved.id } }).catch(() => {});
  return { candidate: publicCandidate(await getCandidate(db, id)), authority: publicAuthority(saved) };
}
