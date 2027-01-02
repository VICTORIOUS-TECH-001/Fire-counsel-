import React, { useEffect, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  GraduationCap,
  Heart,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  Share2,
  ShieldCheck,
  Star,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import {
  fetchStudyMaterialContent,
  fetchTutorStudyMaterials,
  subscribeToTutor,
  cancelTutorSubscription,
} from '../lib/coachApi';
import {
  ADMIN_EMAIL,
  formatRelativeTime,
  getTutorAverageRating,
  getTutorSubscriptionFee,
  type CallType,
  type StudyMaterial,
  type StudyMaterialBody,
  type Subscription,
  type TutorApplication,
  type TutorProfile,
} from '../types';

interface ExpertProfileViewProps {
  tutor: TutorProfile;
  user: User | null;
  displayName: string;
  mySubscriptions: Subscription[];
  adminApplication?: TutorApplication | null;
  onBack: () => void;
  onSignIn: () => void;
  onStartSession: (tutor: TutorProfile, callType: CallType, topic: string) => void;
  onSubscriptionChanged: () => Promise<void>;
  onShareProfile: (tutor: TutorProfile) => void;
  onEditOwnProfile: () => void;
}

export function ExpertProfileView({
  tutor,
  user,
  displayName,
  mySubscriptions,
  adminApplication,
  onBack,
  onSignIn,
  onStartSession,
  onSubscriptionChanged,
  onShareProfile,
  onEditOwnProfile,
}: ExpertProfileViewProps) {
  const [bioExpanded, setBioExpanded] = useState(false);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [loadingMaterials, setLoadingMaterials] = useState(true);
  const [expandedMaterialId, setExpandedMaterialId] = useState<string | null>(null);
  const [materialBodies, setMaterialBodies] = useState<Record<string, StudyMaterialBody>>({});
  const [loadingBodyId, setLoadingBodyId] = useState<string | null>(null);
  const [callMenuOpen, setCallMenuOpen] = useState(false);

  // Subscription checkout state
  const [subBusy, setSubBusy] = useState(false);
  const [subError, setSubError] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutToken, setCheckoutToken] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  const [cardLast4, setCardLast4] = useState('4242');

  const isSelf = Boolean(user && user.uid === tutor.tutorId);
  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
  const activeSub = mySubscriptions.find(
    (s) => s.tutorId === tutor.tutorId && s.status === 'active'
  );
  const isSubscribed = Boolean(activeSub);
  const subFee = getTutorSubscriptionFee(tutor);
  const avgRating = getTutorAverageRating(tutor);
  const isVerified = tutor.verificationStatus === 'approved';

  useEffect(() => {
    let cancelled = false;
    setLoadingMaterials(true);
    fetchTutorStudyMaterials(tutor.tutorId)
      .then((list) => {
        if (!cancelled) setMaterials(list);
      })
      .catch(() => {
        if (!cancelled) setMaterials([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingMaterials(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tutor.tutorId]);

  async function handleOpenMaterial(mat: StudyMaterial) {
    if (expandedMaterialId === mat.id) {
      setExpandedMaterialId(null);
      return;
    }

    const canAccess = !mat.isSubscriberOnly || isSubscribed || isSelf || isAdmin;
    if (!canAccess) {
      setSubError(`Subscribe to ${tutor.displayName} to unlock "${mat.title}".`);
      setExpandedMaterialId(mat.id);
      return;
    }

    setExpandedMaterialId(mat.id);
    if (materialBodies[mat.id]) return;

    setLoadingBodyId(mat.id);
    try {
      const body = await fetchStudyMaterialContent(mat.id);
      if (body) {
        setMaterialBodies((prev) => ({ ...prev, [mat.id]: body }));
      }
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Unable to load study material content.');
    } finally {
      setLoadingBodyId(null);
    }
  }

  async function handleSubscribeClick() {
    if (!user) {
      onSignIn();
      return;
    }
    if (isSelf) {
      onEditOwnProfile();
      return;
    }
    setSubError('');

    if (isSubscribed) {
      setSubBusy(true);
      try {
        await cancelTutorSubscription(user.uid, tutor);
        await onSubscriptionChanged();
      } catch (err) {
        setSubError(err instanceof Error ? err.message : 'Could not update subscription.');
      } finally {
        setSubBusy(false);
      }
      return;
    }

    if (subFee <= 0) {
      setSubBusy(true);
      try {
        await subscribeToTutor(user, displayName, tutor, {
          amount: 0,
          paymentMode: 'free',
          receiptRef: `FREE-${Date.now().toString(36).toUpperCase()}`,
          signature: 'FREE_SUBSCRIPTION_VERIFIED',
        });
        await onSubscriptionChanged();
      } catch (err) {
        setSubError(err instanceof Error ? err.message : 'Unable to subscribe.');
      } finally {
        setSubBusy(false);
      }
      return;
    }

    // Paid subscription via verified checkout gateway
    setSubBusy(true);
    try {
      const subSessionId = `sub_${user.uid}_${tutor.tutorId}`;
      const resp = await fetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: subSessionId,
          studentId: user.uid,
          tutorId: tutor.tutorId,
          amount: subFee,
          topic: `${tutor.displayName} Study Subscription`,
          tutorName: tutor.displayName,
          purpose: 'subscription',
        }),
      });
      const data = (await resp.json()) as {
        mode?: 'stripe' | 'escrow_test';
        checkoutUrl?: string;
        checkoutToken?: string;
        error?: string;
      };
      if (!resp.ok) {
        setSubError(data.error || 'Could not initialize subscription checkout.');
        return;
      }
      if (data.mode === 'stripe' && data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      if (data.checkoutToken) {
        setCheckoutToken(data.checkoutToken);
        setCardHolder(displayName);
        setCheckoutOpen(true);
      }
    } catch {
      setSubError('Payment server could not be reached.');
    } finally {
      setSubBusy(false);
    }
  }

  async function handleConfirmSubscriptionCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !checkoutToken) return;
    setSubBusy(true);
    setSubError('');
    try {
      const subSessionId = `sub_${user.uid}_${tutor.tutorId}`;
      const resp = await fetch('/api/payments/confirm-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkoutToken,
          sessionId: subSessionId,
          studentId: user.uid,
          cardLast4,
        }),
      });
      const data = (await resp.json()) as {
        verified?: boolean;
        paymentMode?: 'stripe' | 'escrow_test';
        receiptRef?: string;
        signature?: string;
        amount?: number;
        error?: string;
      };
      if (!resp.ok || !data.verified || !data.receiptRef || !data.signature || !data.amount) {
        setSubError(data.error || 'Subscription verification failed.');
        return;
      }
      await subscribeToTutor(user, displayName, tutor, {
        amount: data.amount,
        paymentMode: data.paymentMode || 'escrow_test',
        receiptRef: data.receiptRef,
        signature: data.signature,
      });
      setCheckoutOpen(false);
      setCheckoutToken('');
      await onSubscriptionChanged();
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Unable to save subscription.');
    } finally {
      setSubBusy(false);
    }
  }

  const bioText = tutor.bio || 'Verified Fire Counsel academic mentor ready for live discussion and study materials.';
  const isLongBio = bioText.length > 165;

  return (
    <div className="max-w-xl mx-auto pb-24">
      <div className="fc-card overflow-hidden shadow-sm">
        {/* Top Clarity-style Profile Bar */}
        <div className="h-12 px-3 bg-[var(--fc-header)] border-b border-[var(--fc-border)] flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to tutors"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface-elevated)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-[var(--fc-text)] tracking-wide">Expert</span>
          <button
            type="button"
            onClick={() => onShareProfile(tutor)}
            aria-label="Share tutor profile"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface-elevated)]"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>

        {/* Centered Profile Header Section (Strict match to screenshot) */}
        <div className="px-6 pt-7 pb-6 text-center space-y-2.5 bg-[var(--fc-surface)]">
          <div className="relative w-24 h-24 mx-auto">
            <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-[var(--fc-border-strong)] bg-[var(--fc-surface-elevated)] flex items-center justify-center mx-auto">
              {tutor.photoURL ? (
                <img
                  src={tutor.photoURL}
                  alt={tutor.displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="fc-display text-3xl font-semibold text-[var(--fc-accent)]">
                  {tutor.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <span
              title={
                tutor.onlineStatus === 'online'
                  ? 'Online now'
                  : tutor.onlineStatus === 'in_call'
                    ? 'In a call'
                    : 'Offline'
              }
              className={`absolute bottom-1 right-1 w-4 h-4 rounded-full border-2 border-[var(--fc-surface)] ${
                tutor.onlineStatus === 'online'
                  ? 'bg-[var(--fc-green)]'
                  : tutor.onlineStatus === 'in_call'
                    ? 'bg-[var(--fc-accent)]'
                    : 'bg-[var(--fc-text-muted)]'
              }`}
            />
          </div>

          <div className="space-y-1">
            <h1 className="fc-display text-2xl font-semibold text-[var(--fc-text)]">
              {tutor.displayName}
            </h1>
            <p className="text-[15px] text-[var(--fc-text-secondary)]">{tutor.headline}</p>
            {(tutor.location || tutor.university) && (
              <p className="inline-flex items-center justify-center gap-1 text-xs text-[var(--fc-text-muted)] pt-0.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {[tutor.location, tutor.university].filter(Boolean).join(' · ')}
                </span>
              </p>
            )}
          </div>

          <p className="text-sm leading-relaxed text-[var(--fc-text-secondary)] max-w-md mx-auto pt-1">
            {isLongBio && !bioExpanded ? `${bioText.slice(0, 165).trimEnd()}... ` : `${bioText} `}
            {isLongBio && (
              <button
                type="button"
                onClick={() => setBioExpanded((v) => !v)}
                className="underline font-medium text-[var(--fc-text)] hover:text-[var(--fc-accent)]"
              >
                {bioExpanded ? 'Less' : 'More'}
              </button>
            )}
          </p>

          {/* 5-star rating row */}
          <div className="flex items-center justify-center gap-1 pt-1">
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = avgRating > 0 ? star <= Math.round(avgRating) : true;
              return (
                <Star
                  key={star}
                  className={`w-4 h-4 ${
                    avgRating > 0 && filled
                      ? 'text-amber-400 fill-amber-400'
                      : avgRating === 0
                        ? 'text-[var(--fc-border-strong)]'
                        : 'text-[var(--fc-border-strong)]'
                  }`}
                />
              );
            })}
            <span className="text-xs text-[var(--fc-text-muted)] fc-mono ml-1">
              ({tutor.ratingCount})
            </span>
          </div>
        </div>

        {/* 50/50 Split Action Bar: Send a Message | Subscribe */}
        <div className="grid grid-cols-2 border-y border-[var(--fc-border)] divide-x divide-[var(--fc-border)] bg-[var(--fc-surface)]">
          <button
            type="button"
            onClick={() =>
              isSelf
                ? onEditOwnProfile()
                : onStartSession(tutor, 'chat', tutor.topics[0] || 'General law knowledge')
            }
            className="h-12 px-3 flex items-center justify-center gap-2 text-sm font-semibold text-[var(--fc-accent)] hover:bg-[var(--fc-surface-elevated)] transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
            <span>{isSelf ? 'Edit Profile' : 'Send a Message'}</span>
          </button>

          <button
            type="button"
            disabled={subBusy || isSelf}
            onClick={() => void handleSubscribeClick()}
            className={`h-12 px-3 flex items-center justify-center gap-2 text-sm font-semibold transition-colors ${
              isSubscribed
                ? 'text-[var(--fc-green)] bg-[var(--fc-green-soft)]/50'
                : 'text-[var(--fc-accent)] hover:bg-[var(--fc-surface-elevated)]'
            } disabled:opacity-50`}
          >
            <Heart className={`w-4 h-4 ${isSubscribed ? 'fill-current' : ''}`} />
            <span>
              {isSelf
                ? `${tutor.subscribersCount || 0} Subscribers`
                : subBusy
                  ? 'Updating...'
                  : isSubscribed
                    ? 'Subscribed'
                    : subFee > 0
                      ? `Subscribe ($${subFee}/mo)`
                      : 'Subscribe (Free)'}
            </span>
          </button>
        </div>

        {/* 2-Column Stats Row: Calls | Reviews & Subscribers */}
        <div className="grid grid-cols-2 divide-x divide-[var(--fc-border)] border-b border-[var(--fc-border)] py-4 bg-[var(--fc-surface)] text-center">
          <div>
            <p className="text-xl font-bold text-[var(--fc-text)] fc-mono">
              {tutor.studentsAttending}
            </p>
            <p className="text-xs text-[var(--fc-text-muted)]">Calls & Attending</p>
          </div>
          <div>
            <p className="text-xl font-bold text-[var(--fc-text)] fc-mono">
              {tutor.subscribersCount || 0}
              <span className="text-xs font-normal text-[var(--fc-text-muted)] ml-1.5">
                · {tutor.ratingCount} reviews
              </span>
            </p>
            <p className="text-xs text-[var(--fc-text-muted)]">Subscribers & Reviews</p>
          </div>
        </div>

        {/* Verified Academic Credentials Row */}
        <div className="border-b border-[var(--fc-border)] bg-[var(--fc-surface)]">
          <button
            type="button"
            onClick={() => setCredentialsOpen((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--fc-surface-elevated)] transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[var(--fc-text)]">
                {isVerified
                  ? 'Verified'
                  : tutor.verificationStatus === 'rejected'
                    ? 'Review Needed'
                    : 'Verification Pending'}
              </span>
              {isVerified && <CheckCircle2 className="w-4 h-4 text-[var(--fc-green)]" />}
            </div>

            <div className="flex items-center gap-2">
              <span
                title="Academic Degree"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-white ${
                  isVerified ? 'bg-[#5A9A40]' : 'bg-[var(--fc-text-muted)]/60'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
              </span>
              <span
                title="Transcripts Reviewed"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-white ${
                  isVerified ? 'bg-[#5A9A40]' : 'bg-[var(--fc-text-muted)]/60'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
              </span>
              <span
                title="CV & Qualifications"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-white ${
                  isVerified ? 'bg-[#5A9A40]' : 'bg-[var(--fc-text-muted)]/60'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
              </span>
              <span
                title="Live Call Verified"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-white ${
                  tutor.onlineStatus === 'online' ? 'bg-[#5A9A40]' : 'bg-[var(--fc-accent)]'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
              </span>
              {credentialsOpen ? (
                <ChevronUp className="w-4 h-4 text-[var(--fc-text-muted)] ml-1" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--fc-text-muted)] ml-1" />
              )}
            </div>
          </button>

          {credentialsOpen && (
            <div className="px-5 pb-4 pt-1 space-y-2.5 text-xs bg-[var(--fc-surface-elevated)] border-t border-[var(--fc-border)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                <div>
                  <span className="text-[var(--fc-text-muted)] block">University / Institution</span>
                  <span className="font-medium text-[var(--fc-text)]">
                    {tutor.university || 'Submitted to Fire Counsel Admin'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--fc-text-muted)] block">Academic Qualification</span>
                  <span className="font-medium text-[var(--fc-text)]">
                    {tutor.degreeSummary || 'Verified academic standing'}
                  </span>
                </div>
              </div>
              <p className="text-[var(--fc-text-secondary)]">
                First contact chat and Fire Counsel call with this tutor is free. Subscribe to study their private notes, outlines, and past materials.
              </p>

              {(adminApplication || (isSelf && !adminApplication)) && adminApplication && (
                <div className="pt-2 border-t border-[var(--fc-border)] space-y-1.5">
                  <p className="font-semibold text-[var(--fc-text)]">
                    Submitted Verification Files ({adminApplication.gpaOrClass})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={adminApplication.cvUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--fc-border)] bg-[var(--fc-surface)] text-[var(--fc-accent)] hover:underline"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      CV ({adminApplication.cvFileName})
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={adminApplication.transcriptUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--fc-border)] bg-[var(--fc-surface)] text-[var(--fc-accent)] hover:underline"
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      Transcript ({adminApplication.transcriptFileName})
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {adminApplication.qualificationDocUrl && (
                      <a
                        href={adminApplication.qualificationDocUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--fc-border)] bg-[var(--fc-surface)] text-[var(--fc-accent)] hover:underline"
                      >
                        <Award className="w-3.5 h-3.5" />
                        {adminApplication.qualificationDocName || 'Qualification'}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Areas of Expertise + Study Materials */}
        <div className="p-5 space-y-5 bg-[var(--fc-bg-secondary)]/55">
          {subError && (
            <div className="p-3 rounded-xl border border-[var(--fc-red)]/40 bg-[var(--fc-red-soft)] text-xs text-[var(--fc-red)]">
              {subError}
            </div>
          )}

          <div className="space-y-2.5">
            <h2 className="text-[11px] font-semibold tracking-wider uppercase text-[var(--fc-text-muted)]">
              AREAS OF EXPERTISE
            </h2>
            <div className="space-y-2.5">
              {tutor.topics.map((topic) => (
                <div
                  key={topic}
                  className="fc-card p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-[var(--fc-text)] truncate">
                      {topic}
                    </h3>
                    <p className="text-xs text-[var(--fc-text-muted)]">
                      First-contact coaching · Free chat & Fire Counsel call
                    </p>
                  </div>
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => onStartSession(tutor, 'chat', topic)}
                      className="text-xs font-semibold text-[var(--fc-accent)] hover:underline shrink-0"
                    >
                      Discuss
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Study Materials & Subscriber Posts */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold tracking-wider uppercase text-[var(--fc-text-muted)]">
                STUDY MATERIALS & POSTS ({materials.length})
              </h2>
              {isSubscribed ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--fc-green)]">
                  <Unlock className="w-3.5 h-3.5" />
                  Unlocked via subscription
                </span>
              ) : (
                <span className="text-xs text-[var(--fc-text-muted)]">
                  {subFee > 0 ? `$${subFee}/mo to unlock all` : 'Free subscription'}
                </span>
              )}
            </div>

            {loadingMaterials ? (
              <div className="fc-card p-5 text-center text-xs text-[var(--fc-text-muted)]">
                Loading study materials...
              </div>
            ) : materials.length === 0 ? (
              <div className="fc-card p-5 text-center text-xs text-[var(--fc-text-secondary)]">
                {isSelf
                  ? 'You have not published any study materials yet. Add outlines or case briefs from your Tutor Studio in Profile.'
                  : 'No study materials published yet. Send a message or request a free first-contact call to discuss your topic.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {materials.map((mat) => {
                  const isOpen = expandedMaterialId === mat.id;
                  const unlocked = !mat.isSubscriberOnly || isSubscribed || isSelf || isAdmin;
                  const body = materialBodies[mat.id];

                  return (
                    <article key={mat.id} className="fc-card p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-[11px] text-[var(--fc-text-muted)]">
                            <span className="font-semibold text-[var(--fc-accent)]">{mat.topic}</span>
                            <span>·</span>
                            <span>{formatRelativeTime(mat.createdAt)}</span>
                          </div>
                          <h3 className="text-[15px] font-semibold text-[var(--fc-text)] leading-snug">
                            {mat.title}
                          </h3>
                          <p className="text-xs text-[var(--fc-text-secondary)] leading-relaxed">
                            {mat.summary}
                          </p>
                        </div>
                        <span className="shrink-0 mt-0.5 text-[var(--fc-text-muted)]">
                          {unlocked ? (
                            <BookOpen className="w-4 h-4 text-[var(--fc-green)]" />
                          ) : (
                            <Lock className="w-4 h-4 text-[var(--fc-accent)]" />
                          )}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-[var(--fc-text-muted)]">
                          {mat.isSubscriberOnly ? 'Subscribers only' : 'Free preview'}
                          {mat.hasAttachment ? ' · Includes file' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOpenMaterial(mat)}
                          className="text-xs font-semibold text-[var(--fc-accent)] hover:underline"
                        >
                          {isOpen ? 'Hide' : unlocked ? 'Study material' : 'Unlock & read'}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="pt-3 border-t border-[var(--fc-border)] space-y-3">
                          {!unlocked ? (
                            <div className="fc-card-elevated p-3.5 space-y-2.5">
                              <p className="text-xs text-[var(--fc-text-secondary)]">
                                Subscribe to {tutor.displayName} to read full study notes and download attached exam briefs.
                              </p>
                              <button
                                type="button"
                                disabled={subBusy}
                                onClick={() => void handleSubscribeClick()}
                                className="fc-btn-primary h-9 px-4 text-xs"
                              >
                                {subFee > 0 ? `Subscribe for $${subFee}/mo` : 'Subscribe Free'}
                              </button>
                            </div>
                          ) : loadingBodyId === mat.id ? (
                            <p className="text-xs text-[var(--fc-text-muted)]">Loading full notes...</p>
                          ) : body ? (
                            <div className="space-y-3">
                              <div className="text-sm leading-relaxed text-[var(--fc-text)] whitespace-pre-wrap break-words bg-[var(--fc-surface-elevated)] p-3.5 rounded-xl border border-[var(--fc-border)]">
                                {body.content}
                              </div>
                              {body.attachmentUrl && (
                                <a
                                  href={body.attachmentUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--fc-accent)] hover:underline"
                                >
                                  <FileText className="w-4 h-4" />
                                  Open attachment: {body.attachmentName || 'Study File'}
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--fc-text-muted)]">No content attached.</p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fixed Bottom CTA Bar (Matching Clarity.fm Bottom Bar) */}
      {!isSelf && (
        <div className="fixed bottom-0 left-0 right-0 z-40 pb-safe px-3 pb-3 pointer-events-none">
          <div className="max-w-xl mx-auto pointer-events-auto">
            {callMenuOpen && (
              <div className="mb-2 fc-card p-2.5 flex items-center justify-end gap-2 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setCallMenuOpen(false);
                    onStartSession(tutor, 'voice', tutor.topics[0] || 'General law knowledge');
                  }}
                  className="fc-btn-secondary h-10 px-4 text-xs inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Voice Call (Free 1st Contact)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCallMenuOpen(false);
                    onStartSession(tutor, 'video', tutor.topics[0] || 'General law knowledge');
                  }}
                  className="fc-btn-primary h-10 px-4 text-xs inline-flex items-center gap-1.5"
                >
                  <Video className="w-3.5 h-3.5" />
                  Video Call (Free 1st Contact)
                </button>
              </div>
            )}
            <div className="rounded-xl overflow-hidden flex items-stretch shadow-xl fc-btn-primary">
              <button
                type="button"
                onClick={() => setCallMenuOpen((v) => !v)}
                className="flex-1 h-12 px-4 text-sm sm:text-base font-bold text-[#140D05] flex items-center justify-center gap-2"
              >
                <Video className="w-4 h-4" />
                Request a Call
              </button>
              <button
                type="button"
                disabled={subBusy}
                onClick={() => void handleSubscribeClick()}
                className="h-12 px-4 border-l border-black/20 text-xs sm:text-sm font-bold text-[#140D05] whitespace-nowrap flex flex-col items-center justify-center leading-tight"
              >
                <span>{isSubscribed ? 'Subscribed' : subFee > 0 ? `$${subFee}/mo` : 'Free Sub'}</span>
                <span className="text-[10px] font-semibold opacity-80">1st Contact Free</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subscription Checkout Modal */}
      {checkoutOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tutor Subscription Checkout"
        >
          <form
            onSubmit={handleConfirmSubscriptionCheckout}
            className="fc-card max-w-md w-full p-6 space-y-4 relative"
          >
            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              aria-label="Close subscription checkout"
              className="absolute right-4 top-4 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--fc-text-muted)] hover:text-[var(--fc-text)]"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 pr-8">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fc-accent)]">
                <ShieldCheck className="w-4 h-4" />
                Tutor Subscription
              </div>
              <h2 className="fc-display text-2xl font-semibold text-[var(--fc-text)]">
                Subscribe for ${subFee.toFixed(2)}/mo
              </h2>
              <p className="text-xs text-[var(--fc-text-secondary)]">
                Unlock all study materials, case briefs, and posts published by {tutor.displayName}.
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                  Student name
                </label>
                <input
                  type="text"
                  required
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value)}
                  className="fc-input w-full h-11 px-3.5 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                  Card last 4 digits (escrow test mode)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  pattern="\d{4}"
                  required
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  className="fc-input w-full h-11 px-3.5 text-sm fc-mono"
                />
              </div>
            </div>

            {subError && <p className="text-xs text-[var(--fc-red)]">{subError}</p>}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="fc-btn-secondary h-11 px-4 text-sm flex-1"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={subBusy}
                className="fc-btn-primary h-11 px-5 text-sm flex-1"
              >
                {subBusy ? 'Activating...' : `Subscribe $${subFee.toFixed(2)}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
