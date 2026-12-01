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

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const token = await getAuthToken();
  const res = await fetch(`${API_BASE}/push/subscribe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || "Could not save push subscription on server.");
  }

  return { subscribed: true, permission, serverConfigured: true, subscription };
}
