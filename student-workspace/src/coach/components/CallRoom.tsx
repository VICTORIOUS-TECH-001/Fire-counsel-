import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Mic,
  MicOff,
  MonitorUp,
  NotebookPen,
  PhoneOff,
  Send,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { realtime } from '../lib/realtime';
import type { CallType } from '../types';

interface CallRoomProps {
  sessionId: string;
  peerName: string;
  topic?: string;
  currentUserId: string;
  initialMode: CallType;
  onSaveNotesToChat?: (notes: string) => Promise<void>;
  onEnd: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function CallRoom({
  sessionId,
  peerName,
  topic,
  currentUserId,
  initialMode,
  onSaveNotesToChat,
  onEnd,
}: CallRoomProps) {
  const [callMode, setCallMode] = useState<'voice' | 'video'>(
    initialMode === 'voice' ? 'voice' : 'video'
  );
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(initialMode !== 'voice');
  const [screenSharing, setScreenSharing] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [peerCount, setPeerCount] = useState(1);
  const [mediaNotice, setMediaNotice] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  // Real-time Shared Study Pad
  const [padOpen, setPadOpen] = useState(true);
  const [sharedNotes, setSharedNotes] = useState(() =>
    `Topic: ${topic || 'Study Coaching'}\n\n1. Key Issue / Question:\n\n2. Authorities & Rules:\n\n3. Next Revision Steps:\n`
  );
  const [lastSyncedBy, setLastSyncedBy] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSavedBanner, setNotesSavedBanner] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const noteSyncTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    async function initMediaAndPeer() {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      pc.ontrack = (event) => {
        if (!active) return;
        const [stream] = event.streams;
        if (remoteVideoRef.current && stream) {
          remoteVideoRef.current.srcObject = stream;
          setRemoteConnected(true);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          realtime.send({
            type: 'call:ice',
            roomId: sessionId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (!active) return;
        if (pc.connectionState === 'connected') {
          setRemoteConnected(true);
        } else if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          setRemoteConnected(false);
        }
      };

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setMediaNotice(
            'Camera and microphone APIs are unavailable in this browser context. Shared Study Pad & room signaling remain active.'
          );
        } else {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: callMode === 'video',
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          stream.getTracks().forEach((track) => {
            pc.addTrack(track, stream);
          });
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
          }

          // Live Mic Input Meter for immediate audio confidence
          try {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx && stream.getAudioTracks().length > 0) {
              const ctx = new AudioCtx();
              audioCtxRef.current = ctx;
              const src = ctx.createMediaStreamSource(stream);
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 256;
              src.connect(analyser);
              const data = new Uint8Array(analyser.frequencyBinCount);
              const updateLevel = () => {
                if (!active) return;
                analyser.getByteFrequencyData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) sum += data[i];
                const avg = sum / data.length;
                setMicLevel(Math.min(100, Math.round((avg / 64) * 100)));
                levelRafRef.current = window.requestAnimationFrame(updateLevel);
              };
              levelRafRef.current = window.requestAnimationFrame(updateLevel);
            }
          } catch {
            // AudioContext meter optional
          }
        }
      } catch {
        setMediaNotice(
          'Camera or microphone permission was declined. You can still stay in the Fire Counsel classroom and use the Shared Study Pad while adjusting permissions.'
        );
      }

      realtime.joinRoom(sessionId);
      realtime.send({ type: 'call:join', roomId: sessionId, mode: callMode });
    }

    void initMediaAndPeer();

    const unsubscribe = realtime.subscribe(async (msg) => {
      const pc = pcRef.current;
      if (!pc || msg.roomId !== sessionId) return;

      if (msg.type === 'room:peers' && Array.isArray(msg.peers)) {
        setPeerCount(Math.max(1, msg.peers.length));
      }

      if (msg.type === 'call:note_sync' && msg.fromUserId !== currentUserId && typeof msg.content === 'string') {
        setSharedNotes(msg.content);
        if (typeof msg.fromName === 'string' && msg.fromName) {
          setLastSyncedBy(msg.fromName);
        }
      }

      if (msg.type === 'call:join' && msg.fromUserId !== currentUserId) {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          realtime.send({
            type: 'call:offer',
            roomId: sessionId,
            sdp: offer,
          });
        } catch {
          // ignore negotiation race
        }
      }

      if (msg.type === 'call:offer' && msg.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          realtime.send({
            type: 'call:answer',
            roomId: sessionId,
            sdp: answer,
          });
        } catch {
          // ignore negotiation race
        }
      }

      if (msg.type === 'call:answer' && msg.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
        } catch {
          // ignore
        }
      }

      if (msg.type === 'call:ice' && msg.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
        } catch {
          // ignore
        }
      }

      if (msg.type === 'call:leave' && msg.fromUserId !== currentUserId) {
        setRemoteConnected(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
      if (levelRafRef.current) window.cancelAnimationFrame(levelRafRef.current);
      if (noteSyncTimerRef.current) window.clearTimeout(noteSyncTimerRef.current);
      audioCtxRef.current?.close().catch(() => undefined);
      realtime.send({ type: 'call:leave', roomId: sessionId });
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      pcRef.current?.close();
      pcRef.current = null;
    };
  }, [sessionId, currentUserId, callMode]);

  function handleNotesChange(next: string) {
    setSharedNotes(next);
    setLastSyncedBy('You');
    if (noteSyncTimerRef.current) window.clearTimeout(noteSyncTimerRef.current);
    noteSyncTimerRef.current = window.setTimeout(() => {
      realtime.send({
        type: 'call:note_sync',
        roomId: sessionId,
        content: next.slice(0, 8000),
      });
    }, 120);
  }

  function applyNoteTemplate(kind: 'irac' | 'action') {
    const template =
      kind === 'irac'
        ? `Topic: ${topic || 'Problem Question'}\n\nISSUE:\n- \n\nRULE & AUTHORITIES:\n- \n\nAPPLICATION:\n- \n\nCONCLUSION:\n- `
        : `Session Summary (${peerName})\n\n1. Clarified Concepts:\n- \n\n2. Cases to Memorize:\n- \n\n3. Homework Before Next Call:\n- `;
    handleNotesChange(template);
  }

  async function handleSaveToSessionChat() {
    if (!onSaveNotesToChat || !sharedNotes.trim()) return;
    setSavingNotes(true);
    try {
      await onSaveNotesToChat(sharedNotes.trim());
      setNotesSavedBanner(true);
      window.setTimeout(() => setNotesSavedBanner(false), 2200);
    } finally {
      setSavingNotes(false);
    }
  }

  function downloadCallNotes() {
    const blob = new Blob([`${sharedNotes}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fire-counsel-call-notes-${sessionId.slice(0, 8)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toggleMic() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  }

  function toggleCam() {
    const stream = localStreamRef.current;
    if (!stream) {
      setCallMode((prev) => (prev === 'video' ? 'voice' : 'video'));
      setCamEnabled((prev) => !prev);
      return;
    }
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) {
      setCallMode('video');
      setCamEnabled(true);
      return;
    }
    const next = !camEnabled;
    videoTracks.forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  }

  async function toggleScreenShare() {
    const pc = pcRef.current;
    if (!pc) return;
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && camTrack) {
        await sender.replaceTrack(camTrack);
      }
      setScreenSharing(false);
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
      }
      screenTrack.onended = () => {
        setScreenSharing(false);
      };
      setScreenSharing(true);
    } catch {
      // user cancelled picker
    }
  }

  function copyLink() {
    const url = `${window.location.origin}/?session=${encodeURIComponent(sessionId)}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {
      setCopied(false);
    });
  }

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050505]/95 backdrop-blur-md flex flex-col p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-label="Fire Counsel Live Classroom"
    >
      {/* Top Bar */}
      <div className="max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 pb-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#FF8A00]">
            Fire Counsel {callMode === 'video' ? 'Video Classroom' : 'Voice Classroom'}
            {topic ? ` · ${topic}` : ''}
          </p>
          <h2 className="fc-display text-xl sm:text-2xl text-[#F5F5F5] truncate">
            {peerName}
          </h2>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <span className="fc-mono text-xs sm:text-sm text-[#A1A1AA] inline-flex items-center gap-1.5">
            <Users className="w-4 h-4" />
            {peerCount}
          </span>
          <span className="fc-mono text-xs sm:text-sm font-medium text-[#F5F5F5]">
            {mm}:{ss}
          </span>
          <button
            type="button"
            onClick={() => setPadOpen((v) => !v)}
            className={`h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
              padOpen
                ? 'border-[#FF8A00]/60 bg-[#FF8A00]/15 text-[#FFB02E]'
                : 'border-white/15 bg-[#151518] text-[#F5F5F5] hover:border-[#FF8A00]/50'
            }`}
          >
            <NotebookPen className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Study Pad</span>
          </button>
          <button
            type="button"
            onClick={copyLink}
            className="h-9 px-3 rounded-xl border border-white/15 bg-[#151518] text-xs font-medium text-[#F5F5F5] inline-flex items-center gap-1.5 hover:border-[#FF8A00]/50"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>

      {/* Main Classroom Stage + Shared Study Pad */}
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Video / Voice Stage */}
        <div
          className={`${
            padOpen ? 'lg:col-span-7' : 'lg:col-span-12'
          } grid grid-cols-1 md:grid-cols-2 gap-4 min-h-[260px]`}
        >
          {/* Remote Peer */}
          <div className="relative rounded-2xl overflow-hidden bg-[#101012] border border-white/10 flex items-center justify-center min-h-[200px]">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${remoteConnected ? 'block' : 'hidden'}`}
            />
            {!remoteConnected && (
              <div className="text-center p-6 space-y-2">
                <div className="w-16 h-16 rounded-full mx-auto bg-[#1D1610] border border-[#FF8A00]/40 flex items-center justify-center text-2xl font-semibold text-[#FF8A00]">
                  {peerName.slice(0, 1).toUpperCase()}
                </div>
                <p className="text-base font-medium text-[#F5F5F5]">{peerName}</p>
                <p className="text-xs text-[#A1A1AA]">
                  Waiting for participant to join the room...
                </p>
              </div>
            )}
            <span className="absolute bottom-3 left-3 text-xs font-medium text-[#F5F5F5] bg-black/60 px-2.5 py-1 rounded-lg">
              {peerName}
            </span>
          </div>

          {/* Local Preview */}
          <div className="relative rounded-2xl overflow-hidden bg-[#101012] border border-white/10 flex items-center justify-center min-h-[200px]">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover ${camEnabled && callMode === 'video' ? 'block' : 'hidden'}`}
            />
            {(!camEnabled || callMode === 'voice') && (
              <div className="text-center p-6 space-y-2">
                <div className="w-16 h-16 rounded-full mx-auto bg-[#151518] border border-white/15 flex items-center justify-center text-[#FF8A00]">
                  {micEnabled ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6 text-[#EF4444]" />}
                </div>
                <p className="text-sm font-medium text-[#F5F5F5]">
                  You ({callMode === 'voice' ? 'Audio only' : 'Camera off'})
                </p>
              </div>
            )}
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F5F5F5] bg-black/60 px-2.5 py-1 rounded-lg">
                You
              </span>
              {/* Real Mic Audio Level Meter */}
              <div
                className="bg-black/60 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5"
                title={micEnabled ? 'Microphone input level' : 'Microphone muted'}
              >
                <span className="text-[10px] text-[#A1A1AA] fc-mono">MIC</span>
                <div className="w-14 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      micEnabled ? 'bg-[#22C55E]' : 'bg-[#EF4444]'
                    }`}
                    style={{ width: `${micEnabled ? Math.max(8, micLevel) : 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Live Shared Study Pad */}
        {padOpen && (
          <aside className="lg:col-span-5 rounded-2xl bg-[#101012] border border-white/10 p-4 flex flex-col gap-3 min-h-[280px]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#F5F5F5] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#FF8A00]" />
                  Shared Study Pad
                </h3>
                <p className="text-[11px] text-[#A1A1AA] truncate">
                  {lastSyncedBy ? `Live synced · Last edit by ${lastSyncedBy}` : 'Co-edit IRAC outlines & notes live with your peer'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPadOpen(false)}
                aria-label="Close Study Pad"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#A1A1AA] hover:text-white lg:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyNoteTemplate('irac')}
                className="h-7 px-2.5 rounded-lg border border-white/10 bg-[#151518] text-[11px] font-medium text-[#F5F5F5] hover:border-[#FF8A00]/50"
              >
                IRAC template
              </button>
              <button
                type="button"
                onClick={() => applyNoteTemplate('action')}
                className="h-7 px-2.5 rounded-lg border border-white/10 bg-[#151518] text-[11px] font-medium text-[#F5F5F5] hover:border-[#FF8A00]/50"
              >
                Action plan
              </button>
              <button
                type="button"
                onClick={downloadCallNotes}
                className="h-7 px-2.5 rounded-lg border border-white/10 bg-[#151518] text-[11px] font-medium text-[#A1A1AA] hover:text-white inline-flex items-center gap-1 ml-auto"
              >
                <Download className="w-3 h-3" />
                .txt
              </button>
            </div>

            <textarea
              value={sharedNotes}
              onChange={(e) => handleNotesChange(e.target.value)}
              placeholder="Write shared problem outlines, case citations, or session takeaways here — updates sync live..."
              className="flex-1 w-full min-h-[160px] rounded-xl bg-[#0B0B0D] border border-white/10 p-3 text-sm text-[#F5F5F5] placeholder-[#777780] leading-relaxed focus:outline-none focus:border-[#FF8A00]"
            />

            {onSaveNotesToChat && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#22C55E]">
                  {notesSavedBanner ? 'Saved to session chat!' : ''}
                </span>
                <button
                  type="button"
                  disabled={savingNotes || !sharedNotes.trim()}
                  onClick={() => void handleSaveToSessionChat()}
                  className="fc-btn-primary h-9 px-3.5 text-xs inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  {savingNotes ? 'Saving...' : 'Save notes to session chat'}
                </button>
              </div>
            )}
          </aside>
        )}
      </div>

      {mediaNotice && (
        <p className="max-w-6xl w-full mx-auto mt-3 text-xs text-[#FFB02E] text-center">
          {mediaNotice}
        </p>
      )}

      {/* Controls */}
      <div className="max-w-6xl w-full mx-auto pt-4 flex items-center justify-center gap-3 shrink-0">
        <button
          type="button"
          onClick={toggleMic}
          aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
          className={`w-12 h-12 rounded-2xl flex items-center justify-center border transition-colors ${
            micEnabled
              ? 'bg-[#151518] border-white/15 text-[#F5F5F5]'
              : 'bg-[#EF4444]/20 border-[#EF4444]/50 text-[#EF4444]'
          }`}
        >
          {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={toggleCam}
          aria-label={camEnabled ? 'Turn off camera' : 'Turn on camera'}
          className={`w-12 h-12 rounded-2xl flex items-center justify-center border transition-colors ${
            camEnabled
              ? 'bg-[#151518] border-white/15 text-[#F5F5F5]'
              : 'bg-[#EF4444]/20 border-[#EF4444]/50 text-[#EF4444]'
          }`}
        >
          {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
          aria-label={screenSharing ? 'Stop sharing screen' : 'Share screen'}
          className={`w-12 h-12 rounded-2xl flex items-center justify-center border transition-colors ${
            screenSharing
              ? 'bg-[#FF8A00]/20 border-[#FF8A00]/60 text-[#FF8A00]'
              : 'bg-[#151518] border-white/15 text-[#F5F5F5]'
          }`}
        >
          <MonitorUp className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onEnd}
          aria-label="End Fire Counsel call"
          className="h-12 px-5 rounded-2xl bg-[#EF4444] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#DC2626] transition-colors"
        >
          <PhoneOff className="w-4 h-4" />
          End call
        </button>
      </div>
    </div>
  );
}
