import React, { useEffect, useRef, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  ArrowLeft,
  Handshake,
  Lock,
  MessageSquare,
  Phone,
  Send,
  ShieldCheck,
  Star,
  Video,
  X,
} from 'lucide-react';
import {
  acceptBargain,
  declineBargain,
  fetchSessionMessages,
  proposeBargain,
  sendSessionMessage,
  submitStudentCommentAndRating,
  submitTutorFeedback,
  updateSessionCallState,
} from '../lib/coachApi';
import { realtime } from '../lib/realtime';
import {
  formatRelativeTime,
  type CoachingSession,
  type SessionMessage,
} from '../types';
import { CallRoom } from './CallRoom';

interface SessionWorkspaceProps {
  user: User | null;
  displayName: string;
  sessions: CoachingSession[];
  selectedSessionId: string | null;
  onSelectSession: (id: string | null) => void;
  onSignIn: () => void;
  onSessionsChanged: () => Promise<void>;
  onOpenTutors: () => void;
  onOpenExpertProfile: (tutorId: string) => void;
}

export function SessionWorkspace({
  user,
  displayName,
  sessions,
  selectedSessionId,
  onSelectSession,
  onSignIn,
  onSessionsChanged,
  onOpenTutors,
  onOpenExpertProfile,
}: SessionWorkspaceProps) {
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [bargainInput, setBargainInput] = useState('');
  const [bargainNote, setBargainNote] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState('');
  const [peerTyping, setPeerTyping] = useState(false);

  // Feedback state
  const [studentComment, setStudentComment] = useState('');
  const [studentRating, setStudentRating] = useState(5);
  const [tutorFeedback, setTutorFeedback] = useState('');

  // Live Call Room
  const [activeCall, setActiveCall] = useState<'voice' | 'video' | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const activeSession = sessions.find((s) => s.id === selectedSessionId) || null;
  const uid = user?.uid || '';
  const isStudent = activeSession ? activeSession.studentId === uid : false;
  const isTutor = activeSession ? activeSession.tutorId === uid : false;
  const peerName = activeSession
    ? isStudent
      ? activeSession.tutorName
      : activeSession.studentName
    : '';

  // Messages for the active session: Neon-backed, refreshed by polling and by
  // relay events. Only participants can read them (enforced by the API).
  useEffect(() => {
    if (!user || !activeSession) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    const load = () => {
      fetchSessionMessages(activeSession.id)
        .then((list) => {
          if (!cancelled) setMessages(list);
        })
        .catch(() => undefined);
    };
    load();
    const poll = window.setInterval(load, 4000);

    realtime.joinRoom(activeSession.id);
    const unsubWs = realtime.subscribe((msg) => {
      if (msg.roomId === activeSession.id && msg.type === 'session:typing' && msg.fromUserId !== user.uid) {
        setPeerTyping(true);
        if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 2400);
      }
      if (msg.roomId === activeSession.id && msg.type === 'session:message') load();
    });

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      unsubWs();
      realtime.leaveRoom(activeSession.id);
      setPeerTyping(false);
    };
  }, [user, activeSession?.id]);

  useEffect(() => {
    if (activeSession) {
      setStudentComment(activeSession.studentComment || '');
      setStudentRating(activeSession.studentRating || 5);
      setTutorFeedback(activeSession.tutorFeedback || '');
      setBargainInput(activeSession.bargainAmount > 0 ? String(activeSession.bargainAmount) : '');
      setActionError('');
    }
  }, [activeSession?.id]);

  if (!user) {
    return (
      <div className="fc-card p-10 text-center space-y-4">
        <MessageSquare className="w-8 h-8 mx-auto text-[var(--fc-accent)]" />
        <h1 className="fc-display text-2xl font-semibold">Live Sessions & Calls</h1>
        <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
          Your Fire Counsel session lets you chat privately with tutors, join live Fire Counsel video or voice calls, negotiate session fees, and manage payments. Browse the community freely while signed out.
        </p>
      </div>
    );
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !activeSession || !chatText.trim()) return;
    setSending(true);
    setActionError('');
    try {
      await sendSessionMessage(
        activeSession.id,
        user.uid,
        displayName,
        isStudent ? 'student' : 'tutor',
        'text',
        chatText.trim()
      );
      setChatText('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }

  async function handleProposeBargain(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !activeSession) return;
    const amount = Number(bargainInput);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000) {
      setActionError('Enter a valid amount between $1 and $10,000.');
      return;
    }
    setBusyAction(true);
    setActionError('');
    try {
      await proposeBargain(
        activeSession,
        user.uid,
        displayName,
        isStudent ? 'student' : 'tutor',
        amount,
        bargainNote
      );
      setBargainNote('');
      await onSessionsChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send bargain offer.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAcceptBargain() {
    if (!user || !activeSession) return;
    setBusyAction(true);
    setActionError('');
    try {
      await acceptBargain(activeSession, user.uid, displayName, isStudent ? 'student' : 'tutor');
      await onSessionsChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not accept offer.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeclineBargain() {
    if (!user || !activeSession) return;
    setBusyAction(true);
    setActionError('');
    try {
      await declineBargain(activeSession, user.uid, displayName, isStudent ? 'student' : 'tutor');
      await onSessionsChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not decline offer.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleStartCall(mode: 'voice' | 'video') {
    if (!user || !activeSession) return;
    setActiveCall(mode);
    try {
      await updateSessionCallState(activeSession.id, mode, true);
      await sendSessionMessage(
        activeSession.id,
        user.uid,
        displayName,
        isStudent ? 'student' : 'tutor',
        'call_event',
        `Started a Fire Counsel ${mode} call.`
      );
      await onSessionsChanged();
    } catch {
      // keep call room open even if metadata update lags
    }
  }

  async function handleEndCall() {
    setActiveCall(null);
    if (!activeSession) return;
    try {
      await updateSessionCallState(activeSession.id, 'chat', false);
      await onSessionsChanged();
    } catch {
      // ignore
    }
  }

  async function handleSaveStudentFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !activeSession || !studentComment.trim()) return;
    setBusyAction(true);
    setActionError('');
    try {
      await submitStudentCommentAndRating(
        activeSession,
        user.uid,
        displayName,
        studentComment,
        studentRating
      );
      await onSessionsChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save comment & rating.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSaveTutorFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !activeSession || !tutorFeedback.trim()) return;
    setBusyAction(true);
    setActionError('');
    try {
      await submitTutorFeedback(
        activeSession,
        user.uid,
        displayName,
        tutorFeedback,
        activeSession.status === 'open' || activeSession.status === 'paid'
      );
      await onSessionsChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send feedback.');
    } finally {
      setBusyAction(false);
    }
  }

  const isTerminal =
    activeSession?.status === 'completed' || activeSession?.status === 'cancelled';
  const canAcceptBargain =
    activeSession &&
    activeSession.status === 'bargaining' &&
    activeSession.bargainProposedBy !== '' &&
    activeSession.bargainProposedBy !== uid;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="fc-display text-3xl sm:text-4xl font-semibold text-[var(--fc-text)]">
          Live Sessions
        </h1>
        <p className="text-[15px] text-[var(--fc-text-secondary)]">
          Free first-contact chat, Fire Counsel voice & video calls, and session feedback.
        </p>
      </div>

      {sessions.length === 0 ? (
        <div className="fc-card p-10 text-center space-y-4">
          <MessageSquare className="w-8 h-8 mx-auto text-[var(--fc-text-muted)]" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-[var(--fc-text)]">No active sessions yet</h2>
            <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
              Pick a verified tutor to start a free first-contact chat or launch a Fire Counsel video or voice call.
            </p>
          </div>
          <button type="button" onClick={onOpenTutors} className="fc-btn-primary h-11 px-5 text-sm">
            Browse verified tutors
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Session List Sidebar */}
          <div
            className={`lg:col-span-4 space-y-2.5 ${activeSession ? 'hidden lg:block' : 'block'}`}
          >
            {sessions.map((ses) => {
              const selected = ses.id === activeSession?.id;
              const name = ses.studentId === uid ? ses.tutorName : ses.studentName;
              const roleLabel = ses.studentId === uid ? 'Tutor' : 'Student';
              return (
                <button
                  key={ses.id}
                  type="button"
                  onClick={() => onSelectSession(ses.id)}
                  className={`w-full text-left fc-card p-4 transition-colors space-y-1.5 ${
                    selected
                      ? 'border-[var(--fc-accent-border)] bg-[var(--fc-accent-soft)]'
                      : 'hover:border-[var(--fc-border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--fc-text)] truncate">
                      {name}
                    </span>
                    <span className="text-[11px] font-medium capitalize text-[var(--fc-accent)] shrink-0">
                      {ses.status}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--fc-text-secondary)] truncate">{ses.topic}</p>
                  <div className="flex items-center justify-between text-[11px] text-[var(--fc-text-muted)] fc-mono">
                    <span>{roleLabel}</span>
                    <span>
                      {ses.agreedAmount > 0
                        ? `$${ses.agreedAmount.toFixed(2)} agreed`
                        : 'Free 1st contact'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Session Workspace */}
          <div
            className={`lg:col-span-8 space-y-4 ${activeSession ? 'block' : 'hidden lg:block'}`}
          >
            {!activeSession ? (
              <div className="fc-card p-10 text-center text-sm text-[var(--fc-text-secondary)]">
                Select a session from the list to continue chatting or start a call.
              </div>
            ) : (
              <>
                {/* Session Header */}
                <div className="fc-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectSession(null)}
                      aria-label="Back to sessions"
                      className="lg:hidden w-9 h-9 rounded-lg border border-[var(--fc-border)] flex items-center justify-center shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-[var(--fc-text)] truncate">
                        {peerName}
                      </h2>
                      <p className="text-xs text-[var(--fc-text-muted)] truncate">
                        {activeSession.topic} · Status:{' '}
                        <span className="capitalize text-[var(--fc-accent)] font-medium">
                          {activeSession.status}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleStartCall('voice')}
                      className="fc-btn-secondary h-9 px-3 text-xs inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Voice
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartCall('video')}
                      className="fc-btn-primary h-9 px-3.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Fire Counsel call
                    </button>
                  </div>
                </div>

                {/* Free First Contact & Subscription Card */}
                <div className="fc-card p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[var(--fc-green)]" />
                        <h3 className="text-sm font-semibold text-[var(--fc-text)]">
                          Free First Contact · Study Subscriptions
                        </h3>
                      </div>
                      <p className="text-xs text-[var(--fc-text-secondary)]">
                        {isStudent
                          ? 'No student payment is required on first contact. Subscribe on this tutor’s Expert Profile to study their materials and posts.'
                          : 'First contact is free for students. Strong ratings, subscribers, and study materials help qualify you for Fire Counsel Admin progress payouts.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenExpertProfile(activeSession.tutorId)}
                      className="fc-btn-secondary h-9 px-3.5 text-xs whitespace-nowrap shrink-0"
                    >
                      Expert Profile & Materials
                    </button>
                  </div>

                  {(activeSession.status === 'open' || activeSession.status === 'bargaining') && (
                    <details className="pt-1">
                      <summary className="text-xs text-[var(--fc-text-muted)] cursor-pointer hover:text-[var(--fc-text)] inline-flex items-center gap-1.5">
                        <Handshake className="w-3.5 h-3.5" />
                        Optional follow-up fee agreement (only if arranging extended bespoke coaching)
                      </summary>
                      <div className="space-y-3 pt-3">
                        {canAcceptBargain && (
                          <div className="fc-card-elevated p-3.5 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm text-[var(--fc-text)]">
                              {peerName} proposed{' '}
                              <span className="fc-mono font-semibold text-[var(--fc-accent)]">
                                ${activeSession.bargainAmount.toFixed(2)}
                              </span>
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleDeclineBargain()}
                                className="fc-btn-secondary h-9 px-3 text-xs"
                              >
                                Decline
                              </button>
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleAcceptBargain()}
                                className="fc-btn-primary h-9 px-4 text-xs"
                              >
                                Accept ${activeSession.bargainAmount.toFixed(2)}
                              </button>
                            </div>
                          </div>
                        )}

                        <form
                          onSubmit={handleProposeBargain}
                          className="flex flex-col sm:flex-row gap-2.5"
                        >
                          <input
                            type="number"
                            min="1"
                            max="10000"
                            step="0.5"
                            required
                            value={bargainInput}
                            onChange={(e) => setBargainInput(e.target.value)}
                            placeholder="Amount (USD)"
                            className="fc-input h-10 px-3 text-sm sm:w-36 fc-mono"
                          />
                          <input
                            type="text"
                            maxLength={140}
                            value={bargainNote}
                            onChange={(e) => setBargainNote(e.target.value)}
                            placeholder="Optional note"
                            className="fc-input h-10 px-3 text-sm flex-1"
                          />
                          <button
                            type="submit"
                            disabled={busyAction}
                            className="fc-btn-secondary h-10 px-4 text-xs whitespace-nowrap"
                          >
                            {activeSession.status === 'bargaining' ? 'Counter offer' : 'Propose'}
                          </button>
                        </form>
                      </div>
                    </details>
                  )}

                  {actionError && <p className="text-xs text-[var(--fc-red)]">{actionError}</p>}
                </div>

                {/* Live Chat Stream */}
                <div className="fc-card flex flex-col overflow-hidden">
                  <div className="p-4 max-h-[360px] min-h-[220px] overflow-y-auto space-y-3">
                    {messages.length === 0 ? (
                      <p className="text-sm text-center text-[var(--fc-text-muted)] py-8">
                        Start the conversation by sending a message or proposing a session fee.
                      </p>
                    ) : (
                      messages.map((m) => {
                        const mine = m.senderId === uid;
                        const isSystemEvent = m.type !== 'text';
                        if (isSystemEvent) {
                          return (
                            <div
                              key={m.id}
                              className="mx-auto max-w-md text-center px-3.5 py-2 rounded-xl bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] text-xs text-[var(--fc-text-secondary)]"
                            >
                              <span className="font-semibold text-[var(--fc-text)]">{m.senderName}</span>{' '}
                              {m.body}
                            </div>
                          );
                        }
                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                                mine
                                  ? 'bg-[var(--fc-accent-soft)] border border-[var(--fc-accent-border)] text-[var(--fc-text)]'
                                  : 'bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] text-[var(--fc-text)]'
                              }`}
                            >
                              <p className="whitespace-pre-wrap break-words">{m.body}</p>
                            </div>
                            <span className="mt-1 px-1 text-[11px] text-[var(--fc-text-muted)]">
                              {mine ? 'You' : m.senderName} · {formatRelativeTime(m.createdAt)}
                            </span>
                          </div>
                        );
                      })
                    )}
                    {peerTyping && (
                      <p className="text-xs text-[var(--fc-text-muted)] italic">
                        {peerName} is typing...
                      </p>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {!isTerminal && (
                    <form
                      onSubmit={handleSendChat}
                      className="p-3 border-t border-[var(--fc-border)] flex gap-2"
                    >
                      <input
                        type="text"
                        maxLength={2000}
                        value={chatText}
                        onChange={(e) => {
                          setChatText(e.target.value);
                          realtime.send({ type: 'session:typing', roomId: activeSession.id });
                        }}
                        placeholder="Write a message or question..."
                        className="fc-input flex-1 h-11 px-3.5 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={sending || !chatText.trim()}
                        className="fc-btn-primary h-11 px-4 text-sm inline-flex items-center gap-1.5"
                      >
                        <Send className="w-4 h-4" />
                        Send
                      </button>
                    </form>
                  )}
                </div>

                {/* Comment & Feedback Exchange */}
                <div className="fc-card p-4 sm:p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-[var(--fc-text)]">
                    Student comment & tutor feedback
                  </h3>

                  {isStudent && !isTerminal && (
                    <form onSubmit={handleSaveStudentFeedback} className="space-y-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[var(--fc-text-secondary)] mr-2">Rating:</span>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setStudentRating(star)}
                            aria-label={`Rate ${star} stars`}
                            className="p-1"
                          >
                            <Star
                              className={`w-5 h-5 ${
                                star <= studentRating
                                  ? 'text-[var(--fc-accent)] fill-[var(--fc-accent)]'
                                  : 'text-[var(--fc-text-muted)]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={studentComment}
                        onChange={(e) => setStudentComment(e.target.value)}
                        placeholder="Share your comment about the explanation and coaching session..."
                        className="fc-input w-full p-3 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busyAction || !studentComment.trim()}
                        className="fc-btn-secondary h-10 px-4 text-xs"
                      >
                        Send comment & rating
                      </button>
                    </form>
                  )}

                  {activeSession.studentComment && (
                    <div className="fc-card-elevated p-3.5 text-sm space-y-1">
                      <p className="text-xs text-[var(--fc-text-muted)]">
                        Student comment · {activeSession.studentRating}/5 stars
                      </p>
                      <p className="text-[var(--fc-text)]">{activeSession.studentComment}</p>
                    </div>
                  )}

                  {isTutor && !isTerminal && (
                    <form onSubmit={handleSaveTutorFeedback} className="space-y-3 pt-2 border-t border-[var(--fc-border)]">
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={tutorFeedback}
                        onChange={(e) => setTutorFeedback(e.target.value)}
                        placeholder="Send closing study feedback back to the student..."
                        className="fc-input w-full p-3 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busyAction || !tutorFeedback.trim()}
                        className="fc-btn-primary h-10 px-4 text-xs"
                      >
                        {activeSession.status === 'open' || activeSession.status === 'paid'
                          ? 'Send feedback & complete session'
                          : 'Send feedback'}
                      </button>
                    </form>
                  )}

                  {activeSession.tutorFeedback && (
                    <div className="fc-card-elevated p-3.5 text-sm space-y-1">
                      <p className="text-xs text-[var(--fc-text-muted)]">Tutor feedback</p>
                      <p className="text-[var(--fc-text)]">{activeSession.tutorFeedback}</p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen WebRTC Call Room */}
      {activeCall && activeSession && (
        <CallRoom
          sessionId={activeSession.id}
          peerName={peerName}
          topic={activeSession.topic}
          currentUserId={user.uid}
          initialMode={activeCall}
          onSaveNotesToChat={async (notes) => {
            await sendSessionMessage(
              activeSession.id,
              user.uid,
              displayName,
              isStudent ? 'student' : 'tutor',
              'text',
              `Shared Study Pad Notes:\n\n${notes.slice(0, 1800)}`
            );
          }}
          onEnd={() => void handleEndCall()}
        />
      )}
    </div>
  );
}
