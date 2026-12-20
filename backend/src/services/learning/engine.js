// FC Learning Intelligence Engine — one import surface for the routes and the
// AI/exam hooks. The individual services remain small and independently
// testable; this file only composes them.
export * from "./shared.js";
export * from "./mastery.js";
export * from "./events.js";
export * from "./misconceptions.js";
export * from "./reviews.js";
export * from "./recommendations.js";
export * from "./awareness.js";
export * from "./sessions.js";
export * from "./authorities.js";
export * from "./consolidation.js";

import { listMastery, listSkillMastery } from "./mastery.js";
import { listMisconceptions } from "./misconceptions.js";
import { dueReviews, reviewHistory, reviewLoad } from "./reviews.js";
import { listRecommendations, buildRecommendations } from "./recommendations.js";
import { listSessions, latestSession } from "./sessions.js";
import { assembleAwareness } from "./awareness.js";
import { countEvents } from "./events.js";

export async function learningOverview(db, uid, { courseId = null } = {}) {
  const [mastery, skills, misconceptions, reviews, reviewTotals, recommendations, sessions, latest, events] = await Promise.all([
    listMastery(db, uid, { courseId, limit: 30 }).catch(() => []),
    listSkillMastery(db, uid).catch(() => []),
    listMisconceptions(db, uid, { limit: 20 }).catch(() => []),
    dueReviews(db, uid, { limit: 10 }).catch(() => []),
    reviewLoad(db, uid).catch(() => ({ total: 0, due: 0, next_7_days: 0 })),
    listRecommendations(db, uid, { status: "open", limit: 10 }).catch(() => []),
    listSessions(db, uid, { limit: 10 }).catch(() => []),
    latestSession(db, uid).catch(() => null),
    countEvents(db, uid, { days: 30 }).catch(() => ({ total: 0, assessed: 0 }))
  ]);
  return {
    mastery,
    skills,
    misconceptions,
    due_reviews: reviews,
    review_load: reviewTotals,
    recommendations,
    sessions,
    latest_session: latest,
    events_30_days: events
  };
}

export async function awarenessFor(db, uid, input = {}) {
  const [awareness, recommendations] = await Promise.all([
    assembleAwareness(db, uid, input),
    buildRecommendations(db, uid, { courseId: input.courseId || null }).catch(() => [])
  ]);
  return { ...awareness, generated_recommendations: recommendations };
}

export async function reviewTimeline(db, uid) {
  return reviewHistory(db, uid);
}
