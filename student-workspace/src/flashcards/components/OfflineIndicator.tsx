import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

export function OfflineIndicator() {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed top-14 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-[#1C140A]/95 border border-[#FF8A00]/45 text-[#FFD9B0] text-[12px] font-semibold inline-flex items-center gap-1.5 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#FF8A00]" />
      <span>Offline mode — saved decks & device voice active</span>
    </div>
  );
}
