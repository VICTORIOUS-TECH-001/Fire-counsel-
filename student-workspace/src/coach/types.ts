// Shared with Fire Counsel's single student-workspace session: no separate
// sign-in screen or auth gate. `admin` comes from the verified backend token.
export interface CoachUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  emailVerified?: boolean;
  admin?: boolean;
}

/** Timestamps are ISO-8601 strings stored in Neon PostgreSQL. */
export type Timestamp = string | null;

export const ADMIN_EMAIL = 'mmakahillary12@gmail.com';

export type UserRole = 'student' | 'tutor';
export type OnlineStatus = 'online' | 'in_call' | 'offline';
export type VerificationStatus = 'pending' | 'approved' | 'rejected';
export type QuestionStatus = 'open' | 'answered' | 'resolved';
export type SessionStatus =
  | 'open'
  | 'bargaining'
  | 'agreed'
  | 'paid'
  | 'completed'
  | 'cancelled';
export type CallType = 'chat' | 'voice' | 'video';
export type PaymentMode = 'none' | 'stripe' | 'escrow_test';
export type MessageType =
  | 'text'
  | 'bargain_offer'
  | 'bargain_accept'
  | 'bargain_decline'
  | 'payment_receipt'
  | 'feedback'
  | 'call_event';

export const STUDY_TOPICS = [
  'General law knowledge',
  'Contract Law',
  'Constitutional Law',
  'Criminal Law',
  'Tort Law',
  'Equity & Trusts',
  'Evidence & Procedure',
  'Property Law',
  'Company Law',
  'Computer Science',
  'Mathematics',
  'Economics',
  'Medicine & Health',
  'General Studies',
] as const;

export interface UserPrivate {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  institution?: string;
  bio?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TutorProfile {
  tutorId: string;
  displayName: string;
  photoURL: string;
  headline: string;
  bio: string;
  location?: string;
  university?: string;
  degreeSummary?: string;
  topics: string[];
  baseRate: number;
  subscriptionFee?: number;
  currency: 'USD';
  onlineStatus: OnlineStatus;
  verificationStatus?: VerificationStatus;
  studentsAttending: number;
  subscribersCount?: number;
  materialsCount?: number;
  ratingSum: number;
  ratingCount: number;
  completedSessions: number;
  totalPayouts?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TutorApplication {
  tutorId: string;
  applicantName: string;
  applicantEmail: string;
  applicantPhoto: string;
  headline: string;
  bio: string;
  location: string;
  university: string;
  degreeSummary: string;
  gpaOrClass: string;
  barOrLicense: string;
  topics: string[];
  subscriptionFee: number;
  cvUrl: string;
  cvFileName: string;
  transcriptUrl: string;
  transcriptFileName: string;
  qualificationDocUrl: string;
  qualificationDocName: string;
  status: VerificationStatus;
  adminNotes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudyMaterial {
  id: string;
  tutorId: string;
  tutorName: string;
  topic: string;
  title: string;
  summary: string;
  isSubscriberOnly: boolean;
  hasAttachment: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudyMaterialBody {
  tutorId: string;
  isSubscriberOnly: boolean;
  content: string;
  attachmentUrl: string;
  attachmentName: string;
  updatedAt?: Timestamp;
}

export interface Subscription {
  id: string;
  studentId: string;
  studentName: string;
  tutorId: string;
  tutorName: string;
  amount: number;
  currency: 'USD';
  status: 'active' | 'cancelled';
  paymentMode: 'free' | 'stripe' | 'escrow_test';
  receiptRef: string;
  signature: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminPayout {
  id: string;
  tutorId: string;
  tutorName: string;
  adminEmail: string;
  amount: number;
  currency: 'USD';
  progressSummary: string;
  note: string;
  payoutRef: string;
  signature: string;
  status: 'paid';
  createdAt?: Timestamp;
}

export interface Question {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  topic: string;
  title: string;
  body: string;
  tags: string[];
  imageUrl?: string;
  repostCount?: number;
  voteCount: number;
  answerCount: number;
  acceptedAnswerId: string;
  status: QuestionStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  isFeaturedStarter?: boolean;
}

export interface Answer {
  id: string;
  questionId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  authorRole: UserRole;
  body: string;
  voteCount: number;
  isAccepted: boolean;
  parentAnswerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CoachingSession {
  id: string;
  studentId: string;
  studentName: string;
  studentPhoto: string;
  tutorId: string;
  tutorName: string;
  tutorPhoto: string;
  topic: string;
  questionId: string;
  questionTitle: string;
  status: SessionStatus;
  callType: CallType;
  callActive: boolean;
  bargainAmount: number;
  bargainCurrency: 'USD';
  bargainProposedBy: string;
  agreedAmount: number;
  paymentStatus: 'unpaid' | 'paid';
  paymentRef: string;
  paymentMode: PaymentMode;
  studentComment: string;
  tutorFeedback: string;
  studentRating: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SessionMessage {
  id: string;
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  type: MessageType;
  body: string;
  amount: number;
  createdAt?: Timestamp;
}

export interface PaymentRecord {
  id: string;
  sessionId: string;
  studentId: string;
  tutorId: string;
  amount: number;
  currency: 'USD';
  status: 'completed';
  paymentMode: 'stripe' | 'escrow_test';
  receiptRef: string;
  signature: string;
  createdAt?: Timestamp;
}

export interface VoteRecord {
  id: string;
  userId: string;
  targetType: 'question' | 'answer';
  targetId: string;
  questionId: string;
  value: 1 | -1;
}

export function getTutorAverageRating(tutor: TutorProfile): number {
  if (!tutor.ratingCount || tutor.ratingCount <= 0) return 0;
  return tutor.ratingSum / tutor.ratingCount;
}

export function getTutorSubscriptionFee(tutor: TutorProfile): number {
  if (typeof tutor.subscriptionFee === 'number') return tutor.subscriptionFee;
  return tutor.baseRate || 0;
}

export function formatCompactCount(num: number): string {
  if (Math.abs(num) >= 1000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(num) >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(num);
}

export function formatRelativeTime(ts?: Timestamp | null): string {
  if (!ts) return 'Just now';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function rankTutors(
  tutors: TutorProfile[],
  livePresence: Record<string, OnlineStatus>
): TutorProfile[] {
  const statusWeight = (status: OnlineStatus): number => {
    if (status === 'online') return 3;
    if (status === 'in_call') return 2;
    return 1;
  };
  return [...tutors]
    .map((t) => ({
      ...t,
      onlineStatus: livePresence[t.tutorId] ?? t.onlineStatus,
    }))
    .sort((a, b) => {
      const statusDiff = statusWeight(b.onlineStatus) - statusWeight(a.onlineStatus);
      if (statusDiff !== 0) return statusDiff;
      const aVerified = a.verificationStatus === 'approved' ? 1 : 0;
      const bVerified = b.verificationStatus === 'approved' ? 1 : 0;
      if (bVerified !== aVerified) return bVerified - aVerified;
      const attendingDiff =
        b.studentsAttending + (b.subscribersCount || 0) - (a.studentsAttending + (a.subscribersCount || 0));
      if (attendingDiff !== 0) return attendingDiff;
      return getTutorAverageRating(b) - getTutorAverageRating(a);
    });
}
