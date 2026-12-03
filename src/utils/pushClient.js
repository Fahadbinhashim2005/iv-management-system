import { supabase, isSupabaseConfigured } from "../lib/supabaseClient";

const RAILWAY_PROD_URL = "https://iv-management-system-production.up.railway.app/api";

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, "")}/api`
  : typeof window !== "undefined" &&
      !window.location.hostname.includes("localhost") &&
      !window.location.hostname.includes("127.0.0.1")
    ? RAILWAY_PROD_URL
    : "/api";

async function getAuthToken() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) return data.session.access_token;
    } catch {
      // Fallback
    }
  }
  try {
    return localStorage.getItem("iv_auth_token") || "";
  } catch {
    return "";
  }
}

export function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isTouchMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/i.test(ua) || isTouchMac;
}

export function isStandalonePwa() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    window.navigator?.standalone === true
  );
}

export function isPushSupported() {
  if (typeof window === "undefined") return false;
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    arr[i] = raw.charCodeAt(i);
  }
  return arr;
}

export async function fetchVapidStatus() {
  const envKey = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || "").trim();
  const token = await getAuthToken();
  if (!token) {
    return { configured: Boolean(envKey), publicKey: envKey || null };
  }
  try {
    const res = await fetch(`${API_BASE}/push/vapid-public-key`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      return {
        configured: Boolean(data?.configured && (data?.publicKey || envKey)),
        publicKey: data?.publicKey || envKey || null,
      };
    }
  } catch {
    // Offline fallback
  }
  return { configured: Boolean(envKey), publicKey: envKey || null };
}

export async function getExistingPushSubscription() {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

function arraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function subscribeToWebPush() {
  if (!isPushSupported()) {
    throw new Error("Push notifications require a supported browser or installed Home Screen app.");
  }

  const permission =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();

  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  const { configured, publicKey } = await fetchVapidStatus();
  if (!configured || !publicKey) {
    return { subscribed: false, permission, serverConfigured: false };
  }

  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;

  const expectedKeyBytes = urlBase64ToUint8Array(publicKey);
  let subscription = await registration.pushManager.getSubscription();

  if (subscription?.options?.applicationServerKey) {
    const existingBytes = new Uint8Array(subscription.options.applicationServerKey);
    if (!arraysEqual(existingBytes, expectedKeyBytes)) {
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
    }
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKeyBytes,
    });
  }

  const token = await getAuthToken();
  if (!token) {
    return { subscribed: false, permission, serverConfigured: true };
  }

  const res = await fetch(`${API_BASE}/push/subscribe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || "Could not save push subscription on server.");
  }

  return { subscribed: true, permission, serverConfigured: true, subscription };
}

const syncedUsersThisSession = new Set();
const inFlightSyncs = new Map();

export async function syncPushSubscriptionIfGranted(userId) {
  if (!userId || !isPushSupported()) return;
  if (Notification.permission !== "granted") return;
  if (syncedUsersThisSession.has(userId)) return;
  if (inFlightSyncs.has(userId)) return inFlightSyncs.get(userId);

  const job = (async () => {
    try {
      const res = await subscribeToWebPush();
      if (res?.subscribed) {
        syncedUsersThisSession.add(userId);
      }
    } catch {
      // Retryable on next focus/open
    } finally {
      inFlightSyncs.delete(userId);
    }
  })();

  inFlightSyncs.set(userId, job);
  return job;
}

export async function sendSelfTestPush() {
  const token = await getAuthToken();
  if (!token) {
    throw new Error("Please sign in first to test push notifications.");
  }
  const subRes = await subscribeToWebPush();
  if (!subRes?.subscribed) {
    throw new Error(
      subRes?.serverConfigured === false
        ? "Push server VAPID keys are not configured."
        : "Push subscription could not be registered in this browser."
    );
  }
  const res = await fetch(`${API_BASE}/push/test`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || "Failed to send test push notification.");
  }
  return data;
}
