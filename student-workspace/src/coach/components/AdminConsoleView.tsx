import React, { useEffect, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  Award,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  FileText,
  GraduationCap,
  ShieldCheck,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminPayouts,
  fetchAllTutorApplications,
  issueAdminPayout,
  reviewTutorApplication,
} from '../lib/coachApi';
import {
  ADMIN_EMAIL,
  formatRelativeTime,
  getTutorAverageRating,
  type AdminPayout,
  type TutorApplication,
  type TutorProfile,
  type VerificationStatus,
} from '../types';

interface AdminConsoleViewProps {
  user: User | null;
  tutors: TutorProfile[];
  onDataUpdated: () => Promise<void>;
  onOpenExpertProfile: (tutorId: string) => void;
}

export function AdminConsoleView({
  user,
  tutors,
  onDataUpdated,
  onOpenExpertProfile,
}: AdminConsoleViewProps) {
  const [tab, setTab] = useState<'applications' | 'payouts'>('applications');
  const [applications, setApplications] = useState<TutorApplication[]>([]);
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [notesByTutor, setNotesByTutor] = useState<Record<string, string>>({});
  const [payoutAmountByTutor, setPayoutAmountByTutor] = useState<Record<string, string>>({});
  const [payoutNoteByTutor, setPayoutNoteByTutor] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  async function loadAdminData() {
    if (!isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const [apps, pays] = await Promise.all([
        fetchAllTutorApplications(),
        fetchAdminPayouts(),
      ]);
      setApplications(apps);
      setPayouts(pays);
      const nextNotes: Record<string, string> = {};
      for (const a of apps) {
        nextNotes[a.tutorId] = a.adminNotes || '';
      }
      setNotesByTutor(nextNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAdminData();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="fc-card p-10 text-center space-y-3">
        <ShieldCheck className="w-8 h-8 mx-auto text-[var(--fc-accent)]" />
        <h1 className="fc-display text-2xl font-semibold">Fire Counsel Admin Only</h1>
        <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
          This workspace is restricted to the verified Fire Counsel Admin account for reviewing tutor academic credentials and issuing progress payouts.
        </p>
      </div>
    );
  }

  async function handleReview(app: TutorApplication, status: VerificationStatus) {
    setBusyId(app.tutorId);
    setError('');
    setSuccess('');
    try {
      await reviewTutorApplication(app.tutorId, status, notesByTutor[app.tutorId] || '');
      await Promise.all([loadAdminData(), onDataUpdated()]);
      setSuccess(`${app.applicantName} marked as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update tutor verification.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleIssuePayout(e: React.FormEvent, tutor: TutorProfile) {
    e.preventDefault();
    if (!user?.email) return;
    const rawAmount = Number(payoutAmountByTutor[tutor.tutorId] || '0');
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 50000) {
      setError('Enter a valid payout amount between $1 and $50,000.');
      return;
    }

    const avg = getTutorAverageRating(tutor);
    const progressSummary = `${tutor.subscribersCount || 0} subscribers · ${tutor.materialsCount || 0} study materials · ${tutor.studentsAttending} calls · ${avg > 0 ? `${avg.toFixed(1)}★` : 'New'}`;
    const note =
      (payoutNoteByTutor[tutor.tutorId] || '').trim() ||
      'Progress milestone reward approved by Fire Counsel Admin.';

    setBusyId(tutor.tutorId);
    setError('');
    setSuccess('');
    try {
      await issueAdminPayout(user.email, tutor, {
        amount: rawAmount,
        note,
        progressSummary,
      });
      setPayoutAmountByTutor((prev) => ({ ...prev, [tutor.tutorId]: '' }));
      setPayoutNoteByTutor((prev) => ({ ...prev, [tutor.tutorId]: '' }));
      await Promise.all([loadAdminData(), onDataUpdated()]);
      setSuccess(`Issued $${rawAmount.toFixed(2)} payout to ${tutor.displayName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue tutor payout.');
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = applications.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fc-accent)]">
            <ShieldCheck className="w-4 h-4" />
            Fire Counsel Admin Console
          </div>
          <h1 className="fc-display text-3xl font-semibold text-[var(--fc-text)]">
            Tutor Applications & Progress Payouts
          </h1>
          <p className="text-sm text-[var(--fc-text-secondary)]">
            Verify tutor CVs, academic transcripts, and qualifications. Reward high-performing tutors with progress payouts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('applications')}
            className={`h-10 px-4 rounded-xl border text-xs font-semibold transition-colors ${
              tab === 'applications'
                ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                : 'bg-[var(--fc-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]'
            }`}
          >
            Applications ({pendingCount} pending)
          </button>
          <button
            type="button"
            onClick={() => setTab('payouts')}
            className={`h-10 px-4 rounded-xl border text-xs font-semibold transition-colors ${
              tab === 'payouts'
                ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                : 'bg-[var(--fc-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)]'
            }`}
          >
            Progress & Payouts ({tutors.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl border border-[var(--fc-red)]/40 bg-[var(--fc-red-soft)] text-xs text-[var(--fc-red)]">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl border border-[var(--fc-green)]/40 bg-[var(--fc-green-soft)] text-xs text-[var(--fc-green)]">
          {success}
        </div>
      )}

      {loading ? (
        <div className="fc-card p-10 text-center text-sm text-[var(--fc-text-secondary)]">
          Loading tutor credentials & progress metrics...
        </div>
      ) : tab === 'applications' ? (
        <div className="space-y-4">
          {applications.length === 0 ? (
            <div className="fc-card p-10 text-center text-sm text-[var(--fc-text-secondary)]">
              No tutor applications submitted yet.
            </div>
          ) : (
            applications.map((app) => {
              const busy = busyId === app.tutorId;
              return (
                <article key={app.tutorId} className="fc-card p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-full overflow-hidden border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] shrink-0 flex items-center justify-center">
                        {app.applicantPhoto ? (
                          <img
                            src={app.applicantPhoto}
                            alt={app.applicantName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="font-bold text-[var(--fc-accent)]">
                            {app.applicantName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="text-base font-semibold text-[var(--fc-text)]">
                            {app.applicantName}
                          </h2>
                          <span className="text-[var(--fc-text-muted)]" aria-hidden="true">·</span>
                          <span
                            className={`text-xs font-semibold capitalize ${
                              app.status === 'approved'
                                ? 'text-[var(--fc-green)]'
                                : app.status === 'rejected'
                                  ? 'text-[var(--fc-red)]'
                                  : 'text-[var(--fc-accent)]'
                            }`}
                          >
                            {app.status}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--fc-text-secondary)]">
                          {app.applicantEmail} · {app.location}
                        </p>
                        <p className="text-sm text-[var(--fc-text)] mt-1 font-medium">
                          {app.headline}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenExpertProfile(app.tutorId)}
                      className="fc-btn-secondary h-9 px-3 text-xs"
                    >
                      View Expert Profile
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-[var(--fc-surface-elevated)] p-3.5 rounded-xl border border-[var(--fc-border)]">
                    <div>
                      <span className="text-[var(--fc-text-muted)] block">University</span>
                      <span className="font-medium text-[var(--fc-text)]">{app.university}</span>
                    </div>
                    <div>
                      <span className="text-[var(--fc-text-muted)] block">Degree & Honours/GPA</span>
                      <span className="font-medium text-[var(--fc-text)]">
                        {app.degreeSummary} ({app.gpaOrClass})
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--fc-text-muted)] block">Bar / License & Sub Fee</span>
                      <span className="font-medium text-[var(--fc-text)]">
                        {app.barOrLicense || 'Academic Mentor'} · ${app.subscriptionFee}/mo
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    <a
                      href={app.cvUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-[var(--fc-accent)] hover:underline"
                    >
                      <FileText className="w-4 h-4" />
                      CV: {app.cvFileName}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={app.transcriptUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-[var(--fc-accent)] hover:underline"
                    >
                      <GraduationCap className="w-4 h-4" />
                      Transcript: {app.transcriptFileName}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {app.qualificationDocUrl && (
                      <a
                        href={app.qualificationDocUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-[var(--fc-accent)] hover:underline"
                      >
                        <Award className="w-4 h-4" />
                        Quals: {app.qualificationDocName || 'Document'}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-[var(--fc-border)]">
                    <input
                      type="text"
                      maxLength={500}
                      value={notesByTutor[app.tutorId] || ''}
                      onChange={(e) =>
                        setNotesByTutor((prev) => ({ ...prev, [app.tutorId]: e.target.value }))
                      }
                      placeholder="Optional admin verification notes (visible to tutor)..."
                      className="fc-input flex-1 h-10 px-3 text-xs"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(app, 'rejected')}
                        className="fc-btn-secondary h-10 px-3.5 text-xs inline-flex items-center gap-1.5 text-[var(--fc-red)]"
                      >
                        <XCircle className="w-4 h-4" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(app, 'approved')}
                        className="fc-btn-primary h-10 px-4 text-xs inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {busy ? 'Saving...' : 'Approve & Verify'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tutors.map((tutor) => {
              const avg = getTutorAverageRating(tutor);
              const busy = busyId === tutor.tutorId;
              return (
                <article key={tutor.tutorId} className="fc-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-semibold text-[var(--fc-text)] truncate">
                          {tutor.displayName}
                        </h2>
                        {tutor.verificationStatus === 'approved' && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--fc-green)] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-[var(--fc-text-secondary)] truncate">
                        {tutor.headline}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenExpertProfile(tutor.tutorId)}
                      className="text-xs font-semibold text-[var(--fc-accent)] hover:underline shrink-0"
                    >
                      Profile
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center bg-[var(--fc-surface-elevated)] p-3 rounded-xl border border-[var(--fc-border)]">
                    <div>
                      <p className="fc-mono text-sm font-bold text-[var(--fc-text)]">
                        {tutor.subscribersCount || 0}
                      </p>
                      <p className="text-[10px] text-[var(--fc-text-muted)]">Subscribers</p>
                    </div>
                    <div>
                      <p className="fc-mono text-sm font-bold text-[var(--fc-text)]">
                        {tutor.materialsCount || 0}
                      </p>
                      <p className="text-[10px] text-[var(--fc-text-muted)]">Materials</p>
                    </div>
                    <div>
                      <p className="fc-mono text-sm font-bold text-[var(--fc-text)]">
                        {tutor.studentsAttending}
                      </p>
                      <p className="text-[10px] text-[var(--fc-text-muted)]">Calls</p>
                    </div>
                    <div>
                      <p className="fc-mono text-sm font-bold text-[var(--fc-green)]">
                        ${(tutor.totalPayouts || 0).toFixed(0)}
                      </p>
                      <p className="text-[10px] text-[var(--fc-text-muted)]">Paid Out</p>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--fc-text-muted)] flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                    Rating: {avg > 0 ? `${avg.toFixed(1)}★ (${tutor.ratingCount})` : 'No ratings yet'}
                  </p>

                  <form onSubmit={(e) => void handleIssuePayout(e, tutor)} className="space-y-2.5 pt-2 border-t border-[var(--fc-border)]">
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="1"
                        max="50000"
                        step="1"
                        required
                        value={payoutAmountByTutor[tutor.tutorId] || ''}
                        onChange={(e) =>
                          setPayoutAmountByTutor((prev) => ({
                            ...prev,
                            [tutor.tutorId]: e.target.value,
                          }))
                        }
                        placeholder="Amount ($)"
                        className="fc-input w-28 h-10 px-3 text-xs fc-mono"
                      />
                      <input
                        type="text"
                        maxLength={400}
                        value={payoutNoteByTutor[tutor.tutorId] || ''}
                        onChange={(e) =>
                          setPayoutNoteByTutor((prev) => ({
                            ...prev,
                            [tutor.tutorId]: e.target.value,
                          }))
                        }
                        placeholder="Progress reward note..."
                        className="fc-input flex-1 h-10 px-3 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="fc-btn-primary w-full h-10 text-xs inline-flex items-center justify-center gap-1.5"
                    >
                      <DollarSign className="w-4 h-4" />
                      {busy ? 'Signing payout...' : 'Pay Tutor for Great Progress'}
                    </button>
                  </form>
                </article>
              );
            })}
          </div>

          <section className="fc-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-[var(--fc-text)]">
              Issued Admin Progress Payouts
            </h2>
            {payouts.length === 0 ? (
              <p className="text-sm text-[var(--fc-text-secondary)]">
                No admin progress payouts recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--fc-border)] text-xs text-[var(--fc-text-muted)]">
                      <th className="py-2 pr-4 font-medium">Ref</th>
                      <th className="py-2 pr-4 font-medium">Tutor</th>
                      <th className="py-2 pr-4 font-medium">Progress & Note</th>
                      <th className="py-2 pr-4 font-medium text-right">Amount</th>
                      <th className="py-2 font-medium text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--fc-border)]">
                    {payouts.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 fc-mono text-xs text-[var(--fc-text)]">{p.payoutRef}</td>
                        <td className="py-3 pr-4 text-xs font-medium text-[var(--fc-text)]">{p.tutorName}</td>
                        <td className="py-3 pr-4 text-xs text-[var(--fc-text-secondary)]">
                          <span className="block">{p.note}</span>
                          <span className="text-[11px] text-[var(--fc-text-muted)]">{p.progressSummary}</span>
                        </td>
                        <td className="py-3 pr-4 fc-mono text-right font-semibold text-[var(--fc-green)]">
                          ${p.amount.toFixed(2)}
                        </td>
                        <td className="py-3 text-right text-xs text-[var(--fc-text-muted)]">
                          {formatRelativeTime(p.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
