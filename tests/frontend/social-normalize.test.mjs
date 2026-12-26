import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "../..");
// VM-realm objects fail deepStrictEqual's prototype check; compare by value.
const j = (v) => JSON.parse(JSON.stringify(v));

/** Load the real normalizer with its type-only imports stripped (same VM harness as the client contract test). */
function loadNormalize() {
  let source = readFileSync(resolve(root, "student-workspace/src/shared/socialNormalize.ts"), "utf8");
  source = stripTypeScriptTypes(source, { mode: "strip" });
  source = source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, "");
  source = source.replace(/^export\s+/gm, "");
  source += "\nglobalThis.normalize = { normalizeSocialBootstrap, normalizePost, normalizeMessage, normalizeGroup };";
  const context = { console };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.normalize;
}

// The exact thin shape the backend wrote before the contract repair.
const thinBootstrap = () => ({
  mode: "clean_real_only",
  meId: "student-1",
  me: { id: "student-1", username: "adanwosu", displayName: "Ada Nwosu" },
  profiles: [],
  posts: [
    {
      id: "post-abc", authorId: "student-1", authorName: "Ada Nwosu", authorUsername: "adanwosu",
      type: "text", isAnnouncement: false, isPinned: false, title: "", body: "Reviewing Carlill tonight.",
      groupId: null, tags: ["Contract Law"], aiAssisted: false, likes: ["student-2"], likeCount: 1, commentCount: 1,
      createdAt: "2026-12-20T10:00:00.000Z", status: "published"
    }
  ],
  comments: [
    { id: "cmt-1", postId: "post-abc", authorId: "student-2", authorName: "Tunde Bello", body: "Nice", createdAt: "2026-12-20T11:00:00.000Z" }
  ],
  groups: [
    { id: "circle-1", name: "Moot Circle", description: "", topic: "Constitutional Law", memberIds: ["student-1"], memberCount: 1, createdBy: "student-1", createdAt: "2026-12-20T09:00:00.000Z" }
  ],
  follows: [], bookmarks: [], stories: [], events: [], friendships: [], friendRequests: [], blocks: [],
  conversations: [{ id: "student-1::student-2", participantIds: ["student-1", "student-2"], updatedAt: "2026-12-20T12:00:00.000Z" }],
  messages: [{ id: "msg-1", conversationId: "student-1::student-2", senderId: "student-1", body: "Ready for moot?", createdAt: "2026-12-20T12:00:00.000Z" }],
  notifications: []
});

test("a legacy thin post becomes renderable: reactions, reposts, media, views and timestamps are all filled", () => {
  const { normalizeSocialBootstrap } = loadNormalize();
  const boot = normalizeSocialBootstrap(thinBootstrap());
  const [post] = boot.posts;
  assert.deepEqual(j(post.reactionsByUser), { "student-2": "like" }, "legacy likes array upgrades to reactionsByUser");
  assert.deepEqual(j(post.repostUserIds), []);
  assert.deepEqual(j(post.mediaUrls), []);
  assert.equal(post.views, 0);
  assert.equal(post.updatedAt, post.createdAt);
  assert.equal(post.status, "published");
  assert.equal(post.audience, "public");
  // rankFeedPosts does Object.keys(p.reactionsByUser) — this used to throw and blank the workspace.
  assert.equal(Object.keys(post.reactionsByUser).length, 1);
});

test("comments and messages gain the maps/arrays the UI dereferences", () => {
  const { normalizeSocialBootstrap } = loadNormalize();
  const boot = normalizeSocialBootstrap(thinBootstrap());
  assert.deepEqual(j(boot.comments[0].reactionsByUser), {});
  assert.deepEqual(j(boot.messages[0].readBy), ["student-1"], "sender has read their own message");
  assert.deepEqual(j(boot.messages[0].reactionsByUser), {});
  assert.equal(boot.conversations[0].isGroup, false);
  assert.deepEqual(j(boot.conversations[0].mutedBy), []);
  assert.equal(boot.conversations[0].participantIds.length, 2);
});

test("groups gain category, visibility, pending/admin ids and a hue; me is always present in profiles", () => {
  const { normalizeSocialBootstrap } = loadNormalize();
  const boot = normalizeSocialBootstrap(thinBootstrap());
  const [circle] = boot.groups;
  assert.equal(circle.category, "Constitutional Law");
  assert.equal(circle.visibility, "public");
  assert.deepEqual(j(circle.pendingIds), []);
  assert.deepEqual(j(circle.adminIds), ["student-1"]);
  assert.ok(Number.isFinite(circle.hue));
  assert.ok(boot.profiles.some((p) => p.id === "student-1"), "me profile is upserted into profiles for avatar lookups");
  assert.ok(boot.me.privacy && typeof boot.me.privacy.allowMessagesFrom === "string");
});

test("rich rows pass through untouched and only missing fields are defaulted", () => {
  const { normalizeSocialBootstrap } = loadNormalize();
  const boot = normalizeSocialBootstrap({
    mode: "neon_new",
    meId: "me",
    me: { id: "me", username: "me", displayName: "Me", hue: 200, privacy: { profileVisibility: "private", showInstitution: false, showOnlineStatus: true, allowMessagesFrom: "friends" } },
    profiles: [],
    posts: [{ id: "p1", authorId: "me", type: "article", body: "Full row", tags: ["a"], mediaUrls: ["https://example.invalid/x.png"], reactionsByUser: { u1: "applaud" }, repostUserIds: ["u2"], views: 42, audience: "friends", category: "ADR", status: "draft", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" }],
    comments: [], follows: [], bookmarks: [], stories: [], events: [], friendships: [], friendRequests: [], blocks: [],
    conversations: [], messages: [], notifications: []
  });
  const [post] = boot.posts;
  assert.equal(post.type, "article");
  assert.deepEqual(j(post.reactionsByUser), { u1: "applaud" });
  assert.deepEqual(j(post.repostUserIds), ["u2"]);
  assert.equal(post.views, 42);
  assert.equal(post.status, "draft");
  assert.equal(post.audience, "friends");
  assert.equal(post.category, "ADR");
  assert.equal(boot.me.hue, 200);
  assert.equal(boot.me.privacy.profileVisibility, "private");
});

test("the Social tab is wrapped in an error boundary so a crash can never blank the workspace", () => {
  const app = readFileSync(resolve(root, "student-workspace/src/App.tsx"), "utf8");
  assert.match(app, /<SocialErrorBoundary>\s*<SocialPage user=\{user\} \/>\s*<\/SocialErrorBoundary>/);
  const boundary = readFileSync(resolve(root, "student-workspace/src/components/social/SocialErrorBoundary.tsx"), "utf8");
  assert.match(boundary, /class SocialErrorBoundary/);
  const page = readFileSync(resolve(root, "student-workspace/src/components/social/SocialPage.tsx"), "utf8");
  assert.match(page, /normalizeSocialBootstrap\(data\)/);
  assert.match(page, /mountSocial\(root\.current/);
});
