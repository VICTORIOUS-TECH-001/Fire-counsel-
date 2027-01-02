import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Mail,
  MessageCircle,
  Share2,
  Send,
  X,
} from 'lucide-react';
import { Article } from '../types';
import { buildShareUrls } from '../utils/share';

interface ShareModalProps {
  article: Article;
  onClose: () => void;
}

export function ShareModal({ article, onClose }: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const share = useMemo(() => buildShareUrls(article), [article]);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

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
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({
        title: article.title,
        text: `${article.title} — ${article.authorName} (Fire Counsel Publications)`,
        url: share.url,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const socialPlatforms = [
    {
      name: 'WhatsApp',
      href: share.whatsapp,
      icon: MessageCircle,
      accent: 'hover:border-[#22C55E]/60 hover:text-[#22C55E]',
    },
    {
      name: 'X / Twitter',
      href: share.twitter,
      icon: Share2,
      accent: 'hover:border-[#F5F5F5]/50 hover:text-[#F5F5F5]',
    },
    {
      name: 'LinkedIn',
      href: share.linkedin,
      icon: Share2,
      accent: 'hover:border-[#38BDF8]/60 hover:text-[#38BDF8]',
    },
    {
      name: 'Facebook',
      href: share.facebook,
      icon: Share2,
      accent: 'hover:border-[#60A5FA]/60 hover:text-[#60A5FA]',
    },
    {
      name: 'Telegram',
      href: share.telegram,
      icon: Send,
      accent: 'hover:border-[#38BDF8]/60 hover:text-[#38BDF8]',
    },
    {
      name: 'Email',
      href: share.email,
      icon: Mail,
      accent: 'hover:border-[#FF8A00]/60 hover:text-[#FFB02E]',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full sm:max-w-[480px] rounded-t-[24px] sm:rounded-[22px] border border-[rgba(255,255,255,0.12)] bg-[#101012] p-5 sm:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[rgba(255,255,255,0.08)]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FF8A00]">
              Share Deep Link
            </p>
            <h2
              id="share-modal-title"
              className="mt-1 text-[17px] font-bold leading-snug text-[#F5F5F5] line-clamp-2"
            >
              {article.title}
            </h2>
            <p className="mt-1 text-[12px] text-[#A1A1AA] flex items-center gap-1.5">
              {article.contentType === 'pdf' && (
                <FileText className="w-3.5 h-3.5 text-[#FF8A00]" />
              )}
              <span>
                {article.authorName} · {article.practiceArea}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="p-2 rounded-[10px] text-[#A1A1AA] hover:text-[#F5F5F5] hover:bg-[#151518] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Copyable Deep Link */}
        <div className="mt-4">
          <label htmlFor="fc-deeplink-input" className="block text-[12px] text-[#A1A1AA] mb-1.5">
            Direct Article URL
          </label>
          <div className="flex items-stretch gap-2">
            <input
              id="fc-deeplink-input"
              type="text"
              readOnly
              value={share.url}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-0 h-[44px] px-3.5 rounded-[12px] bg-[#080809] border border-[rgba(255,255,255,0.1)] text-[13px] text-[#E7E7E7] focus:border-[#FF8A00] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-4 rounded-[12px] fc-btn-primary text-[13px] font-bold hover:brightness-105 cursor-pointer shrink-0 min-h-[44px]"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Native Device Share (Android / iOS / supported browsers) */}
        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            className="mt-3 w-full h-[44px] rounded-[12px] border border-[rgba(255,138,0,0.4)] bg-[#151518] text-[#FFB02E] text-[13px] font-semibold flex items-center justify-center gap-2 hover:bg-[#1a1a1f] cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>Share via Device Apps</span>
          </button>
        )}

        {/* Social Media Buttons */}
        <div className="mt-5">
          <p className="text-[12px] text-[#A1A1AA] mb-2.5">Share directly on social media</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {socialPlatforms.map((platform) => {
              const Icon = platform.icon;
              return (
                <a
                  key={platform.name}
                  href={platform.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center justify-center gap-2 h-[42px] px-3 rounded-[12px] bg-[#0B0B0D] border border-[rgba(255,255,255,0.1)] text-[13px] font-medium text-[#E7E7E7] transition-colors ${platform.accent}`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{platform.name}</span>
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
