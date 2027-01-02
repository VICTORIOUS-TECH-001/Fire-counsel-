import { useMemo, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  CheckCircle2,
  MessageSquare,
  Phone,
  Search,
  Star,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import {
  STUDY_TOPICS,
  getTutorAverageRating,
  getTutorSubscriptionFee,
  type Subscription,
  type TutorProfile,
} from '../types';

interface TutorsDirectoryViewProps {
  tutors: TutorProfile[];
  loading: boolean;
  user: User | null;
  mySubscriptions: Subscription[];
  onOpenExpertProfile: (tutorId: string) => void;
  onStartSession: (tutor: TutorProfile, callType: 'chat' | 'voice' | 'video', topic: string) => void;
  onBecomeTutor: () => void;
}

export function TutorsDirectoryView({
  tutors,
  loading,
  user,
  mySubscriptions,
  onOpenExpertProfile,
  onStartSession,
  onBecomeTutor,
}: TutorsDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('All');
  const [onlyOnline, setOnlyOnline] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tutors.filter((t) => {
      if (onlyOnline && t.onlineStatus === 'offline') return false;
      if (selectedTopic !== 'All') {
        const matchesTopic = t.topics.some(
          (tp) => tp.toLowerCase() === selectedTopic.toLowerCase()
        );
        if (!matchesTopic) return false;
      }
      if (!q) return true;
      return (
        t.displayName.toLowerCase().includes(q) ||
        t.headline.toLowerCase().includes(q) ||
        t.bio.toLowerCase().includes(q) ||
        (t.university || '').toLowerCase().includes(q) ||
        t.topics.some((tp) => tp.toLowerCase().includes(q))
      );
    });
  }, [tutors, search, selectedTopic, onlyOnline]);

  const userIsTutor = user ? tutors.some((t) => t.tutorId === user.uid) : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="fc-display text-3xl sm:text-4xl font-semibold text-[var(--fc-text)] text-balance">
            Verified & Ranked Tutors
          </h1>
          <p className="text-[15px] text-[var(--fc-text-secondary)] max-w-2xl">
            First-contact chat and Fire Counsel calls are free. Open any tutor’s Expert Profile to inspect academic credentials and subscribe to study their materials.
          </p>
        </div>

        {!userIsTutor && (
          <button
            type="button"
            onClick={onBecomeTutor}
            className="fc-btn-secondary h-11 px-4 text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4 text-[var(--fc-accent)]" />
            Apply as a tutor (CV & Transcripts)
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="fc-card p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search topic, university, or tutor name..."
            className="fc-input w-full h-11 pl-10 pr-4 text-sm"
          />
        </div>
        <select
          aria-label="Filter tutors by topic"
          value={selectedTopic}
          onChange={(e) => setSelectedTopic(e.target.value)}
          className="fc-input h-11 px-3.5 text-sm md:w-52 cursor-pointer"
        >
          <option value="All">All topics</option>
          {STUDY_TOPICS.map((tp) => (
            <option key={tp} value={tp}>
              {tp}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setOnlyOnline((v) => !v)}
          className={`h-11 px-4 rounded-xl border text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
            onlyOnline
              ? 'bg-[var(--fc-green-soft)] border-[var(--fc-green)]/40 text-[var(--fc-green)]'
              : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
          }`}
        >
          {onlyOnline ? 'Online only: On' : 'Online only'}
        </button>
      </div>

      {/* Ranked List */}
      {loading ? (
        <div className="fc-card p-10 text-center text-sm text-[var(--fc-text-secondary)]">
          Loading ranked tutors...
        </div>
      ) : filtered.length === 0 ? (
        <div className="fc-card p-10 text-center space-y-4">
          <Users className="w-8 h-8 mx-auto text-[var(--fc-text-muted)]" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[var(--fc-text)]">No matching tutors found</h2>
            <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
              Switch off the online filter, broaden your topic search, or submit your tutor application with CV and transcripts.
            </p>
          </div>
          {!userIsTutor && (
            <button
              type="button"
              onClick={onBecomeTutor}
              className="fc-btn-primary h-11 px-5 text-sm inline-flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              Apply as a tutor
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((tutor, idx) => {
            const avg = getTutorAverageRating(tutor);
            const subFee = getTutorSubscriptionFee(tutor);
            const isSelf = user?.uid === tutor.tutorId;
            const isSubscribed = mySubscriptions.some(
              (s) => s.tutorId === tutor.tutorId && s.status === 'active'
            );
            const statusText =
              tutor.onlineStatus === 'online'
                ? 'Online now'
                : tutor.onlineStatus === 'in_call'
                  ? 'In a call'
                  : 'Offline';
            const statusColor =
              tutor.onlineStatus === 'online'
                ? 'text-[var(--fc-green)]'
                : tutor.onlineStatus === 'in_call'
                  ? 'text-[var(--fc-accent)]'
                  : 'text-[var(--fc-text-muted)]';

            return (
              <article key={tutor.tutorId} className="fc-card p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenExpertProfile(tutor.tutorId)}
                      className="flex items-start gap-3 min-w-0 text-left group"
                    >
                      <span className="fc-mono text-sm font-semibold text-[var(--fc-accent)] pt-1 shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] flex items-center justify-center shrink-0">
                        {tutor.photoURL ? (
                          <img
                            src={tutor.photoURL}
                            alt={tutor.displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-lg font-semibold text-[var(--fc-accent)]">
                            {tutor.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h2 className="text-base font-semibold text-[var(--fc-text)] group-hover:text-[var(--fc-accent)] truncate">
                            {tutor.displayName}
                          </h2>
                          {tutor.verificationStatus === 'approved' && (
                            <CheckCircle2
                              className="w-4 h-4 text-[var(--fc-green)] shrink-0"
                              aria-label="Verified credentials"
                            />
                          )}
                        </div>
                        <p className="text-sm text-[var(--fc-text-secondary)] truncate">
                          {tutor.headline}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className={`font-medium ${statusColor}`}>{statusText}</span>
                          <span className="text-[var(--fc-text-muted)]" aria-hidden="true">·</span>
                          <span className="text-[var(--fc-text-muted)] fc-mono">
                            {tutor.studentsAttending} calls · {tutor.subscribersCount || 0} subs
                          </span>
                          <span className="text-[var(--fc-text-muted)]" aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[var(--fc-text-secondary)] fc-mono">
                            <Star className="w-3 h-3 text-[var(--fc-accent)]" />
                            {avg > 0 ? `${avg.toFixed(1)} (${tutor.ratingCount})` : 'New'}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="text-right shrink-0">
                      <p className="fc-mono text-base font-semibold text-[var(--fc-text)]">
                        {subFee > 0 ? `$${subFee}/mo` : 'Free'}
                      </p>
                      <p className="text-[11px] text-[var(--fc-green)] font-medium">
                        {isSubscribed ? 'Subscribed' : '1st call free'}
                      </p>
                    </div>
                  </div>

                  {tutor.bio && (
                    <p className="text-sm text-[var(--fc-text-secondary)] leading-relaxed line-clamp-2">
                      {tutor.bio}
                    </p>
                  )}

                  <p className="text-xs text-[var(--fc-text-muted)]">
                    {tutor.topics.join(' · ')}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--fc-border)] flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenExpertProfile(tutor.tutorId)}
                    className="fc-btn-secondary h-10 px-3.5 text-xs"
                  >
                    Expert Profile
                  </button>
                  {isSelf ? (
                    <button
                      type="button"
                      onClick={onBecomeTutor}
                      className="fc-btn-secondary h-10 px-4 text-xs flex-1"
                    >
                      Edit application & materials
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onStartSession(
                            tutor,
                            'chat',
                            selectedTopic !== 'All' ? selectedTopic : tutor.topics[0]
                          )
                        }
                        className="fc-btn-secondary h-10 px-3.5 text-xs flex-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Message
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStartSession(
                            tutor,
                            'voice',
                            selectedTopic !== 'All' ? selectedTopic : tutor.topics[0]
                          )
                        }
                        className="fc-btn-secondary h-10 px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        title="Fire Counsel voice call"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStartSession(
                            tutor,
                            'video',
                            selectedTopic !== 'All' ? selectedTopic : tutor.topics[0]
                          )
                        }
                        className="fc-btn-primary h-10 px-3.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Call
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
