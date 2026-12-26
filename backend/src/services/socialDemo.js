import { demoComments, demoPosts, demoProfiles, demoStories, isDemoId } from "../../../social-demo.mjs";

const MARKER = "demo_world_v1";

/** Idempotent first-run seed. The marker survives deletion: admins can clear demo data permanently. */
export async function ensureSocialDemo(db) {
  if (!db) return;
  const existing = await db.query("SELECT key FROM fc_social.settings WHERE key = $1", [MARKER]);
  if (existing.rows?.length) return;
  for (const p of demoProfiles()) {
    await db.query(
      `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, headline, bio, institution, academic_level, avatar_url, role, interests)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) ON CONFLICT (firebase_uid) DO NOTHING`,
      [p.id, p.username, p.displayName, p.headline, p.bio, p.institution, p.academicLevel, p.avatarUrl, p.role, JSON.stringify(p.interests)]
    );
  }
  for (const post of demoPosts()) await db.query("INSERT INTO fc_social.posts (id, data) VALUES ($1,$2::jsonb) ON CONFLICT (id) DO NOTHING", [post.id, JSON.stringify(post)]);
  for (const comment of demoComments()) await db.query("INSERT INTO fc_social.comments (id, data) VALUES ($1,$2::jsonb) ON CONFLICT (id) DO NOTHING", [comment.id, JSON.stringify(comment)]);
  for (const story of demoStories()) await db.query("INSERT INTO fc_social.stories (id, data) VALUES ($1,$2::jsonb) ON CONFLICT (id) DO NOTHING", [story.id, JSON.stringify(story)]);
  await db.query("INSERT INTO fc_social.settings (key, data) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO NOTHING", [MARKER, JSON.stringify({ seededAt: new Date().toISOString(), version: 1 })]);
}

export function isDemoProfile(profile) {
  return Boolean(profile?.is_demo || profile?.isDemo || profile?.isPseudo || isDemoId(profile?.firebase_uid || profile?.id));
}

export async function deleteSocialProfile(db, id) {
  const posts = await db.query("SELECT id FROM fc_social.posts WHERE data->>'authorId' = $1", [id]);
  for (const row of posts.rows || []) await db.query("DELETE FROM fc_social.comments WHERE data->>'postId' = $1", [row.id]);
  await db.query("DELETE FROM fc_social.posts WHERE data->>'authorId' = $1", [id]);
  await db.query("DELETE FROM fc_social.comments WHERE data->>'authorId' = $1", [id]);
  await db.query("DELETE FROM fc_social.follows WHERE data->>'followerId' = $1 OR data->>'followingId' = $1 OR data->>'fromId' = $1 OR data->>'toId' = $1", [id]);
  await db.query("DELETE FROM fc_social.friend_requests WHERE data->>'fromUserId' = $1 OR data->>'toUserId' = $1 OR data->>'fromId' = $1 OR data->>'toId' = $1", [id]);
  await db.query("DELETE FROM fc_social.friendships WHERE data->>'userA' = $1 OR data->>'userB' = $1", [id]);
  await db.query("DELETE FROM fc_social.blocks WHERE data->>'blockerId' = $1 OR data->>'blockedId' = $1", [id]);
  await db.query("DELETE FROM fc_social.bookmarks WHERE data->>'userId' = $1", [id]);
  await db.query("DELETE FROM fc_social.stories WHERE data->>'authorId' = $1", [id]);
  await db.query("DELETE FROM fc_social.notifications WHERE data->>'userId' = $1 OR data->>'actorId' = $1", [id]);
  await db.query("DELETE FROM fc_social.reports WHERE data->>'reporterId' = $1 OR data->>'targetId' = $1", [id]);
  const conversations = await db.query("SELECT id FROM fc_social.conversations WHERE data->'participantIds' ? $1", [id]);
  for (const row of conversations.rows || []) await db.query("DELETE FROM fc_social.messages WHERE data->>'conversationId' = $1", [row.id]);
  await db.query("DELETE FROM fc_social.conversations WHERE data->'participantIds' ? $1", [id]);
  await db.query("DELETE FROM fc_social.profiles WHERE firebase_uid = $1", [id]);
  return { profile: id, posts: posts.rows?.length || 0 };
}

export async function auditSocial(db, actor, action, target, detail = "") {
  try {
    await db.query("INSERT INTO fc_social.audit_logs (id, data) VALUES ($1,$2::jsonb)", [
      `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      JSON.stringify({ actorId: actor?.uid || 'system', actorName: actor?.name || 'Administrator', action, target, detail, createdAt: new Date().toISOString() })
    ]);
  } catch { /* Optional until the additive SMAS migration has run. */ }
}
