// Fire Counsel Study Coach / Tutor API client.
// Talks to the single Fire Counsel Express backend (/api/v1/coach, /api/v1/storage)
// using the student-workspace's existing shared Firebase session. Files live in
// Cloudflare R2; all metadata lives in Neon PostgreSQL.
import { apiFetch } from '../../lib/api.ts';
import type {
  AdminPayout,
  Answer,
  CallType,
  CoachingSession,
  MessageType,
  OnlineStatus,
  PaymentRecord,
  Question,
  SessionMessage,
  StudyMaterial,
  StudyMaterialBody,
  Subscription,
  TutorApplication,
  TutorProfile,
  UserPrivate,
  UserRole,
  VerificationStatus,
  VoteRecord,
} from '../types';
import type { CoachUser as User } from '../types';

const BASE = '/api/v1/coach';

export interface CoachBootstrap {
  questions: Question[];
  tutors: TutorProfile[];
  materials: StudyMaterial[];
  presence: Record<string, OnlineStatus>;
}

export interface CoachMe {
  profile: UserPrivate;
  sessions: CoachingSession[];
  payments: PaymentRecord[];
  votes: Record<string, VoteRecord>;
  subscriptions: Subscription[];
  tutorApplication: TutorApplication | null;
}

export async function fetchBootstrap(): Promise<CoachBootstrap> {
  return apiFetch<CoachBootstrap>(`${BASE}/bootstrap`);
}

export async function fetchPresence(): Promise<{ tutors: { tutorId: string; status: OnlineStatus }[] }> {
  return apiFetch(`${BASE}/presence`);
}

export async function getMe(): Promise<CoachMe> {
  return apiFetch<CoachMe>(`${BASE}/me`);
}

/**
 * Uploads a file to Fire Counsel's Cloudflare R2 storage through the signed
 * upload-url -> direct PUT -> complete flow. Metadata is recorded in Neon's
 * storage_objects table. Returns either the public R2 URL or `r2:<objectId>`
 * (resolved on read to a short-lived signed download URL for private files).
 */
export async function uploadCoachFile(
  file: File,
  category: 'coach_post_image' | 'coach_tutor_document' | 'coach_study_attachment'
): Promise<string> {
  const init = await apiFetch<{
    objectId: string;
    objectKey: string;
    uploadUrl: string;
    visibility: string;
  }>('/api/v1/storage/upload-url', {
    method: 'POST',
    body: JSON.stringify({
      category,
      originalFilename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      relatedEntityType: 'coach'
    }),
  });

  const put = await fetch(init.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!put.ok) throw new Error('Could not upload file to R2 storage.');

  const completed = await apiFetch<{ publicUrl: string | null }>('/api/v1/storage/complete', {
    method: 'POST',
    body: JSON.stringify({ objectId: init.objectId }),
  });
  return completed.publicUrl || `r2:${init.objectId}`;
}

export async function ensureUserProfile(user: User): Promise<UserPrivate> {
  const data = await getMe();
  return data.profile;
}

export async function updateUserProfile(
  uid: string,
  patch: {
    displayName: string;
    role: UserRole;
    institution: string;
    bio: string;
    photoURL?: string;
  }
): Promise<void> {
  await apiFetch(`${BASE}/me`, { method: 'PUT', body: JSON.stringify(patch) });
  void uid;
}

export async function fetchQuestions(topic?: string): Promise<Question[]> {
  const query = topic ? `?topic=${encodeURIComponent(topic)}` : '';
  const res = await apiFetch<{ questions: Question[] }>(`${BASE}/questions${query}`);
  return res.questions || [];
}

export async function createQuestion(
  user: User,
  displayName: string,
  input: { topic: string; title: string; body: string; tags: string[]; imageUrl?: string }
): Promise<string> {
  const res = await apiFetch<{ id: string }>(`${BASE}/questions`, {
    method: 'POST',
    body: JSON.stringify({ ...input, displayName }),
  });
  return res.id;
}

export async function repostQuestion(questionId: string, currentCount: number): Promise<number> {
  const res = await apiFetch<{ repostCount: number }>(`${BASE}/questions/${encodeURIComponent(questionId)}/repost`, {
    method: 'POST',
  });
  return res.repostCount ?? currentCount + 1;
}

export async function fetchAnswers(questionId: string): Promise<Answer[]> {
  const res = await apiFetch<{ answers: Answer[] }>(
    `${BASE}/questions/${encodeURIComponent(questionId)}/answers`
  );
  return res.answers || [];
}

export async function createAnswer(
  user: User,
  displayName: string,
  role: UserRole,
  question: Question,
  body: string,
  parentAnswerId = ''
): Promise<string> {
  const res = await apiFetch<{ id: string }>(
    `${BASE}/questions/${encodeURIComponent(question.id)}/answers`,
    {
      method: 'POST',
      body: JSON.stringify({ displayName, role, body, parentAnswerId }),
    }
  );
  return res.id;
}

export async function acceptAnswer(
  question: Question,
  answerId: string,
  previousAcceptedId: string
): Promise<void> {
  await apiFetch(`${BASE}/answers/${encodeURIComponent(answerId)}/accept`, {
    method: 'PATCH',
    body: JSON.stringify({ questionId: question.id, previousAcceptedId }),
  });
}

export async function fetchUserVotes(uid: string): Promise<Record<string, VoteRecord>> {
  void uid;
  const data = await getMe();
  return data.votes || {};
}

export async function castVote(
  uid: string,
  targetType: 'question' | 'answer',
  targetId: string,
  questionId: string,
  currentValue: 1 | -1 | 0,
  desiredValue: 1 | -1,
  currentCount: number
): Promise<{ nextVote: 1 | -1 | 0; nextCount: number }> {
  void uid;
  try {
    return await apiFetch<{ nextVote: 1 | -1 | 0; nextCount: number }>(`${BASE}/votes`, {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId, questionId, desiredValue, currentValue, currentCount }),
    });
  } catch {
    return { nextVote: currentValue, nextCount: currentCount };
  }
}

export async function fetchTutors(): Promise<TutorProfile[]> {
  const res = await apiFetch<{ tutors: TutorProfile[] }>(`${BASE}/tutors`);
  return res.tutors || [];
}

export async function fetchMyTutorApplication(uid: string): Promise<TutorApplication | null> {
  const res = await apiFetch<{ application: TutorApplication | null }>(
    `${BASE}/tutors/${encodeURIComponent(uid)}/application`
  );
  return res.application;
}

export async function fetchAllTutorApplications(): Promise<TutorApplication[]> {
  const res = await apiFetch<{ applications: TutorApplication[] }>(`${BASE}/applications`);
  return res.applications || [];
}

export async function submitTutorApplication(
  user: User,
  input: {
    displayName: string;
    headline: string;
    bio: string;
    location: string;
    university: string;
    degreeSummary: string;
    gpaOrClass: string;
    barOrLicense: string;
    topics: string[];
    subscriptionFee: number;
    onlineStatus: OnlineStatus;
    cvUrl: string;
    cvFileName: string;
    transcriptUrl: string;
    transcriptFileName: string;
    qualificationDocUrl: string;
    qualificationDocName: string;
  }
): Promise<void> {
  await apiFetch(`${BASE}/tutor-applications`, { method: 'POST', body: JSON.stringify(input) });
}

export async function reviewTutorApplication(
  tutorId: string,
  status: VerificationStatus,
  adminNotes: string
): Promise<void> {
  await apiFetch(`${BASE}/tutor-applications/${encodeURIComponent(tutorId)}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ status, adminNotes }),
  });
}

export async function setTutorOnlineStatus(tutorId: string, status: OnlineStatus): Promise<void> {
  await apiFetch(`${BASE}/tutors/${encodeURIComponent(tutorId)}/presence`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function fetchTutorStudyMaterials(tutorId: string): Promise<StudyMaterial[]> {
  return (await fetchAllStudyMaterials()).filter((material) => material.tutorId === tutorId);
}

export async function fetchAllStudyMaterials(): Promise<StudyMaterial[]> {
  const res = await apiFetch<{ materials: StudyMaterial[] }>(`${BASE}/materials`);
  return res.materials || [];
}

export async function fetchStudyMaterialContent(materialId: string): Promise<StudyMaterialBody | null> {
  const res = await apiFetch<{ material: StudyMaterialBody | null }>(
    `${BASE}/materials/${encodeURIComponent(materialId)}`
  );
  return res.material;
}

export async function createStudyMaterial(
  user: User,
  tutorName: string,
  currentMaterialsCount: number,
  input: {
    topic: string;
    title: string;
    summary: string;
    content: string;
    isSubscriberOnly: boolean;
    attachmentUrl?: string;
    attachmentName?: string;
  }
): Promise<string> {
  void currentMaterialsCount;
  const res = await apiFetch<{ id: string }>(`${BASE}/materials`, {
    method: 'POST',
    body: JSON.stringify({ ...input, tutorName }),
  });
  return res.id;
}

export async function deleteStudyMaterial(
  user: User,
  materialId: string,
  currentMaterialsCount: number
): Promise<void> {
  void currentMaterialsCount;
  await apiFetch(`${BASE}/materials/${encodeURIComponent(materialId)}`, { method: 'DELETE' });
}

export async function fetchMySubscriptions(studentId: string): Promise<Subscription[]> {
  void studentId;
  const data = await getMe();
  return data.subscriptions || [];
}

export async function subscribeToTutor(
  student: User,
  studentName: string,
  tutor: TutorProfile,
  payment: {
    amount: number;
    paymentMode: 'free' | 'stripe' | 'escrow_test';
    receiptRef: string;
    signature: string;
  }
): Promise<void> {
  await apiFetch(`${BASE}/subscriptions`, {
    method: 'POST',
    body: JSON.stringify({
      studentName,
      tutorId: tutor.tutorId,
      tutorName: tutor.displayName,
      ...payment,
    }),
  });
}

export async function cancelTutorSubscription(studentId: string, tutor: TutorProfile): Promise<void> {
  await apiFetch(`${BASE}/subscriptions/${encodeURIComponent(tutor.tutorId)}`, { method: 'DELETE' });
  void studentId;
}

export async function fetchAdminPayouts(tutorId?: string): Promise<AdminPayout[]> {
  const query = tutorId ? `?tutorId=${encodeURIComponent(tutorId)}` : '';
  const res = await apiFetch<{ payouts: AdminPayout[] }>(`${BASE}/payouts${query}`);
  return res.payouts || [];
}

export async function issueAdminPayout(
  adminEmail: string,
  tutor: TutorProfile,
  input: { amount: number; note: string; progressSummary: string }
): Promise<AdminPayout> {
  const signed = await apiFetch<{ verified?: boolean; payoutRef?: string; signature?: string; amount?: number }>(
    `${BASE}/sign-payout`,
    {
      method: 'POST',
      body: JSON.stringify({ tutorId: tutor.tutorId, adminEmail, amount: input.amount }),
    }
  );
  if (!signed.verified || !signed.payoutRef || !signed.signature || !signed.amount) {
    throw new Error('Could not sign admin payout.');
  }
  const res = await apiFetch<{ payout: AdminPayout }>(`${BASE}/payouts`, {
    method: 'POST',
    body: JSON.stringify({
      tutorId: tutor.tutorId,
      amount: signed.amount,
      payoutRef: signed.payoutRef,
      signature: signed.signature,
      note: input.note,
      progressSummary: input.progressSummary,
    }),
  });
  return res.payout;
}

export async function startCoachingSession(
  student: User,
  studentName: string,
  tutor: TutorProfile,
  options: { topic: string; callType: CallType; questionId?: string; questionTitle?: string }
): Promise<string> {
  const res = await apiFetch<{ id: string }>(`${BASE}/sessions`, {
    method: 'POST',
    body: JSON.stringify({
      studentName,
      tutorId: tutor.tutorId,
      topic: options.topic,
      callType: options.callType,
      questionId: options.questionId,
      questionTitle: options.questionTitle,
    }),
  });
  return res.id;
}

export async function fetchUserSessions(uid: string): Promise<CoachingSession[]> {
  void uid;
  const data = await getMe();
  return data.sessions || [];
}

export async function fetchSessionMessages(sessionId: string): Promise<SessionMessage[]> {
  const res = await apiFetch<{ messages: SessionMessage[] }>(
    `${BASE}/sessions/${encodeURIComponent(sessionId)}/messages`
  );
  return res.messages || [];
}

export async function sendSessionMessage(
  sessionId: string,
  senderId: string,
  senderName: string,
  senderRole: UserRole,
  type: MessageType,
  body: string,
  amount = 0
): Promise<string> {
  void senderId;
  const res = await apiFetch<{ id: string }>(
    `${BASE}/sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ senderName, senderRole, type, body, amount }),
    }
  );
  return res.id;
}

export async function proposeBargain(
  session: CoachingSession,
  userId: string,
  userName: string,
  role: UserRole,
  amount: number,
  note: string
): Promise<void> {
  void userId;
  await bargainAction(session.id, 'propose', { amount, note, userName, role });
}

export async function acceptBargain(
  session: CoachingSession,
  userId: string,
  userName: string,
  role: UserRole
): Promise<void> {
  void userId;
  await bargainAction(session.id, 'accept', { amount: session.bargainAmount, userName, role });
}

export async function declineBargain(
  session: CoachingSession,
  userId: string,
  userName: string,
  role: UserRole
): Promise<void> {
  void userId;
  await bargainAction(session.id, 'decline', { userName, role });
}

async function bargainAction(
  sessionId: string,
  action: 'propose' | 'accept' | 'decline',
  extra: Record<string, unknown>
): Promise<void> {
  await apiFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/bargain`, {
    method: 'PATCH',
    body: JSON.stringify({ action, ...extra }),
  });
}

export async function updateSessionCallState(
  sessionId: string,
  callType: CallType,
  callActive: boolean
): Promise<void> {
  await apiFetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/call`, {
    method: 'PATCH',
    body: JSON.stringify({ callType, callActive }),
  });
}

export async function submitStudentCommentAndRating(
  session: CoachingSession,
  userId: string,
  userName: string,
  comment: string,
  rating: number
): Promise<void> {
  void userId;
  await apiFetch(`${BASE}/sessions/${encodeURIComponent(session.id)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ kind: 'student', comment, rating, senderName: userName }),
  });
}

export async function submitTutorFeedback(
  session: CoachingSession,
  userId: string,
  userName: string,
  feedback: string,
  markCompleted: boolean
): Promise<void> {
  void userId;
  await apiFetch(`${BASE}/sessions/${encodeURIComponent(session.id)}/feedback`, {
    method: 'POST',
    body: JSON.stringify({ kind: 'tutor', comment: feedback, markCompleted, senderName: userName }),
  });
}

export async function fetchUserPayments(uid: string): Promise<PaymentRecord[]> {
  void uid;
  const data = await getMe();
  return data.payments || [];
}

export async function seedSampleCommunityData(user: User, displayName: string): Promise<void> {
  const existing = await fetchQuestions();
  if (existing.length > 0) return;

  const sampleQuestions = [
    {
      topic: 'Contract Law',
      title: 'Offer vs. invitation to treat: the Boots Cash Chemists rule explained cleanly',
      body: 'I keep confusing Pharmaceutical Society v Boots Cash Chemists with Carlill v Carbolic Smoke Ball Co. Always ask whether the seller intends to be bound immediately upon acceptance — shop displays invite offers, while unilateral ads backed by deposits create binding offers.',
      tags: ['contract', 'offer', 'case-law'],
      imageUrl: '/src/assets/images/law_library_contract_1798837129333.jpg',
    },
    {
      topic: 'Constitutional Law',
      title: 'How our moot team prepares oral rebuttals in under 15 minutes before facing the bench',
      body: 'Always headline your direct answer in one crisp sentence before citing authority. Here is our mock courtroom session preparing submissions on judicial review and Wednesbury unreasonableness.',
      tags: ['moot-court', 'public-law', 'advocacy'],
      imageUrl: '/src/assets/images/moot_court_debate_1798837129189.jpg',
    },
    {
      topic: 'General law knowledge',
      title: 'Teaching one case aloud in a 4-person study group beats re-reading highlights alone',
      body: 'Pick one landmark case per person and summarize facts, issue, ratio, and critique in three minutes with laptops closed. Comment below if you want to pair up or invite an online tutor for a Fire Counsel call.',
      tags: ['study-tips', 'community', 'revision'],
      imageUrl: '/src/assets/images/study_group_campus_1798837128910.jpg',
    },
    {
      topic: 'Tort Law',
      title: 'Bring a rough IRAC outline to your live coaching call so every minute builds exam marks',
      body: 'Whether walking through Caparo v Dickman, causation, or remoteness in Wagon Mound, send your outline in chat first for a free first-contact session, then subscribe to your tutor for full study guides.',
      tags: ['tort', 'coaching', 'irac'],
      imageUrl: '/src/assets/images/tutor_video_coaching_1798837129318.jpg',
    },
    {
      topic: 'Evidence & Procedure',
      title: 'One-page case brief layout for memorizing facts, ratio, and obiter under exam pressure',
      body: 'Five tight lines per case: Facts, Issue, Holding, Key Analysis, and Critique. Color-tabbing jurisdiction, duty of care, and precedent cuts revision time in half.',
      tags: ['case-briefs', 'evidence', 'exams'],
      imageUrl: '/src/assets/images/exam_notes_desk_1798837131334.jpg',
    },
  ];

  for (const item of sampleQuestions) {
    await createQuestion(user, displayName, item);
  }
}

export type { SessionMessage };
