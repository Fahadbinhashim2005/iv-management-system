import { useCallback, useEffect, useState } from "react";
import {
  Camera,
  MapPin,
  Bell,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  X,
  Loader2,
  Send,
} from "lucide-react";
import toast from "react-hot-toast";
import { isIosDevice, isStandalonePwa, sendSelfTestPush } from "../../utils/pushClient";
import {
  getPermissionSnapshot,
  requestAllPermissionsSync,
  requestCameraPermission,
  requestLocationPermission,
  requestNotificationPermission,
} from "../../utils/permissions";

const BROWSER_ONBOARD_KEY = "iv_permissions_onboarded_v1";
const PWA_ONBOARD_KEY = "iv_pwa_permissions_onboarded_v1";

function hasCompletedOnboarding(standalone) {
  try {
    if (standalone) {
      return localStorage.getItem(PWA_ONBOARD_KEY) === "1";
    }
    return localStorage.getItem(BROWSER_ONBOARD_KEY) === "1";
  } catch {
    return false;
  }
}

function markOnboardingDone(standalone) {
  try {
    localStorage.setItem(BROWSER_ONBOARD_KEY, "1");
    if (standalone) {
      localStorage.setItem(PWA_ONBOARD_KEY, "1");
    }
  } catch {
    // Ignore storage limits
  }
}

function getPermissionItems(role) {
  const isStaff = role === "coordinator" || role === "admin";
  return [
    {
      key: "camera",
      label: "Camera Access",
      description: isStaff
        ? "Verify attendance QR gates and upload trip media."
        : "Scan live attendance QR codes and upload photos.",
      icon: Camera,
      tone: "bg-emerald-100 text-emerald-800",
    },
    {
      key: "geolocation",
      label: "Location Services",
      description: isStaff
        ? "Share live bus coordinates and verify check-in venues."
        : "Verify venue check-ins when scanning attendance QR codes.",
      icon: MapPin,
      tone: "bg-blue-100 text-blue-800",
    },
    {
      key: "notifications",
      label: "Push Notifications",
      description: "Receive bus departure times, room alerts, and urgent broadcasts.",
      icon: Bell,
      tone: "bg-amber-100 text-amber-800",
    },
  ];
}

export function PermissionsControlList({ role = "student", onAllGranted }) {
  const [status, setStatus] = useState({
    camera: "prompt",
    geolocation: "prompt",
    notifications: "prompt",
  });
  const [busyKey, setBusyKey] = useState(null);

  const refreshStatus = useCallback(async () => {
    const snap = await getPermissionSnapshot();
    setStatus(snap);
    return snap;
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [refreshStatus]);

  const handleGrantSingle = async (key) => {
    setBusyKey(key);
    try {
      let res;
      if (key === "camera") res = await requestCameraPermission();
      else if (key === "geolocation") res = await requestLocationPermission();
      else res = await requestNotificationPermission();

      const next = await refreshStatus();
      if (res.status === "granted") {
        toast.success(
          key === "camera"
            ? "Camera permission allowed."
            : key === "geolocation"
              ? "Location permission allowed."
              : "Notifications enabled."
        );
      } else if (res.status === "denied") {
        toast.error(res.error || "Permission blocked in browser site settings.");
      } else if (res.error) {
        toast.error(res.error);
      }

      if (
        (next.camera === "granted" || next.camera === "unsupported") &&
        (next.geolocation === "granted" || next.geolocation === "unsupported") &&
        (next.notifications === "granted" || next.notifications === "unsupported")
      ) {
        onAllGranted?.();
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleAllowAll = async () => {
    setBusyKey("all");
    try {
      const next = await requestAllPermissionsSync(status);
      setStatus(next);

      const deniedList = Object.entries(next)
        .filter(([, val]) => val === "denied")
        .map(([k]) => (k === "geolocation" ? "Location" : k === "camera" ? "Camera" : "Notifications"));

      if (deniedList.length === 0) {
        toast.success("All app permissions are ready!");
        onAllGranted?.();
      } else {
        toast.error(
          `${deniedList.join(", ")} blocked in browser settings. Enable them from your address bar lock icon.`
        );
      }
    } finally {
      setBusyKey(null);
    }
  };

  const items = getPermissionItems(role);
  const anyBlocked = Object.values(status).some((v) => v === "denied");
  const hasPending = Object.values(status).some((v) => v === "prompt" || v === "default");
  const showIosInstallHint = isIosDevice() && !isStandalonePwa();

  const handleTestPush = async () => {
    setBusyKey("test-push");
    try {
      const res = await sendSelfTestPush();
      if (res?.sent > 0) {
        toast.success("Test push sent! Check your notification bar.");
      } else {
        toast.error("Push registered, but 0 deliveries succeeded. Check browser push settings.");
      }
    } catch (err) {
      toast.error(err?.message || "Push test failed in this browser.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        {items.map((item) => {
          const Icon = item.icon;
          const state = status[item.key];
          const isGranted = state === "granted";
          const isDenied = state === "denied";
          const isUnsupported = state === "unsupported";
          const isBusy = busyKey === item.key || busyKey === "all";

          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-gray-50/70 p-3 text-xs"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.tone}`}
                >
                  <Icon size={17} />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-emerald-950">{item.label}</p>
                  <p className="text-[11px] text-gray-500 leading-snug">{item.description}</p>
                </div>
              </div>

              {isGranted ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-extrabold text-emerald-800">
                  <CheckCircle2 size={12} />
                  Allowed
                </span>
              ) : isUnsupported ? (
                <span className="shrink-0 rounded-full bg-gray-200 px-2.5 py-1 text-[10px] font-bold text-gray-600">
                  Unavailable
                </span>
              ) : isDenied ? (
                <button
                  type="button"
                  onClick={() => handleGrantSingle(item.key)}
                  disabled={Boolean(busyKey)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                >
                  <AlertTriangle size={12} />
                  Blocked
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleGrantSingle(item.key)}
                  disabled={Boolean(busyKey)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-900 active:scale-95 disabled:opacity-60"
                >
                  {isBusy ? <Loader2 size={12} className="animate-spin" /> : null}
                  <span>Allow</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {anyBlocked && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] text-amber-950">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" />
          <p className="leading-relaxed">
            Some permissions are blocked by your browser. Tap the{" "}
            <strong>Lock / Tune icon</strong> next to the URL, open{" "}
            <strong>Permissions</strong>, set Camera, Location &amp; Notifications to{" "}
            <strong>Allow</strong>, then tap <strong>Blocked</strong> or reload.
          </p>
        </div>
      )}

      {showIosInstallHint && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-[11px] text-blue-950">
          <strong>iPhone / iPad Notice:</strong> Background push alerts on iOS only work after tapping{" "}
          <strong>Share → Add to Home Screen</strong> in Safari and opening the installed icon.
        </div>
      )}

      {status.notifications === "granted" && (
        <button
          type="button"
          onClick={handleTestPush}
          disabled={Boolean(busyKey)}
          className="inline-flex w-full min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 transition"
        >
          {busyKey === "test-push" ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Send size={14} />
          )}
          <span>{busyKey === "test-push" ? "Sending Test Push..." : "Send Test Push to This Phone"}</span>
        </button>
      )}

      {(hasPending || anyBlocked) && (
        <button
          type="button"
          onClick={handleAllowAll}
          disabled={Boolean(busyKey)}
          className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-[#065F46] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-900 active:scale-[0.99] disabled:opacity-60 transition"
        >
          {busyKey === "all" ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <ShieldCheck size={16} />
          )}
          <span>{busyKey === "all" ? "Requesting Permissions..." : "Allow All Needed Permissions"}</span>
        </button>
      )}
    </div>
  );
}

export default function FirstTimePermissionsPrompt({ role = "student" }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;

    const checkAndOpen = async (forceInstallTrigger = false) => {
      const standalone = isStandalonePwa() || forceInstallTrigger;
      if (!forceInstallTrigger && hasCompletedOnboarding(standalone)) {
        return;
      }

      const snap = await getPermissionSnapshot();
      if (!active) return;

      const needsAny = Object.values(snap).some(
        (v) => v === "prompt" || v === "default" || (standalone && v === "denied")
      );

      if (needsAny) {
        setOpen(true);
      } else {
        markOnboardingDone(standalone);
      }
    };

    const timer = setTimeout(() => {
      void checkAndOpen(false);
    }, 350);

    const handleInstalled = () => {
      try {
        localStorage.removeItem(PWA_ONBOARD_KEY);
      } catch {
        // Ignore storage error
      }
      void checkAndOpen(true);
    };

    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const handleClose = () => {
    markOnboardingDone(isStandalonePwa());
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="iv-permissions-title"
      className="fixed inset-0 z-[85] flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-3xl bg-white p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2
                id="iv-permissions-title"
                className="text-base font-black text-emerald-950"
              >
                Enable App Permissions
              </h2>
              <p className="text-[11px] text-gray-500">
                Allow once for seamless QR attendance, venue checks &amp; trip alerts.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Skip permissions setup for now"
            className="rounded-xl p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X size={18} />
          </button>
        </div>

        <PermissionsControlList role={role} onAllGranted={handleClose} />

        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl px-3 py-1.5 text-xs font-bold text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
