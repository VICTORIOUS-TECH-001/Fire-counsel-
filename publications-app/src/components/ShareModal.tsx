import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Mail,
  MessageCircle,
  Share2,
  Send,
  X,
} from 'lucide-react';
import { Article } from '../types';
import { buildShareLinks, recordShare } from '../lib/publications';

interface ShareModalProps {
  article: Article;
  onClose: () => void;
}

export function ShareModal({ article, onClose }: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [sharedVia, setSharedVia] = useState<string | null>(null);
  const share = useMemo(() => buildShareLinks(article), [article]);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const trackShare = (platform: string) => {
    setSharedVia(platform);
    recordShare(article.slug, platform);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
    } catch {
      const input = document.createElement('input');
      input.value = share.url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
    trackShare('copy');
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: article.title,
        text: `${article.title} — ${article.authorName}`,
        url: share.url,
      });
      trackShare('native');
    } catch {
      // user cancelled
    }
  };

  const handlePlatform = (platform: 'whatsapp' | 'twitter' | 'linkedin' | 'facebook' | 'telegram' | 'email') => {
    const link = share[platform];
    if (!link || link === '#') return;
    trackShare(platform);
    if (platform === 'email') {
      window.location.href = link;
      return;
    }
    window.open(link, '_blank', 'noopener,noreferrer,width=640,height=480');
  };

  return (
    <div className="no-print fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        aria-label="Close share dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-[2px] cursor-pointer"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${article.title}`}
        className="relative w-full max-w-[500px] rounded-t-[24px] sm:rounded-[24px] border border-[rgba(255,255,255,0.12)] bg-[#101012] p-5 sm:p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-[10px] bg-[#FF8A00]/15 border border-[#FF8A00]/30 flex items-center justify-center shrink-0">
              <Share2 className="w-4.5 h-4.5 text-[#FF8A00]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[18px] font-semibold text-[#F5F5F5] leading-tight">
                Share this Publication
              </h2>
              <p className="text-[12px] text-[#A1A1AA] truncate">{article.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-[10px] bg-[#151518] text-[#A1A1AA] hover:text-[#F5F5F5] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Deep link copy */}
        <div className="flex items-center gap-2 p-2 rounded-[12px] bg-[#080809] border border-[rgba(255,255,255,0.09)]">
          <span className="flex-1 min-w-0 truncate px-2 text-[12px] text-[#E7E7E7]">{share.url}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="fc-btn-primary h-[38px] px-3.5 text-[13px] shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </>
            )}
          </button>
        </div>

        {/* Social platforms */}
        <p className="mt-4 mb-2 text-[11px] font-semibold text-[#777780] uppercase tracking-wider">
          Open in app
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => handlePlatform('whatsapp')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <MessageCircle className="w-4.5 h-4.5 text-[#25D366]" />
            <span className="text-[11px]">WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => handlePlatform('twitter')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <Send className="w-4.5 h-4.5 text-[#1DA1F2]" />
            <span className="text-[11px]">Twitter</span>
          </button>
          <button
            type="button"
            onClick={() => handlePlatform('linkedin')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <Send className="w-4.5 h-4.5 text-[#0A66C2]" />
            <span className="text-[11px]">LinkedIn</span>
          </button>
          <button
            type="button"
            onClick={() => handlePlatform('facebook')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <Share2 className="w-4.5 h-4.5 text-[#1877F2]" />
            <span className="text-[11px]">Facebook</span>
          </button>
          <button
            type="button"
            onClick={() => handlePlatform('telegram')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <Send className="w-4.5 h-4.5 text-[#26A5E4]" />
            <span className="text-[11px]">Telegram</span>
          </button>
          <button
            type="button"
            onClick={() => handlePlatform('email')}
            className="flex flex-col items-center gap-1.5 p-3 rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] hover:bg-[#1A1A1E] text-[#E7E7E7] cursor-pointer"
          >
            <Mail className="w-4.5 h-4.5 text-[#A1A1AA]" />
            <span className="text-[11px]">Email</span>
          </button>
        </div>

        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            className="mt-3 w-full h-[46px] rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#151518] text-[14px] font-medium text-[#F5F5F5] hover:border-[#FF8A00]/50 cursor-pointer"
          >
            Share via system…
          </button>
        )}

        {sharedVia && (
          <p className="mt-3 text-center text-[12px] text-[#A1A1AA]">
            Shared via {sharedVia}.
          </p>
        )}
      </div>
    </div>
  );
}
