import { ExternalLink, MessageCircle, FileText, Image, MapPin, Link2 } from "lucide-react";

export function getLinkAppMeta(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return {
      appName: "Link",
      defaultLabel: "Open Link",
      btnClass: "bg-emerald-700 hover:bg-emerald-800 text-white",
      Icon: ExternalLink,
    };
  }

  let host;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    host = "";
  }

  if (host.includes("whatsapp.com") || host === "wa.me") {
    return {
      appName: "WhatsApp",
      defaultLabel: "Open in WhatsApp",
      btnClass: "bg-[#128C7E] hover:bg-[#075E54] text-white",
      Icon: MessageCircle,
    };
  }
  if (host === "t.me" || host.includes("telegram.me") || host.includes("telegram.org")) {
    return {
      appName: "Telegram",
      defaultLabel: "Open in Telegram",
      btnClass: "bg-sky-600 hover:bg-sky-700 text-white",
      Icon: MessageCircle,
    };
  }
  if (host.includes("photos.app.goo.gl") || host.includes("photos.google.com")) {
    return {
      appName: "Google Photos",
      defaultLabel: "Open in Google Photos",
      btnClass: "bg-indigo-600 hover:bg-indigo-700 text-white",
      Icon: Image,
    };
  }
  if (host.includes("drive.google.com") || host.includes("docs.google.com") || host === "forms.gle") {
    return {
      appName: "Google Drive",
      defaultLabel: "Open in Google Drive",
      btnClass: "bg-emerald-700 hover:bg-emerald-800 text-white",
      Icon: FileText,
    };
  }
  if (host.includes("maps.app.goo.gl") || host.includes("maps.google.") || rawUrl.includes("google.com/maps")) {
    return {
      appName: "Google Maps",
      defaultLabel: "Open in Google Maps",
      btnClass: "bg-blue-600 hover:bg-blue-700 text-white",
      Icon: MapPin,
    };
  }

  return {
    appName: "App / Browser",
    defaultLabel: "Open Link",
    btnClass: "bg-emerald-800 hover:bg-emerald-900 text-white",
    Icon: Link2,
  };
}
