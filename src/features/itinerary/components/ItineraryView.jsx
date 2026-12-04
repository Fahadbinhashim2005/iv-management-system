import "@fontsource/bebas-neue/400.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Briefcase, Calendar, Radio, RefreshCw, WifiOff } from "lucide-react";
import { TRIP_TZ } from "../../../config/tripConfig";
import { deriveDayStopsStatus } from "../lib/status";
import { format12h, getDayState, getNowInTripTz } from "../lib/time";
import HeroStage from "./HeroStage";
import DaySlider from "./DaySlider";
import Timeline from "./Timeline";

function findDefaultDayIndex(days, timeZone) {
  if (!days || days.length === 0) return 0;

  // Check URL hash (#day-N)
  if (typeof window !== "undefined") {
    const match = /^#day-(\d+)$/i.exec(window.location.hash || "");
    if (match) {
      const targetNum = Number(match[1]);
      const found = days.findIndex((d) => Number(d.day_number) === targetNum);
      if (found >= 0) return found;
    }
  }

  const { isoDate: todayIso } = getNowInTripTz(new Date(), timeZone);
  const todayIdx = days.findIndex((d) => d.date === todayIso);
  if (todayIdx >= 0) return todayIdx;

  if (days[0]?.date && todayIso < days[0].date) return 0;
  if (days[days.length - 1]?.date && todayIso > days[days.length - 1].date) {
    return days.length - 1;
  }
  return 0;
}

export default function ItineraryView({
  itinerary,
  publishedList = [],
  selectedItineraryId = null,
  onSelectItinerary = null,
  loading = false,
  error = null,
  onRetry = null,
  isLive = false,
  isOffline = false,
  cachedAt = null,
  busLocation = null,
  busStatus = "offline",
  busAgeSeconds = null,
  BusOverlayComponent = null,
  showStaffNote = false,
  renderStaffActions = null,
  topSlot = null,
  topRightAction = null,
  emptyMessage = "Itinerary not published yet.",
  previewFrame = false,
}) {
  const days = useMemo(() => itinerary?.days || [], [itinerary]);

  const [selectedDayIndex, setSelectedDayIndex] = useState(() =>
    findDefaultDayIndex(days, TRIP_TZ)
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  const sheetRef = useRef(null);
  const dotRefs = useRef([]);
  const touchStartXRef = useRef(null);
  const lastItinIdRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  // Re-pick default day when itinerary changes
  useEffect(() => {
    if (!itinerary?.id || lastItinIdRef.current === itinerary.id) return;
    lastItinIdRef.current = itinerary.id;
    const t = setTimeout(() => {
      setSelectedDayIndex(findDefaultDayIndex(days, TRIP_TZ));
    }, 0);
    return () => clearTimeout(t);
  }, [itinerary?.id, days]);

  const safeDayIndex = Math.min(selectedDayIndex, Math.max(0, days.length - 1));
  const currentDay = days[safeDayIndex] || null;

  const handleSelectDay = (idx) => {
    setSelectedDayIndex(idx);
    const dayObj = days[idx];
    if (dayObj && typeof window !== "undefined" && !previewFrame) {
      window.history.replaceState(null, "", `#day-${dayObj.day_number}`);
    }
  };

  const derived = useMemo(() => {
    if (!currentDay) {
      return { stops: [], doneCount: 0, totalCount: 0, currentIndex: -1 };
    }
    return deriveDayStopsStatus(currentDay.stops || [], currentDay.date, new Date(), TRIP_TZ);
  }, [currentDay]);

  const isToday = currentDay
    ? getDayState(currentDay.date, new Date(), TRIP_TZ) === "today"
    : false;

  const nextStop =
    derived.stops.find((s) => s.derivedStatus === "now") ||
    derived.stops.find((s) => s.derivedStatus === "upcoming") ||
    null;

  const nextStopTime = nextStop
    ? nextStop.time_tbc
      ? "Time TBC"
      : format12h(nextStop.start_time)
    : "";

  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX;
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (typeof endX !== "number") return;
    const delta = endX - startX;
    if (Math.abs(delta) < 60) return;
    if (delta < 0 && safeDayIndex < days.length - 1) {
      handleSelectDay(safeDayIndex + 1);
    } else if (delta > 0 && safeDayIndex > 0) {
      handleSelectDay(safeDayIndex - 1);
    }
  };

  if (loading && !itinerary) {
    return (
      <div className="space-y-4">
        <div className="h-[46dvh] rounded-3xl bg-emerald-950/15 motion-safe:animate-pulse" />
        <div className="h-14 rounded-2xl bg-white motion-safe:animate-pulse" />
        <div className="h-44 rounded-3xl bg-white motion-safe:animate-pulse" />
      </div>
    );
  }

  if (error && !itinerary) {
    return (
      <div className="rounded-3xl border border-red-200 bg-red-50 p-8 text-center space-y-3">
        <p className="text-sm font-bold text-red-900">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-red-800 transition"
          >
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  if (!itinerary) {
    return (
      <div className="rounded-3xl border border-dashed border-gray-200 bg-white p-10 text-center space-y-2 shadow-xs">
        <Calendar size={34} className="mx-auto text-emerald-700 opacity-60" />
        <h2 className="text-base font-extrabold text-emerald-950">{emptyMessage}</h2>
        <p className="text-xs text-gray-600 max-w-md mx-auto">
          Once published, your day-by-day schedule, stop locations, and live updates will appear here.
        </p>
      </div>
    );
  }

  const cachedLabel = cachedAt
    ? new Date(cachedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <div
      className={
        previewFrame
          ? "overflow-x-clip"
          : "-mx-3 -mt-5 sm:-mx-6 sm:-mt-7 lg:-mx-10 lg:-mt-8 overflow-x-clip"
      }
    >
      {/* Offline cached banner */}
      {isOffline && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-xs font-bold text-amber-950"
        >
          <WifiOff size={14} />
          <span>
            Offline — showing cached copy{cachedLabel ? ` (last updated ${cachedLabel})` : ""}
          </span>
        </div>
      )}

      {/* Optional selector when multiple published itineraries exist */}
      {publishedList.length > 1 && onSelectItinerary && (
        <div className="flex items-center justify-between gap-2 bg-[#03231b] px-4 py-2 text-xs text-white">
          <span className="font-semibold text-emerald-200">Trip:</span>
          <select
            aria-label="Select published itinerary"
            value={selectedItineraryId || itinerary.id}
            onChange={(e) => onSelectItinerary(e.target.value)}
            className="rounded-lg border border-white/20 bg-emerald-950 px-2.5 py-1.5 text-xs font-bold text-white"
          >
            {publishedList.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
                {item.is_active ? " (Active)" : ""}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Optional top slot */}
      {topSlot && <div className="bg-[#03231b] px-3 py-2.5 sm:px-6">{topSlot}</div>}

      {/* Clean Main Poster Homepage (Zero overlays on the poster photo) */}
      <HeroStage itinerary={itinerary} />

      {/* White Itinerary Sheet revealed below the poster */}
      <div
        ref={sheetRef}
        data-no-swipe="true"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative z-20 bg-white shadow-[0_-6px_24px_rgba(0,0,0,0.08)] ${
          previewFrame ? "scroll-mt-0" : "scroll-mt-16 lg:scroll-mt-0"
        }`}
      >
        {/* Clean Trip Header & Live Status Strip (below poster, never overlapping it) */}
        <div className="border-b border-gray-100 bg-emerald-50/40 px-4 py-3 sm:px-6">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#065F46] text-white">
                <Briefcase size={16} />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs sm:text-sm font-extrabold text-emerald-950">
                  {itinerary.title}
                </p>
                {itinerary.subtitle && (
                  <p className="truncate text-[11px] text-gray-600">{itinerary.subtitle}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(busStatus === "live" || busStatus === "stale" || isLive) && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-900">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      busStatus === "stale"
                        ? "bg-gray-400"
                        : "bg-[#10B981] motion-safe:animate-pulse"
                    }`}
                  />
                  <Radio size={11} className="text-[#065F46]" />
                  <span>{busStatus === "stale" ? "Bus Stale" : "Live"}</span>
                </span>
              )}
              {topRightAction}
            </div>
          </div>

          {nextStop && (
            <div className="mx-auto mt-2 max-w-3xl rounded-xl border border-emerald-200/80 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700">
              <span className="font-extrabold text-[#065F46]">Next stop: </span>
              <span className="font-bold text-gray-900">{nextStop.title}</span>
              {nextStopTime ? <span className="text-gray-500"> • {nextStopTime}</span> : null}
            </div>
          )}
        </div>

        {/* Sticky Day Slider (pins cleanly below h-16 mobile header on < lg) */}
        <div
          className={`sticky z-30 border-b border-gray-100 bg-white/95 pt-1 backdrop-blur-md ${
            previewFrame ? "top-0" : "top-16 lg:top-0"
          }`}
        >
          <DaySlider
            days={days}
            selectedIndex={safeDayIndex}
            onSelect={handleSelectDay}
            timeZone={TRIP_TZ}
          />
        </div>

        {/* Timeline + Day Photo */}
        <Timeline
          day={currentDay}
          coverImagePath={itinerary?.cover_image_path || itinerary?.days?.[0]?.hero_image_path || ""}
          stops={derived.stops}
          doneCount={derived.doneCount}
          totalCount={derived.totalCount}
          currentIndex={derived.currentIndex}
          showStaffNote={showStaffNote}
          renderStaffActions={renderStaffActions}
          dotRefs={dotRefs}
          BusOverlay={BusOverlayComponent}
          busOverlayProps={
            BusOverlayComponent
              ? {
                  day: currentDay,
                  isToday,
                  stops: derived.stops,
                  currentIndex: derived.currentIndex,
                  busLocation,
                  busStatus,
                  ageSeconds: busAgeSeconds,
                  reducedMotion,
                }
              : null
          }
        />
      </div>
    </div>
  );
}
