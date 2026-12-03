import { isPushSupported, subscribeToWebPush } from "./pushClient";

async function queryPermissionState(name) {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return null;
  }
  try {
    const res = await navigator.permissions.query({ name });
    return res?.state || null; // 'granted' | 'denied' | 'prompt'
  } catch {
    return null;
  }
}

export async function getPermissionSnapshot() {
  const hasCameraApi =
    typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
  const hasGeoApi = typeof navigator !== "undefined" && Boolean(navigator.geolocation);
  const hasNotifApi =
    typeof window !== "undefined" && "Notification" in window && isPushSupported();

  const [camState, geoState] = await Promise.all([
    hasCameraApi ? queryPermissionState("camera") : Promise.resolve("unsupported"),
    hasGeoApi ? queryPermissionState("geolocation") : Promise.resolve("unsupported"),
  ]);

  const camera = !hasCameraApi ? "unsupported" : camState || "prompt";
  const geolocation = !hasGeoApi ? "unsupported" : geoState || "prompt";

  let notifications = "unsupported";
  if (hasNotifApi) {
    notifications =
      Notification.permission === "granted"
        ? "granted"
        : Notification.permission === "denied"
          ? "denied"
          : "prompt";
  } else if (typeof window !== "undefined" && "Notification" in window) {
    notifications =
      Notification.permission === "granted"
        ? "granted"
        : Notification.permission === "denied"
          ? "denied"
          : "prompt";
  }

  return { camera, geolocation, notifications };
}

export function stopStreamTracks(stream) {
  try {
    stream?.getTracks?.().forEach((track) => track.stop());
  } catch {
    // Ignore track cleanup errors
  }
}

export async function requestCameraPermission() {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return { status: "unsupported" };
  }

  let stream;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
    } catch (innerErr) {
      if (innerErr?.name === "OverconstrainedError" || innerErr?.name === "NotFoundError") {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      } else {
        throw innerErr;
      }
    }
    stopStreamTracks(stream);
    return { status: "granted" };
  } catch (err) {
    const name = String(err?.name || "").toLowerCase();
    const msg = String(err?.message || "").toLowerCase();
    if (name.includes("notallowed") || msg.includes("permission") || msg.includes("denied")) {
      return { status: "denied", error: "Camera access blocked in browser settings." };
    }
    if (name.includes("notfound") || msg.includes("device")) {
      return { status: "unavailable", error: "No camera hardware detected." };
    }
    return { status: "error", error: err?.message || "Could not access camera." };
  }
}

export function requestLocationPermission() {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve({ status: "unsupported" });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve({ status: "granted" }),
      (err) => {
        if (err?.code === 1) {
          resolve({ status: "denied", error: "Location access blocked in browser settings." });
        } else {
          resolve({ status: "error", error: err?.message || "Could not verify location." });
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  });
}

export async function requestNotificationPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { status: "unsupported" };
  }

  if (Notification.permission === "denied") {
    return { status: "denied", error: "Notifications blocked in browser settings." };
  }

  try {
    if (isPushSupported()) {
      const subRes = await subscribeToWebPush();
      if (subRes && subRes.serverConfigured === false) {
        return {
          status: "granted",
          serverConfigured: false,
          error: "Permission allowed, but server VAPID push keys are not configured yet.",
        };
      }
      return { status: "granted", serverConfigured: true };
    }
    const res = await Notification.requestPermission();
    return { status: res === "granted" ? "granted" : "denied" };
  } catch (err) {
    if (Notification.permission === "denied") {
      return { status: "denied", error: "Notifications blocked in browser settings." };
    }
    return { status: "error", error: err?.message || "Notification permission was not granted." };
  }
}

/**
 * Initiates all pending permission prompts in the same synchronous click tick
 * so browsers preserve transient user activation across dialogs.
 */
export async function requestAllPermissionsSync(currentSnapshot) {
  const needsCamera =
    currentSnapshot?.camera !== "granted" && currentSnapshot?.camera !== "unsupported";
  const needsLocation =
    currentSnapshot?.geolocation !== "granted" && currentSnapshot?.geolocation !== "unsupported";
  const needsNotifications =
    currentSnapshot?.notifications !== "granted" &&
    currentSnapshot?.notifications !== "unsupported";

  const cameraPromise = needsCamera ? requestCameraPermission() : Promise.resolve({ status: currentSnapshot?.camera || "granted" });
  const locationPromise = needsLocation ? requestLocationPermission() : Promise.resolve({ status: currentSnapshot?.geolocation || "granted" });
  const notifPromise = needsNotifications ? requestNotificationPermission() : Promise.resolve({ status: currentSnapshot?.notifications || "granted" });

  const [cameraRes, locationRes, notifRes] = await Promise.all([
    cameraPromise,
    locationPromise,
    notifPromise,
  ]);

  const snapshot = await getPermissionSnapshot();
  return {
    camera: cameraRes.status === "granted" ? "granted" : snapshot.camera,
    geolocation: locationRes.status === "granted" ? "granted" : snapshot.geolocation,
    notifications: notifRes.status === "granted" ? "granted" : snapshot.notifications,
  };
}
