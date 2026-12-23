// Evidence bundles for database-grounded answers and papers.
//
// The model is given only the passages retrieved from the Fire Counsel Ai library,
// each with a stable source ID. Any citation the model prints is checked against
// that retrieved set. A citation that does not match a retrieved passage is
// reported as unverified; it is never silently accepted.

const CITATION = /\[Library:\s*([^\],]+?)(?:,\s*p\.\s*(\d+))?\]/g;
const CHUNK_CHARS = 1200;

export function sourceIdFor(row) {
  return `lib:${row.material_id}:${row.page_number ?? 0}`;
}

function norm(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Build the evidence bundle the model receives. `rows` are library passages as
 * returned by the library search (title, material_id, page_number, content, material_type).
 */
export function buildEvidenceBundle({ question = "", jurisdiction = "Nigeria", course = null, rows = [] } = {}) {
  const seen = new Set();
  const retrievedSources = [];
  for (const row of rows) {
    const sourceId = sourceIdFor(row);
    if (seen.has(sourceId)) continue;
    seen.add(sourceId);
    retrievedSources.push({
      sourceId,
      title: String(row.title || "Untitled material"),
      sourceType: String(row.material_type || "material"),
      pageOrSection: row.page_number ? `p. ${row.page_number}` : null,
      chunkText: String(row.content || "").slice(0, CHUNK_CHARS)
    });
  }
  const count = retrievedSources.length;
  return {
    question: String(question || "").slice(0, 500),
    jurisdiction,
    course,
    retrievedSources,
    allowedSourceIds: retrievedSources.map(source => source.sourceId),
    evidenceStatus: count === 0 ? "insufficient" : count < 2 ? "partial" : "sufficient"
  };
}

/** Citations printed in the output, e.g. "[Library: Contract Law notes, p. 12]". */
export function extractLibraryCitations(text = "") {
  const found = [];
  for (const match of String(text || "").matchAll(CITATION)) {
    found.push({ title: match[1].trim(), page: match[2] ? Number(match[2]) : null, raw: match[0] });
  }
  return found;
}

/**
 * Check every printed citation against the retrieved set. A citation matches a
 * source when the title matches and, if a page is printed, the page matches too.
 */
export function checkCitations(text, bundle) {
  const citations = extractLibraryCitations(text);
  const sources = bundle?.retrievedSources || [];
  const verified = [];
  const unverified = [];
  for (const citation of citations) {
    const match = sources.find(source => {
      if (norm(source.title) !== norm(citation.title)) return false;
      if (citation.page == null) return true;
      return source.pageOrSection === `p. ${citation.page}`;
    });
    (match ? verified : unverified).push({ ...citation, sourceId: match?.sourceId || null });
  }
  return {
    cited: citations.length,
    verified: verified.map(item => item.sourceId),
    unverified: unverified.map(({ title, page, raw }) => ({ title, page, raw })),
    ok: unverified.length === 0,
    evidenceStatus: bundle?.evidenceStatus || "insufficient"
  };
}
