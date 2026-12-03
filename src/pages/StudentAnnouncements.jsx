import { useState, useEffect } from "react";
import {
  Clock,
  User,
  MapPin,
  ExternalLink,
  ListChecks,
  Pin,
  RefreshCw,
  Search,
} from "lucide-react";
import { useAnnouncementAlerts } from "../features/updates/hooks/useAnnouncementAlerts";
import { LinkifiedText } from "../features/updates/utils/linkifyText";
import { getLinkAppMeta } from "../features/updates/utils/linkAppMeta";

const CATEGORY_LABELS = {
  urgent: "Urgent",
  logistics: "Logistics",
  general: "General",
  info: "Info",
};

export default function StudentAnnouncements() {
  const [filter, setFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // StudentLayout handles live audio + OS notifications globally; here we just read & mark seen
  const { announcements, loading, error, refresh, markAllSeen } = useAnnouncementAlerts({
    pollIntervalMs: 5000,
    enableAlerts: false,
  });

  useEffect(() => {
    markAllSeen();
  }, [markAllSeen]);

  const filteredAnnouncements = announcements.filter((item) => {
    const matchesCategory = filter === "all" || item.category === filter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (item.title || "").toLowerCase().includes(q) ||
      (item.content || "").toLowerCase().includes(q) ||
      (item.instructions || "").toLowerCase().includes(q) ||
      (item.author || "").toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-emerald-700">Official Notices</p>
              <h1 className="mt-1 text-2xl font-extrabold text-emerald-950 sm:text-3xl">
                Tour Updates &amp; Announcements
              </h1>
                <p className="mt-1 text-xs sm:text-sm text-gray-500">
                  Real-time instructions, circulars, and Google Maps locations from your coordinators.
                </p>
            </div>

            <button
              type="button"
              onClick={refresh}
              aria-label="Refresh announcements"
              title="Refresh announcements"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 shadow-2xs hover:bg-gray-50 active:scale-95 transition"
            >
              <RefreshCw size={16} />
            </button>
          </div>

          {/* Search & Single-Row Sliding Filter Badges */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                data-no-swipe
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5"
              >
                {[
                  { value: "all", label: "All" },
                  { value: "urgent", label: "Urgent" },
                  { value: "logistics", label: "Logistics" },
                  { value: "general", label: "General" },
                  { value: "info", label: "Info" },
                ].map((tag) => {
                  const count =
                    tag.value === "all"
                      ? announcements.length
                      : announcements.filter((a) => a.category === tag.value).length;
                  return (
                    <button
                      key={tag.value}
                      type="button"
                      aria-pressed={filter === tag.value}
                      onClick={() => setFilter(tag.value)}
                      className={`shrink-0 whitespace-nowrap min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                        filter === tag.value
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "bg-white text-gray-700 ring-1 ring-gray-100 hover:bg-emerald-50 hover:text-emerald-700"
                      }`}
                    >
                      {tag.label} ({count})
                    </button>
            );
          })}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notices or locations..."
            aria-label="Search announcements"
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-xs text-gray-900 shadow-xs focus:border-emerald-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Announcements Feed */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white motion-safe:animate-pulse border border-gray-100" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-xs font-bold text-red-900">
          {error}
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-xs text-gray-500">
          No notices in this category yet.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredAnnouncements.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 transition hover:shadow-md sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py - 0.5 text - xs font - bold ${
                    item.category === "urgent"
                      ? "bg-red-100 text-red-800"
                      : item.category === "logistics"
                        ? "bg-blue-100 text-blue-800"
                        : item.category === "info"
                          ? "bg-purple-100 text-purple-800"
                          : "bg-gray-100 text-gray-800"
                  } `}
                  >
                    {CATEGORY_LABELS[item.category] || item.category}
                  </span>
                  {item.isPinned && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                      <Pin size={11} /> Pinned
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-xs text-gray-400">
                  <Clock size={14} />
                  <span>
                    {new Date(item.createdAt).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>

              <h3 className="mt-3 text-base font-bold text-emerald-950 sm:text-lg">
                {item.title}
              </h3>

              <p className="mt-2 text-xs sm:text-sm leading-relaxed text-gray-600 whitespace-pre-line">
                <LinkifiedText text={item.content} />
              </p>

              {item.instructions && (
                <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 text-xs text-emerald-950">
                  <p className="font-bold flex items-center gap-1.5 mb-1">
                    <ListChecks size={14} className="text-emerald-700" /> Instructions
                  </p>
                  <p className="whitespace-pre-line">
                    <LinkifiedText text={item.instructions} />
                  </p>
                </div>
              )}

              {(item.locationUrl || item.actionUrl) && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {item.locationUrl && (
                    <a
                      href={item.locationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-blue-700 transition"
                    >
                      <MapPin size={16} />
                      <span>{item.locationName || "Open Location in Google Maps"}</span>
                      <ExternalLink size={14} />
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
                        className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-sm transition ${meta.btnClass}`}
                      >
                        <LinkIcon size={16} />
                        <span>{item.actionLabel || meta.defaultLabel}</span>
                        <ExternalLink size={14} />
                      </a>
                    );
                  })()}
                </div>
              )}

              <div className="mt-4 flex items-center gap-2 border-t border-gray-50 pt-3 text-xs text-gray-500">
                <User size={14} className="text-emerald-600" />
                <span>
                  Issued by <span className="font-semibold text-emerald-950">{item.author}</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
