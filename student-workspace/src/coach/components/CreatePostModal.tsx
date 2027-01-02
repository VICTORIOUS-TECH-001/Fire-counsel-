import React, { useRef, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  Image as ImageIcon,
  Link2,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { STUDY_TOPICS } from '../types';
import { COMMUNITY_IMAGES } from '../data/communitySpaces';

interface CreatePostModalProps {
  open: boolean;
  initialMode: 'question' | 'post';
  user: User | null;
  onClose: () => void;
  onSignIn: () => void;
  onSubmit: (input: {
    topic: string;
    title: string;
    body: string;
    tags: string[];
    imageUrl: string;
  }) => Promise<void>;
}

export function CreatePostModal({
  open,
  initialMode,
  user,
  onClose,
  onSignIn,
  onSubmit,
}: CreatePostModalProps) {
  const [postMode, setPostMode] = useState<'question' | 'post'>(initialMode);
  const [topic, setTopic] = useState<string>('Contract Law');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setError('Please pick an image smaller than 4.5 MB.');
      return;
    }
    setUploading(true);
    try {
      const { uploadCoachFile } = await import('../lib/coachApi.ts');
      const url = await uploadCoachFile(file, 'coach_post_image');
      setImageUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed. Please try again.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!user) {
      onSignIn();
      return;
    }
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (cleanTitle.length < 4) {
      setError('Add a clear headline (at least 4 characters).');
      return;
    }
    if (cleanBody.length < 8) {
      setError('Write a brief explanation or question detail.');
      return;
    }
    setSubmitting(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 5);
      await onSubmit({ topic, title: cleanTitle, body: cleanBody, tags, imageUrl });
      setTitle('');
      setBody('');
      setTagsText('');
      setImageUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create question or community post"
    >
      <form
        onSubmit={handleSubmit}
        className="fc-card w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--fc-border)]">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setPostMode('question')}
              className={`text-sm font-semibold pb-2 -mb-[9px] border-b-2 transition-colors ${
                postMode === 'question'
                  ? 'border-[var(--fc-accent)] text-[var(--fc-accent)]'
                  : 'border-transparent text-[var(--fc-text-secondary)]'
              }`}
            >
              Ask Question
            </button>
            <button
              type="button"
              onClick={() => setPostMode('post')}
              className={`text-sm font-semibold pb-2 -mb-[9px] border-b-2 transition-colors ${
                postMode === 'post'
                  ? 'border-[var(--fc-accent)] text-[var(--fc-accent)]'
                  : 'border-transparent text-[var(--fc-text-secondary)]'
              }`}
            >
              Create Post
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--fc-text-muted)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
            Community space
          </label>
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="fc-input w-full h-11 px-3.5 text-sm cursor-pointer"
          >
            {STUDY_TOPICS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
            {postMode === 'question' ? 'Your question' : 'Post headline'}
          </label>
          <input
            type="text"
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              postMode === 'question'
                ? 'Start with "What", "How", "Why"...'
                : 'Share a study insight, case breakdown, or campus update'
            }
            className="fc-input w-full h-11 px-3.5 text-[15px] font-medium"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-[var(--fc-text-secondary)]">Details</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setBody((prev) =>
                    prev.trim()
                      ? prev
                      : 'FACTS:\n\nISSUE:\n\nRULE / AUTHORITY:\n\nMY QUESTION / WHERE I AM STUCK:\n'
                  )
                }
                className="h-6 px-2 rounded-md border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] hover:border-[var(--fc-accent-border)]"
              >
                + IRAC outline
              </button>
              <button
                type="button"
                onClick={() =>
                  setBody((prev) =>
                    prev.trim()
                      ? prev
                      : 'CASE NAME & YEAR:\n\nMATERIAL FACTS:\n\nHOLDING / RATIO:\n\nPOLICY / EXAM CRITIQUE:\n'
                  )
                }
                className="h-6 px-2 rounded-md border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-[11px] font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] hover:border-[var(--fc-accent-border)]"
              >
                + Case brief
              </button>
            </div>
          </div>
          <textarea
            rows={4}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Give context, cases, or what part you want tutors and students to weigh in on..."
            className="fc-input w-full p-3.5 text-[14.5px] leading-relaxed"
          />
        </div>

        {/* Media attachment bar */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="fc-btn-secondary h-9 px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Uploading...' : 'Upload photo'}
            </button>
            <button
              type="button"
              onClick={() => setShowUrlInput((v) => !v)}
              className="h-9 px-3 rounded-xl border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-xs font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] inline-flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              Image URL
            </button>
          </div>

          {showUrlInput && (
            <input
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://... or /src/assets/images/..."
              className="fc-input w-full h-10 px-3 text-xs"
            />
          )}

          {/* Quick editorial study cover picker */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-[var(--fc-text-muted)] inline-flex items-center gap-1">
              <ImageIcon className="w-3 h-3" />
              Or pick a community cover photo
            </span>
            <div className="grid grid-cols-5 gap-2">
              {COMMUNITY_IMAGES.map((img) => {
                const selected = imageUrl === img.url;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setImageUrl(selected ? '' : img.url)}
                    className={`relative aspect-[16/10] rounded-lg overflow-hidden border-2 transition-all ${
                      selected
                        ? 'border-[var(--fc-accent)] ring-2 ring-[var(--fc-accent-soft)]'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                    title={img.label}
                  >
                    <img
                      src={img.url}
                      alt={img.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {imageUrl && (
            <div className="relative rounded-xl overflow-hidden border border-[var(--fc-border)] aspect-[16/9]">
              <img
                src={imageUrl}
                alt="Post preview"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                aria-label="Remove image"
                onClick={() => setImageUrl('')}
                className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
            Tags (comma separated, optional)
          </label>
          <input
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="contract, case-brief, exams"
            className="fc-input w-full h-10 px-3.5 text-sm"
          />
        </div>

        {error && <p className="text-xs text-[var(--fc-red)]">{error}</p>}

        <div className="pt-2 border-t border-[var(--fc-border)] flex items-center justify-between gap-3">
          <span className="text-xs text-[var(--fc-text-muted)]">
            {user ? 'Publishing to community feed' : 'Sign in required to publish'}
          </span>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="fc-btn-primary h-10 px-5 text-sm inline-flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
            {submitting ? 'Publishing...' : postMode === 'question' ? 'Post question' : 'Publish post'}
          </button>
        </div>
      </form>
    </div>
  );
}
