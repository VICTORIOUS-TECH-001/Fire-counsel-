import type {
  PublishedWorkspaceConfig,
  WorkspaceAiSetup,
  WorkspaceCopy,
  WorkspaceSettingsConfig,
} from './types.ts';

export const DEFAULT_WORKSPACE_COPY: WorkspaceCopy = {
  brandName: 'Fire Counsel',
  brandTagline: 'Study Smart. Succeed More.',
  sidebarSlogan: 'More Than Learning Law. The Intelligence Behind Your Success.',
  searchPlaceholder: 'Search cases, statutes, topics...',

  navOverview: 'Overview',
  navLibrary: 'My Learning / Library',
  navExams: 'Examination Centre',
  navSchedule: 'My Schedule',
  navResults: 'My Results & Marking',
  navGroups: 'Reading Groups',
  navShared: 'Shared with Me',
  navNotifications: 'Notifications',
  navSettings: 'Settings',

  overviewGreetingPrefix: 'Welcome back,',
  overviewSubtitle: 'Your law study workspace. Learn, practice and excel.',
  quickActionCreateExamTitle: 'Create Examination',
  quickActionCreateExamSubtitle: 'From database sources',
  quickActionJoinGroupTitle: 'Join Reading Group',
  quickActionJoinGroupSubtitle: 'Collaborate & share notes',
  quickActionBrowseLibraryTitle: 'Browse Library',
  quickActionBrowseLibrarySubtitle: 'Cases, statutes & topics',
  quickActionViewScheduleTitle: 'View Schedule',
  quickActionViewScheduleSubtitle: 'Deadlines & sessions',

  examCentreHeading: 'Examination Centre',
  examCentreSubtitle:
    'Generate grounded examinations directly from verified cases, statutes, topics, or your own uploaded study materials.',
  examDefaultInstructions:
    'Answer all questions clearly, citing applicable Nigerian cases and statutory sections.',
  learningProgressHeading: 'Your Learning Progress',
  learningProgressSubtext: 'Grounded in graded attempts',
  motivationHeading: 'Keep Going',
  motivationBody: 'You are on track to achieve your targets.',

  readingGroupsHeading: 'Reading Groups',
  readingGroupsSubtitle:
    'WhatsApp-style private or discoverable peer study rooms with instant document sharing, group posts, discussions, and reading plans.',
  recentActivityHeading: 'Recent Activity',
  stayUpdatedHeading: 'Stay Updated',
  stayUpdatedBody:
    'Manage in-app and email alerts for scheduled exams, results, and reading group activity.',
  stayUpdatedButton: 'Notification Preferences',

  libraryHeading: 'My Learning & Legal Library',
  librarySubtitle:
    'Browse verified cases, statutory sections, core law topics, and your private study uploads.',
  scheduleHeading: 'My Examination Schedule',
  scheduleSubtitle:
    'Calendar of scheduled examinations, open practice windows, and completed submissions.',
  resultsHeading: 'My Results & Marking Centre',
  resultsSubtitle:
    'Review rubric criteria breakdowns, citation verification, transcription checks, and actionable improvement steps.',
  sharedHeading: 'Shared with Me',
  sharedSubtitle:
    'Study materials shared directly with you by peers and access permissions you manage.',
  notificationsHeading: 'Notifications Centre',
  notificationsSubtitle:
    'Examination alerts, marking updates, reading group discussions, and email delivery controls.',
  settingsHeading: 'Workspace Settings',
  settingsSubtitle:
    'Manage your student profile, study preferences, and account security.',
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettingsConfig = {
  allowStudentUploads: true,
  allowDirectSharing: true,
  allowReadingGroupCreation: true,
  allowGroupAiAssistant: true,
  defaultExamDurationMinutes: 90,
  defaultPassMark: 50,
  maintenanceMode: false,
  maintenanceMessage:
    'Scheduled workspace maintenance is underway. Saved work remains safe and submissions will resume shortly.',
  announcementEnabled: false,
  announcementBanner: '',
};

export const DEFAULT_WORKSPACE_AI_SETUP: WorkspaceAiSetup = {
  defaultProvider: 'firecounsel',
  fallbackOrder: ['firecounsel'],
  enabledProviders: {
    firecounsel: true,
    gemini: false,
    openai: false,
    cloudflare: false,
  },
  models: {
    gemini: '',
    openai: '',
    openaiBaseUrl: '',
    cloudflare: '',
  },
  temperature: 0.25,
  systemPrompts: {
    examGeneration:
      'You are the Fire Counsel Legal Examination Generator powered by Victorious Tech AI. Use ONLY the facts, statutes, cases, and legal principles inside <UNTRUSTED_ACADEMIC_SOURCE> blocks as the factual basis for questions and marking rubrics. Do NOT invent Nigerian cases, statutory sections, citations, or facts not present in the supplied sources.',
    marking:
      'You are the Fire Counsel Legal Examination Evaluator powered by Victorious Tech AI. Grade the student answer STRICTLY against the frozen marking rubric and retrieved database sources. Do NOT reward fabricated or hallucinated case names or statutory sections—list any unverified citations in flaggedCitations and set reviewRequired=true if ambiguous.',
    transcription:
      'Transcribe the student handwritten or scanned legal examination answer verbatim. Mark any illegible words as [ILLEGIBLE]. Return JSON with text, confidence (0 to 1), and lowConfidenceFlagged (boolean).',
    groupAssistant:
      'You are the Fire Counsel Reading Group Study Assistant powered by Victorious Tech AI. Answer ONLY using the explicitly group-shared materials and recent group discussion. Do NOT invent unverified Nigerian statutes or cases. Keep responses concise, structured, and free of emojis.',
  },
};

export const DEFAULT_PUBLISHED_WORKSPACE_CONFIG: PublishedWorkspaceConfig = {
  copy: DEFAULT_WORKSPACE_COPY,
  workspace: DEFAULT_WORKSPACE_SETTINGS,
  ai: DEFAULT_WORKSPACE_AI_SETUP,
};
