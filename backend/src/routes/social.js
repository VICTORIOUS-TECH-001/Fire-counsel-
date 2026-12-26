// Fire Counsel Social API (/api/v1/social) — Native Fire Counsel Express router
// using the SAME Firebase Auth, SAME Neon database, and SAME Victorious Tech AI
// key already in Render.
//
// Launch mode: clean_real_only — NO fake seeded demo students or fake posts.
// Real Fire Counsel student profiles, empty feed ready for real posts + official
// admin announcements, real Study Circles ready to join/create, real student
// directory & direct messages, and Victorious AI Writing Desk.
import { randomUUID } from "node:crypto";
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminRequestGate } from "../middleware/adminRateLimit.js";
import { SOCIAL_AI_ACTIONS, describeUnifiedAi, runSocialAiWithVictorious } from "../services/ai/victorious.js";
import { ensureUnifiedUser, upsertLearnerMemoryFact } from "../services/unifiedUsers.js";
import { applyRegistration } from "../services/studentAccounts.js";
import { validateLevel } from "../services/sas/students.js";

const clean = (v, max = 4000) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);

export const DEFAULT_SOCIAL_SETTINGS = Object.freeze({
  pageTitle: "Fire Counsel Social",
  tagline: "Nigerian law students community — ideas, authorities, study circles and official announcements.",
  guidelines: [
    "Respect every fellow law student and keep discussions constructive.",
    "Cite verified statutes and judicial authorities — never invent case citations.",
    "Never upload confidential exam questions, copyrighted materials, or private student records.",
    "Official Fire Counsel announcements and community updates are posted by verified administrators."
  ],
  allowStudentPosts: true,
  allowCircleCreation: true,
  allowDirectMessages: true,
  feedMode: "clean_real_only"
});

export function createSocialRouter({
  env = process.env,
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  adminGate = requireAdmin,
  requestGate = createAdminRequestGate(),
  configured = () => Boolean(String(env.DATABASE_URL || "").trim())
} = {}) {
  const router = express.Router();

  const handleError = (res, error, fallback = "Fire Counsel Social request failed.") => {
    if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code });
    if (["42P01", "42703", "3F000"].includes(error?.code)) {
      return res.status(503).json({ error: "Fire Counsel Social tables are not migrated in Neon yet. Run database migrations once.", code: "SCHEMA_NOT_READY" });
    }
    console.error("Fire Counsel Social API error:", error?.code || error?.message);
    return res.status(500).json({ error: fallback, code: "SOCIAL_ERROR" });
  };

  async function readSocialSettings(db) {
    try {
      const { rows } = await db.query("SELECT data FROM fc_social.settings WHERE key = 'global' LIMIT 1");
      if (rows[0]?.data) return { ...DEFAULT_SOCIAL_SETTINGS, ...rows[0].data };
    } catch { /* fallback to defaults */ }
    return DEFAULT_SOCIAL_SETTINGS;
  }

  // Public read of social page settings & official announcements (clean real content only).
  router.get("/public", async (_req, res) => {
    res.set("Cache-Control", "no-cache");
    if (!configured()) return res.json({ data: { settings: DEFAULT_SOCIAL_SETTINGS, announcements: [], circles: [] } });
    try {
      const db = poolProvider();
      const [settings, annRes, circRes] = await Promise.all([
        readSocialSettings(db),
        db.query("SELECT data FROM fc_social.posts WHERE data->>'isAnnouncement' = 'true' AND data->>'status' <> 'deleted' ORDER BY updated_at DESC LIMIT 10").catch(() => ({ rows: [] })),
        db.query("SELECT data FROM fc_social.\"groups\" ORDER BY updated_at DESC LIMIT 20").catch(() => ({ rows: [] }))
      ]);
      return res.json({
        data: {
          settings,
          announcements: annRes.rows.map((r) => mapPost(r.data)),
          circles: circRes.rows.map((r) => mapGroup(r.data))
        }
      });
    } catch {
      return res.json({ data: { settings: DEFAULT_SOCIAL_SETTINGS, announcements: [], circles: [] } });
    }
  });

  // Public secret-free Social AI status (registered before verifyToken).
  router.get("/ai/status", (_req, res) => {
    const unified = describeUnifiedAi(env);
    return res.json({ data: { ...unified, actions: SOCIAL_AI_ACTIONS } });
  });

  // All authenticated student & admin social routes require Fire Counsel's Google session.
  router.use(verifyToken);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.status(503).json({ error: "Neon database is not configured.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });

  // ---------------- Bootstrap & Search ----------------
  router.get("/bootstrap", async (req, res) => {
    try {
      const db = poolProvider();
      const role = req.user.admin ? "admin" : "student";
      const meUser = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role });
      const [settings, profilesRes, postsRes, commentsRes, groupsRes, followsRes, bookmarksRes, convsRes, notifsRes] = await Promise.all([
        readSocialSettings(db),
        db.query("SELECT * FROM fc_social.profiles ORDER BY updated_at DESC LIMIT 200"),
        db.query("SELECT data FROM fc_social.posts WHERE COALESCE(data->>'status','published') <> 'deleted' ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT data FROM fc_social.comments ORDER BY updated_at DESC LIMIT 300"),
        db.query("SELECT data FROM fc_social.\"groups\" ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT data FROM fc_social.follows WHERE data->>'followerId' = $1", [req.user.uid]),
        db.query("SELECT id FROM fc_social.bookmarks WHERE data->>'userId' = $1", [req.user.uid]),
        db.query("SELECT data FROM fc_social.conversations WHERE data->'participantIds' ? $1 ORDER BY updated_at DESC LIMIT 50", [req.user.uid]),
        db.query("SELECT data FROM fc_social.notifications WHERE data->>'userId' = $1 ORDER BY updated_at DESC LIMIT 40", [req.user.uid])
      ]);

      const meProfile = profilesRes.rows.find((p) => p.firebase_uid === req.user.uid);
      const mappedProfiles = profilesRes.rows.map(mapProfile);
      const me = meProfile ? mapProfile(meProfile) : {
        id: meUser.firebaseUid, username: meUser.username, displayName: meUser.fullName,
        headline: meUser.headline, bio: meUser.bio, institution: "", academicLevel: meUser.academicLevel,
        avatarUrl: meUser.avatarUrl, role, hue: 24, verified: role === "admin",
        followerCount: 0, followingCount: 0, joinedAt: new Date().toISOString()
      };
      const followsList = followsRes.rows.map((r) => r.data).filter(Boolean);
      const bookmarkList = bookmarksRes.rows.map((r) => ({ userId: req.user.uid, postId: String(r.id).split(":").slice(1).join(":") || r.id, createdAt: new Date().toISOString() }));
      const allMsgs = [];
      if (convsRes.rows.length) {
        const convIds = convsRes.rows.map((r) => r.data?.id).filter(Boolean);
        if (convIds.length) {
          const mRes = await db.query("SELECT data FROM fc_social.messages WHERE data->>'conversationId' = ANY($1::text[]) ORDER BY updated_at ASC LIMIT 300", [convIds]).catch(() => ({ rows: [] }));
          for (const m of mRes.rows) if (m.data) allMsgs.push(mapMessage(m.data));
        }
      }
      return res.json({
        data: {
          mode: "clean_real_only",
          meId: req.user.uid,
          settings,
          me,
          profiles: mappedProfiles,
          posts: postsRes.rows.map((r) => mapPost(r.data)),
          comments: commentsRes.rows.map((r) => mapComment(r.data)),
          groups: groupsRes.rows.map((r) => mapGroup(r.data)),
          stories: [],
          events: [],
          follows: followsList,
          followingIds: followsList.map((f) => f.followingId).filter(Boolean),
          bookmarks: bookmarkList,
          bookmarkedPostIds: bookmarkList.map((b) => b.postId),
          friendships: [],
          friendRequests: [],
          blocks: [],
          conversations: convsRes.rows.map((r) => mapConversation(r.data)),
          messages: allMsgs,
          notifications: notifsRes.rows.map((r) => mapNotification(r.data))
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Posts & Feed ----------------
  router.post("/posts", async (req, res) => {
    try {
      const db = poolProvider();
      const settings = await readSocialSettings(db);
      const isAdmin = Boolean(req.user.admin);
      if (!settings.allowStudentPosts && !isAdmin) {
        return res.status(403).json({ error: "Student posting is currently paused by the administrator.", code: "POSTING_DISABLED" });
      }
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: isAdmin ? "admin" : "student" });
      const bodyText = clean(req.body?.body || req.body?.content, 8000);
      const title = clean(req.body?.title, 240);
      const type = ["text", "article", "question", "poll", "announcement"].includes(req.body?.type) ? req.body.type : "text";
      const isAnnouncement = Boolean(req.body?.isAnnouncement && isAdmin) || type === "announcement" && isAdmin;
      if (!bodyText && !title) return res.status(400).json({ error: "Write something to post.", code: "VALIDATION_ERROR" });

      const id = `post-${randomUUID().slice(0, 12)}`;
      const rawPollOptions = Array.isArray(req.body?.pollOptions)
        ? req.body.pollOptions.map((option) => (typeof option === "string" ? option : option?.text ?? "")).map((text) => clean(text, 140)).filter(Boolean).slice(0, 6)
        : [];
      const poll = type === "poll" && rawPollOptions.length >= 2
        ? { options: rawPollOptions.map((text, index) => ({ id: `opt-${index}`, text })), votes: {}, totalVotes: 0 }
        : undefined;
      const post = {
        id,
        authorId: req.user.uid,
        authorName: me.fullName,
        authorUsername: me.username,
        authorRole: isAdmin ? "admin" : "student",
        institution: me.academicLevel || "",
        type: isAnnouncement ? "announcement" : type,
        isAnnouncement,
        isPinned: isAnnouncement || Boolean(req.body?.isPinned && isAdmin),
        title: title || "",
        body: bodyText,
        groupId: clean(req.body?.groupId, 80) || null,
        tags: Array.isArray(req.body?.tags) ? req.body.tags.map((t) => clean(t, 40)).filter(Boolean).slice(0, 8) : [],
        aiAssisted: Boolean(req.body?.aiAssisted),
        likes: [],
        likeCount: 0,
        commentCount: 0,
        mediaUrls: [],
        views: 0,
        viewCount: 0,
        reactionsByUser: {},
        repostUserIds: [],
        audience: "public",
        category: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "published"
      };
      if (poll) {
        post.poll = poll;
        post.pollOptions = poll.options.map((option) => ({ ...option, voterIds: [] }));
      }
      await db.query("INSERT INTO fc_social.posts (id, data) VALUES ($1, $2::jsonb)", [id, JSON.stringify(post)]);
      return res.status(201).json({ data: mapPost(post) });
    } catch (error) { return handleError(res, error, "Could not create post."); }
  });

  router.post("/posts/:id/react", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      const post = rows[0].data;
      const requested = typeof req.body?.kind === "string" ? req.body.kind : "like";
      const kind = ["like", "insightful", "applaud"].includes(requested) ? requested : "like";
      const reactions = reactionsObject(post.reactionsByUser);
      const merged = Object.keys(reactions).length ? reactions : reactionsFromLikes(post.likes);
      if (merged[req.user.uid] === kind) delete merged[req.user.uid];
      else merged[req.user.uid] = kind;
      post.reactionsByUser = merged;
      post.likes = Object.keys(merged);
      post.likeCount = post.likes.length;
      post.updatedAt = new Date().toISOString();
      await db.query("UPDATE fc_social.posts SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(post), post.id]);
      return res.json({ data: mapPost(post) });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/posts/:id", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      if (rows[0].data.authorId !== req.user.uid && !req.user.admin) {
        return res.status(403).json({ error: "You can only delete your own posts.", code: "FORBIDDEN" });
      }
      await db.query("DELETE FROM fc_social.posts WHERE id = $1", [req.params.id]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Comments ----------------
  router.post("/posts/:id/comments", async (req, res) => {
    try {
      const db = poolProvider();
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });
      const body = clean(req.body?.body, 2000);
      if (!body) return res.status(400).json({ error: "Write a comment.", code: "VALIDATION_ERROR" });
      const cRes = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!cRes.rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      const comment = {
        id: `cmt-${randomUUID().slice(0, 10)}`,
        postId: req.params.id,
        authorId: req.user.uid,
        authorName: me.fullName,
        authorUsername: me.username,
        body,
        reactionsByUser: {},
        likes: [],
        likeCount: 0,
        createdAt: new Date().toISOString()
      };
      await db.query("INSERT INTO fc_social.comments (id, data) VALUES ($1, $2::jsonb)", [comment.id, JSON.stringify(comment)]);
      const post = cRes.rows[0].data;
      post.commentCount = (Number(post.commentCount) || 0) + 1;
      await db.query("UPDATE fc_social.posts SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(post), post.id]);
      return res.status(201).json({ data: comment });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Bookmarks & Follows ----------------
  router.post("/posts/:id/bookmark", async (req, res) => {
    try {
      const db = poolProvider();
      const id = `${req.user.uid}:${req.params.id}`;
      const existing = await db.query("SELECT id FROM fc_social.bookmarks WHERE id = $1", [id]);
      if (existing.rows.length) {
        await db.query("DELETE FROM fc_social.bookmarks WHERE id = $1", [id]);
        return res.json({ data: { bookmarked: false } });
      }
      await db.query("INSERT INTO fc_social.bookmarks (id, data) VALUES ($1, $2::jsonb)", [id, JSON.stringify({ userId: req.user.uid, postId: req.params.id, createdAt: new Date().toISOString() })]);
      return res.json({ data: { bookmarked: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/follow", async (req, res) => {
    try {
      const db = poolProvider();
      const targetId = clean(req.body?.targetUserId || req.body?.targetId, 128);
      if (!targetId || targetId === req.user.uid) return res.status(400).json({ error: "Choose another student to follow.", code: "VALIDATION_ERROR" });
      const id = `${req.user.uid}:${targetId}`;
      const existing = await db.query("SELECT id FROM fc_social.follows WHERE id = $1", [id]);
      if (existing.rows.length) {
        await db.query("DELETE FROM fc_social.follows WHERE id = $1", [id]);
        return res.json({ data: { following: false } });
      }
      await db.query("INSERT INTO fc_social.follows (id, data) VALUES ($1, $2::jsonb)", [id, JSON.stringify({ followerId: req.user.uid, followingId: targetId, createdAt: new Date().toISOString() })]);
      return res.json({ data: { following: true } });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Study Circles / Groups ----------------
  router.post("/groups", async (req, res) => {
    try {
      const db = poolProvider();
      const settings = await readSocialSettings(db);
      if (!settings.allowCircleCreation && !req.user.admin) {
        return res.status(403).json({ error: "Creating Study Circles is currently paused.", code: "CIRCLE_CREATION_DISABLED" });
      }
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });
      const name = clean(req.body?.name, 160);
      if (!name) return res.status(400).json({ error: "Enter a Study Circle name.", code: "VALIDATION_ERROR" });
      const id = `circle-${randomUUID().slice(0, 10)}`;
      const group = {
        id,
        name,
        description: clean(req.body?.description, 1200),
        topic: clean(req.body?.topic, 120) || "General Law",
        institution: clean(req.body?.institution, 160) || "All Nigerian Universities",
        createdBy: req.user.uid,
        creatorName: me.fullName,
        official: Boolean(req.user.admin && req.body?.official),
        memberIds: [req.user.uid],
        memberCount: 1,
        category: clean(req.body?.topic, 120) || "General",
        visibility: "public",
        rules: [],
        pendingIds: [],
        adminIds: [req.user.uid],
        hue: hueForSeed(id),
        createdAt: new Date().toISOString()
      };
      await db.query("INSERT INTO fc_social.\"groups\" (id, data) VALUES ($1, $2::jsonb)", [id, JSON.stringify(group)]);
      return res.status(201).json({ data: group });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:id/join", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.\"groups\" WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Study Circle not found.", code: "NOT_FOUND" });
      const group = rows[0].data;
      const members = Array.isArray(group.memberIds) ? [...group.memberIds] : [];
      if (!members.includes(req.user.uid)) members.push(req.user.uid);
      group.memberIds = members;
      group.memberCount = members.length;
      await db.query("UPDATE fc_social.\"groups\" SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(group), group.id]);
      return res.json({ data: group });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:id/leave", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.\"groups\" WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Study Circle not found.", code: "NOT_FOUND" });
      const group = rows[0].data;
      const members = (Array.isArray(group.memberIds) ? group.memberIds : []).filter((id) => id !== req.user.uid);
      group.memberIds = members;
      group.memberCount = members.length;
      await db.query("UPDATE fc_social.\"groups\" SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(group), group.id]);
      return res.json({ data: group });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Direct Messages ----------------
  router.post("/conversations", async (req, res) => {
    try {
      const db = poolProvider();
      const targetUserId = clean(req.body?.targetUserId || req.body?.targetId, 128);
      if (!targetUserId || targetUserId === req.user.uid) return res.status(400).json({ error: "Choose a student to message.", code: "VALIDATION_ERROR" });
      const convId = [req.user.uid, targetUserId].sort().join("::");
      const existing = await db.query("SELECT data FROM fc_social.conversations WHERE id = $1", [convId]);
      if (existing.rows.length) return res.json({ data: mapConversation(existing.rows[0].data) });
      const conv = { id: convId, isGroup: false, participantIds: [req.user.uid, targetUserId], mutedBy: [], title: "", updatedAt: new Date().toISOString() };
      await db.query("INSERT INTO fc_social.conversations (id, data) VALUES ($1, $2::jsonb)", [convId, JSON.stringify(conv)]);
      return res.status(201).json({ data: mapConversation(conv) });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/conversations/:id/messages", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.messages WHERE data->>'conversationId' = $1 ORDER BY updated_at ASC LIMIT 100", [req.params.id]);
      return res.json({ data: { messages: rows.map((r) => mapMessage(r.data)) } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/conversations/:id/messages", async (req, res) => {
    try {
      const db = poolProvider();
      const body = clean(req.body?.body, 3000);
      if (!body) return res.status(400).json({ error: "Type a message.", code: "VALIDATION_ERROR" });
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });
      const msg = { id: `msg-${randomUUID().slice(0, 10)}`, conversationId: req.params.id, senderId: req.user.uid, senderName: me.fullName, body, reactionsByUser: {}, readBy: [req.user.uid], createdAt: new Date().toISOString() };
      await db.query("INSERT INTO fc_social.messages (id, data) VALUES ($1, $2::jsonb)", [msg.id, JSON.stringify(msg)]);
      await db.query("UPDATE fc_social.conversations SET data = jsonb_set(data, '{updatedAt}', to_jsonb(now()::text)), updated_at = now() WHERE id = $1", [req.params.id]);
      return res.status(201).json({ data: msg });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Profile Update & Reports ----------------
  /**
   * Fire Counsel Social "My profile" editor.
   *
   * Everything the editor shows is saved here — headline, bio, faculty, role
   * label, website, skills, interests, achievements, privacy — and the name,
   * photo, institution and level stay in step with the student's one Fire
   * Counsel profile. Fields the browser does not send keep their stored value,
   * so a partial save never blanks the profile.
   */
  router.patch("/profile", async (req, res) => {
    try {
      const db = poolProvider();
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role });

      const existingRes = await db.query("SELECT * FROM fc_social.profiles WHERE firebase_uid = $1 LIMIT 1", [req.user.uid]);
      const existing = existingRes.rows[0] || {};

      const submittedName = body.displayName !== undefined ? clean(body.displayName, 120) : undefined;
      if (submittedName !== undefined && !submittedName) {
        return res.status(400).json({ error: "Enter your name (1 to 120 characters).", code: "VALIDATION_ERROR" });
      }
      // Only an actual change renames the one student profile. Re-saving the
      // editor with the name it already shows must never rewrite the dashboard name.
      const renaming = submittedName !== undefined && submittedName !== clean(current.fullName, 120);
      const effectiveName = renaming ? submittedName : undefined;
      const displayName = submittedName || existing.display_name || current.fullName;
      const headline = body.headline !== undefined ? clean(body.headline, 200) : (existing.headline || "");
      const bio = body.bio !== undefined ? clean(body.bio, 2000) : (existing.bio || "");
      const faculty = body.faculty !== undefined ? clean(body.faculty, 120) : (existing.faculty || "");
      const roleLabel = body.roleLabel !== undefined ? clean(body.roleLabel, 80) : (existing.role_label || "");
      const website = body.website !== undefined ? clean(body.website, 200) : (existing.website || "");
      const institution = body.institution !== undefined ? clean(body.institution, 160) : (existing.institution || "");
      const academicLevel = body.academicLevel !== undefined ? clean(body.academicLevel, 60) : "";
      const skills = body.skills !== undefined ? listInput(body.skills, 12, 60) : strList(existing.skills);
      const interests = body.interests !== undefined ? listInput(body.interests, 12, 50) : strList(existing.interests);
      const achievements = body.achievements !== undefined ? listInput(body.achievements, 8, 120) : strList(existing.achievements);
      const privacy = normalizePrivacy(body.privacy, existing.privacy);
      if (website && !/^https?:\/\/[^\s"'<>]+$/i.test(website) && !/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(website)) {
        return res.status(400).json({ error: "Enter your website as a link, such as yourname.dev.", code: "VALIDATION_ERROR" });
      }

      // The institution and the level are registration facts: they are written
      // by the same validated code Complete Profile uses, so the two pages can
      // never disagree and a bad value never lands on the profile.
      let nextInstitution = institution;
      let nextLevel = academicLevel || existing.academic_level || current.academicLevel || "";
      if (academicLevel) validateLevel(academicLevel);
      const institutionChanged = body.institution !== undefined && institution !== (existing.institution || "");
      if (academicLevel || institutionChanged) {
        const registrationInput = {};
        if (academicLevel) registrationInput.level = academicLevel;
        else if (nextLevel) registrationInput.level = nextLevel;
        if (institutionChanged) {
          if (!nextLevel) {
            return res.status(400).json({ error: "Choose your academic level together with your institution.", code: "VALIDATION_ERROR" });
          }
          const match = await db.query("SELECT id, name FROM universities WHERE lower(name) = lower($1) AND is_active = true LIMIT 1", [institution]).catch(() => ({ rows: [] }));
          if (match.rows[0]) {
            registrationInput.institution_id = match.rows[0].id;
            nextInstitution = match.rows[0].name;
          } else if (institution) {
            registrationInput.institution_request = institution;
            nextInstitution = institution;
          }
        }
        if (Object.keys(registrationInput).length) {
          const applied = await applyRegistration(db, { uid: req.user.uid, input: registrationInput });
          const membership = applied.memberships?.[0];
          if (membership?.institution_name) nextInstitution = membership.institution_name;
          nextLevel = membership?.academic_level || applied.account?.academic_level || nextLevel;
        }
      }

      const username = clean(body.username, 60) || existing.username || current.username;
      // Written in one statement so an older schema without the newer columns
      // still saves the profile instead of failing the whole edit.
      const rowValues = [req.user.uid, username, displayName, headline, bio, nextInstitution, nextLevel, role];
      let saved;
      try {
        saved = await db.query(
          `INSERT INTO fc_social.profiles
             (firebase_uid, username, display_name, headline, bio, institution, academic_level, role,
              faculty, role_label, website, skills, interests, achievements, privacy)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15::jsonb)
           ON CONFLICT (firebase_uid) DO UPDATE SET
             username = EXCLUDED.username, display_name = EXCLUDED.display_name,
             headline = EXCLUDED.headline, bio = EXCLUDED.bio,
             institution = EXCLUDED.institution, academic_level = EXCLUDED.academic_level,
             faculty = EXCLUDED.faculty, role_label = EXCLUDED.role_label, website = EXCLUDED.website,
             skills = EXCLUDED.skills, interests = EXCLUDED.interests, achievements = EXCLUDED.achievements,
             privacy = EXCLUDED.privacy, updated_at = now()
           RETURNING *`,
          [...rowValues, faculty, roleLabel, website, JSON.stringify(skills), JSON.stringify(interests), JSON.stringify(achievements), JSON.stringify(privacy)]
        );
      } catch (error) {
        if (!["42P01", "42703", "3F000"].includes(error?.code)) throw error;
        saved = await db.query(
          `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, headline, bio, institution, academic_level, role, interests)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
           ON CONFLICT (firebase_uid) DO UPDATE SET
             username = EXCLUDED.username, display_name = EXCLUDED.display_name,
             headline = EXCLUDED.headline, bio = EXCLUDED.bio,
             institution = EXCLUDED.institution, academic_level = EXCLUDED.academic_level,
             interests = EXCLUDED.interests, updated_at = now()
           RETURNING *`,
          [...rowValues, JSON.stringify(interests)]
        );
      }

      // The same facts on the unified student profile, so the dashboard, the AI
      // memory and every other surface read the edit.
      const sets = [];
      const values = [];
      const add = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };
      if (headline !== undefined) add("headline", headline);
      if (bio !== undefined) add("bio", bio);
      values.push(JSON.stringify(interests));
      sets.push(`interests = $${values.length}::jsonb`);
      if (effectiveName !== undefined) { add("full_name", effectiveName); add("preferred_name", null); }
      if (nextLevel) add("academic_level", nextLevel);
      try {
        values.push(req.user.uid);
        await db.query(`UPDATE app_users SET ${sets.join(", ")}, updated_at = now() WHERE firebase_uid = $${values.length}`, values);
      } catch (error) {
        if (!["42P01", "42703"].includes(error?.code)) throw error;
      }
      try {
        await db.query("UPDATE app_users SET faculty = $1, updated_at = now() WHERE firebase_uid = $2", [faculty || null, req.user.uid]);
      } catch (error) {
        if (!["42P01", "42703"].includes(error?.code)) throw error;
      }
      if (interests.length) await upsertLearnerMemoryFact(db, req.user.uid, "social_interests", interests.join(", "), "profile");
      if (effectiveName !== undefined) {
        // A name typed on the social profile is the student's name everywhere.
        await ensureUnifiedUser(db, {
          uid: req.user.uid,
          email: req.user.email || current.email,
          fullName: effectiveName,
          role,
          nameChosenByUser: true
        });
      }
      const { rows } = await db.query("SELECT * FROM fc_social.profiles WHERE firebase_uid = $1", [req.user.uid]);
      return res.json({ data: mapProfile(rows[0] || saved.rows[0]) });
    } catch (error) { return handleError(res, error, "Could not save your social profile."); }
  });

  router.post("/reports", async (req, res) => {
    try {
      const db = poolProvider();
      const targetId = clean(req.body?.targetId, 128);
      const reason = clean(req.body?.reason, 600);
      if (!targetId || !reason) return res.status(400).json({ error: "Select content and enter a reason.", code: "VALIDATION_ERROR" });
      const report = { id: `rep-${randomUUID().slice(0, 10)}`, reporterId: req.user.uid, targetType: clean(req.body?.targetType, 40) || "post", targetId, reason, status: "open", createdAt: new Date().toISOString() };
      await db.query("INSERT INTO fc_social.reports (id, data) VALUES ($1, $2::jsonb)", [report.id, JSON.stringify(report)]);
      return res.status(201).json({ data: report });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Additional Social Interactions (Views, Reposts, Poll Votes, Comment Replies, Search, Friend Requests) ----------------
  router.post("/stories", async (req, res) => {
    try {
      const db = poolProvider();
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });
      const caption = clean(req.body?.caption || req.body?.body, 600);
      if (!caption) return res.status(400).json({ error: "Write a story caption first.", code: "VALIDATION_ERROR" });
      const story = {
        id: `story-${randomUUID().slice(0, 10)}`,
        authorId: req.user.uid,
        authorName: me.fullName,
        authorUsername: me.username,
        caption,
        hue: Number.isFinite(Number(req.body?.hue)) ? Number(req.body.hue) : 24,
        viewers: [],
        viewedBy: [],
        viewCount: 0,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      };
      await db.query("INSERT INTO fc_social.stories (id, data) VALUES ($1, $2::jsonb)", [story.id, JSON.stringify(story)]);
      return res.status(201).json({ data: story });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/stories/:id/view", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.stories WHERE id = $1", [req.params.id]).catch(() => ({ rows: [] }));
      if (!rows.length) return res.status(404).json({ error: "Story not found.", code: "NOT_FOUND" });
      const story = rows[0].data;
      const viewers = Array.isArray(story.viewers) ? [...new Set([...story.viewers, req.user.uid])] : [req.user.uid];
      story.viewers = viewers;
      story.viewedBy = viewers;
      story.viewCount = viewers.length;
      await db.query("UPDATE fc_social.stories SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(story), story.id]);
      return res.json({ data: { id: story.id, viewCount: story.viewCount, viewed: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/posts/:id/view", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      const post = rows[0].data;
      const viewers = Array.isArray(post.viewers) ? [...new Set([...post.viewers, req.user.uid])] : [req.user.uid];
      post.viewers = viewers;
      post.viewCount = viewers.length;
      await db.query("UPDATE fc_social.posts SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(post), post.id]);
      return res.json({ data: { id: post.id, viewCount: post.viewCount, viewed: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/posts/:id/repost", async (req, res) => {
    try {
      const db = poolProvider();
      const me = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });
      const { rows } = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      const orig = rows[0].data;
      const uid = req.user.uid;
      const reposterIds = [...new Set([...strArr(orig.repostUserIds)])];
      const already = reposterIds.includes(uid);
      orig.repostUserIds = already ? reposterIds.filter((id) => id !== uid) : [...reposterIds, uid];
      orig.updatedAt = new Date().toISOString();
      await db.query("UPDATE fc_social.posts SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(orig), orig.id]);
      if (already) {
        // Undo the repost: drop this student's repost of the original.
        await db.query("DELETE FROM fc_social.posts WHERE data->'repostOf'->>'id' = $1 AND data->>'authorId' = $2 AND data->>'type' = 'repost'", [orig.id, uid]);
        return res.json({ data: mapPost(orig) });
      }
      const repostId = `rp-${randomUUID().slice(0, 10)}`;
      const comment = clean(req.body?.comment, 1000);
      const now = new Date().toISOString();
      const repost = {
        id: repostId,
        authorId: uid,
        authorName: me.fullName,
        authorUsername: me.username,
        authorRole: req.user.admin ? "admin" : "student",
        type: "repost",
        repostOf: { id: orig.id, title: orig.title, body: orig.body, authorName: orig.authorName },
        title: orig.title ? `Repost: ${orig.title}` : "Shared post",
        body: comment || orig.body,
        tags: Array.isArray(orig.tags) ? orig.tags : [],
        aiAssisted: false,
        likes: [],
        likeCount: 0,
        commentCount: 0,
        mediaUrls: [],
        views: 0,
        viewCount: 0,
        reactionsByUser: {},
        repostUserIds: [],
        audience: "public",
        category: "",
        createdAt: now,
        updatedAt: now,
        status: "published"
      };
      await db.query("INSERT INTO fc_social.posts (id, data) VALUES ($1, $2::jsonb)", [repost.id, JSON.stringify(repost)]);
      return res.status(201).json({ data: mapPost(repost) });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/posts/:id/vote", async (req, res) => {
    try {
      const db = poolProvider();
      const rawChoice = req.body?.optionIndex ?? req.body?.optionId ?? req.body?.option ?? -1;
      const { rows } = await db.query("SELECT data FROM fc_social.posts WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Post not found.", code: "NOT_FOUND" });
      const post = rows[0].data;
      const poll = post.poll && typeof post.poll === "object" ? { ...post.poll } : null;
      if (!poll || !Array.isArray(poll.options) || !poll.options.length) {
        return res.status(400).json({ error: "Choose a valid poll option.", code: "VALIDATION_ERROR" });
      }
      let optionIndex = Math.floor(Number(rawChoice));
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= poll.options.length) {
        optionIndex = poll.options.findIndex((opt, idx) => {
          if (opt && typeof opt === "object") return opt.id === rawChoice || opt.text === rawChoice || opt.label === rawChoice;
          return String(opt) === String(rawChoice) || String(idx) === String(rawChoice);
        });
      }
      if (optionIndex < 0 || optionIndex >= poll.options.length) {
        return res.status(400).json({ error: "Choose a valid poll option.", code: "VALIDATION_ERROR" });
      }
      const votes = poll.votes && typeof poll.votes === "object" ? { ...poll.votes } : {};
      votes[req.user.uid] = optionIndex;
      poll.votes = votes;
      poll.totalVotes = Object.keys(votes).length;
      post.poll = poll;
      post.pollOptions = poll.options.map((option, index) => ({
        id: option.id || `opt-${index}`,
        text: option.text ?? String(option),
        voterIds: Object.entries(votes).filter(([, idx]) => Number(idx) === index).map(([uid]) => uid)
      }));
      await db.query("UPDATE fc_social.posts SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(post), post.id]);
      return res.json({ data: post });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/comments/:id/react", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.comments WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Comment not found.", code: "NOT_FOUND" });
      const comment = rows[0].data;
      const reactions = reactionsObject(comment.reactionsByUser);
      const merged = Object.keys(reactions).length
        ? Object.fromEntries(Object.entries(reactions).map(([uid, kind]) => [uid, true]))
        : Object.fromEntries(strArr(comment.likes).map((uid) => [uid, true]));
      if (merged[req.user.uid]) delete merged[req.user.uid];
      else merged[req.user.uid] = true;
      comment.reactionsByUser = merged;
      comment.likes = Object.keys(merged);
      comment.likeCount = comment.likes.length;
      await db.query("UPDATE fc_social.comments SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(comment), comment.id]);
      return res.json({ data: mapComment(comment) });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/comments/:id", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.comments WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Comment not found.", code: "NOT_FOUND" });
      if (rows[0].data.authorId !== req.user.uid && !req.user.admin) {
        return res.status(403).json({ error: "You can only delete your own comments.", code: "FORBIDDEN" });
      }
      await db.query("DELETE FROM fc_social.comments WHERE id = $1", [req.params.id]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.get("/search", async (req, res) => {
    try {
      const db = poolProvider();
      const q = clean(req.query.q, 120).toLowerCase();
      const [postRes, profRes, groupRes] = await Promise.all([
        db.query("SELECT data FROM fc_social.posts ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT * FROM fc_social.profiles ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT data FROM fc_social.\"groups\" ORDER BY updated_at DESC LIMIT 100")
      ]);
      const match = (s) => !q || String(s || "").toLowerCase().includes(q);
      return res.json({
        data: {
          posts: postRes.rows.map((r) => mapPost(r.data)).filter((p) => match(`${p.title || ""} ${p.body || ""} ${(p.tags || []).join(" ")}`)).slice(0, 30),
          people: profRes.rows.map(mapProfile).filter((p) => match(`${p.displayName} ${p.username} ${p.institution} ${p.headline}`)).slice(0, 30),
          circles: groupRes.rows.map((r) => mapGroup(r.data)).filter((g) => match(`${g.name || ""} ${g.topic || ""} ${g.description || ""}`)).slice(0, 30)
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/conversations/:id/read", async (req, res) => {
    try {
      const db = poolProvider();
      await db.query("UPDATE fc_social.conversations SET data = jsonb_set(data, '{lastReadAt}', to_jsonb(now()::text)), updated_at = now() WHERE id = $1", [req.params.id]).catch(() => {});
      return res.json({ data: { conversationId: req.params.id, read: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/friend-request", async (req, res) => {
    try {
      const db = poolProvider();
      const targetUserId = clean(req.body?.targetUserId || req.body?.targetId, 128);
      if (!targetUserId || targetUserId === req.user.uid) return res.status(400).json({ error: "Choose another student.", code: "VALIDATION_ERROR" });
      const id = `${req.user.uid}:${targetUserId}`;
      const reqObj = { id, fromId: req.user.uid, toId: targetUserId, status: "pending", createdAt: new Date().toISOString() };
      await db.query(
        "INSERT INTO fc_social.follows (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
        [id, JSON.stringify(reqObj)]
      );
      return res.status(201).json({ data: { requested: true, ...reqObj } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/friend-respond", async (req, res) => {
    try {
      const db = poolProvider();
      const targetUserId = clean(req.body?.targetUserId || req.body?.targetId || req.body?.fromId || req.body?.requestId, 128);
      const accept = req.body?.accept !== false && clean(req.body?.action, 20).toLowerCase() !== "decline";
      if (!targetUserId) return res.status(400).json({ error: "Missing student reference.", code: "VALIDATION_ERROR" });
      const id = `${targetUserId}:${req.user.uid}`;
      if (accept) {
        await db.query(
          "INSERT INTO fc_social.follows (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
          [id, JSON.stringify({ id, fromId: targetUserId, toId: req.user.uid, status: "accepted", respondedAt: new Date().toISOString() })]
        );
        return res.json({ data: { accepted: true, targetUserId } });
      }
      await db.query("DELETE FROM fc_social.follows WHERE id = $1", [id]);
      return res.json({ data: { accepted: false, targetUserId } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/unfriend", async (req, res) => {
    try {
      const db = poolProvider();
      const targetId = clean(req.body?.targetUserId || req.body?.targetId, 128);
      if (!targetId) return res.status(400).json({ error: "Missing student reference.", code: "VALIDATION_ERROR" });
      await db.query("DELETE FROM fc_social.follows WHERE id IN ($1, $2)", [`${req.user.uid}:${targetId}`, `${targetId}:${req.user.uid}`]);
      return res.json({ data: { removed: true, targetUserId: targetId } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/block", async (req, res) => {
    try {
      const db = poolProvider();
      const targetId = clean(req.body?.targetUserId || req.body?.targetId, 128);
      const unblock = clean(req.body?.action, 20).toLowerCase() === "unblock";
      if (!targetId) return res.status(400).json({ error: "Missing student reference.", code: "VALIDATION_ERROR" });
      const id = `${req.user.uid}:${targetId}`;
      if (unblock) {
        await db.query("DELETE FROM fc_social.blocks WHERE id = $1", [id]);
        return res.json({ data: { blocked: false, targetId } });
      }
      await db.query(
        "INSERT INTO fc_social.blocks (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
        [id, JSON.stringify({ id, blockerId: req.user.uid, blockedId: targetId, createdAt: new Date().toISOString() })]
      );
      return res.json({ data: { blocked: true, targetId } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/notifications/read-all", async (req, res) => {
    return res.json({ data: { readAll: true, userId: req.user.uid } });
  });

  // ---------------- Victorious AI Social Writing Desk ----------------
  router.post("/ai", async (req, res) => {
    try {
      const db = poolProvider();
      const result = await runSocialAiWithVictorious({
        env, db, userId: req.user.uid,
        action: req.body?.action || "improve",
        text: req.body?.text || "",
        topic: req.body?.topic || "",
        tone: req.body?.tone || "clear and academic"
      });
      return res.json({ data: result });
    } catch (error) { return handleError(res, error, "Social AI writing desk could not answer."); }
  });

  // ---------------- Admin Moderation, Announcements & Circles ----------------
  router.use("/admin", adminGate, requestGate);

  router.get("/admin/overview", async (_req, res) => {
    try {
      const db = poolProvider();
      const [settings, profiles, posts, groups, reports] = await Promise.all([
        readSocialSettings(db),
        db.query("SELECT * FROM fc_social.profiles ORDER BY updated_at DESC LIMIT 200"),
        db.query("SELECT data FROM fc_social.posts ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT data FROM fc_social.\"groups\" ORDER BY updated_at DESC LIMIT 100"),
        db.query("SELECT data FROM fc_social.reports ORDER BY updated_at DESC LIMIT 100")
      ]);
      return res.json({
        data: {
          settings,
          counts: { profiles: profiles.rows.length, posts: posts.rows.length, circles: groups.rows.length, openReports: reports.rows.filter((r) => r.data?.status === "open").length },
          profiles: profiles.rows.map(mapProfile),
          posts: posts.rows.map((r) => mapPost(r.data)),
          circles: groups.rows.map((r) => mapGroup(r.data)),
          reports: reports.rows.map((r) => r.data)
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/admin/announcements", async (req, res) => {
    req.body = { ...req.body, isAnnouncement: true, isPinned: true, type: "announcement" };
    try {
      const db = poolProvider();
      const bodyText = clean(req.body?.body, 6000);
      const title = clean(req.body?.title, 200) || "Fire Counsel Announcement";
      if (!bodyText) return res.status(400).json({ error: "Write the announcement message.", code: "VALIDATION_ERROR" });
      const post = {
        id: `ann-${randomUUID().slice(0, 10)}`,
        authorId: req.user.uid,
        authorName: "FIRE COUNSEL Ai (Official)",
        authorUsername: "firecounsel",
        authorRole: "admin",
        type: "announcement",
        isAnnouncement: true,
        isPinned: true,
        title,
        body: bodyText,
        tags: ["Announcement", "FireCounsel"],
        aiAssisted: Boolean(req.body?.aiAssisted),
        likes: [],
        likeCount: 0,
        commentCount: 0,
        mediaUrls: [],
        views: 0,
        viewCount: 0,
        reactionsByUser: {},
        repostUserIds: [],
        audience: "public",
        category: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "published"
      };
      await db.query("INSERT INTO fc_social.posts (id, data) VALUES ($1, $2::jsonb)", [post.id, JSON.stringify(post)]);
      return res.status(201).json({ data: post });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/admin/posts/:id", async (req, res) => {
    try {
      await poolProvider().query("DELETE FROM fc_social.posts WHERE id = $1", [req.params.id]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.post("/admin/circles", async (req, res) => {
    req.body = { ...req.body, official: true };
    try {
      const db = poolProvider();
      const name = clean(req.body?.name, 160);
      if (!name) return res.status(400).json({ error: "Enter a Study Circle name.", code: "VALIDATION_ERROR" });
      const circle = {
        id: `circle-${randomUUID().slice(0, 10)}`,
        name,
        description: clean(req.body?.description, 1200),
        topic: clean(req.body?.topic, 120) || "Nigerian Law",
        institution: clean(req.body?.institution, 160) || "All Nigerian Universities",
        createdBy: req.user.uid,
        creatorName: "FIRE COUNSEL Ai",
        official: true,
        memberIds: [req.user.uid],
        memberCount: 1,
        category: clean(req.body?.topic, 120) || "Nigerian Law",
        visibility: "public",
        rules: [],
        pendingIds: [],
        adminIds: [req.user.uid],
        hue: hueForSeed(name),
        createdAt: new Date().toISOString()
      };
      await db.query("INSERT INTO fc_social.\"groups\" (id, data) VALUES ($1, $2::jsonb)", [circle.id, JSON.stringify(circle)]);
      return res.status(201).json({ data: circle });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/admin/circles/:id", async (req, res) => {
    try {
      await poolProvider().query("DELETE FROM fc_social.\"groups\" WHERE id = $1", [req.params.id]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.post("/admin/reports/:id/resolve", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT data FROM fc_social.reports WHERE id = $1", [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: "Report not found.", code: "NOT_FOUND" });
      const rep = { ...rows[0].data, status: "resolved", resolvedAt: new Date().toISOString() };
      await db.query("UPDATE fc_social.reports SET data = $1::jsonb, updated_at = now() WHERE id = $2", [JSON.stringify(rep), rep.id]);
      return res.json({ data: rep });
    } catch (error) { return handleError(res, error); }
  });

  router.put("/admin/settings", async (req, res) => {
    try {
      const db = poolProvider();
      const cur = await readSocialSettings(db);
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const next = {
        ...cur,
        ...(body.pageTitle !== undefined ? { pageTitle: clean(body.pageTitle, 120) || cur.pageTitle } : {}),
        ...(body.tagline !== undefined ? { tagline: clean(body.tagline, 300) } : {}),
        ...(Array.isArray(body.guidelines) ? { guidelines: body.guidelines.map((g) => clean(g, 300)).filter(Boolean).slice(0, 10) } : {}),
        ...(typeof body.allowStudentPosts === "boolean" ? { allowStudentPosts: body.allowStudentPosts } : {}),
        ...(typeof body.allowCircleCreation === "boolean" ? { allowCircleCreation: body.allowCircleCreation } : {}),
        ...(typeof body.allowDirectMessages === "boolean" ? { allowDirectMessages: body.allowDirectMessages } : {}),
        feedMode: "clean_real_only"
      };
      await db.query(
        `INSERT INTO fc_social.settings (key, data, updated_at) VALUES ('global', $1::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [JSON.stringify(next)]
      );
      return res.json({ data: next });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- People (profiles) & demo people ----------------

  // List social profiles (people) with optional search — powers the Social admin "People" tab.
  router.get("/admin/profiles", async (req, res) => {
    try {
      const db = poolProvider();
      const q = clean(req.query?.q || "", 80).toLowerCase();
      const base = "SELECT * FROM fc_social.profiles";
      const rowsRes = q
        ? await db.query(
            `${base} WHERE lower(display_name) LIKE $1 OR lower(username) LIKE $1 OR lower(institution) LIKE $1 OR lower(headline) LIKE $1 ORDER BY updated_at DESC LIMIT 300`,
            [`%${q}%`]
          )
        : await db.query(`${base} ORDER BY updated_at DESC LIMIT 300`);
      return res.json({ data: { profiles: rowsRes.rows.map(mapProfile), total: rowsRes.rows.length } });
    } catch (error) { return handleError(res, error); }
  });

  // Delete a profile (e.g. a demo person) and everything they authored or left behind.
  router.delete("/admin/profiles/:id", async (req, res) => {
    try {
      const db = poolProvider();
      const id = clean(req.params.id, 128);
      if (!id) return res.status(400).json({ error: "Missing profile reference.", code: "VALIDATION_ERROR" });
      await db.query("DELETE FROM fc_social.posts WHERE data->>'authorId' = $1", [id]);
      await db.query("DELETE FROM fc_social.comments WHERE data->>'authorId' = $1", [id]);
      await db.query("DELETE FROM fc_social.follows WHERE data->>'fromId' = $1 OR data->>'toId' = $1", [id]);
      await db.query("DELETE FROM fc_social.bookmarks WHERE data->>'userId' = $1", [id]);
      await db.query("DELETE FROM fc_social.profiles WHERE firebase_uid = $1", [id]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  // Seed demo people the administrator can review and delete in the Social admin.
  const DEMO_FIRST = ["Ada","Chidi","Ngozi","Emeka","Blessing","Tunde","Fatima","Ibrahim","Chiamaka","Oluwaseun","Zainab","Kunle","Aisha","Ifeoma","Daniel","Halima","Sade","Uche","Mohammed","Amaka"];
  const DEMO_LAST = ["Okafor","Adeyemi","Eze","Bello","Okonkwo","Ibrahim","Balogun","Abubakar","Nwosu","Olawale","Yusuf","Chukwu","Danjuma","Okeke","Suleiman","Afolabi","Mohammed","Etim","Onyeka","Lawal"];
  const DEMO_INSTITUTIONS = ["University of Lagos","University of Ibadan","University of Nigeria, Nsukka","Ahmadu Bello University","Obafemi Awolowo University","University of Benin","Lagos State University","University of Calabar"];
  const DEMO_INTERESTS = ["Constitutional Law","Evidence","Contract","Criminal Law","Equity & Trusts","Jurisprudence","Land Law","International Law","ADR","Legal Writing"];
  router.post("/admin/demo-people", async (req, res) => {
    try {
      const db = poolProvider();
      const count = Math.min(Math.max(parseInt(req.body?.count, 10) || 10, 1), 50);
      const withPosts = Boolean(req.body?.withPosts);
      const created = [];
      for (let i = 0; i < count; i++) {
        const first = DEMO_FIRST[Math.floor(Math.random() * DEMO_FIRST.length)];
        const last = DEMO_LAST[Math.floor(Math.random() * DEMO_LAST.length)];
        const displayName = `${first} ${last}`;
        const baseUser = `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, "");
        const username = `${baseUser}${Math.floor(Math.random() * 9000 + 1000)}`;
        const uid = `demo-${randomUUID().slice(0, 12)}`;
        const institution = DEMO_INSTITUTIONS[Math.floor(Math.random() * DEMO_INSTITUTIONS.length)];
        const interests = Array.from(new Set([
          DEMO_INTERESTS[Math.floor(Math.random() * DEMO_INTERESTS.length)],
          DEMO_INTERESTS[Math.floor(Math.random() * DEMO_INTERESTS.length)]
        ]));
        const profile = {
          firebase_uid: uid,
          username,
          display_name: displayName,
          headline: "Law student · Fire Counsel",
          bio: `${first} is a Nigerian law student exploring authorities, study circles and exam prep on Fire Counsel.`,
          institution,
          academic_level: ["100L","200L","300L","400L","500L"][Math.floor(Math.random() * 5)],
          avatar_url: null,
          role: "student",
          interests
        };
        await db.query(
          `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, headline, bio, institution, academic_level, avatar_url, role, interests, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, now(), now())
           ON CONFLICT (firebase_uid) DO NOTHING`,
          [profile.firebase_uid, profile.username, profile.display_name, profile.headline, profile.bio, profile.institution, profile.academic_level, profile.avatar_url, profile.role, JSON.stringify(profile.interests)]
        );
        if (withPosts) {
          const id = `post-${randomUUID().slice(0, 12)}`;
          const post = {
            id, authorId: uid, authorName: displayName, authorUsername: username, authorRole: "student",
            institution, type: "text", isAnnouncement: false, isPinned: false,
            title: "", body: `Hello Fire Counsel! I'm ${first}, a ${profile.academic_level} law student at ${institution}. Glad to be part of the community. #NewHere`,
            groupId: null, tags: ["Introduction"], aiAssisted: false, likes: [], likeCount: 0, commentCount: 0,
            mediaUrls: [], views: 0, viewCount: 0, reactionsByUser: {}, repostUserIds: [], audience: "public", category: "",
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: "published"
          };
          await db.query("INSERT INTO fc_social.posts (id, data) VALUES ($1, $2::jsonb)", [id, JSON.stringify(post)]);
        }
        created.push(mapProfile(profile));
      }
      return res.status(201).json({ data: { created, count: created.length } });
    } catch (error) { return handleError(res, error, "Could not create demo people."); }
  });

  return router;
}


// ---- read-side shape mappers ---------------------------------------------
// The student workspace renders against the rich Social shape (reactionsByUser,
// repostUserIds, readBy, ...). Rows written before those fields existed are
// thin (likes arrays, viewCount, viewers). Map once here so no legacy row can
// crash a client or blank the workspace.
function hueForSeed(seedRaw) {
  const seed = String(seedRaw ?? "fc");
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  return 16 + (hash % 36);
}
function strArr(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length) : [];
}
function reactionsFromLikes(likes) {
  const out = {};
  for (const id of strArr(likes)) out[id] = "like";
  return out;
}
function reactionsObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out = {};
  for (const [uid, kind] of Object.entries(v)) out[uid] = typeof kind === "string" && kind ? kind : "like";
  return out;
}
function normalizePollOptions(post) {
  if (Array.isArray(post.pollOptions) && post.pollOptions.length) {
    return post.pollOptions.map((option, index) => {
      if (typeof option === "string") return { id: `opt-${index}`, text: option, voterIds: [] };
      const o = option && typeof option === "object" ? option : {};
      return {
        id: typeof o.id === "string" && o.id ? o.id : `opt-${index}`,
        text: String(o.text ?? o.label ?? o.title ?? `Option ${index + 1}`),
        voterIds: strArr(o.voterIds)
      };
    });
  }
  const poll = post.poll && typeof post.poll === "object" ? post.poll : null;
  const options = poll && Array.isArray(poll.options) ? poll.options : null;
  if (!options || !options.length) return undefined;
  const votes = poll.votes && typeof poll.votes === "object" ? poll.votes : {};
  return options.map((option, index) => {
    const o = option && typeof option === "object" ? option : { text: String(option ?? "") };
    const id = typeof o.id === "string" && o.id ? o.id : `opt-${index}`;
    const voterIds = Object.entries(votes).filter(([, idx]) => Number(idx) === index).map(([uid]) => uid);
    return { id, text: String(o.text ?? o.label ?? `Option ${index + 1}`), voterIds };
  });
}
function mapPost(p) {
  if (!p || typeof p !== "object") return p;
  const createdAt = p.createdAt || new Date().toISOString();
  const out = { mediaUrls: [], tags: [], audience: "public", category: "", status: "published", ...p };
  const viewsIn = Number(p.views); const viewCountIn = Number(p.viewCount);
  out.views = Math.max(Number.isFinite(viewsIn) ? viewsIn : 0, Number.isFinite(viewCountIn) ? viewCountIn : 0);
  out.reactionsByUser = reactionsObject(p.reactionsByUser);
  if (!Object.keys(out.reactionsByUser).length && Array.isArray(p.likes)) out.reactionsByUser = reactionsFromLikes(p.likes);
  out.repostUserIds = strArr(p.repostUserIds);
  out.mediaUrls = strArr(out.mediaUrls);
  out.tags = strArr(out.tags);
  out.updatedAt = p.updatedAt || createdAt;
  out.pollOptions = normalizePollOptions(p);
  out.likes = Array.isArray(p.likes) ? p.likes : Object.keys(out.reactionsByUser);
  out.likeCount = Object.keys(out.reactionsByUser).length || Number(p.likeCount) || 0;
  return out;
}
function mapComment(c) {
  if (!c || typeof c !== "object") return c;
  const out = { ...c };
  if (c.reactionsByUser && typeof c.reactionsByUser === "object" && !Array.isArray(c.reactionsByUser)) {
    out.reactionsByUser = Object.fromEntries(Object.entries(c.reactionsByUser).map(([uid, v]) => [uid, Boolean(v)]));
  } else {
    out.reactionsByUser = Object.fromEntries(strArr(c.likes).map((uid) => [uid, true]));
  }
  out.likes = Array.isArray(c.likes) ? c.likes : Object.keys(out.reactionsByUser);
  out.likeCount = Object.keys(out.reactionsByUser).length || Number(c.likeCount) || 0;
  out.createdAt = c.createdAt || new Date().toISOString();
  return out;
}
function mapMessage(m) {
  if (!m || typeof m !== "object") return m;
  const out = { ...m };
  out.reactionsByUser = reactionsObject(m.reactionsByUser);
  const readBy = strArr(m.readBy);
  out.readBy = readBy.length ? readBy : (m.senderId ? [m.senderId] : []);
  out.createdAt = m.createdAt || new Date().toISOString();
  return out;
}
function mapConversation(c) {
  if (!c || typeof c !== "object") return c;
  const out = { isGroup: false, mutedBy: [], title: "", ...c };
  out.isGroup = Boolean(out.isGroup);
  out.participantIds = strArr(out.participantIds);
  out.mutedBy = strArr(out.mutedBy);
  out.updatedAt = c.updatedAt || new Date().toISOString();
  return out;
}
function mapGroup(g) {
  if (!g || typeof g !== "object") return g;
  const out = { rules: [], pendingIds: [], ...g };
  const memberIds = strArr(out.memberIds);
  out.category = g.category || g.topic || "General";
  out.visibility = g.visibility === "private" ? "private" : "public";
  out.rules = strArr(out.rules);
  out.memberIds = memberIds;
  out.pendingIds = strArr(out.pendingIds);
  const admins = strArr(out.adminIds);
  out.adminIds = admins.length ? admins : g.createdBy ? [g.createdBy] : memberIds.slice(0, 1);
  out.hue = Number.isFinite(Number(g.hue)) ? Number(g.hue) : hueForSeed(g.id);
  out.createdAt = g.createdAt || new Date().toISOString();
  return out;
}
function mapNotification(n) {
  if (!n || typeof n !== "object") return n;
  return { summary: "Notification", type: "mention", ...n, read: Boolean(n.read), createdAt: n.createdAt || new Date().toISOString() };
}

const strList = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim()) : []);
/** A list field from the profile editor: trimmed, de-blanked and capped. */
const listInput = (value, max, itemMax) => strList(Array.isArray(value) ? value.map((item) => clean(item, itemMax)) : []).slice(0, max);

/** The privacy switches the profile editor writes; always a complete object. */
export const DEFAULT_SOCIAL_PRIVACY = Object.freeze({
  profileVisibility: "public",
  showInstitution: true,
  showOnlineStatus: false,
  allowMessagesFrom: "everyone"
});

function normalizePrivacy(value, current = DEFAULT_SOCIAL_PRIVACY) {
  const p = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const base = current && typeof current === "object" && !Array.isArray(current) ? current : DEFAULT_SOCIAL_PRIVACY;
  const visibility = p.profileVisibility !== undefined ? p.profileVisibility : base.profileVisibility;
  const messages = p.allowMessagesFrom !== undefined ? p.allowMessagesFrom : base.allowMessagesFrom;
  return {
    profileVisibility: ["public", "connections", "private"].includes(visibility) ? visibility : DEFAULT_SOCIAL_PRIVACY.profileVisibility,
    showInstitution: typeof p.showInstitution === "boolean" ? p.showInstitution : base.showInstitution !== false,
    showOnlineStatus: typeof p.showOnlineStatus === "boolean" ? p.showOnlineStatus : base.showOnlineStatus === true,
    allowMessagesFrom: ["everyone", "followers", "friends"].includes(messages) ? messages : DEFAULT_SOCIAL_PRIVACY.allowMessagesFrom
  };
}

function mapProfile(p) {
  const seed = String(p.firebase_uid || p.username || "fc");
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  const createdAt = p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString();
  return {
    id: p.firebase_uid,
    username: p.username,
    displayName: p.display_name,
    headline: p.headline || "",
    bio: p.bio || "",
    institution: p.institution || "",
    faculty: p.faculty || "",
    academicLevel: p.academic_level || "",
    roleLabel: p.role_label || "",
    website: p.website || "",
    avatarUrl: p.avatar_url || null,
    role: p.role || "student",
    skills: strList(p.skills),
    interests: strList(p.interests),
    achievements: strList(p.achievements),
    privacy: normalizePrivacy(p.privacy),
    hue: 16 + (hash % 36),
    verified: p.role === "admin",
    profileVisibility: normalizePrivacy(p.privacy).profileVisibility,
    followerCount: 0,
    followingCount: 0,
    // The joined date is the real one: the card used to print today's month.
    createdAt,
    joinedAt: createdAt
  };
}
