// Fire Counsel Social — shared types.
// Identity rule (from the build prompt + owner correction): a social profile
// is keyed by the SAME Firebase UID the Student workspace already uses. There
// is no second account system. Pseudo/demo profiles created by the seed world
// carry `isPseudo: true`, ids starting with `pseudo-`, and can be deleted by
// an admin from the Social Admin page (admin.html).

export type SocialRole = 'member' | 'moderator' | 'admin';
export type ProfileVisibility = 'public' | 'connections' | 'private';
export type MessagePermission = 'everyone' | 'followers' | 'friends';

export interface SocialPrivacy {
  profileVisibility: ProfileVisibility;
  showInstitution: boolean;
  showOnlineStatus: boolean;
  allowMessagesFrom: MessagePermission;
}

export interface SocialProfile {
  id: string;
  username: string;
  displayName: string;
  headline: string;
  bio: string;
  avatarUrl?: string;
  /** Gradient seed so profiles/covers look designed without image hosting. */
  hue: number;
  institution: string;
  faculty: string;
  academicLevel: string;
  roleLabel: string;
  skills: string[];
  interests: string[];
  achievements: string[];
  website: string;
  verified: boolean;
  /** Demo profiles seeded into a fresh database. Admins delete them. */
  isPseudo: boolean;
  role: SocialRole;
  isOnline: boolean;
  privacy: SocialPrivacy;
  createdAt: string;
}

export type SocialPostType =
  | 'post'
  | 'article'
  | 'question'
  | 'discussion'
  | 'poll'
  | 'achievement'
  | 'reel';

export type AudienceType = 'public' | 'followers' | 'friends' | 'group' | 'private';
export type ReactionKind = 'like' | 'insightful' | 'applaud';

export interface PollOption {
  id: string;
  text: string;
  voterIds: string[];
}

export interface LinkPreview {
  url: string;
  title: string;
  domain: string;
}

export interface SocialPost {
  id: string;
  authorId: string;
  type: SocialPostType;
  title?: string;
  subtitle?: string;
  body: string;
  coverImage?: string;
  mediaUrls: string[];
  /** Reel video: an https mp4/webm URL pasted by the author (hosting later). */
  videoUrl?: string;
  videoPoster?: string;
  linkPreview?: LinkPreview;
  references?: string;
  tags: string[];
  category: string;
  groupId?: string;
  audience: AudienceType;
  pollOptions?: PollOption[];
  status: 'published' | 'draft' | 'archived' | 'removed';
  reactionsByUser: Record<string, ReactionKind>;
  repostUserIds: string[];
  views: number;
  /** True when the author used AI help; shown as a small disclosure label. */
  aiAssisted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SocialComment {
  id: string;
  postId: string;
  parentId?: string;
  authorId: string;
  body: string;
  reactionsByUser: Record<string, boolean>;
  createdAt: string;
  updatedAt?: string;
  deleted?: boolean;
}

export interface FollowEdge { followerId: string; followingId: string; createdAt: string }
export interface FriendRequest { id: string; fromUserId: string; toUserId: string; status: 'pending' | 'accepted' | 'rejected'; createdAt: string }
export interface Friendship { id: string; userA: string; userB: string; createdAt: string }
export interface BlockEdge { blockerId: string; blockedId: string; createdAt: string }
export interface BookmarkEdge { userId: string; postId: string; createdAt: string }

export interface SocialGroup {
  id: string;
  name: string;
  description: string;
  category: string;
  visibility: 'public' | 'private';
  rules: string[];
  memberIds: string[];
  pendingIds: string[];
  adminIds: string[];
  hue: number;
  createdAt: string;
}

export interface SocialEvent {
  id: string;
  title: string;
  description: string;
  dateTime: string;
  format: 'Online' | 'Physical' | 'Hybrid';
  venueOrLink: string;
  organizerId: string;
  groupId?: string;
  visibility: 'public' | 'group';
  attendingIds: string[];
  interestedIds: string[];
  cancelled: boolean;
  createdAt: string;
}

export interface Story {
  id: string;
  authorId: string;
  caption: string;
  imageUrl?: string;
  hue: number;
  viewedBy: string[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  isGroup: boolean;
  title?: string;
  participantIds: string[];
  mutedBy: string[];
  updatedAt: string;
}

export interface SocialMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  replyToId?: string;
  /** Attachment metadata only in v1 (no file binaries in the database). */
  attachment?: { kind: 'image' | 'document'; name: string; url: string };
  reactionsByUser: Record<string, string>;
  readBy: string[];
  editedAt?: string;
  deleted?: boolean;
  createdAt: string;
}

export type SocialNotificationType =
  | 'follow' | 'friend_request' | 'friend_accept' | 'reaction' | 'comment'
  | 'mention' | 'repost' | 'message' | 'group' | 'event' | 'moderation' | 'article';

export interface SocialNotification {
  id: string;
  userId: string;
  type: SocialNotificationType;
  actorId?: string;
  targetId?: string;
  summary: string;
  read: boolean;
  createdAt: string;
}

export interface SocialReport {
  id: string;
  reporterId: string;
  targetType: 'post' | 'comment' | 'user' | 'group' | 'message';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote?: string;
  resolvedBy?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface SocialAuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

/** The whole social world as stored by the server (JSONB rows on new Neon). */
export interface SocialState {
  users: SocialProfile[];
  posts: SocialPost[];
  comments: SocialComment[];
  follows: FollowEdge[];
  friendRequests: FriendRequest[];
  friendships: Friendship[];
  blocks: BlockEdge[];
  bookmarks: BookmarkEdge[];
  groups: SocialGroup[];
  events: SocialEvent[];
  stories: Story[];
  conversations: Conversation[];
  messages: SocialMessage[];
  notifications: SocialNotification[];
  reports: SocialReport[];
  auditLogs: SocialAuditEntry[];
}

/** Personalised bootstrap payload: only what the signed-in viewer may see. */
export interface SocialBootstrap {
  mode: 'neon_new' | 'preview_local';
  meId: string;
  me: SocialProfile;
  profiles: SocialProfile[];
  posts: SocialPost[];
  comments: SocialComment[];
  follows: FollowEdge[];
  friendRequests: FriendRequest[];
  friendships: Friendship[];
  blocks: BlockEdge[];
  bookmarks: BookmarkEdge[];
  groups: SocialGroup[];
  events: SocialEvent[];
  stories: Story[];
  conversations: Conversation[];
  messages: SocialMessage[];
  notifications: SocialNotification[];
  reports: SocialReport[];
  serverTime: string;
}

export type SocialAiAction =
  | 'grammar' | 'improve' | 'shorten' | 'expand' | 'ideas' | 'titles'
  | 'outline' | 'summary' | 'hashtags' | 'bio' | 'explain' | 'draft' | 'reply';

export interface SocialAiRequest {
  action: SocialAiAction;
  text?: string;
  topic?: string;
  tone?: 'professional' | 'friendly' | 'academic' | 'bold';
}

export interface SocialAiResponse {
  action: SocialAiAction;
  /** Human-readable result (corrected text, outline, explanation…). */
  text: string;
  /** Structured list for ideas/titles/hashtags actions. */
  items: string[];
  /** Grammar fixes applied, when action is `grammar`. */
  changes: string[];
  mode: 'ai' | 'local';
}
