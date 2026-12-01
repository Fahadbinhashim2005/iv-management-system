import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/**
 * Displays a compact banner whenever the browser loses connectivity,
 * reassuring users that cached itinerary, room, profile, and announcements
 * remain accessible offline.
 */
export default function OfflineStatusBanner() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);

    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-4 flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 shadow-2xs"
    >
      <WifiOff size={15} className="shrink-0 text-amber-700" />
      <span>
        You&apos;re offline — showing your last saved itinerary, room details, profile, and announcements.
      </span>
    </div>
  );
}
