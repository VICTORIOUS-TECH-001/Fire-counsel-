import React, { useEffect, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  GraduationCap,
  LogOut,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  createStudyMaterial,
  deleteStudyMaterial,
  fetchAdminPayouts,
  fetchMyTutorApplication,
  fetchTutorStudyMaterials,
} from '../lib/coachApi';
import {
  STUDY_TOPICS,
  formatRelativeTime,
  type AdminPayout,
  type OnlineStatus,
  type PaymentRecord,
  type StudyMaterial,
  type Subscription,
  type TutorApplication,
  type TutorProfile,
  type UserPrivate,
  type UserRole,
} from '../types';

interface ProfileViewProps {
  user: User | null;
  profile: UserPrivate | null;
  myTutorProfile: TutorProfile | null;
  payments: PaymentRecord[];
  mySubscriptions: Subscription[];
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveProfile: (patch: {
    displayName: string;
    role: UserRole;
    institution: string;
    bio: string;
  }) => Promise<void>;
  onSubmitTutorApplication: (input: {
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
  }) => Promise<void>;
  onChangeOnlineStatus: (status: OnlineStatus) => Promise<void>;
  onPreviewExpertProfile: (tutorId: string) => void;
  onMaterialsChanged: () => Promise<void>;
}

async function uploadDocFile(file: File): Promise<{ url: string; fileName: string }> {
  const { uploadCoachFile } = await import('../lib/coachApi.ts');
  const url = await uploadCoachFile(file, 'coach_tutor_document');
  return { url, fileName: file.name };
}

export function ProfileView({
  user,
  profile,
  myTutorProfile,
  payments,
  mySubscriptions,
  onSignIn,
  onSignOut,
  onSaveProfile,
  onSubmitTutorApplication,
  onChangeOnlineStatus,
  onPreviewExpertProfile,
  onMaterialsChanged,
}: ProfileViewProps) {
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [institution, setInstitution] = useState('');
  const [bio, setBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  // Tutor application state
  const [myApplication, setMyApplication] = useState<TutorApplication | null>(null);
  const [headline, setHeadline] = useState('');
  const [tutorBio, setTutorBio] = useState('');
  const [location, setLocation] = useState('');
  const [university, setUniversity] = useState('');
  const [degreeSummary, setDegreeSummary] = useState('');
  const [gpaOrClass, setGpaOrClass] = useState('');
  const [barOrLicense, setBarOrLicense] = useState('');
  const [selectedTopics, setSelectedTopics] = useState<string[]>(['General law knowledge']);
  const [subscriptionFee, setSubscriptionFee] = useState('12');
  const [onlineStatus, setOnlineStatus] = useState<OnlineStatus>('online');

  const [cvUrl, setCvUrl] = useState('');
  const [cvFileName, setCvFileName] = useState('');
  const [transcriptUrl, setTranscriptUrl] = useState('');
  const [transcriptFileName, setTranscriptFileName] = useState('');
  const [qualificationDocUrl, setQualificationDocUrl] = useState('');
  const [qualificationDocName, setQualificationDocName] = useState('');
  const [uploadingField, setUploadingField] = useState<'cv' | 'transcript' | 'qual' | 'material' | null>(null);

  const [savingTutor, setSavingTutor] = useState(false);
  const [tutorSaved, setTutorSaved] = useState(false);
  const [error, setError] = useState('');

  // Study materials publisher
  const [myMaterials, setMyMaterials] = useState<StudyMaterial[]>([]);
  const [matTopic, setMatTopic] = useState<string>(STUDY_TOPICS[0]);
  const [matTitle, setMatTitle] = useState('');
  const [matSummary, setMatSummary] = useState('');
  const [matContent, setMatContent] = useState('');
  const [matSubscriberOnly, setMatSubscriberOnly] = useState(true);
  const [matAttachmentUrl, setMatAttachmentUrl] = useState('');
  const [matAttachmentName, setMatAttachmentName] = useState('');
  const [publishingMat, setPublishingMat] = useState(false);

  // Admin payouts earned
  const [myPayouts, setMyPayouts] = useState<AdminPayout[]>([]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || '');
      setRole(profile.role || 'student');
      setInstitution(profile.institution || '');
      setBio(profile.bio || '');
    }
  }, [profile]);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        const [app, mats, payouts] = await Promise.all([
          fetchMyTutorApplication(user.uid),
          fetchTutorStudyMaterials(user.uid),
          fetchAdminPayouts(user.uid),
        ]);
        setMyApplication(app);
        setMyMaterials(mats);
        setMyPayouts(payouts);
        if (app) {
          setHeadline(app.headline);
          setTutorBio(app.bio);
          setLocation(app.location);
          setUniversity(app.university);
          setDegreeSummary(app.degreeSummary);
          setGpaOrClass(app.gpaOrClass);
          setBarOrLicense(app.barOrLicense);
          setSelectedTopics(app.topics.length > 0 ? app.topics : ['General law knowledge']);
          setSubscriptionFee(String(app.subscriptionFee));
          setCvUrl(app.cvUrl);
          setCvFileName(app.cvFileName);
          setTranscriptUrl(app.transcriptUrl);
          setTranscriptFileName(app.transcriptFileName);
          setQualificationDocUrl(app.qualificationDocUrl || '');
          setQualificationDocName(app.qualificationDocName || '');
        }
      } catch {
        // non-blocking
      }
    })();
  }, [user]);

  useEffect(() => {
    if (myTutorProfile) {
      setOnlineStatus(myTutorProfile.onlineStatus);
      if (!myApplication) {
        setHeadline(myTutorProfile.headline);
        setTutorBio(myTutorProfile.bio);
        setLocation(myTutorProfile.location || '');
        setUniversity(myTutorProfile.university || '');
        setDegreeSummary(myTutorProfile.degreeSummary || '');
        setSelectedTopics(
          myTutorProfile.topics.length > 0 ? myTutorProfile.topics : ['General law knowledge']
        );
        setSubscriptionFee(String(myTutorProfile.subscriptionFee ?? myTutorProfile.baseRate ?? 12));
      }
    } else if (profile?.displayName && !headline) {
      setHeadline('Law & Study Coach');
    }
  }, [myTutorProfile, profile, myApplication]);

  if (!user) {
    return (
      <div className="fc-card p-10 text-center space-y-4">
        <UserCheck className="w-8 h-8 mx-auto text-[var(--fc-accent)]" />
        <h1 className="fc-display text-2xl font-semibold">Your Fire Counsel Profile</h1>
        <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
          Your Fire Counsel session lets you apply as a verified tutor with your CV and academic transcripts, publish study materials, manage subscriptions, and view payouts. Browse the community freely while signed out.
        </p>
      </div>
    );
  }

  function toggleTopic(topic: string) {
    setSelectedTopics((prev) => {
      if (prev.includes(topic)) {
        return prev.length === 1 ? prev : prev.filter((t) => t !== topic);
      }
      if (prev.length >= 8) return prev;
      return [...prev, topic];
    });
  }

  async function handleFileSelect(
    field: 'cv' | 'transcript' | 'qual' | 'material',
    file?: File | null
  ) {
    if (!file) return;
    setUploadingField(field);
    setError('');
    try {
      const uploaded = await uploadDocFile(file);
      if (field === 'cv') {
        setCvUrl(uploaded.url);
        setCvFileName(uploaded.fileName);
      } else if (field === 'transcript') {
        setTranscriptUrl(uploaded.url);
        setTranscriptFileName(uploaded.fileName);
      } else if (field === 'qual') {
        setQualificationDocUrl(uploaded.url);
        setQualificationDocName(uploaded.fileName);
      } else {
        setMatAttachmentUrl(uploaded.url);
        setMatAttachmentName(uploaded.fileName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload file.');
    } finally {
      setUploadingField(null);
    }
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSaved(false);
    setError('');
    try {
      await onSaveProfile({ displayName, role, institution, bio });
      setProfileSaved(true);
      window.setTimeout(() => setProfileSaved(false), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSubmitTutor(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!cvUrl || !transcriptUrl) {
      setError('Please upload both your CV and your academic transcripts before submitting.');
      return;
    }
    setSavingTutor(true);
    setTutorSaved(false);
    setError('');
    try {
      await onSubmitTutorApplication({
        displayName: displayName || user.displayName || 'Tutor',
        headline,
        bio: tutorBio,
        location,
        university,
        degreeSummary,
        gpaOrClass,
        barOrLicense,
        topics: selectedTopics,
        subscriptionFee: Math.max(0, Number(subscriptionFee) || 0),
        onlineStatus,
        cvUrl,
        cvFileName,
        transcriptUrl,
        transcriptFileName,
        qualificationDocUrl,
        qualificationDocName,
      });
      const updatedApp = await fetchMyTutorApplication(user.uid);
      setMyApplication(updatedApp);
      setTutorSaved(true);
      window.setTimeout(() => setTutorSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit tutor application.');
    } finally {
      setSavingTutor(false);
    }
  }

  async function handlePublishMaterial(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !myTutorProfile) return;
    if (!matTitle.trim() || !matSummary.trim() || !matContent.trim()) {
      setError('Complete title, summary, and study notes content before publishing.');
      return;
    }
    setPublishingMat(true);
    setError('');
    try {
      await createStudyMaterial(
        user,
        displayName || myTutorProfile.displayName,
        myTutorProfile.materialsCount || myMaterials.length,
        {
          topic: matTopic,
          title: matTitle,
          summary: matSummary,
          content: matContent,
          isSubscriberOnly: matSubscriberOnly,
          attachmentUrl: matAttachmentUrl,
          attachmentName: matAttachmentName,
        }
      );
      setMatTitle('');
      setMatSummary('');
      setMatContent('');
      setMatAttachmentUrl('');
      setMatAttachmentName('');
      setMyMaterials(await fetchTutorStudyMaterials(user.uid));
      await onMaterialsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish study material.');
    } finally {
      setPublishingMat(false);
    }
  }

  async function handleDeleteMaterial(materialId: string) {
    if (!user || !myTutorProfile) return;
    try {
      await deleteStudyMaterial(
        user,
        materialId,
        myTutorProfile.materialsCount || myMaterials.length
      );
      setMyMaterials((prev) => prev.filter((m) => m.id !== materialId));
      await onMaterialsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete material.');
    }
  }

  const totalAdminPayouts = myPayouts.reduce((sum, p) => sum + p.amount, 0);
  const totalPaidSubs = mySubscriptions
    .filter((s) => s.status === 'active')
    .reduce((sum, s) => sum + s.amount, 0);
  const totalSessionPaid = payments
    .filter((p) => p.studentId === user.uid)
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-full overflow-hidden bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] flex items-center justify-center shrink-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Profile'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xl font-semibold text-[var(--fc-accent)]">
                {(displayName || user.email || 'U').slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div>
            <h1 className="fc-display text-2xl sm:text-3xl font-semibold text-[var(--fc-text)]">
              {displayName || user.displayName || 'Member'}
            </h1>
            <p className="text-xs text-[var(--fc-text-muted)]">
              {user.email} · <span className="capitalize">{role}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {myTutorProfile && (
            <button
              type="button"
              onClick={() => onPreviewExpertProfile(user.uid)}
              className="fc-btn-secondary h-10 px-4 text-xs"
            >
              Preview Expert Profile
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl border border-[var(--fc-red)]/40 bg-[var(--fc-red-soft)] text-xs text-[var(--fc-red)]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Account Form */}
        <form onSubmit={handleSaveAccount} className="lg:col-span-5 fc-card p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-[var(--fc-text)]">Account details</h2>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Display name</label>
            <input
              type="text"
              required
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="fc-input w-full h-11 px-3.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Primary role</label>
            <div className="grid grid-cols-2 gap-2">
              {(['student', 'tutor'] as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`h-11 rounded-xl border text-sm font-medium capitalize transition-colors ${
                    role === r
                      ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                      : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
              University or institution
            </label>
            <input
              type="text"
              maxLength={120}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Optional"
              className="fc-input w-full h-11 px-3.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Short bio</label>
            <textarea
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="What courses or exams are you focusing on?"
              className="fc-input w-full p-3.5 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            {profileSaved ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fc-green)] font-medium">
                <CheckCircle2 className="w-4 h-4" />
                Saved
              </span>
            ) : (
              <span />
            )}
            <button type="submit" disabled={savingProfile} className="fc-btn-secondary h-10 px-5 text-sm">
              {savingProfile ? 'Saving...' : 'Save profile'}
            </button>
          </div>
        </form>

        {/* Tutor Application with CV, Academic Transcripts & Qualifications */}
        <form onSubmit={handleSubmitTutor} className="lg:col-span-7 fc-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--fc-text)]">
                Tutor Application & Academic Credentials
              </h2>
              <p className="text-xs text-[var(--fc-text-muted)]">
                Submit your CV, academic transcripts, and qualification documents for Fire Counsel Admin verification. First contact with students is free; students subscribe to study your materials, and Admin pays you as you make great progress.
              </p>
            </div>
            {myApplication && (
              <span
                className={`text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                  myApplication.status === 'approved'
                    ? 'text-[var(--fc-green)]'
                    : myApplication.status === 'rejected'
                      ? 'text-[var(--fc-red)]'
                      : 'text-[var(--fc-accent)]'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {myApplication.status === 'approved'
                  ? 'Verified Tutor'
                  : myApplication.status === 'rejected'
                    ? 'Action Needed'
                    : 'Pending Review'}
              </span>
            )}
          </div>

          {myApplication?.adminNotes && (
            <div className="p-3 rounded-xl border border-[var(--fc-accent-border)] bg-[var(--fc-accent-soft)] text-xs text-[var(--fc-text)]">
              <strong>Admin review note:</strong> {myApplication.adminNotes}
            </div>
          )}

          {/* Live Availability Switch */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)] inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-[var(--fc-green)]" />
              Live availability
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['online', 'in_call', 'offline'] as OnlineStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setOnlineStatus(status);
                    if (myTutorProfile) {
                      void onChangeOnlineStatus(status);
                    }
                  }}
                  className={`h-10 rounded-xl border text-xs font-medium transition-colors ${
                    onlineStatus === status
                      ? status === 'online'
                        ? 'bg-[var(--fc-green-soft)] border-[var(--fc-green)]/50 text-[var(--fc-green)]'
                        : status === 'in_call'
                          ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                          : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border-strong)] text-[var(--fc-text)]'
                      : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border)] text-[var(--fc-text-muted)]'
                  }`}
                >
                  {status === 'online' ? 'Online' : status === 'in_call' ? 'In call' : 'Offline'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Expert headline</label>
              <input
                type="text"
                required
                maxLength={120}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Contract & Constitutional Law Coach"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                Monthly Sub ($)
              </label>
              <input
                type="number"
                required
                min="0"
                max="10000"
                step="1"
                value={subscriptionFee}
                onChange={(e) => setSubscriptionFee(e.target.value)}
                className="fc-input w-full h-11 px-3.5 text-sm fc-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Location</label>
              <input
                type="text"
                required
                maxLength={100}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Lagos, Nigeria"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                University / Law School
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                placeholder="e.g. University of Lagos"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Degree</label>
              <input
                type="text"
                required
                maxLength={160}
                value={degreeSummary}
                onChange={(e) => setDegreeSummary(e.target.value)}
                placeholder="e.g. LL.B. / BL"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">GPA / Class</label>
              <input
                type="text"
                required
                maxLength={80}
                value={gpaOrClass}
                onChange={(e) => setGpaOrClass(e.target.value)}
                placeholder="e.g. First Class (4.7/5.0)"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Bar / License</label>
              <input
                type="text"
                maxLength={140}
                value={barOrLicense}
                onChange={(e) => setBarOrLicense(e.target.value)}
                placeholder="Optional enrollment #"
                className="fc-input w-full h-11 px-3.5 text-sm"
              />
            </div>
          </div>

          {/* Academic Document Uploads */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <label className="fc-card-elevated p-3 space-y-1.5 cursor-pointer hover:border-[var(--fc-accent-border)] transition-colors block">
              <span className="text-xs font-semibold text-[var(--fc-text)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                CV / Resume *
              </span>
              <span className="text-[11px] text-[var(--fc-text-muted)] block truncate">
                {uploadingField === 'cv'
                  ? 'Uploading...'
                  : cvFileName || 'Upload PDF or image'}
              </span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleFileSelect('cv', e.target.files?.[0])}
              />
              {cvUrl && (
                <a
                  href={cvUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--fc-green)] hover:underline"
                >
                  Uploaded <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </label>

            <label className="fc-card-elevated p-3 space-y-1.5 cursor-pointer hover:border-[var(--fc-accent-border)] transition-colors block">
              <span className="text-xs font-semibold text-[var(--fc-text)] flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                Transcripts *
              </span>
              <span className="text-[11px] text-[var(--fc-text-muted)] block truncate">
                {uploadingField === 'transcript'
                  ? 'Uploading...'
                  : transcriptFileName || 'Upload academic transcript'}
              </span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleFileSelect('transcript', e.target.files?.[0])}
              />
              {transcriptUrl && (
                <a
                  href={transcriptUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--fc-green)] hover:underline"
                >
                  Uploaded <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </label>

            <label className="fc-card-elevated p-3 space-y-1.5 cursor-pointer hover:border-[var(--fc-accent-border)] transition-colors block">
              <span className="text-xs font-semibold text-[var(--fc-text)] flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                Qualifications
              </span>
              <span className="text-[11px] text-[var(--fc-text-muted)] block truncate">
                {uploadingField === 'qual'
                  ? 'Uploading...'
                  : qualificationDocName || 'Degree / certificate (opt.)'}
              </span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleFileSelect('qual', e.target.files?.[0])}
              />
              {qualificationDocUrl && (
                <a
                  href={qualificationDocUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--fc-green)] hover:underline"
                >
                  Uploaded <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
              Expertise topics (up to 8)
            </label>
            <div className="flex flex-wrap gap-2">
              {STUDY_TOPICS.map((tp) => {
                const active = selectedTopics.includes(tp);
                return (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => toggleTopic(tp)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                        : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]'
                    }`}
                  >
                    {tp}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
              Expert bio (shown on your Clarity-style profile)
            </label>
            <textarea
              rows={3}
              maxLength={800}
              value={tutorBio}
              onChange={(e) => setTutorBio(e.target.value)}
              placeholder="Summarize your academic background, teaching focus, and what subscribers gain from your study materials."
              className="fc-input w-full p-3.5 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {tutorSaved ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fc-green)] font-medium">
                <CheckCircle2 className="w-4 h-4" />
                Application submitted for Admin review
              </span>
            ) : (
              <span className="text-xs text-[var(--fc-text-muted)] fc-mono">
                {myTutorProfile
                  ? `${myTutorProfile.subscribersCount || 0} subscribers · ${myTutorProfile.studentsAttending} calls`
                  : 'PDF, JPG, PNG or WebP (max 6 MB each)'}
              </span>
            )}
            <button
              type="submit"
              disabled={savingTutor || uploadingField !== null}
              className="fc-btn-primary h-10 px-5 text-sm"
            >
              {savingTutor
                ? 'Submitting...'
                : myApplication
                  ? 'Update application & profile'
                  : 'Submit tutor application'}
            </button>
          </div>
        </form>
      </div>

      {/* Study Materials Studio (for tutors) */}
      {myTutorProfile && (
        <section className="fc-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--fc-text)] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--fc-accent)]" />
                Publish Study Materials & Subscriber Posts
              </h2>
              <p className="text-xs text-[var(--fc-text-muted)]">
                Publish case briefs, exam outlines, and study notes. Subscribed students unlock full content; strong material engagement drives Admin progress payouts.
              </p>
            </div>
            <span className="fc-mono text-xs text-[var(--fc-text-secondary)]">
              {myMaterials.length} published
            </span>
          </div>

          <form onSubmit={handlePublishMaterial} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Topic</label>
                <select
                  value={matTopic}
                  onChange={(e) => setMatTopic(e.target.value)}
                  className="fc-input w-full h-10 px-3 text-sm"
                >
                  {STUDY_TOPICS.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Title</label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  placeholder="e.g. Complete Remedies & Damages Exam Guide"
                  className="fc-input w-full h-10 px-3 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                  Public summary
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={400}
                  value={matSummary}
                  onChange={(e) => setMatSummary(e.target.value)}
                  placeholder="Visible to everyone before subscribing..."
                  className="fc-input w-full p-3 text-sm"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--fc-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matSubscriberOnly}
                    onChange={(e) => setMatSubscriberOnly(e.target.checked)}
                    className="accent-[var(--fc-accent)]"
                  />
                  Subscribers only
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fc-accent)] cursor-pointer hover:underline">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingField === 'material'
                    ? 'Uploading...'
                    : matAttachmentName || 'Attach PDF/image'}
                  <input
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handleFileSelect('material', e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-between space-y-3">
              <div className="space-y-1 flex-1 flex flex-col">
                <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                  Full study material notes
                </label>
                <textarea
                  rows={6}
                  required
                  maxLength={12000}
                  value={matContent}
                  onChange={(e) => setMatContent(e.target.value)}
                  placeholder="Write your full lecture outline, statute citations, IRAC breakdowns, or problem-question walkthrough..."
                  className="fc-input w-full p-3.5 text-sm flex-1"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishingMat || uploadingField === 'material'}
                  className="fc-btn-primary h-10 px-5 text-xs inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  {publishingMat ? 'Publishing...' : 'Publish study material'}
                </button>
              </div>
            </div>
          </form>

          {myMaterials.length > 0 && (
            <div className="pt-4 border-t border-[var(--fc-border)] grid grid-cols-1 md:grid-cols-2 gap-3">
              {myMaterials.map((mat) => (
                <div
                  key={mat.id}
                  className="fc-card-elevated p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-[11px] font-semibold text-[var(--fc-accent)]">
                      {mat.topic} · {mat.isSubscriberOnly ? 'Subscribers only' : 'Free preview'}
                    </p>
                    <p className="text-sm font-semibold text-[var(--fc-text)] truncate">{mat.title}</p>
                    <p className="text-xs text-[var(--fc-text-muted)] line-clamp-2">{mat.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteMaterial(mat.id)}
                    aria-label="Delete material"
                    className="p-2 rounded-lg text-[var(--fc-text-muted)] hover:text-[var(--fc-red)] shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Admin Progress Payouts & Student Subscriptions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="fc-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[var(--fc-accent)]" />
              <h2 className="text-base font-semibold text-[var(--fc-text)]">
                Admin Progress Payouts
              </h2>
            </div>
            <span className="fc-mono text-xs font-semibold text-[var(--fc-green)]">
              Earned: ${totalAdminPayouts.toFixed(2)}
            </span>
          </div>

          {myPayouts.length === 0 ? (
            <p className="text-sm text-[var(--fc-text-secondary)]">
              No admin progress payouts yet. Keep publishing quality study materials, helping students in free first-contact sessions, and growing subscribers to qualify for Fire Counsel Admin payouts.
            </p>
          ) : (
            <div className="space-y-2.5">
              {myPayouts.map((p) => (
                <div key={p.id} className="fc-card-elevated p-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-semibold text-[var(--fc-text)] fc-mono">{p.payoutRef}</p>
                    <p className="text-xs text-[var(--fc-text-secondary)]">{p.note}</p>
                    <p className="text-[11px] text-[var(--fc-text-muted)]">{p.progressSummary}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="fc-mono text-sm font-bold text-[var(--fc-green)]">
                      +${p.amount.toFixed(2)}
                    </p>
                    <p className="text-[11px] text-[var(--fc-text-muted)]">
                      {formatRelativeTime(p.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="fc-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--fc-text)]">
              Your Subscriptions & Receipts
            </h2>
            <span className="fc-mono text-xs text-[var(--fc-text-secondary)]">
              Active: ${(totalPaidSubs + totalSessionPaid).toFixed(2)}
            </span>
          </div>

          {mySubscriptions.length === 0 && payments.length === 0 ? (
            <p className="text-sm text-[var(--fc-text-secondary)]">
              No tutor subscriptions yet. Subscribe on any tutor’s Expert Profile to study their materials and posts.
            </p>
          ) : (
            <div className="space-y-2.5">
              {mySubscriptions.map((sub) => (
                <div key={sub.id} className="fc-card-elevated p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onPreviewExpertProfile(sub.tutorId)}
                      className="text-sm font-semibold text-[var(--fc-text)] hover:text-[var(--fc-accent)] truncate block"
                    >
                      {sub.tutorName}
                    </button>
                    <p className="text-[11px] text-[var(--fc-text-muted)] fc-mono">
                      {sub.receiptRef} · {sub.status}
                    </p>
                  </div>
                  <span className="fc-mono text-sm font-semibold text-[var(--fc-text)] shrink-0">
                    {sub.amount > 0 ? `$${sub.amount.toFixed(2)}/mo` : 'Free'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
