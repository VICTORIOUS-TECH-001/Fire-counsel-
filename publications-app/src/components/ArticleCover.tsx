import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface ArticleCoverProps {
  src?: string;
  alt: string;
  practiceArea: string;
  aspectClass?: string;
  className?: string;
  priority?: boolean;
}

export function ArticleCover({
  src,
  alt,
  practiceArea,
  aspectClass = 'aspect-[4/3]',
  className = '',
  priority = false,
}: ArticleCoverProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-[#151518] via-[#101012] to-[#0B0B0D] ${aspectClass} ${className} flex flex-col items-start justify-between p-5 border border-[rgba(255,255,255,0.08)]`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-30 bg-[radial-gradient(circle_at_85%_15%,rgba(255,138,0,0.22),transparent_55%)]"
        />
        <div className="relative z-10 flex items-center gap-2 text-[#A1A1AA]">
          <BookOpen className="w-4 h-4 text-[#FF8A00]" />
          <span className="text-[11px] font-medium tracking-wide">{practiceArea}</span>
        </div>
        <div className="relative z-10 max-w-[90%]">
          <p className="font-display text-[20px] leading-snug text-[#F5F5F5]/90 line-clamp-2">
            {alt}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#101012] ${aspectClass} ${className}`}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent"
      />
    </div>
  );
}
