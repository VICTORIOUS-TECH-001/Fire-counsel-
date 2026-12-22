// Deterministic course resolution for an examination request.
//
// The student names a subject ("constitutional law supremacy of the
// constitution") and sometimes a course number ("constitutional law 271").
// This resolves that mention against the published course catalogue. It never
// asks the student to choose a course when one clear match exists, and it never
// refuses a request just because the catalogue has no entry: the named subject
// is kept as the label instead.

const STOP = new Set([
  "a", "an", "the", "of", "and", "or", "for", "me", "my", "our", "us", "in", "on", "about", "to", "from", "with", "by", "at",
  "set", "make", "create", "prepare", "generate", "draft", "build", "arrange", "conduct", "design", "compose", "write",
  "exam", "exams", "examination", "examinations", "test", "tests", "paper", "papers", "question", "questions", "mock", "timed",
  "hall", "open", "time", "it", "hour", "hours", "minute", "minutes", "min", "mins", "please", "this", "that", "send", "put",
  "go", "take", "sit", "start", "as", "can", "you", "i", "want", "would", "like", "need", "some", "few", "several", "one", "two",
  "three", "four", "five", "six", "seven", "eight", "nine", "ten", "formal", "scheduled", "invite", "invitation", "examiner",
  "is", "are", "be", "will", "should", "now", "today", "later", "then", "also", "it's"
]);

// Words that separate the course name from the topic: "constitutional law on
// the supremacy of the constitution" is the course "constitutional law" and the
// topic "supremacy of the constitution".
const TOPIC_SPLIT = /\s+(?:on|about|covering|regarding|concerning|dealing with|touching)\s+/;

// Words that end the subject phrase: anything after them is an instruction.
const TAIL = /\b(?:open|go to|send|put|time|timed|timer|with a timer|for \d+|(?:for\s+)?(?:an?|one|two|three|four|five|six|\d+)\s*(?:minutes?|mins?|hours?|hrs?)|in the (?:exam )?hall|and|but|please|now|then|thanks|thank you)\b/;

const LEAD = /^(?:please\s+|can you\s+|could you\s+|i want you to\s+|i need\s+)?(?:set|create|make|prepare|generate|draft|build|arrange|conduct|design|compose|write up|put together)\s+(?:me\s+|us\s+)?(?:an?\s+|the\s+|some\s+|\d+\s+|(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+)?(?:timed\s+|mock\s+|formal\s+|practice\s+)?(?:exams?|examinations?|tests?|papers?|questions?|question paper)?\s*(?:for me\s+)?(?:in|on|about|covering|regarding|from|of)?\s*/;

// "a two-hour exam on tort law" states the length before the subject.
const LENGTH_BEFORE_PAPER = /\b(?:\d+(?:\.\d+)?|an?|half an?|one|two|three|four|five|six|fifteen|twenty|thirty|forty(?:[\s-]five)?|fifty|sixty|ninety)(?:\s+and\s+a\s+half|½|\s+1\/2)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?)(?:\s+and\s+a\s+half|\s*(?:,|and)?\s*\d{1,2}[\s-]*(?:minutes?|mins?|m))?[\s-]+(?=(?:(?:timed|mock|formal|practice|long)\s+)*(?:exams?|examinations?|tests?|papers?|question papers?)\b)/;

export function normalizeCourseText(value = "") {
  return String(value || "").toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9]+/g, " ").trim();
}

function tokens(value) {
  return normalizeCourseText(value).split(" ").filter(token => token.length > 1 && !STOP.has(token));
}

/**
 * Pull the named course and topic out of an examination request.
 * Returns { subject, topic, code }: subject is the course name (may be ""),
 * topic is what the paper should cover (may be ""), and code is a 3-digit course
 * number such as "271" when the student wrote one.
 */
export function extractSubject(text = "") {
  let s = String(text || "").slice(0, 4000).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  s = s.replace(LENGTH_BEFORE_PAPER, "").replace(LEAD, "");
  // Drop requirement clauses so "acceptance with 10 MCQs and 30 minutes" keeps
  // "acceptance" as the subject rather than turning the format into a course.
  s = s.replace(/\s+(?:with\s+)?(?:\d+\s+)?(?:mcqs?|multiple[- ]choice(?:\s+questions?)?|objective(?:\s+questions?)?|essays?(?:\s+questions?)?|theory(?:\s+questions?)?|problems?(?:\s+questions?)?|mixed(?:\s+questions?)?)\b.*$/i, "");
  // A stated question count ("on tort law with five questions") sizes the
  // paper; it is not part of the subject.
  s = s.replace(/\s+(?:with\s+)?(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:practice\s+|revision\s+|timed\s+|mock\s+)?questions?\b.*$/i, "");
  s = s.replace(/\s+(?:for\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:minutes?|mins?|hours?|hrs?)\b.*$/i, "");
  const tail = s.search(TAIL);
  if (tail > 0) s = s.slice(0, tail);
  s = s.trim().replace(/[.;:!?,\s]+$/g, "").trim();
  const [coursePart, ...topicParts] = s.split(TOPIC_SPLIT);
  const topic = topicParts.join(" on ").replace(/[.;:!?,\s]+$/g, "").trim();
  const codeMatch = coursePart.match(/\b(\d{3})[a-z]?\b/);
  const code = codeMatch ? codeMatch[1] : null;
  const words = coursePart.split(" ").filter(word => word && !(code && word === codeMatch[0]));
  const subject = words.join(" ").trim();
  return { subject: tokens(subject).length ? subject : "", topic: topic && tokens(topic).length ? topic : "", code };
}

function courseCodeDigits(course) {
  return String(course.course_code || "").replace(/\D/g, "");
}

function scoreCourse(course, subjectTokens, code) {
  const titleTokens = new Set(tokens(course.title || ""));
  const codeHit = Boolean(code) && courseCodeDigits(course).endsWith(code);
  const overlap = subjectTokens.length ? subjectTokens.filter(token => titleTokens.has(token)).length / subjectTokens.length : 0;
  return { course, overlap, codeHit, score: overlap + (codeHit ? 0.5 : 0) };
}

/**
 * Resolve a request's subject against published courses.
 * status: "matched" (one clear course), "ambiguous" (ask one question with the
 * candidates), or "subject" (no catalogue match: keep the named subject).
 */
export function resolveCourseMention(text, courses = []) {
  const { subject, topic, code } = extractSubject(text);
  if (!subject) return { status: "none", subject: "", topic: "", code, course: null, candidates: [] };
  const subjectTokens = tokens(subject);
  const scored = (Array.isArray(courses) ? courses : [])
    .map(course => scoreCourse(course, subjectTokens, code))
    .filter(item => item.codeHit ? item.overlap >= 0.3 || subjectTokens.length === 0 : item.overlap >= 0.6)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { status: "subject", subject, topic, code, course: null, candidates: [] };
  const [top, next] = scored;
  if (!next || top.score - next.score >= 0.25) return { status: "matched", subject, topic, code, course: top.course, candidates: [top.course] };
  return { status: "ambiguous", subject, topic, code, course: null, candidates: scored.slice(0, 3).map(item => item.course) };
}
