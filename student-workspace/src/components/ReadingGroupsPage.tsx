import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  MessageSquare,
  FileText,
  Send,
  Sparkles,
  Link2,
  Flag,
  CheckCircle2,
  X,
  Trash2,
  Copy,
  Check,
  CheckCheck,
  Paperclip,
  ArrowLeft,
  CornerUpLeft,
  Scale,
  Search,
  Upload,
  Download,
  Clock,
  Info,
  BookOpen,
} from 'lucide-react';
import { apiFetch, authorizedFetch } from '../lib/api.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type {
  KnowledgeSource,
  ReadingGroup,
  ReadingGroupChatFileMeta,
  ReadingGroupEvent,
  ReadingGroupInvitation,
  ReadingGroupJoinRequest,
  ReadingGroupMember,
  ReadingGroupMessage,
  ReadingGroupPost,
  ReadingGroupSharedMaterial,
  ReadingGroupTopic,
  SubjectRecord,
  UserProfile,
} from '../shared/types.ts';

interface ReadingGroupsPageProps {
  user: UserProfile;
  groups: ReadingGroup[];
  subjects: SubjectRecord[];
  sources: KnowledgeSource[];
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string | null) => void;
  onRefreshGroups: () => Promise<void>;
  onOpenSourceInLibrary?: (sourceId: string) => void;
  onCreateExamFromSource?: (source: KnowledgeSource) => void;
}

type RoomTab = 'chat' | 'posts' | 'materials' | 'plan' | 'info';

interface GroupDetailData {
  group: ReadingGroup;
  members: ReadingGroupMember[];
  posts: ReadingGroupPost[];
  messages: ReadingGroupMessage[];
  materials: ReadingGroupSharedMaterial[];
  chatFiles?: ReadingGroupChatFileMeta[];
  topics: ReadingGroupTopic[];
  events: ReadingGroupEvent[];
  invitations: ReadingGroupInvitation[];
  joinRequests: ReadingGroupJoinRequest[];
}

const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const SENDER_ACCENTS = [
  { text: 'text-[#FF8C1A]', avatarBg: 'bg-[#FF8C1A]/25 border-[#FF8C1A]/40 text-[#FF8C1A]' },
  { text: 'text-emerald-400', avatarBg: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' },
  { text: 'text-sky-400', avatarBg: 'bg-sky-500/20 border-sky-500/40 text-sky-300' },
  { text: 'text-amber-300', avatarBg: 'bg-amber-500/20 border-amber-500/40 text-amber-300' },
  { text: 'text-violet-300', avatarBg: 'bg-violet-500/20 border-violet-500/40 text-violet-300' },
  { text: 'text-rose-300', avatarBg: 'bg-rose-500/20 border-rose-500/40 text-rose-300' },
];

function getSenderAccent(senderId: string) {
  let hash = 0;
  for (let i = 0; i < senderId.length; i += 1) {
    hash = (hash * 31 + senderId.charCodeAt(i)) >>> 0;
  }
  return SENDER_ACCENTS[hash % SENDER_ACCENTS.length];
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'ST'
  );
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const ReadingGroupsPage: React.FC<ReadingGroupsPageProps> = ({
  user,
  groups,
  subjects,
  sources,
  selectedGroupId,
  onSelectGroup,
  onRefreshGroups,
  onOpenSourceInLibrary,
  onCreateExamFromSource,
}) => {
  const { copy, workspace } = useWorkspaceConfig();
  const [detail, setDetail] = useState<GroupDetailData | null>(null);
  const [roomTab, setRoomTab] = useState<RoomTab>('chat');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');

  // Create group modal
  const [createOpen, setCreateOpen] = useState(false);
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gSubject, setGSubject] = useState(subjects[0]?.id ?? 'contract-law');
  const [gPrivacy, setGPrivacy] = useState<'private' | 'discoverable'>('private');
  const [gJoinPolicy, setGJoinPolicy] = useState<'invitation_only' | 'request' | 'open'>('invitation_only');
  const [gRules, setGRules] = useState('Cite verified Nigerian and Common Law authorities.');

  // Join by invite token
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // WhatsApp Chat state
  const [chatBody, setChatBody] = useState('');
  const [replyTo, setReplyTo] = useState<ReadingGroupMessage | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [aiAction, setAiAction] = useState<'explain_passage' | 'discussion_questions' | 'revision_quiz' | 'summarise_discussion'>('explain_passage');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Instant Share File / Document Modal (10 MB DB File OR Library/Note)
  const [shareDocModalOpen, setShareDocModalOpen] = useState(false);
  const [shareDocMode, setShareDocMode] = useState<'file' | 'upload' | 'library'>('file');
  const [selectedBinaryFile, setSelectedBinaryFile] = useState<File | null>(null);
  const [fileRetentionHours, setFileRetentionHours] = useState<number>(168);
  const [fileError, setFileError] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docSubjectId, setDocSubjectId] = useState(subjects[0]?.id ?? 'contract-law');
  const [docContent, setDocContent] = useState('');
  const [docExistingSourceId, setDocExistingSourceId] = useState(sources[0]?.id ?? '');
  const [docCaption, setDocCaption] = useState('');
  const [docAlsoCreatePost, setDocAlsoCreatePost] = useState(false);
  const [docBusy, setDocBusy] = useState(false);

  // Posts tab state
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postSourceId, setPostSourceId] = useState('');
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});

  // Topics & Events
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [evtTitle, setEvtTitle] = useState('');
  const [evtType, setEvtType] = useState<'reading_session' | 'revision' | 'group_exam'>('reading_session');
  const [evtDate, setEvtDate] = useState(() => new Date(Date.now() + 86400_000).toISOString().slice(0, 16));

  // Invitations
  const [inviteEmail, setInviteEmail] = useState('');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  // Auto-select first joined group on initial mount for immediate WhatsApp split experience on wide screens
  useEffect(() => {
    if (!selectedGroupId && groups.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 1024) {
      const firstJoined = groups.find((g) => Boolean(g.myRole));
      if (firstJoined) {
        onSelectGroup(firstJoined.id);
      }
    }
  }, [selectedGroupId, groups, onSelectGroup]);

  async function loadGroupDetail(groupId: string) {
    setLoadingDetail(true);
    try {
      const res = await apiFetch<GroupDetailData>(`/api/reading-groups/${groupId}`);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    if (selectedGroupId) {
      void loadGroupDetail(selectedGroupId);
    } else {
      setDetail(null);
    }
  }, [selectedGroupId]);

  // Refresh active reading group room periodically against Fire Counsel's Express API
  useEffect(() => {
    if (!selectedGroupId) return;
    const poll = window.setInterval(() => {
      if (!document.hidden) void loadGroupDetail(selectedGroupId);
    }, 12_000);

    return () => {
      window.clearInterval(poll);
    };
  }, [selectedGroupId]);

  useEffect(() => {
    if (roomTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [detail?.messages.length, roomTab]);

  // Auto-expand WhatsApp textarea vertically as text wraps or spans multiple lines
  useEffect(() => {
    const el = chatTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 144);
    el.style.height = `${Math.max(24, nextHeight)}px`;
  }, [chatBody, roomTab, selectedGroupId]);

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
    try {
      const res = await apiFetch<{ group: ReadingGroup }>('/api/reading-groups', {
        method: 'POST',
        body: JSON.stringify({
          name: gName,
          description: gDesc,
          subjectId: gSubject,
          institution: user.institution,
          academicLevel: user.academicLevel,
          privacy: gPrivacy,
          joinPolicy: gJoinPolicy,
          rules: gRules,
        }),
      });
      setCreateOpen(false);
      setGName('');
      setGDesc('');
      await onRefreshGroups();
      onSelectGroup(res.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to create reading group');
    }
  }

  async function handleJoinByToken(e: React.FormEvent) {
    e.preventDefault();
    setActionMsg(null);
    try {
      const res = await apiFetch<{ group: ReadingGroup }>('/api/reading-groups/join-by-token', {
        method: 'POST',
        body: JSON.stringify({ token: inviteTokenInput }),
      });
      setInviteTokenInput('');
      setInviteOpen(false);
      await onRefreshGroups();
      onSelectGroup(res.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Invalid invite code');
    }
  }

  async function handleJoinGroup(group: ReadingGroup) {
    setActionMsg(null);
    try {
      if (group.joinPolicy === 'open') {
        await apiFetch(`/api/reading-groups/${group.id}/join`, { method: 'POST' });
        await onRefreshGroups();
        onSelectGroup(group.id);
      } else {
        await apiFetch(`/api/reading-groups/${group.id}/join-requests`, {
          method: 'POST',
          body: JSON.stringify({ message: `Requesting to join from ${user.institution} (${user.academicLevel}).` }),
        });
        setActionMsg(`Join request sent to ${group.name}.`);
      }
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to join group');
    }
  }

  async function sendGroupTextMessage() {
    if (!detail || !chatBody.trim()) return;
    setActionMsg(null);
    try {
      const res = await apiFetch<{ message: ReadingGroupMessage }>(`/api/reading-groups/${detail.group.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: chatBody,
          replyToId: replyTo?.id ?? null,
        }),
      });
      setChatBody('');
      setReplyTo(null);
      setDetail((prev) =>
        prev && !prev.messages.some((m) => m.id === res.message.id)
          ? { ...prev, messages: [...prev.messages, res.message] }
          : prev
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to send message');
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    await sendGroupTextMessage();
  }

  function handleChatBinaryFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedBinaryFile(null);
      return;
    }
    if (file.size > MAX_CHAT_FILE_BYTES) {
      setSelectedBinaryFile(null);
      setFileError(`"${file.name}" is ${formatFileSize(file.size)}, which exceeds the 10 MB database upload limit.`);
      return;
    }
    if (file.size === 0) {
      setSelectedBinaryFile(null);
      setFileError('Selected file is empty.');
      return;
    }
    setSelectedBinaryFile(file);
  }

  async function handleDownloadGroupFile(fileId: string, filename: string) {
    if (!detail) return;
    setDownloadingFileId(fileId);
    setActionMsg(null);
    try {
      const res = await authorizedFetch(`/api/reading-groups/${detail.group.id}/files/${fileId}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'File has expired or could not be downloaded.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Download failed');
      await loadGroupDetail(detail.group.id);
    } finally {
      setDownloadingFileId(null);
    }
  }

  async function handleInstantFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!docTitle) {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    const text = await file.text().catch(() => '');
    if (text && text.trim().length >= 15) {
      setDocContent(text.slice(0, 50000));
    } else {
      setActionMsg('Paste extracted document text below so members can read and search it immediately, or switch to Upload File (Max 10 MB) for binary attachments.');
    }
  }

  async function handleShareDocumentImmediately(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setActionMsg(null);
    setFileError(null);
    setDocBusy(true);
    try {
      if (shareDocMode === 'file') {
        if (!selectedBinaryFile) {
          setFileError('Please choose a file (up to 10 MB) to upload.');
          setDocBusy(false);
          return;
        }
        if (selectedBinaryFile.size > MAX_CHAT_FILE_BYTES) {
          setFileError('Selected file exceeds the 10 MB upload limit.');
          setDocBusy(false);
          return;
        }
        const formData = new FormData();
        formData.append('file', selectedBinaryFile);
        formData.append('caption', docCaption);
        formData.append('retentionHours', String(fileRetentionHours));
        formData.append('createPost', String(docAlsoCreatePost));
        if (replyTo?.id) formData.append('replyToId', replyTo.id);

        const res = await authorizedFetch(`/api/reading-groups/${detail.group.id}/files`, {
          method: 'POST',
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `File upload failed (${res.status})`);
        }
        setShareDocModalOpen(false);
        setSelectedBinaryFile(null);
        setDocCaption('');
        setReplyTo(null);
        await Promise.all([loadGroupDetail(detail.group.id), onRefreshGroups()]);
        setActionMsg('File uploaded to temporary database storage and sent in group chat.');
        return;
      }

      const payload =
        shareDocMode === 'library'
          ? {
              existingSourceId: docExistingSourceId,
              caption: docCaption,
              createPost: docAlsoCreatePost,
            }
          : {
              title: docTitle,
              subjectId: docSubjectId,
              contentFull: docContent,
              caption: docCaption,
              createPost: docAlsoCreatePost,
            };

      await apiFetch(`/api/reading-groups/${detail.group.id}/share-document`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setShareDocModalOpen(false);
      setDocTitle('');
      setDocContent('');
      setDocCaption('');
      await Promise.all([loadGroupDetail(detail.group.id), onRefreshGroups()]);
      setActionMsg(
        docAlsoCreatePost
          ? 'Document shared directly in group chat, Shared Docs, and Group Posts.'
          : 'Document shared immediately in group chat and Shared Docs.'
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to share document immediately');
    } finally {
      setDocBusy(false);
    }
  }

  async function handleRunGroupAssistant(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !aiPrompt.trim()) return;
    setAiBusy(true);
    setActionMsg(null);
    try {
      const res = await apiFetch<{ message: ReadingGroupMessage }>(`/api/reading-groups/${detail.group.id}/ai-assistant`, {
        method: 'POST',
        body: JSON.stringify({ action: aiAction, prompt: aiPrompt }),
      });
      setAiPrompt('');
      setAssistantOpen(false);
      setDetail((prev) =>
        prev && !prev.messages.some((m) => m.id === res.message.id)
          ? { ...prev, messages: [...prev.messages, res.message] }
          : prev
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Study synthesis is currently unavailable');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/posts`, {
        method: 'POST',
        body: JSON.stringify({
          title: postTitle,
          body: postBody,
          sourceId: postSourceId || null,
        }),
      });
      setPostTitle('');
      setPostBody('');
      setPostSourceId('');
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to publish group post');
    }
  }

  async function handleReplyPost(postId: string) {
    if (!detail) return;
    const text = replyTextMap[postId]?.trim();
    if (!text) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/posts/${postId}/replies`, {
        method: 'POST',
        body: JSON.stringify({ body: text }),
      });
      setReplyTextMap((prev) => ({ ...prev, [postId]: '' }));
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to post reply');
    }
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ inviteeEmail: inviteEmail || undefined, maxUses: 10, expiresInDays: 7 }),
      });
      setInviteEmail('');
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to create invitation');
    }
  }

  async function handleRevokeInvite(invitationId: string) {
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/invitations/${invitationId}`, { method: 'DELETE' });
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to revoke invitation');
    }
  }

  async function handleReviewJoinRequest(requestId: string, decision: 'approved' | 'declined') {
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/join-requests/${requestId}`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to update join request');
    }
  }

  async function handleRemoveMember(targetUserId: string) {
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/members/${targetUserId}`, { method: 'DELETE' });
      await loadGroupDetail(detail.group.id);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to remove member');
    }
  }

  async function handleReportMessage(msgId: string) {
    if (!detail) return;
    setActionMsg(null);
    try {
      await apiFetch(`/api/reading-groups/${detail.group.id}/reports`, {
        method: 'POST',
        body: JSON.stringify({ targetType: 'message', targetId: msgId, reason: 'Flagged by member for moderator review' }),
      });
      setActionMsg('Message reported to group moderators.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to submit report');
    }
  }

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) =>
      `${g.name} ${g.subjectName ?? ''} ${g.description}`.toLowerCase().includes(q)
    );
  }, [groups, groupSearch]);

  const messageMap = useMemo(() => {
    const map = new Map<string, ReadingGroupMessage>();
    (detail?.messages ?? []).forEach((m) => map.set(m.id, m));
    return map;
  }, [detail?.messages]);

  const isAdmin = detail ? (detail.group.myRole === 'owner' || detail.group.myRole === 'admin') : false;

  return (
    <div className="space-y-4">
      {/* Page Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
            {copy.readingGroupsHeading}
          </h1>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            {copy.readingGroupsSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setInviteOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#121319] px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/50"
          >
            <Link2 className="w-3.5 h-3.5 text-[#FF8C1A]" />
            <span>Join by Code</span>
          </button>
          {workspace.allowReadingGroupCreation && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721] whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>New Group</span>
            </button>
          )}
        </div>
      </div>

      {inviteOpen && (
        <form
          onSubmit={handleJoinByToken}
          className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={inviteTokenInput}
            onChange={(e) => setInviteTokenInput(e.target.value)}
            placeholder="Paste reading group invitation code..."
            className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-xs font-mono-tabular text-neutral-900 dark:text-white"
          />
          <button type="submit" className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 py-2 text-xs font-semibold">
            Redeem Code
          </button>
        </form>
      )}

      {actionMsg && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-600 dark:text-amber-300 flex items-center justify-between">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="text-neutral-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* WhatsApp-Style Split Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#0D0E13] glass-tile overflow-hidden min-h-[640px] lg:h-[calc(100vh-12.5rem)]">
        {/* LEFT PANE: Group Conversations List */}
        <aside
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-neutral-200 dark:border-white/[0.08] flex flex-col ${
            selectedGroupId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-neutral-200 dark:border-white/[0.06]">
            <div className="relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Search study groups..."
                className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#08090C] pl-9 pr-3 py-2 text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-[#FF8C1A]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-white/[0.05]">
            {filteredGroups.map((g) => {
              const active = selectedGroupId === g.id;
              const initials = g.name
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? '')
                .join('');
              return (
                <div
                  key={g.id}
                  className={`p-3.5 transition-colors flex items-center justify-between gap-3 ${
                    active
                      ? 'bg-[#FF8C1A]/12 border-l-2 border-l-[#FF8C1A]'
                      : 'hover:bg-neutral-50 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (g.myRole) {
                        onSelectGroup(g.id);
                        setRoomTab('chat');
                      }
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#FF8C1A]/30 to-[#FF8C1A]/10 border border-[#FF8C1A]/30 text-[#FF8C1A] flex items-center justify-center font-display text-sm font-bold shrink-0">
                      {initials || 'RG'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                          {g.name}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-neutral-500 shrink-0">
                          {g.memberCount} members
                        </span>
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                        {g.subjectName ?? 'Law Study Circle'} · {g.myRole ? 'Active room' : g.joinPolicy.replace('_', ' ')}
                      </div>
                    </div>
                  </button>

                  {!g.myRole && (
                    <button
                      type="button"
                      onClick={() => void handleJoinGroup(g)}
                      className="rounded-lg border border-[#FF8C1A]/50 px-2.5 py-1.5 text-[11px] font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] shrink-0 hover:bg-[#FF8C1A] hover:text-[#171721] transition-colors"
                    >
                      {g.joinPolicy === 'open' ? 'Join' : 'Request'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* RIGHT PANE: WhatsApp-Style Active Group Room */}
        <section
          className={`lg:col-span-8 flex flex-col min-h-0 ${
            selectedGroupId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedGroupId || (!detail && loadingDetail) ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center mb-3">
                <MessageSquare className="w-7 h-7" />
              </div>
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                {loadingDetail ? 'Opening Reading Group...' : 'Select a Reading Group'}
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm">
                Chat live with peers, upload and share legal documents directly in chat, publish group posts, and coordinate study plans.
              </p>
            </div>
          ) : detail ? (
            <>
              {/* WhatsApp-Style Top Header Bar */}
              <div className="border-b border-neutral-200 dark:border-white/[0.08] bg-neutral-50/90 dark:bg-[#0B0C11]/95">
                <div className="px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectGroup(null)}
                      className="lg:hidden p-1.5 rounded-full text-neutral-600 dark:text-neutral-200 hover:bg-white/10"
                      aria-label="Back to groups list"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="relative w-10 h-10 rounded-full bg-gradient-to-br from-[#FF8C1A]/35 to-[#FF8C1A]/10 border border-[#FF8C1A]/40 text-[#FF8C1A] flex items-center justify-center font-display text-xs font-bold shrink-0">
                      {getInitials(detail.group.name)}
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0B0C11]" />
                    </div>
                    <button
                      type="button"
                      onClick={() => setRoomTab('info')}
                      className="min-w-0 text-left group"
                    >
                      <div className="text-sm sm:text-base font-semibold text-neutral-900 dark:text-white truncate group-hover:text-[#FF8C1A]">
                        {detail.group.name}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                        {detail.members.length} members · {detail.materials.length + (detail.chatFiles?.length ?? 0)} docs &amp; files
                      </div>
                    </button>
                  </div>

                  {/* Compact WhatsApp-Style Header Action Icons */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShareDocMode('file');
                        setShareDocModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#FF8C1A]/40 bg-[#FF8C1A]/12 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-3 py-1.5 text-xs font-semibold transition-colors"
                      title="Attach file up to 10 MB"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Attach (10MB)</span>
                    </button>
                    {workspace.allowGroupAiAssistant && (
                      <button
                        type="button"
                        onClick={() => {
                          setRoomTab('chat');
                          setAssistantOpen((v) => !v);
                        }}
                        className={`p-2 rounded-full border transition-colors ${
                          assistantOpen
                            ? 'border-[#FF8C1A] bg-[#FF8C1A]/20 text-[#FF8C1A]'
                            : 'border-neutral-200 dark:border-white/10 text-neutral-500 dark:text-neutral-300 hover:border-[#FF8C1A]/50'
                        }`}
                        title="Study Assistant"
                      >
                        <Sparkles className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRoomTab(roomTab === 'info' ? 'chat' : 'info')}
                      className={`p-2 rounded-full border transition-colors ${
                        roomTab === 'info'
                          ? 'border-[#FF8C1A] bg-[#FF8C1A]/20 text-[#FF8C1A]'
                          : 'border-neutral-200 dark:border-white/10 text-neutral-500 dark:text-neutral-300 hover:border-[#FF8C1A]/50'
                      }`}
                      title="Group Info"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Compact Room Mode Strip */}
                <div className="px-3.5 sm:px-4 pb-2 flex items-center gap-1.5 overflow-x-auto">
                  {[
                    { id: 'chat' as RoomTab, label: 'Chat' },
                    { id: 'posts' as RoomTab, label: `Posts (${detail.posts.length})` },
                    { id: 'materials' as RoomTab, label: `Shared Docs (${detail.materials.length + (detail.chatFiles?.length ?? 0)})` },
                    { id: 'plan' as RoomTab, label: 'Study Plan' },
                    { id: 'info' as RoomTab, label: 'Info' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setRoomTab(t.id)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        roomTab === t.id
                          ? 'bg-[#FF8C1A] text-[#171721]'
                          : 'bg-white dark:bg-white/[0.04] border border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/40'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* ROOM TAB 1: WHATSAPP-STYLE CHAT */}
              {roomTab === 'chat' && (
                <div className="flex-1 flex flex-col min-h-0">
                  {/* Optional Inline Study Assistant Drawer */}
                  {assistantOpen && workspace.allowGroupAiAssistant && (
                    <div className="p-3.5 border-b border-[#FF8C1A]/25 bg-[#FF8C1A]/[0.06] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#FF8C1A]">
                          <Sparkles className="w-4 h-4" />
                          <span>Study Assistant (Restricted to {detail.materials.length} Shared Group Materials)</span>
                        </div>
                        <button type="button" onClick={() => setAssistantOpen(false)} className="text-neutral-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <form onSubmit={handleRunGroupAssistant} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <select
                          value={aiAction}
                          onChange={(e) => setAiAction(e.target.value as any)}
                          className="sm:col-span-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0C10] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                        >
                          <option value="explain_passage">Explain shared material</option>
                          <option value="discussion_questions">Generate discussion prompts</option>
                          <option value="revision_quiz">Quick group revision quiz</option>
                          <option value="summarise_discussion">Summarise recent chat</option>
                        </select>
                        <input
                          type="text"
                          value={aiPrompt}
                          onChange={(e) => setAiPrompt(e.target.value)}
                          placeholder="Ask a question grounded in your group's shared documents..."
                          className="sm:col-span-6 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0C10] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={aiBusy}
                          className="sm:col-span-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] text-xs font-semibold px-3 py-2 disabled:opacity-50"
                        >
                          {aiBusy ? 'Posting...' : 'Post to Chat'}
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Chat Message Stream */}
                  <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3 bg-neutral-100/70 dark:bg-[#050608]/90">
                    <div className="flex justify-center">
                      <span className="rounded-lg border border-neutral-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#11131A]/95 px-3 py-1 text-[11px] text-neutral-500 dark:text-neutral-400 text-center">
                        Group members only · Share messages &amp; temporary files up to 10 MB directly in chat
                      </span>
                    </div>

                    {detail.messages.map((m) => {
                      const mine = m.senderId === user.id && !m.isAiAssistant;
                      const quoted = m.replyToId ? messageMap.get(m.replyToId) : null;
                      const linkedSource = m.attachmentSourceId ? sourceMap.get(m.attachmentSourceId) : null;
                      const senderStyle = getSenderAccent(m.senderId);
                      const roleLabel =
                        m.senderRole && m.senderRole !== 'member'
                          ? m.senderRole.charAt(0).toUpperCase() + m.senderRole.slice(1)
                          : null;

                      return (
                        <div
                          key={m.id}
                          className={`flex items-start gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                        >
                          {/* Incoming Sender Avatar like WhatsApp Group */}
                          {!mine && (
                            <div
                              className={`w-7 h-7 rounded-full border flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${
                                m.isAiAssistant
                                  ? 'border-[#FF8C1A]/50 bg-[#FF8C1A]/20 text-[#FF8C1A]'
                                  : senderStyle.avatarBg
                              }`}
                              title={m.senderName}
                            >
                              {m.isAiAssistant ? <Sparkles className="w-3.5 h-3.5" /> : getInitials(m.senderName)}
                            </div>
                          )}

                          <div
                            className={`max-w-[84%] sm:max-w-[74%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed shadow-sm break-words ${
                              m.isAiAssistant
                                ? 'border border-[#FF8C1A]/35 bg-[#FF8C1A]/12 text-neutral-900 dark:text-neutral-100 rounded-tl-sm'
                                : mine
                                ? 'bg-gradient-to-br from-[#FF8C1A] to-[#FF8C1A] text-[#171721] rounded-tr-sm'
                                : 'border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#171A23] text-neutral-900 dark:text-neutral-100 rounded-tl-sm'
                            }`}
                          >
                            {/* Explicit Sender Attribution Line Inside Every Bubble */}
                            <div className="flex items-center justify-between gap-3 mb-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`text-[11px] font-semibold truncate ${
                                    m.isAiAssistant
                                      ? 'text-[#FF8C1A]'
                                      : mine
                                      ? 'text-amber-100'
                                      : senderStyle.text
                                  }`}
                                >
                                  {m.isAiAssistant ? 'Fire Counsel Study Assistant' : mine ? `You (${user.fullName})` : m.senderName}
                                </span>
                                {roleLabel && !m.isAiAssistant && (
                                  <span
                                    className={`text-[10px] px-1.5 py-0.2 rounded border ${
                                      mine
                                        ? 'border-white/25 bg-black/15 text-amber-100'
                                        : 'border-white/10 bg-white/[0.05] text-neutral-400'
                                    }`}
                                  >
                                    {roleLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 opacity-75 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setReplyTo(m)}
                                  className="hover:opacity-100"
                                  title="Reply to message"
                                >
                                  <CornerUpLeft className="w-3 h-3" />
                                </button>
                                {!mine && !m.isAiAssistant && (
                                  <button
                                    type="button"
                                    onClick={() => handleReportMessage(m.id)}
                                    className="hover:text-amber-400"
                                    title="Report message"
                                  >
                                    <Flag className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Quoted Reply Preview */}
                            {quoted && (
                              <div className="mb-2 rounded-lg border-l-2 border-[#FF8C1A] bg-black/20 px-2.5 py-1.5 text-[11px] opacity-90">
                                <div className="font-semibold">{quoted.senderName}</div>
                                <div className="line-clamp-2">{quoted.body}</div>
                              </div>
                            )}

                            {/* Message Body */}
                            <div className="whitespace-pre-wrap break-words">{m.body}</div>

                            {/* Temporary Database Uploaded File Card (Up to 10 MB) */}
                            {m.attachmentFileId && m.attachmentFileName && (
                              <div className="mt-2.5 rounded-xl border border-black/15 dark:border-white/12 bg-black/20 dark:bg-[#090B10]/85 p-3 space-y-2">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-9 h-9 rounded-lg bg-[#FF8C1A]/20 text-[#FF8C1A] flex items-center justify-center shrink-0">
                                    <FileText className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold break-all">
                                      {m.attachmentFileName}
                                    </div>
                                    <div className="text-[10px] opacity-80 flex flex-wrap items-center gap-1.5 mt-0.5">
                                      <span className="font-mono-tabular">{formatFileSize(m.attachmentFileSizeBytes)}</span>
                                      <span aria-hidden="true">·</span>
                                      <span>{m.attachmentFileMimeType || 'Document'}</span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                                  <span className="inline-flex items-center gap-1 text-[10px] opacity-80">
                                    <Clock className="w-3 h-3" />
                                    {m.attachmentFileAvailable === false
                                      ? 'Expired & removed from database'
                                      : m.attachmentFileExpiresAt
                                      ? `Expires ${new Date(m.attachmentFileExpiresAt).toLocaleDateString()}`
                                      : 'Stored temporarily in database'}
                                  </span>

                                  {m.attachmentFileAvailable !== false && (
                                    <button
                                      type="button"
                                      disabled={downloadingFileId === m.attachmentFileId}
                                      onClick={() => void handleDownloadGroupFile(m.attachmentFileId!, m.attachmentFileName!)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-50 text-[#171721] px-2.5 py-1 text-[11px] font-semibold"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>{downloadingFileId === m.attachmentFileId ? 'Downloading...' : 'Download'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Permanent Knowledge Library Document Card */}
                            {(m.attachmentTitle || m.attachmentSourceId) && (
                              <div className="mt-2.5 rounded-xl border border-black/15 dark:border-white/12 bg-black/15 dark:bg-[#090B10]/80 p-3 space-y-2">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-lg bg-[#FF8C1A]/20 text-[#FF8C1A] flex items-center justify-center shrink-0">
                                    <FileText className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold truncate">
                                      {m.attachmentTitle ?? linkedSource?.title ?? 'Shared Legal Document'}
                                    </div>
                                    <div className="text-[10px] opacity-75">
                                      {linkedSource ? `${linkedSource.sourceType.replace('_', ' ')} · ${linkedSource.jurisdiction}` : 'Document attached in group'}
                                    </div>
                                  </div>
                                </div>

                                {m.attachmentSourceId && (
                                  <div className="flex items-center gap-2 pt-1">
                                    {onOpenSourceInLibrary && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenSourceInLibrary(m.attachmentSourceId!)}
                                        className="rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        Open &amp; Read
                                      </button>
                                    )}
                                    {linkedSource && onCreateExamFromSource && (
                                      <button
                                        type="button"
                                        onClick={() => onCreateExamFromSource(linkedSource)}
                                        className="inline-flex items-center gap-1 rounded-lg bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-2.5 py-1 text-[11px] font-semibold"
                                      >
                                        <Scale className="w-3 h-3" />
                                        <span>Practice Exam</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Timestamp + Delivery Ticks */}
                            <div className={`text-[10px] font-mono-tabular mt-1 flex items-center justify-end gap-1 ${mine ? 'text-amber-100/85' : 'text-neutral-400'}`}>
                              <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              {mine && <CheckCheck className="w-3.5 h-3.5 text-amber-200" />}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Reply Preview Banner */}
                  {replyTo && (
                    <div className="px-4 py-2 border-t border-neutral-200 dark:border-white/[0.08] bg-neutral-100 dark:bg-[#13151D] flex items-center justify-between text-xs">
                      <div className="min-w-0 border-l-2 border-[#FF8C1A] pl-2.5">
                        <div className="font-semibold text-[#FF8C1A]">Replying to {replyTo.senderName}</div>
                        <div className="text-neutral-500 truncate">{replyTo.body}</div>
                      </div>
                      <button type="button" onClick={() => setReplyTo(null)} className="text-neutral-400 hover:text-white p-1">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* WhatsApp-Style Vertically Auto-Expanding Composer */}
                  <form
                    onSubmit={handleSendMessage}
                    className="p-2.5 sm:p-3 border-t border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#090A0E] flex items-end gap-2"
                  >
                    <div className="flex-1 flex items-end gap-2 rounded-[26px] border border-neutral-300 dark:border-white/12 bg-white dark:bg-[#181B24] px-3 py-2 focus-within:border-[#FF8C1A]">
                      {workspace.allowGroupAiAssistant && (
                        <button
                          type="button"
                          onClick={() => setAssistantOpen((v) => !v)}
                          className={`p-1.5 rounded-full shrink-0 self-end transition-colors ${
                            assistantOpen
                              ? 'bg-[#FF8C1A]/20 text-[#FF8C1A]'
                              : 'text-neutral-400 hover:text-[#FF8C1A]'
                          }`}
                          title="Open Study Assistant"
                          aria-label="Open Study Assistant"
                        >
                          <Sparkles className="w-4 h-4" />
                        </button>
                      )}

                      <textarea
                        ref={chatTextareaRef}
                        rows={1}
                        value={chatBody}
                        onChange={(e) => setChatBody(e.target.value)}
                        onKeyDown={(e) => {
                          const isDesktopFinePointer =
                            typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
                          if (e.key === 'Enter' && !e.shiftKey && isDesktopFinePointer) {
                            e.preventDefault();
                            void sendGroupTextMessage();
                          }
                        }}
                        placeholder="Message group or paste notes..."
                        className="flex-1 max-h-36 min-h-[24px] resize-none bg-transparent text-sm leading-5 text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none overflow-y-auto break-words"
                      />

                      <button
                        type="button"
                        onClick={() => {
                          setShareDocMode('file');
                          setShareDocModalOpen(true);
                        }}
                        className="p-1.5 rounded-full text-neutral-500 dark:text-neutral-300 hover:text-[#FF8C1A] shrink-0 self-end"
                        title="Upload file up to 10 MB or attach library document"
                        aria-label="Attach file or document"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={!chatBody.trim()}
                      className="w-11 h-11 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-50 text-[#171721] flex items-center justify-center shrink-0 self-end shadow-md transition-colors"
                      aria-label="Send message"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}

              {/* ROOM TAB 2: GROUP POSTS & DISCUSSIONS */}
              {roomTab === 'posts' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  <form
                    onSubmit={handleCreatePost}
                    className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-[#12141B] glass-tile-inner p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                        Create Group Post
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setDocAlsoCreatePost(true);
                          setShareDocModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#FF8C1A] hover:underline"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload & Post Document</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={postTitle}
                      onChange={(e) => setPostTitle(e.target.value)}
                      placeholder="Post headline or legal topic..."
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#090A0E] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                    />
                    <textarea
                      required
                      rows={3}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      placeholder="Write notes, case analysis, or study questions for the whole group..."
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#090A0E] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <select
                        value={postSourceId}
                        onChange={(e) => setPostSourceId(e.target.value)}
                        className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                      >
                        <option value="">Attach a library document (optional)</option>
                        {sources.map((s) => (
                          <option key={s.id} value={s.id}>{s.title}</option>
                        ))}
                      </select>
                      <button type="submit" className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]">
                        Publish Post
                      </button>
                    </div>
                  </form>

                  <div className="space-y-4">
                    {detail.posts.map((post) => {
                      const postSource = post.sourceId ? sourceMap.get(post.sourceId) : null;
                      return (
                        <div
                          key={post.id}
                          className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 sm:p-5 space-y-3"
                        >
                          <div className="text-xs text-neutral-500 flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200">{post.authorName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{new Date(post.createdAt).toLocaleString()}</span>
                          </div>
                          <h4 className="text-base font-semibold text-neutral-900 dark:text-white">{post.title}</h4>
                          <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">{post.body}</p>

                          {(post.sourceTitle || post.sourceId) && (
                            <div className="rounded-xl border border-[#FF8C1A]/30 bg-[#FF8C1A]/8 p-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                                <BookOpen className="w-4 h-4" />
                                <span>{post.sourceTitle ?? postSource?.title}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                {post.sourceId && onOpenSourceInLibrary && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSourceInLibrary(post.sourceId!)}
                                    className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:underline"
                                  >
                                    Read Document
                                  </button>
                                )}
                                {postSource && onCreateExamFromSource && (
                                  <button
                                    type="button"
                                    onClick={() => onCreateExamFromSource(postSource)}
                                    className="rounded-lg bg-[#FF8C1A] text-[#171721] px-2.5 py-1 text-[11px] font-semibold"
                                  >
                                    Practice Exam
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {post.replies.length > 0 && (
                            <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-white/[0.06]">
                              {post.replies.map((rep) => (
                                <div key={rep.id} className="rounded-xl bg-neutral-50 dark:bg-[#0C0E13] px-3.5 py-2 text-xs">
                                  <span className="font-semibold text-neutral-900 dark:text-white">{rep.authorName}: </span>
                                  <span className="text-neutral-700 dark:text-neutral-300">{rep.body}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex gap-2 pt-1">
                            <input
                              type="text"
                              value={replyTextMap[post.id] ?? ''}
                              onChange={(e) => setReplyTextMap((prev) => ({ ...prev, [post.id]: e.target.value }))}
                              placeholder="Write a comment on this post..."
                              className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-1.5 text-xs text-neutral-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleReplyPost(post.id)}
                              className="rounded-xl border border-neutral-200 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
                            >
                              Reply
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ROOM TAB 3: SHARED DOCUMENTS & TEMPORARY 10MB CHAT FILES */}
              {roomTab === 'materials' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                      Group Document &amp; File Repository
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setShareDocMode('file');
                        setShareDocModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3.5 py-2 text-xs font-semibold text-[#171721]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload File (Max 10 MB) / Share Doc</span>
                    </button>
                  </div>

                  {/* Temporary Database Chat Files */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Temporary Chat Files ({detail.chatFiles?.length ?? 0} active in database)
                    </div>
                    {!detail.chatFiles || detail.chatFiles.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 p-4 text-xs text-neutral-500">
                        No active temporary chat files right now. Upload any file up to 10 MB directly from the chat paperclip icon.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {detail.chatFiles.map((cf) => (
                          <div
                            key={cf.id}
                            className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                                {cf.filename}
                              </div>
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                                {formatFileSize(cf.sizeBytes)} · By {cf.uploadedByName}
                              </div>
                              <div className="text-[10px] text-amber-500 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>Expires {new Date(cf.expiresAt).toLocaleString()}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={downloadingFileId === cf.id}
                              onClick={() => void handleDownloadGroupFile(cf.id, cf.filename)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-[#171721] shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{downloadingFileId === cf.id ? '...' : 'Download'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Permanent Knowledge Library Materials */}
                  <div className="space-y-2.5 pt-2 border-t border-neutral-200 dark:border-white/[0.06]">
                    <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Permanent Study Library Materials ({detail.materials.length})
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {detail.materials.map((mat) => {
                        const src = sourceMap.get(mat.sourceId);
                        return (
                          <div
                            key={mat.id}
                            className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 flex flex-col justify-between gap-3"
                          >
                            <div>
                              <div className="text-[11px] text-[#FF8C1A] dark:text-[#FF8C1A] font-semibold capitalize">
                                {mat.sourceType.replace('_', ' ')} {mat.citation ? `· ${mat.citation}` : ''}
                              </div>
                              <div className="text-sm font-semibold text-neutral-900 dark:text-white mt-0.5">{mat.title}</div>
                              {mat.description && <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{mat.description}</p>}
                              <div className="text-[11px] text-neutral-400 pt-1">
                                Shared by {mat.sharedByName} · {new Date(mat.createdAt).toLocaleDateString()}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {onOpenSourceInLibrary && (
                                <button
                                  type="button"
                                  onClick={() => onOpenSourceInLibrary(mat.sourceId)}
                                  className="rounded-lg border border-neutral-200 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
                                >
                                  Read Full Text
                                </button>
                              )}
                              {src && onCreateExamFromSource && (
                                <button
                                  type="button"
                                  onClick={() => onCreateExamFromSource(src)}
                                  className="rounded-lg bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3 py-1.5 text-xs font-semibold text-[#171721]"
                                >
                                  Practice Exam
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ROOM TAB 4: STUDY PLAN & SESSIONS */}
              {roomTab === 'plan' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Syllabus Reading Checklist</h3>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newTopicTitle.trim()) return;
                        await apiFetch(`/api/reading-groups/${detail.group.id}/topics`, {
                          method: 'POST',
                          body: JSON.stringify({ title: newTopicTitle }),
                        });
                        setNewTopicTitle('');
                        await loadGroupDetail(detail.group.id);
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={newTopicTitle}
                        onChange={(e) => setNewTopicTitle(e.target.value)}
                        placeholder="Add a syllabus reading task..."
                        className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                      <button type="submit" className="rounded-xl bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]">
                        Add Topic
                      </button>
                    </form>
                    <div className="space-y-2">
                      {detail.topics.map((top) => {
                        const done = top.completedByUsers.includes(user.id);
                        return (
                          <button
                            key={top.id}
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/reading-groups/${detail.group.id}/topics/${top.id}/toggle`, { method: 'POST' });
                              await loadGroupDetail(detail.group.id);
                            }}
                            className="w-full text-left rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-3.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3">
                              <CheckCircle2 className={`w-4 h-4 ${done ? 'text-emerald-500' : 'text-neutral-400'}`} />
                              <span className={`text-xs font-medium ${done ? 'line-through text-neutral-400' : 'text-neutral-900 dark:text-white'}`}>
                                {top.title}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono-tabular text-neutral-500">
                              {top.completedByUsers.length}/{detail.members.length} completed
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-neutral-200 dark:border-white/[0.06]">
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Group Study Sessions & Mock Exams</h3>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!evtTitle.trim()) return;
                        await apiFetch(`/api/reading-groups/${detail.group.id}/events`, {
                          method: 'POST',
                          body: JSON.stringify({
                            title: evtTitle,
                            eventType: evtType,
                            startsAt: new Date(evtDate).toISOString(),
                          }),
                        });
                        setEvtTitle('');
                        await loadGroupDetail(detail.group.id);
                      }}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={evtTitle}
                        onChange={(e) => setEvtTitle(e.target.value)}
                        placeholder="Session title..."
                        className="sm:col-span-2 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                      <input
                        type="datetime-local"
                        value={evtDate}
                        onChange={(e) => setEvtDate(e.target.value)}
                        className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs font-mono-tabular text-neutral-900 dark:text-white"
                      />
                      <button type="submit" className="rounded-xl bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]">
                        Schedule Event
                      </button>
                    </form>
                    <div className="space-y-2">
                      {detail.events.map((ev) => (
                        <div key={ev.id} className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-3.5 flex items-center justify-between gap-4">
                          <div>
                            <div className="text-[11px] font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] capitalize">
                              {ev.eventType.replace('_', ' ')}
                            </div>
                            <div className="text-xs font-semibold text-neutral-900 dark:text-white mt-0.5">{ev.title}</div>
                          </div>
                          <div className="font-mono-tabular text-[11px] text-neutral-500 shrink-0">
                            {new Date(ev.startsAt).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ROOM TAB 5: GROUP INFO, MEMBERS & INVITATIONS */}
              {roomTab === 'info' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 space-y-2">
                    <div className="text-xs font-semibold text-[#FF8C1A] uppercase tracking-wider">Group Charter & Rules</div>
                    <p className="text-sm text-neutral-800 dark:text-neutral-200">{detail.group.description}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Rules: {detail.group.rules}</p>
                  </div>

                  {isAdmin && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 space-y-3">
                        <h3 className="text-xs font-semibold text-neutral-900 dark:text-white">Invitation Codes</h3>
                        <form onSubmit={handleCreateInvite} className="flex gap-2">
                          <input
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            placeholder="Student email (optional)"
                            className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                          />
                          <button type="submit" className="rounded-xl bg-[#FF8C1A] px-3 py-2 text-xs font-semibold text-[#171721] whitespace-nowrap">
                            Create Code
                          </button>
                        </form>
                        <div className="space-y-1.5">
                          {detail.invitations.map((inv) => (
                            <div key={inv.id} className="flex items-center justify-between rounded-xl bg-neutral-50 dark:bg-[#0B0C10] px-3 py-2 text-xs">
                              <div className="min-w-0">
                                <span className="font-mono-tabular font-semibold text-neutral-900 dark:text-white">{inv.token}</span>
                                <span className="text-neutral-500 ml-2">{inv.usesCount}/{inv.maxUses}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(inv.token);
                                    setCopiedToken(inv.token);
                                    setTimeout(() => setCopiedToken(null), 1500);
                                  }}
                                  className="p-1.5 text-neutral-500 hover:text-white"
                                >
                                  {copiedToken === inv.token ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeInvite(inv.id)}
                                  className="p-1.5 text-neutral-500 hover:text-red-500"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner p-4 space-y-3">
                        <h3 className="text-xs font-semibold text-neutral-900 dark:text-white">
                          Pending Join Requests ({detail.joinRequests.length})
                        </h3>
                        {detail.joinRequests.length === 0 ? (
                          <p className="text-xs text-neutral-500">No pending requests.</p>
                        ) : (
                          detail.joinRequests.map((jr) => (
                            <div key={jr.id} className="rounded-xl bg-neutral-50 dark:bg-[#0B0C10] p-3 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-neutral-900 dark:text-white">{jr.userName}</div>
                                <div className="text-[11px] text-neutral-500 truncate">{jr.message}</div>
                              </div>
                              <div className="flex gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleReviewJoinRequest(jr.id, 'approved')}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReviewJoinRequest(jr.id, 'declined')}
                                  className="rounded-lg border border-neutral-300 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300"
                                >
                                  Decline
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14161E] glass-tile-inner divide-y divide-neutral-200 dark:divide-white/[0.06]">
                    {detail.members.map((m) => (
                      <div key={m.userId} className="p-3.5 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-neutral-900 dark:text-white">{m.fullName}</div>
                          <div className="text-[11px] text-neutral-500">
                            @{m.username} · {m.academicLevel} · <span className="capitalize text-[#FF8C1A] dark:text-[#FF8C1A]">{m.role}</span>
                          </div>
                        </div>
                        {isAdmin && m.userId !== user.id && m.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(m.userId)}
                            className="rounded-lg border border-red-500/30 px-2.5 py-1 text-xs font-medium text-red-500 hover:bg-red-500/10"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </section>
      </div>

      {/* Instant Share File (Max 10 MB Temporary DB) & Document Modal */}
      {shareDocModalOpen && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#11131A] glass-tile border border-neutral-200 dark:border-white/10 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Send File or Document to {detail.group.name}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Upload any file up to 10 MB directly into group chat (temporarily stored in the database) or share library notes.
                </p>
              </div>
              <button type="button" onClick={() => setShareDocModalOpen(false)} className="p-1.5 text-neutral-500 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-neutral-100 dark:bg-white/5">
              <button
                type="button"
                onClick={() => { setShareDocMode('file'); setFileError(null); }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold ${
                  shareDocMode === 'file'
                    ? 'bg-white dark:bg-[#1A1D26] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-500'
                }`}
              >
                File (Max 10 MB)
              </button>
              <button
                type="button"
                onClick={() => setShareDocMode('upload')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold ${
                  shareDocMode === 'upload'
                    ? 'bg-white dark:bg-[#1A1D26] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-500'
                }`}
              >
                Write Note
              </button>
              <button
                type="button"
                onClick={() => setShareDocMode('library')}
                className={`py-2 px-2 rounded-lg text-xs font-semibold ${
                  shareDocMode === 'library'
                    ? 'bg-white dark:bg-[#1A1D26] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-500'
                }`}
              >
                Library Source
              </button>
            </div>

            <form onSubmit={handleShareDocumentImmediately} className="space-y-3.5">
              {shareDocMode === 'file' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Select File (PDF, DOCX, Image, Text, Slides — Max 10 MB)
                    </label>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.txt,.md,.csv,.ppt,.pptx,.png,.jpg,.jpeg,.webp"
                      onChange={handleChatBinaryFilePick}
                      className="block w-full text-xs text-neutral-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#FF8C1A]/15 file:text-[#FF8C1A] dark:file:text-[#FF8C1A] file:font-semibold"
                    />
                    {selectedBinaryFile && (
                      <div className="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{selectedBinaryFile.name}</span>
                        <span className="font-mono-tabular shrink-0">{formatFileSize(selectedBinaryFile.size)} / 10 MB</span>
                      </div>
                    )}
                    {fileError && (
                      <div className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
                        {fileError}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Database Retention Window (Auto-Deletes After Expiry)
                    </label>
                    <select
                      value={fileRetentionHours}
                      onChange={(e) => setFileRetentionHours(Number(e.target.value))}
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                    >
                      <option value={24}>24 Hours (1 Day)</option>
                      <option value={168}>7 Days (Recommended)</option>
                      <option value={720}>30 Days</option>
                    </select>
                  </div>
                </>
              )}

              {shareDocMode === 'upload' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Optional Text File Import (.txt, .md, .csv)
                    </label>
                    <input
                      type="file"
                      accept=".txt,.md,.csv,.json"
                      onChange={handleInstantFilePick}
                      className="block w-full text-xs text-neutral-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#FF8C1A]/15 file:text-[#FF8C1A] dark:file:text-[#FF8C1A] file:font-semibold"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Document Title</label>
                      <input
                        type="text"
                        required
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="e.g., Week 4 Case Digest"
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subject</label>
                      <select
                        value={docSubjectId}
                        onChange={(e) => setDocSubjectId(e.target.value)}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                      >
                        {subjects.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Document Content</label>
                    <textarea
                      required
                      rows={4}
                      value={docContent}
                      onChange={(e) => setDocContent(e.target.value)}
                      placeholder="Paste lecture note, summary, or case brief text..."
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                    />
                  </div>
                </>
              )}

              {shareDocMode === 'library' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Select Library Source</label>
                  <select
                    value={docExistingSourceId}
                    onChange={(e) => setDocExistingSourceId(e.target.value)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                  >
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>{s.title}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Message / Caption</label>
                <textarea
                  rows={2}
                  value={docCaption}
                  onChange={(e) => setDocCaption(e.target.value)}
                  placeholder="Add an optional note for the group..."
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#090A0E] px-3 py-2 text-xs text-neutral-900 dark:text-white resize-y"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={docAlsoCreatePost}
                  onChange={(e) => setDocAlsoCreatePost(e.target.checked)}
                  className="accent-[#FF8C1A]"
                />
                <span>Also announce in Group Posts</span>
              </label>

              <button
                type="submit"
                disabled={docBusy || (shareDocMode === 'file' && !selectedBinaryFile)}
                className="w-full rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] py-2.5 text-xs font-semibold text-[#171721] disabled:opacity-50"
              >
                {docBusy
                  ? shareDocMode === 'file'
                    ? 'Uploading File to Database...'
                    : 'Sharing Document...'
                  : shareDocMode === 'file'
                  ? 'Upload & Send to Group Chat'
                  : 'Share Immediately in Group'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#14151A] glass-tile border border-neutral-200 dark:border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">Create Reading Group</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 text-neutral-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  value={gName}
                  onChange={(e) => setGName(e.target.value)}
                  placeholder="e.g., Evidence Act 2011 Revision Group"
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={gDesc}
                  onChange={(e) => setGDesc(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subject</label>
                  <select
                    value={gSubject}
                    onChange={(e) => setGSubject(e.target.value)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-2.5 py-2 text-xs text-neutral-900 dark:text-white"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Privacy</label>
                  <select
                    value={gPrivacy}
                    onChange={(e) => setGPrivacy(e.target.value as any)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-2.5 py-2 text-xs text-neutral-900 dark:text-white"
                  >
                    <option value="private">Private</option>
                    <option value="discoverable">Discoverable</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Join Policy</label>
                  <select
                    value={gJoinPolicy}
                    onChange={(e) => setGJoinPolicy(e.target.value as any)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-2.5 py-2 text-xs text-neutral-900 dark:text-white"
                  >
                    <option value="invitation_only">Invite Only</option>
                    <option value="request">Request</option>
                    <option value="open">Open</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Group Rules</label>
                <input
                  type="text"
                  value={gRules}
                  onChange={(e) => setGRules(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                />
              </div>
              <button type="submit" className="w-full rounded-xl bg-[#FF8C1A] py-2.5 text-xs font-semibold text-[#171721]">
                Create Reading Group
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
