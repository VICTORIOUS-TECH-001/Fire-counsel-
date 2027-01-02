import { useState } from "react";
import { Download, Share, X } from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSHelp, setShowIOSHelp] = useState(false);

  if (isInstalled || (!canPromptInstall && !isIOS)) {
    return null;
  }

  const handleClick = () => {
    if (canPromptInstall) {
      void promptInstall();
    } else if (isIOS) {
      setShowIOSHelp(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`fc-anki-btn inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? "h-8 px-2.5 text-[12px]" : "h-9 px-4 text-[13px]"
        }`}
        title="Install Fire Counsel Flashcards on your device"
      >
        <Download className="w-3.5 h-3.5 text-[#FF8A00]" />
        <span>Install App</span>
      </button>

      {showIOSHelp && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-[#121215] border border-white/[0.14] rounded-xl p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#F4F4F5]">
                Install on iPhone / iPad
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowIOSHelp(false)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2.5 text-[13px] text-[#D4D4D8] list-decimal list-inside">
              <li>
                Tap the{" "}
                <span className="inline-flex items-center gap-1 font-semibold text-[#FFB02E]">
                  <Share className="w-3.5 h-3.5" /> Share
                </span>{" "}
                button in Safari.
              </li>
              <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> to launch Fire Counsel full-screen offline.</li>
            </ol>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowIOSHelp(false)}
                className="fc-primary-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
