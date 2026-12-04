import { useState, useEffect, useCallback, useMemo } from "react";
import toast from "react-hot-toast";
import {
  Bell,
  Trash2,
  Clock,
  Send,
  Pin,
  MapPin,
  ExternalLink,
  Volume2,
  VolumeX,
  ListChecks,
  RefreshCw,
  Link2,
  Search,
  ChevronDown,
  X,
} from "lucide-react";
import { updatesApi } from "../../features/updates/api/updatesApi";
import { fetchVapidStatus } from "../../utils/pushClient";
import { markAnnouncementSeen } from "../../features/updates/hooks/useAnnouncementAlerts";
import { LinkifiedText } from "../../features/updates/utils/linkifyText";
import { getLinkAppMeta } from "../../features/updates/utils/linkAppMeta";

export default function CoordinatorAnnouncements() {
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newInstructions, setNewInstructions] = useState("");
  const [locationName, setLocationName] = useState("");
  const [locationUrl, setLocationUrl] = useState("");
  const [locationLat, setLocationLat] = useState(null);
  const [locationLng, setLocationLng] = useState(null);
  const [actionLabel, setActionLabel] = useState("");
  const [actionUrl, setActionUrl] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [playSound, setPlaySound] = useState(true);
  const [pushReady, setPushReady] = useState(true);

  // Compact expandable panels for optional fields
  const [expandedPanel, setExpandedPanel] = useState(null); // null | 'instructions' | 'maps' | 'link'

  // Feed filters
  const [searchQuery, setSearchQuery] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);

  useEffect(() => {
    fetchVapidStatus()
      .then((res) => setPushReady(Boolean(res?.configured)))
      .catch(() => {});
  }, []);

  const loadAnnouncements = useCallback(async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      const data = await updatesApi.getAll();
      setAnnouncements(data || []);
    } catch (err) {
      toast.error(err.message || "Failed to load broadcasts");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadAnnouncements(false), 0);
    return () => clearTimeout(t);
  }, [loadAnnouncements]);

  const togglePanel = (panel) => {
    setExpandedPanel((prev) => (prev === panel ? null : panel));
  };

  const hasInstructions = Boolean(newInstructions.trim());
  const hasMaps = Boolean(locationName.trim() || locationUrl.trim());
  const hasLink = Boolean(actionLabel.trim() || actionUrl.trim());

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLocationLat(lat);
        setLocationLng(lng);
        setLocationUrl(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
        if (!locationName) setLocationName(`Pinned GPS (${lat}, ${lng})`);
        toast.success("Current GPS location attached!");
      },
      () => toast.error("Unable to get GPS location. Please allow location permission.")
    );
  };

  const handlePost = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setSubmitting(true);
    try {
      const { announcement: created, push } = await updatesApi.broadcastWithStatus({
        title: newTitle.trim(),
        category: "general",
        content: newContent.trim(),
        instructions: newInstructions.trim() || null,
        locationName: locationName.trim() || null,
        locationUrl: locationUrl.trim() || null,
        locationLat,
        locationLng,
        actionLabel: actionLabel.trim() || null,
        actionUrl: actionUrl.trim() || null,
        isPinned,
        playSound,
      });
      markAnnouncementSeen(created?.id);
      setAnnouncements((prev) => [created, ...prev]);
      setNewTitle("");
      setNewContent("");
      setNewInstructions("");
      setLocationName("");
      setLocationUrl("");
      setLocationLat(null);
      setLocationLng(null);
      setActionLabel("");
      setActionUrl("");
      setIsPinned(false);
      setExpandedPanel(null);

      if (push && !push.configured) {
        setPushReady(false);
        toast.success("Notice published in app. (Server VAPID push keys not configured yet)");
      } else if (push && push.sent > 0) {
        toast.success(`Notice published! Push notification sent to ${push.sent} device(s).`);
      } else {
        toast.success("Notice published. Subscribed users receive alerts automatically.");
      }
    } catch (err) {
      toast.error(err.message || "Failed to broadcast notice");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePin = async (item) => {
    try {
      const updated = await updatesApi.togglePin(item.id, !item.isPinned);
      setAnnouncements((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, isPinned: updated.isPinned } : a))
      );
      toast.success(updated.isPinned ? "Pinned to top" : "Unpinned");
    } catch (err) {
      toast.error(err.message || "Failed to update pin");
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete broadcast "${item.title}"?`)) return;
    try {
      await updatesApi.remove(item.id);
      setAnnouncements((prev) => prev.filter((a) => a.id !== item.id));
      toast.success("Broadcast removed");
    } catch (err) {
      toast.error(err.message || "Failed to delete broadcast");
    }
  };

  const visibleAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...announcements]
      .filter((item) => {
        if (pinnedOnly && !item.isPinned) return false;
        if (!q) return true;
        return (
          (item.title || "").toLowerCase().includes(q) ||
          (item.content || "").toLowerCase().includes(q) ||
          (item.instructions || "").toLowerCase().includes(q) ||
          (item.locationName || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });
  }, [announcements, searchQuery, pinnedOnly]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-emerald-800">Broadcast Control</p>
          <h1 className="mt-1 text-2xl font-extrabold text-emerald-950 sm:text-3xl">
            Publish Notices &amp; Live Locations
          </h1>
        </div>
        <button
          type="button"
          onClick={() => loadAnnouncements(true)}
          disabled={refreshing}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 active:scale-95 transition disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {!pushReady && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
          <strong>Background Push Setup Needed:</strong> Server{" "}
          <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">VAPID_PUBLIC_KEY</code>{" "}
          and{" "}
          <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">VAPID_PRIVATE_KEY</code>{" "}
          must be set on Railway for closed-app push notifications to reach installed devices.
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[410px_minmax(0,1fr)] lg:items-start">
        {/* Streamlined Post Form Card */}
        <div className="rounded-3xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-gray-100 lg:sticky lg:top-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Bell size={18} className="text-emerald-800" />
              <h3 className="font-extrabold text-emerald-950 text-sm">Create Broadcast</h3>
            </div>

            <button
              type="button"
              onClick={() => setIsPinned((prev) => !prev)}
              aria-pressed={isPinned}
              title={isPinned ? "Pinned to top" : "Pin notice to top"}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold border transition ${
                isPinned
                  ? "border-amber-300 bg-amber-50 text-amber-800 shadow-2xs"
                  : "border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-800"
              }`}
            >
              <Pin size={13} className={isPinned ? "fill-amber-500 text-amber-600" : ""} />
              <span>{isPinned ? "Pinned" : "Pin"}</span>
            </button>
          </div>

          <form onSubmit={handlePost} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                Notice Title *
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                placeholder="e.g. Assemble at Bus Bay #2"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                Message *
              </label>
              <textarea
                rows={3}
                required
                placeholder="Type the announcement message..."
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-200 p-3 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {/* Single Compact Row for Optional Tools: Instructions, Maps Icon, App Link Icon, Sound */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {/* Shrunk optional Instructions toggle */}
                <button
                  type="button"
                  onClick={() => togglePanel("instructions")}
                  aria-expanded={expandedPanel === "instructions"}
                  title="Optional instructions for students"
                  className={`relative inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition ${
                    expandedPanel === "instructions" || hasInstructions
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : "border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <ListChecks size={14} className="shrink-0 text-emerald-700" />
                  <span className="truncate">Instructions</span>
                  <ChevronDown
                    size={12}
                    className={`shrink-0 transition-transform ${
                      expandedPanel === "instructions" ? "rotate-180" : ""
                    }`}
                  />
                  {hasInstructions && expandedPanel !== "instructions" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                  )}
                </button>

                {/* Maps icon toggle */}
                <button
                  type="button"
                  onClick={() => togglePanel("maps")}
                  aria-expanded={expandedPanel === "maps"}
                  aria-label="Add Google Maps location"
                  title="Google Maps location (optional)"
                  className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                    expandedPanel === "maps" || hasMaps
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <MapPin size={15} />
                  {hasMaps && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600" />
                  )}
                </button>

                {/* App / Group Link icon toggle */}
                <button
                  type="button"
                  onClick={() => togglePanel("link")}
                  aria-expanded={expandedPanel === "link"}
                  aria-label="Add Group or App link"
                  title="Group or App link (optional)"
                  className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                    expandedPanel === "link" || hasLink
                      ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                      : "border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <Link2 size={15} />
                  {hasLink && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-indigo-600" />
                  )}
                </button>
              </div>

              {/* Sound toggle */}
              <button
                type="button"
                onClick={() => setPlaySound((prev) => !prev)}
                aria-pressed={playSound}
                title={playSound ? "Alert sound enabled" : "Alert sound muted"}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition shrink-0 ${
                  playSound
                    ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                    : "border-gray-200 bg-gray-50 text-gray-500"
                }`}
              >
                {playSound ? <Volume2 size={14} /> : <VolumeX size={14} />}
                <span className="hidden sm:inline">{playSound ? "Sound" : "Muted"}</span>
              </button>
            </div>

            {/* Expanded Optional Detail Views */}
            {expandedPanel === "instructions" && (
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-3 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                    <ListChecks size={13} className="text-emerald-700" />
                    Instructions for Students (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => setExpandedPanel(null)}
                    aria-label="Collapse instructions"
                    className="rounded-lg p-1 text-gray-400 hover:bg-white hover:text-gray-700"
                  >
                    <X size={14} />
                  </button>
                </div>
                <textarea
                  rows={2}
                  placeholder="e.g. Carry College ID, wear formal shoes, board by 6:15 AM."
                  value={newInstructions}
                  onChange={(e) => setNewInstructions(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white p-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            )}

            {expandedPanel === "maps" && (
              <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                    <MapPin size={13} className="text-blue-700" />
                    Google Maps Location (optional)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      className="text-[11px] font-bold text-blue-700 hover:text-blue-900 underline"
                    >
                      Use My GPS
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedPanel(null)}
                      aria-label="Collapse maps fields"
                      className="rounded-lg p-1 text-gray-400 hover:bg-white hover:text-gray-700"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  placeholder="Venue name (e.g. Kottayam Railway Station)"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-blue-600 focus:outline-none"
                />

                <input
                  type="url"
                  placeholder="Google Maps link (auto-generated if left blank)"
                  value={locationUrl}
                  onChange={(e) => setLocationUrl(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            {expandedPanel === "link" && (
              <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                    <Link2 size={13} className="text-indigo-700" />
                    Group or App Link (optional)
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedPanel(null)}
                    aria-label="Collapse link fields"
                    className="rounded-lg p-1 text-gray-400 hover:bg-white hover:text-gray-700"
                  >
                    <X size={14} />
                  </button>
                </div>

                <input
                  type="text"
                  maxLength={80}
                  placeholder="Button label (e.g. Join WhatsApp Group)"
                  value={actionLabel}
                  onChange={(e) => setActionLabel(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-indigo-600 focus:outline-none"
                />

                <input
                  type="url"
                  placeholder="https://chat.whatsapp.com/... or any app link"
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-gray-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-800 py-2.5 text-xs font-extrabold text-white shadow-md transition hover:bg-emerald-900 active:scale-95 disabled:opacity-60"
            >
              <Send size={15} />
              <span>{submitting ? "Sending Broadcast..." : "Broadcast Notice & Alert Students"}</span>
            </button>
          </form>
        </div>

        {/* Active Broadcasts Feed */}
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h3 className="font-extrabold text-emerald-950 text-sm">
              Active Broadcasts ({visibleAnnouncements.length})
            </h3>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search notices..."
                  aria-label="Search broadcasts"
                  className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setPinnedOnly((prev) => !prev)}
                aria-pressed={pinnedOnly}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold transition shrink-0 ${
                  pinnedOnly
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                <Pin size={13} className={pinnedOnly ? "fill-amber-500 text-amber-600" : ""} />
                <span>Pinned</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-32 rounded-2xl bg-white motion-safe:animate-pulse border border-gray-100" />
              ))}
            </div>
          ) : visibleAnnouncements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-xs text-gray-500">
              {announcements.length === 0
                ? "No broadcasts sent yet. Use the form to alert students."
                : "No broadcasts match your filter."}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleAnnouncements.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl bg-white p-5 shadow-sm ring-1 transition hover:shadow-md ${
                    item.isPinned ? "ring-amber-200/80" : "ring-gray-100"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.isPinned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          <Pin size={11} className="fill-amber-500 text-amber-700" /> Pinned
                        </span>
                      )}
                      <span className="flex items-center gap-1 text-[11px] text-gray-400">
                        <Clock size={12} />
                        {new Date(item.createdAt).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleTogglePin(item)}
                        aria-label={item.isPinned ? `Unpin ${item.title}` : `Pin ${item.title}`}
                        className={`flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg p-1.5 transition ${
                          item.isPinned
                            ? "bg-amber-50 text-amber-700"
                            : "text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                        }`}
                        title={item.isPinned ? "Unpin" : "Pin"}
                      >
                        <Pin size={15} className={item.isPinned ? "fill-amber-500 text-amber-700" : ""} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        aria-label={`Delete ${item.title}`}
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600 transition"
                        title="Delete notice"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  <h4 className="mt-2 text-sm font-bold text-emerald-950 sm:text-base">
                    {item.title}
                  </h4>

                  <p className="mt-1 text-xs text-gray-600 leading-relaxed whitespace-pre-line">
                    <LinkifiedText text={item.content} />
                  </p>

                  {item.instructions && (
                    <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-xs text-emerald-950">
                      <p className="font-bold flex items-center gap-1.5 mb-1">
                        <ListChecks size={14} className="text-emerald-700" /> Instructions
                      </p>
                      <p className="whitespace-pre-line">
                        <LinkifiedText text={item.instructions} />
                      </p>
                    </div>
                  )}

                  {(item.locationUrl || item.actionUrl) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {item.locationUrl && (
                        <a
                          href={item.locationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 transition"
                        >
                          <MapPin size={14} />
                          <span>{item.locationName || "Open in Google Maps"}</span>
                          <ExternalLink size={12} />
                        </a>
                      )}
                      {item.actionUrl && (() => {
                        const meta = getLinkAppMeta(item.actionUrl);
                        const LinkIcon = meta.Icon;
                        return (
                          <a
                            href={item.actionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${meta.btnClass}`}
                          >
                            <LinkIcon size={14} />
                            <span>{item.actionLabel || meta.defaultLabel}</span>
                            <ExternalLink size={12} />
                          </a>
                        );
                      })()}
                    </div>
                  )}

                  <p className="mt-3 text-[11px] text-gray-400">
                    Signed by <strong className="text-gray-700">{item.author}</strong>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
