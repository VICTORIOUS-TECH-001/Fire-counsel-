export type WorkspaceTab =
  | 'overview'
  | 'flashcards'
  | 'authors'
  | 'social'
  | 'library'
  | 'exams'
  | 'schedule'
  | 'results'
  | 'coach'
  | 'groups'
  | 'shared'
  | 'notifications'
  | 'settings';

export type AIProviderId = 'firecounsel' | 'victorious';

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  fullName: string;
  institution: string;
  academicLevel: string;
  avatarUrl?: string | null;
  role: 'student' | 'lecturer' | 'admin';
  faculty?: string;
  department?: string;
  bio?: string;
  headline?: string;
  studentNumber?: string;
  phone?: string | null;
  stateOfOrigin?: string | null;
  localGovernmentArea?: string | null;
  emailNotifications?: boolean;
  inAppNotifications?: boolean;
  createdAt?: string;
}

export interface SubjectRecord {
  id: string;
  code: string;
  name: string;
  jurisdiction: string;
  description: string;
}

export type SourceType =
  | 'topic'
  | 'subtopic'
  | 'case'
  | 'statute_section'
  | 'chapter'
  | 'document';

export interface KnowledgeSource {
  id: string;
  subjectId: string;
  parentId?: string | null;
  sourceType: SourceType;
  title: string;
  citation?: string | null;
  court?: string | null;
  year?: number | null;
  jurisdiction: string;
  contentFull: string;
  contentSummary: string;
  coverageCompleteness: 'full' | 'partial' | 'excerpt';
  verificationStatus: 'verified' | 'partial' | 'user_uploaded';
  visibility: 'public' | 'private' | 'shared';
  ownerId?: string | null;
  keywords: string[];
  createdAt: string;
}

export interface SourceSelectionInput {
  sourceId: string;
  sourceType: SourceType;
  label: string;
  assessmentFocus?: string;
}

export interface SourceCoveragePreview {
  coveragePercent: number;
  status: 'excellent' | 'adequate' | 'limited' | 'insufficient';
  totalPassages: number;
  selectedCount: number;
  warnings: string[];
  matchedSources: Array<{
    id: string;
    title: string;
    sourceType: SourceType;
    coverageCompleteness: string;
    verificationStatus: string;
    citation?: string | null;
  }>;
}

export type ExamStatus =
  | 'draft'
  | 'validating_sources'
  | 'generating'
  | 'awaiting_approval'
  | 'scheduled'
  | 'open'
  | 'in_progress'
  | 'submitted'
  | 'results_ready'
  | 'cancelled'
  | 'expired'
  | 'archived';

export type MarkingMode = 'database' | 'user_rubric' | 'combined' | 'ai_drafted';

export interface RubricCriterion {
  criterion: string;
  maxMarks: number;
  expectedPoints: string[];
  sourceReferences: string[];
}

export interface QuestionRubric {
  id: string;
  examId: string;
  questionId: string;
  version: number;
  maxMarks: number;
  criteria: RubricCriterion[];
  modelAnswerOutline: string;
  sourceReferences: string[];
  status: 'draft' | 'approved' | 'frozen';
  conflictFlags?: string[];
}

export interface ExamQuestion {
  id: string;
  examId: string;
  questionOrder: number;
  questionType: string;
  questionText: string;
  marks: number;
  expectedOutcomes: string[];
  sourceReferences: string[];
  rubric?: QuestionRubric;
}

export interface ExamRecord {
  id: string;
  ownerId: string;
  title: string;
  subjectId: string;
  subjectName?: string;
  academicLevel: string;
  jurisdiction: string;
  description: string;
  instructions: string;
  status: ExamStatus;
  durationMinutes: number;
  totalMarks: number;
  passMark: number;
  difficulty: 'introductory' | 'intermediate' | 'advanced' | 'mixed';
  questionFormats: string[];
  markingMode: MarkingMode;
  customRubricText?: string | null;
  customRubricFilename?: string | null;
  aiProviderPreference: AIProviderId;
  allowHints: boolean;
  randomizeQuestions: boolean;
  freeNavigation: boolean;
  scheduledStart?: string | null;
  availabilityEnd?: string | null;
  hallExamId?: string | null;
  selections: SourceSelectionInput[];
  questions: ExamQuestion[];
  coverageWarnings?: string[];
  latestAttempt?: ExamAttempt | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExamHallRecord {
  id: string;
  title: string;
  course: string;
  institution: string;
  examination_type: string;
  status: string;
  session_id?: string | null;
  session_status?: string | null;
  score?: number | null;
  total_marks: number;
  result_id?: string | null;
  result_status?: string | null;
  provider?: string;
  duration_minutes: number;
  question_count: number;
  workspace_exam_id?: string | null;
  /** True when the signed-in student owns (set) this paper; deleting it removes every take. */
  is_host?: boolean;
  /** True once writing actually started — a merely created paper is not history yet. */
  started?: boolean;
  synchronized?: boolean;
  created_at: string;
  submitted_at?: string | null;
  source?: 'exam_hall';
}

export type AttemptStatus =
  | 'not_started'
  | 'in_progress'
  | 'submitted'
  | 'transcription_pending'
  | 'grading_pending'
  | 'grading'
  | 'results_ready'
  | 'grading_failed'
  | 'reviewed';

export interface ExamAnswer {
  id: string;
  attemptId: string;
  questionId: string;
  answerText: string;
  flaggedForReview: boolean;
  answerRevision: number;
  savedAt: string;
}

export interface ExamAnswerFile {
  id: string;
  attemptId: string;
  questionId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  transcriptionText?: string | null;
  transcriptionConfidence?: number | null;
  lowConfidenceFlagged: boolean;
  createdAt: string;
}

export interface QuestionGradingResult {
  id: string;
  attemptId: string;
  questionId: string;
  awardedMarks: number;
  maximumMarks: number;
  confidence: number;
  reviewRequired: boolean;
  feedback: {
    criteriaScores: Array<{
      criterion: string;
      awarded: number;
      maxMarks: number;
      comment: string;
    }>;
    strengths: string[];
    missingPoints: string[];
    errors: string[];
    explanation: string;
    suggestedModelAnswer: string;
    citedAuthorities: string[];
    flaggedCitations: string[];
  };
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle?: string;
  subjectName?: string;
  studentId: string;
  status: AttemptStatus;
  startedAt?: string | null;
  deadlineAt?: string | null;
  submittedAt?: string | null;
  serverTime?: string;
  totalAwardedMarks?: number | null;
  totalMaxMarks?: number;
  percentage?: number | null;
  gradeLabel?: string | null;
  passed?: boolean | null;
  gradingError?: string | null;
  answers: ExamAnswer[];
  files: ExamAnswerFile[];
  gradingResults: QuestionGradingResult[];
  createdAt: string;
}

export type GroupRole = 'owner' | 'admin' | 'moderator' | 'member';

export interface ReadingGroup {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  subjectId?: string | null;
  subjectName?: string;
  topics: string[];
  institution: string;
  academicLevel: string;
  privacy: 'private' | 'discoverable';
  joinPolicy: 'invitation_only' | 'request' | 'open';
  rules: string;
  coverImage?: string | null;
  memberCount: number;
  myRole?: GroupRole | null;
  unreadCount?: number;
  createdAt: string;
}

export interface ReadingGroupMember {
  groupId: string;
  userId: string;
  fullName: string;
  username: string;
  institution: string;
  academicLevel: string;
  avatarUrl?: string;
  role: GroupRole;
  muted: boolean;
  joinedAt: string;
}

export interface ReadingGroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderRole?: GroupRole;
  body: string;
  replyToId?: string | null;
  attachmentSourceId?: string | null;
  attachmentTitle?: string | null;
  attachmentFileId?: string | null;
  attachmentFileName?: string | null;
  attachmentFileMimeType?: string | null;
  attachmentFileSizeBytes?: number | null;
  attachmentFileExpiresAt?: string | null;
  attachmentFileAvailable?: boolean;
  isAiAssistant: boolean;
  editedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
}

export interface ReadingGroupChatFileMeta {
  id: string;
  groupId: string;
  uploadedBy: string;
  uploadedByName: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: string;
  createdAt: string;
}

export interface ReadingGroupPost {
  id: string;
  groupId: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  pinned: boolean;
  sourceId?: string | null;
  sourceTitle?: string | null;
  createdAt: string;
  replies: Array<{
    id: string;
    authorId: string;
    authorName: string;
    body: string;
    createdAt: string;
  }>;
}

export interface ReadingGroupSharedMaterial {
  id: string;
  groupId: string;
  sourceId: string;
  title: string;
  sourceType: SourceType;
  citation?: string | null;
  sharedBy: string;
  sharedByName: string;
  description: string;
  createdAt: string;
}

export interface ReadingGroupEvent {
  id: string;
  groupId: string;
  title: string;
  description: string;
  eventType: 'reading_session' | 'revision' | 'group_exam';
  startsAt: string;
  examId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ReadingGroupTopic {
  id: string;
  groupId: string;
  title: string;
  targetDate?: string | null;
  completedByUsers: string[];
  createdBy: string;
  createdAt: string;
}

export interface ReadingGroupInvitation {
  id: string;
  groupId: string;
  token: string;
  inviteeEmail?: string | null;
  maxUses: number;
  usesCount: number;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
}

export interface ReadingGroupJoinRequest {
  id: string;
  groupId: string;
  userId: string;
  userName: string;
  userInstitution: string;
  message: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  targetType?: string | null;
  targetId?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
  userId: string;
  emailEnabled: boolean;
  examReminders: boolean;
  resultsReady: boolean;
  groupChatMode: 'immediate' | 'digest' | 'muted';
  groupDiscussions: boolean;
  sharedMaterials: boolean;
}

export interface DirectSharedMaterial {
  id: string;
  sourceId: string;
  title: string;
  sourceType: SourceType;
  citation?: string | null;
  ownerId: string;
  ownerName: string;
  recipientUserId: string;
  recipientName?: string;
  permission: 'read' | 'examine';
  note?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export interface SystemHealthStatus {
  databaseMode: 'neon_postgres' | 'preview_local';
  /** Whether this deployment can open a Google session at all. */
  signIn?: {
    databaseConnected: boolean;
    sessionSecretConfigured: boolean;
    ready: boolean;
    /** Variable names the deployment still needs; safe to show, never values. */
    missing?: Array<'DATABASE_URL' | 'SESSION_SECRET'>;
  };
  /** The Firebase project student ID tokens are checked against. */
  firebaseProjectId?: string;
  providers: {
    firecounsel?: boolean;
    victorious?: boolean;
    gemini: boolean;
    openaiCompatible: boolean;
    cloudflareWorkersAi: boolean;
  };
  ai?: {
    provider: string;
    configured: boolean;
    base_url: string;
    models: string[];
    key_name: string;
    single_key_unified: boolean;
    features: string[];
  };
  emailConfigured: boolean;
  realtimeMode: 'websocket' | 'polling';
  /** True only on a local server with sample data and no database. */
  sampleSignIn: boolean;
}

export interface StudyTask {
  id: string;
  title: string;
  dueOn: string | null;
  done: boolean;
}

/** What Fire Counsel knows about this student's learning, read from its own tables. */
export interface StudyOverview {
  memoryKeys: Array<{ key: string; label: string }>;
  memory: Array<{ key: string; label: string; value: string }>;
  mastery: Array<{ topic: string; course: string; score: number; samples: number; level: string }>;
  misconceptions: Array<{ id: string; topic: string; description: string; correction: string }>;
  reviews: Array<{ id: string; topic: string; prompt: string; answer: string; overdueDays: number }>;
  reviewLoad: { total: number; due: number; next7Days: number };
  recommendations: Array<{ id: string; title: string; reason: string; topic: string }>;
  tasks: StudyTask[];
  fireCounselResults: Array<{ id: string; title: string; course: string; status: string; score: number | null; totalMarks: number; date: string | null }>;
  allowance: {
    premium: boolean;
    paused: boolean;
    features: Array<{ key: string; label: string; limit: number | null; used: number }>;
  } | null;
}

export interface WorkspaceCopy {
  brandName: string;
  brandTagline: string;
  sidebarSlogan: string;
  searchPlaceholder: string;

  navOverview: string;
  navLibrary: string;
  navExams: string;
  navSchedule: string;
  navResults: string;
  navGroups: string;
  navShared: string;
  navNotifications: string;
  navSettings: string;

  overviewGreetingPrefix: string;
  overviewSubtitle: string;
  quickActionCreateExamTitle: string;
  quickActionCreateExamSubtitle: string;
  quickActionJoinGroupTitle: string;
  quickActionJoinGroupSubtitle: string;
  quickActionBrowseLibraryTitle: string;
  quickActionBrowseLibrarySubtitle: string;
  quickActionViewScheduleTitle: string;
  quickActionViewScheduleSubtitle: string;

  examCentreHeading: string;
  examCentreSubtitle: string;
  examDefaultInstructions: string;
  learningProgressHeading: string;
  learningProgressSubtext: string;
  motivationHeading: string;
  motivationBody: string;

  readingGroupsHeading: string;
  readingGroupsSubtitle: string;
  recentActivityHeading: string;
  stayUpdatedHeading: string;
  stayUpdatedBody: string;
  stayUpdatedButton: string;

  libraryHeading: string;
  librarySubtitle: string;
  scheduleHeading: string;
  scheduleSubtitle: string;
  resultsHeading: string;
  resultsSubtitle: string;
  sharedHeading: string;
  sharedSubtitle: string;
  notificationsHeading: string;
  notificationsSubtitle: string;
  settingsHeading: string;
  settingsSubtitle: string;
}

export interface WorkspaceSettingsConfig {
  allowStudentUploads: boolean;
  allowDirectSharing: boolean;
  allowReadingGroupCreation: boolean;
  allowGroupAiAssistant: boolean;
  defaultExamDurationMinutes: number;
  defaultPassMark: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementEnabled: boolean;
  announcementBanner: string;
}

export interface WorkspaceAiSetup {
  defaultProvider: AIProviderId;
  fallbackOrder: Array<Exclude<AIProviderId, 'auto'>>;
  enabledProviders: {
    firecounsel: boolean;
    gemini: boolean;
    openai: boolean;
    cloudflare: boolean;
  };
  models: {
    gemini: string;
    openai: string;
    openaiBaseUrl: string;
    cloudflare: string;
  };
  temperature: number;
  systemPrompts: {
    examGeneration: string;
    marking: string;
    transcription: string;
    groupAssistant: string;
  };
}

export interface PublishedWorkspaceConfig {
  copy: WorkspaceCopy;
  workspace: WorkspaceSettingsConfig;
  ai: WorkspaceAiSetup;
}

export interface PublicWorkspaceConfig {
  version: number;
  publishedAt: string | null;
  copy: WorkspaceCopy;
  workspace: WorkspaceSettingsConfig;
}

export interface AdminWorkspaceConfigBundle {
  version: number;
  publishedAt: string | null;
  updatedAt: string;
  published: PublishedWorkspaceConfig;
  draft: PublishedWorkspaceConfig;
}

export interface AdminAuditLogRecord {
  id: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

