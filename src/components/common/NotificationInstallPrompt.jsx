import { useEffect, useState } from "react";
import { BellRing, Share, Smartphone, X, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import {
  fetchVapidStatus,
  getExistingPushSubscription,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeToWebPush,
} from "../../utils/pushClient";

const DISMISS_KEY = "iv_onboarding_dismissed_until";

function isDismissedRecently() {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    return raw ? Number(raw) > Date.now() : false;
  } catch {
    return false;
  }
}

export default function NotificationInstallPrompt() {
  const [mode, setMode] = useState(null); // 'ios-a2hs' | 'push' | null
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (isDismissedRecently()) return;

    const check = async () => {
      const ios = isIosDevice();
      const standalone = isStandalonePwa();

      if (ios && !standalone) {
        if (active) setMode("ios-a2hs");
        return;
      }

      if (!isPushSupported()) return;
      if (Notification.permission === "denied") return;

      // Avoid colliding with the First-Time Permissions onboarding dialog
      try {
        if (localStorage.getItem("iv_permissions_onboarded_v1") !== "1") return;
      } catch {
        // Ignore storage errors
      }

      const existing = await getExistingPushSubscription();
      if (existing) return;

      const vapid = await fetchVapidStatus();
      if (!active) return;
      if (vapid.configured || Notification.permission === "default") {
        setMode("push");
      }
    };

    check();
    return () => {
      active = false;
    };
  }, []);

  const dismissForDay = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + 24 * 60 * 60 * 1000));
    } catch {
      // Ignore storage quota errors
    }
    setMode(null);
  };

  const handleEnablePush = async () => {
    try {
      setBusy(true);
      const res = await subscribeToWebPush();
      if (res.subscribed) {
        toast.success("Push alerts enabled for bus departures & updates!");
      } else {
        toast.success("Browser alerts enabled!");
      }
      setMode(null);
    } catch (err) {
      toast.error(err?.message || "Could not enable push alerts.");
    } finally {
      setBusy(false);
    }
  };

  if (!mode) return null;

  if (mode === "ios-a2hs") {
    return (
      <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-3.5 text-xs text-emerald-950 shadow-2xs">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Smartphone size={16} />
            </div>
            <div className="space-y-1">
              <p className="font-extrabold text-emerald-950">
                Add IV Connect to Your iPhone Home Screen
              </p>
              <p className="text-[11px] leading-relaxed text-emerald-900">
                For offline itinerary/room access and live trip push alerts on iOS (16.4+), tap{" "}
                <span className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 font-bold ring-1 ring-emerald-200">
                  <Share size={11} /> Share
                </span>{" "}
                in Safari, choose <strong>&ldquo;Add to Home Screen&rdquo;</strong>, then open from your Home Screen.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissForDay}
            aria-label="Dismiss Add to Home Screen guide"
            className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-950 shadow-2xs">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
          <BellRing size={15} />
        </div>
        <div className="min-w-0">
          <p className="font-extrabold text-emerald-950">Get Bus &amp; Reporting Point Alerts</p>
          <p className="text-[11px] text-emerald-800">
            Turn on push notifications so urgent updates reach your lock screen.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={dismissForDay}
          className="rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
        >
          Later
        </button>
        <button
          type="button"
          onClick={handleEnablePush}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <BellRing size={13} />}
          <span>{busy ? "Enabling..." : "Enable Alerts"}</span>
        </button>
      </div>
    </div>
  );
}
