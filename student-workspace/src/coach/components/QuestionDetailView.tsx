import React, { useMemo, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  MessageSquare,
  Reply,
  Send,
  Video,
} from 'lucide-react';
import {
  formatRelativeTime,
  type Answer,
  type Question,
  type TutorProfile,
  type VoteRecord,
} from '../types';

interface QuestionDetailViewProps {
  question: Question;
  answers: Answer[];
  loadingAnswers: boolean;
  user: User | null;
  rankedTutors: TutorProfile[];
  userVotes: Record<string, VoteRecord>;
  onBack: () => void;
  onSignIn: () => void;
  onVoteQuestion: (question: Question, value: 1 | -1) => Promise<void>;
  onVoteAnswer: (answer: Answer, value: 1 | -1) => Promise<void>;
  onPostAnswer: (body: string, parentAnswerId?: string) => Promise<void>;
  onAcceptAnswer: (answerId: string) => Promise<void>;
  onStartTutorSession: (
    tutor: TutorProfile,
    callType: 'chat' | 'voice' | 'video',
    topic: string,
    questionId: string,
    questionTitle: string
  ) => void;
  onOpenExpertProfile: (tutorId: string) => void;
}

export function QuestionDetailView({
  question,
  answers,
  loadingAnswers,
  user,
  rankedTutors,
  userVotes,
  onBack,
  onSignIn,
  onVoteQuestion,
  onVoteAnswer,
  onPostAnswer,
  onAcceptAnswer,
  onStartTutorSession,
  onOpenExpertProfile,
}: QuestionDetailViewProps) {
  const [answerBody, setAnswerBody] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const topLevelAnswers = useMemo(() => {
    return answers
      .filter((a) => !a.parentAnswerId)
      .sort((a, b) => {
        if (a.isAccepted !== b.isAccepted) return a.isAccepted ? -1 : 1;
        return b.voteCount - a.voteCount;
      });
  }, [answers]);

  const repliesByParent = useMemo(() => {
    const map: Record<string, Answer[]> = {};
    for (const a of answers) {
      if (a.parentAnswerId) {
        if (!map[a.parentAnswerId]) map[a.parentAnswerId] = [];
        map[a.parentAnswerId].push(a);
      }
    }
    return map;
  }, [answers]);

  const matchedTutors = useMemo(() => {
    const topicLower = question.topic.toLowerCase();
    return rankedTutors
      .filter((t) =>
        t.topics.some((tp) => tp.toLowerCase().includes(topicLower) || topicLower.includes(tp.toLowerCase()))
      )
      .slice(0, 3);
  }, [rankedTutors, question.topic]);

  const myQuestionVote = user ? (userVotes[`question_${question.id}_${user.uid}`]?.value ?? 0) : 0;

  async function handlePostTopLevel(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!user) {
      onSignIn();
      return;
    }
    if (answerBody.trim().length < 2) {
      setError('Write at least a brief explanation before posting.');
      return;
    }
    setSubmitting(true);
    try {
      await onPostAnswer(answerBody.trim(), '');
      setAnswerBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post answer.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostReply(e: React.FormEvent, parentId: string) {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    if (replyBody.trim().length < 2) return;
    setSubmitting(true);
    try {
      await onPostAnswer(replyBody.trim(), parentId);
      setReplyBody('');
      setReplyingTo(null);
    } finally {
      setSubmitting(false);
    }
  }

  function findTutorById(uid: string): TutorProfile | undefined {
    return rankedTutors.find((t) => t.tutorId === uid);
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to questions
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Question Card */}
          <article className="fc-card p-5 sm:p-6 flex gap-4">
            <div className="flex flex-col items-center gap-1 shrink-0 w-10">
              <button
                type="button"
                aria-label="Upvote question"
                onClick={() => onVoteQuestion(question, 1)}
                className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                  myQuestionVote === 1
                    ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                    : 'text-[var(--fc-text-muted)] hover:bg-[var(--fc-surface-elevated)]'
                }`}
              >
                <ArrowUp className="w-5 h-5" />
              </button>
              <span className="text-base font-semibold fc-mono text-[var(--fc-text)]">
                {question.voteCount}
              </span>
              <button
                type="button"
                aria-label="Downvote question"
                onClick={() => onVoteQuestion(question, -1)}
                className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                  myQuestionVote === -1
                    ? 'bg-[var(--fc-red-soft)] text-[var(--fc-red)]'
                    : 'text-[var(--fc-text-muted)] hover:bg-[var(--fc-surface-elevated)]'
                }`}
              >
                <ArrowDown className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fc-text-muted)]">
                <span className="text-[var(--fc-accent)] font-medium">{question.topic}</span>
                <span aria-hidden="true">·</span>
                <span>Asked by {question.authorName}</span>
                <span aria-hidden="true">·</span>
                <span>{formatRelativeTime(question.createdAt)}</span>
                {question.acceptedAnswerId && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--fc-green)] font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Resolved
                    </span>
                  </>
                )}
              </div>
              <h1 className="fc-display text-2xl sm:text-3xl font-semibold text-[var(--fc-text)] leading-tight text-balance">
                {question.title}
              </h1>
              {question.imageUrl && (
                <div className="rounded-xl overflow-hidden border border-[var(--fc-border)] aspect-[16/9] bg-[var(--fc-bg-secondary)]">
                  <img
                    src={question.imageUrl}
                    alt={question.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <p className="text-[15.5px] leading-[1.75] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                {question.body}
              </p>
              {question.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-[var(--fc-text-muted)]">
                  {question.tags.map((tag, i) => (
                    <React.Fragment key={tag}>
                      {i > 0 && <span aria-hidden="true">·</span>}
                      <span>#{tag}</span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </article>

          {/* Answers List */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[var(--fc-text)]">
              <span className="fc-mono">{answers.length}</span>{' '}
              {answers.length === 1 ? 'Community Answer' : 'Community Answers'}
            </h2>

            {loadingAnswers ? (
              <div className="fc-card p-6 text-center text-sm text-[var(--fc-text-secondary)]">
                Loading answers...
              </div>
            ) : topLevelAnswers.length === 0 ? (
              <div className="fc-card p-6 text-center text-sm text-[var(--fc-text-secondary)]">
                No answers yet. Share your explanation below to help this student.
              </div>
            ) : (
              <div className="space-y-3">
                {topLevelAnswers.map((ans) => {
                  const myVote = user ? (userVotes[`answer_${ans.id}_${user.uid}`]?.value ?? 0) : 0;
                  const tutor = findTutorById(ans.authorId);
                  const replies = repliesByParent[ans.id] || [];
                  const isQuestionAuthor = user?.uid === question.authorId;

                  return (
                    <div
                      key={ans.id}
                      className={`fc-card p-4 sm:p-5 space-y-3 ${
                        ans.isAccepted ? 'border-[var(--fc-green)]/50' : ''
                      }`}
                    >
                      <div className="flex gap-3.5">
                        <div className="flex flex-col items-center gap-1 shrink-0 w-9">
                          <button
                            type="button"
                            aria-label="Upvote answer"
                            onClick={() => onVoteAnswer(ans, 1)}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                              myVote === 1
                                ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                                : 'text-[var(--fc-text-muted)] hover:bg-[var(--fc-surface-elevated)]'
                            }`}
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <span className="text-sm font-semibold fc-mono">{ans.voteCount}</span>
                          <button
                            type="button"
                            aria-label="Downvote answer"
                            onClick={() => onVoteAnswer(ans, -1)}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                              myVote === -1
                                ? 'bg-[var(--fc-red-soft)] text-[var(--fc-red)]'
                                : 'text-[var(--fc-text-muted)] hover:bg-[var(--fc-surface-elevated)]'
                            }`}
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex-1 min-w-0 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fc-text-muted)]">
                              <span className="font-semibold text-[var(--fc-text)]">
                                {ans.authorName}
                              </span>
                              {ans.authorRole === 'tutor' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--fc-accent)] font-medium">Tutor</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{formatRelativeTime(ans.createdAt)}</span>
                              {ans.isAccepted && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--fc-green)] font-medium inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Accepted answer
                                  </span>
                                </>
                              )}
                            </div>

                            {isQuestionAuthor && !ans.isAccepted && (
                              <button
                                type="button"
                                onClick={() => onAcceptAnswer(ans.id)}
                                className="text-xs font-medium text-[var(--fc-green)] hover:underline whitespace-nowrap"
                              >
                                Mark accepted
                              </button>
                            )}
                          </div>

                          <p className="text-[15px] leading-[1.7] text-[var(--fc-text)] whitespace-pre-wrap break-words">
                            {ans.body}
                          </p>

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setReplyingTo(replyingTo === ans.id ? null : ans.id);
                                setReplyBody('');
                              }}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)]"
                            >
                              <Reply className="w-3.5 h-3.5" />
                              Reply
                            </button>

                            {tutor && tutor.tutorId !== user?.uid && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onStartTutorSession(
                                      tutor,
                                      'chat',
                                      question.topic,
                                      question.id,
                                      question.title
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fc-accent)] hover:underline"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  Message (Free 1st contact)
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onStartTutorSession(
                                      tutor,
                                      'video',
                                      question.topic,
                                      question.id,
                                      question.title
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]"
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  Fire Counsel call
                                </button>
                              </>
                            )}
                          </div>

                          {/* Nested Replies */}
                          {replies.length > 0 && (
                            <div className="mt-3 pl-4 border-l border-[var(--fc-border)] space-y-2.5">
                              {replies.map((rep) => (
                                <div key={rep.id} className="text-sm space-y-1">
                                  <div className="flex items-center gap-2 text-xs text-[var(--fc-text-muted)]">
                                    <span className="font-semibold text-[var(--fc-text)]">
                                      {rep.authorName}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatRelativeTime(rep.createdAt)}</span>
                                  </div>
                                  <p className="text-[var(--fc-text-secondary)] leading-relaxed whitespace-pre-wrap">
                                    {rep.body}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                          {replyingTo === ans.id && (
                            <form
                              onSubmit={(e) => handlePostReply(e, ans.id)}
                              className="mt-2 flex gap-2"
                            >
                              <input
                                type="text"
                                value={replyBody}
                                onChange={(e) => setReplyBody(e.target.value)}
                                placeholder="Add a follow-up comment..."
                                className="fc-input flex-1 h-10 px-3 text-sm"
                              />
                              <button
                                type="submit"
                                disabled={submitting}
                                className="fc-btn-secondary h-10 px-3.5 text-xs whitespace-nowrap"
                              >
                                Send
                              </button>
                            </form>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Answer Composer */}
          <form onSubmit={handlePostTopLevel} className="fc-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--fc-text)]">Your answer</h3>
            <textarea
              rows={4}
              maxLength={4000}
              value={answerBody}
              onChange={(e) => setAnswerBody(e.target.value)}
              placeholder="Write a clear, structured explanation with authorities, steps, or examples..."
              className="fc-input w-full p-4 text-[15px] leading-relaxed min-h-[120px]"
            />
            {error && <p className="text-xs text-[var(--fc-red)]">{error}</p>}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--fc-text-muted)]">
                {user ? 'Posting as verified member' : 'Sign in required to post answers'}
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="fc-btn-primary h-10 px-5 text-sm inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Posting...' : 'Post answer'}
              </button>
            </div>
          </form>
        </div>

        {/* Matched Tutors Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="fc-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--fc-text)]">
              Tutors for {question.topic}
            </h3>
            <p className="text-xs text-[var(--fc-text-muted)] leading-relaxed">
              First contact chat and Fire Counsel calls are free. Open a tutor’s Expert Profile to inspect credentials and subscribe to study materials.
            </p>
            {(matchedTutors.length > 0 ? matchedTutors : rankedTutors.slice(0, 3)).length === 0 ? (
              <p className="text-xs text-[var(--fc-text-secondary)] pt-2">
                No tutors listed for this topic yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--fc-border)]">
                {(matchedTutors.length > 0 ? matchedTutors : rankedTutors.slice(0, 3)).map((tutor) => (
                  <div key={tutor.tutorId} className="py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenExpertProfile(tutor.tutorId)}
                        className="text-sm font-semibold text-[var(--fc-text)] hover:text-[var(--fc-accent)] truncate text-left"
                      >
                        {tutor.displayName}
                      </button>
                      <span
                        className={`text-[11px] font-medium ${
                          tutor.onlineStatus === 'online'
                            ? 'text-[var(--fc-green)]'
                            : tutor.onlineStatus === 'in_call'
                              ? 'text-[var(--fc-accent)]'
                              : 'text-[var(--fc-text-muted)]'
                        }`}
                      >
                        {tutor.onlineStatus === 'online'
                          ? 'Online'
                          : tutor.onlineStatus === 'in_call'
                            ? 'In call'
                            : 'Offline'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--fc-text-muted)] fc-mono">
                      {tutor.subscribersCount || 0} subs · {tutor.studentsAttending} calls · 1st call free
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenExpertProfile(tutor.tutorId)}
                        className="fc-btn-secondary h-9 px-3 text-xs flex-1"
                      >
                        Profile
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStartTutorSession(
                            tutor,
                            'video',
                            question.topic,
                            question.id,
                            question.title
                          )
                        }
                        className="fc-btn-primary h-9 px-3 text-xs"
                      >
                        Call
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
