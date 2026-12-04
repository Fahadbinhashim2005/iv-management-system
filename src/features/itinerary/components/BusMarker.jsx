import { useEffect, useMemo, useState } from "react";
import { Bus } from "lucide-react";
import { projectBusOntoDay } from "../lib/busProjection";
import BusSheet from "./BusSheet";

export default function BusMarker({
  isToday = false,
  stops = [],
  currentIndex = -1,
  busLocation = null,
  busStatus = "offline",
  ageSeconds = null,
  reducedMotion = false,
  dotRefs = null,
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [topPx, setTopPx] = useState(null);

  const projection = useMemo(
    () => (busLocation ? projectBusOntoDay(stops, busLocation) : null),
    [stops, busLocation]
  );

  const shouldShow =
    isToday &&
    Boolean(busLocation) &&
    (busStatus === "live" || busStatus === "stale");

  useEffect(() => {
    if (!shouldShow || !dotRefs?.current) {
      const t = setTimeout(() => setTopPx(null), 0);
      return () => clearTimeout(t);
    }

    const measure = () => {
      const dots = dotRefs.current || [];
      if (projection) {
        const fromEl = dots[projection.fromStopIndex];
        const toEl = dots[projection.toStopIndex];
        if (fromEl && toEl) {
          const olTop = fromEl.closest("ol")?.offsetTop || 0;
          const fromTop = olTop + fromEl.offsetTop + (fromEl.closest("li")?.offsetTop || 0);
          const toTop = olTop + toEl.offsetTop + (toEl.closest("li")?.offsetTop || 0);
          const interpolated = fromTop + projection.fraction * (toTop - fromTop);
          setTopPx(interpolated);
          return;
        }
      }

      // Fallback when stops lack coordinates: show only if current stop is travel
      if (currentIndex >= 0 && stops[currentIndex]?.category === "travel") {
        const curEl = dots[currentIndex];
        if (curEl) {
          const olTop = curEl.closest("ol")?.offsetTop || 0;
          const y = olTop + curEl.offsetTop + (curEl.closest("li")?.offsetTop || 0);
          setTopPx(y);
          return;
        }
      }

      setTopPx(null);
    };

    const t = setTimeout(measure, 0);
    let ro = null;
    if (typeof ResizeObserver !== "undefined" && dotRefs.current[0]?.closest("ol")) {
      ro = new ResizeObserver(measure);
      ro.observe(dotRefs.current[0].closest("ol"));
    }
    window.addEventListener("resize", measure);
    return () => {
      clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [shouldShow, projection, currentIndex, stops, dotRefs]);

  if (!shouldShow || topPx === null) return null;

  const isLive = busStatus === "live";
  const minsAgo = ageSeconds !== null ? Math.max(1, Math.round(ageSeconds / 60)) : 2;
  const label = isLive
    ? `${busLocation.bus_id} · Live${
        projection ? ` · ~${projection.distanceToNextKm} km to next stop` : ""
      } · updated ${ageSeconds ?? 0}s ago`
    : `${busLocation.bus_id} · Last seen ${minsAgo} min ago`;

  return (
    <>
      {/* Slim non-overlapping live bus summary pill above timeline stops */}
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-[11px] font-bold text-emerald-950 shadow-2xs hover:bg-emerald-100 transition"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isLive ? "bg-[#10B981] motion-safe:animate-pulse" : "bg-gray-400"
            }`}
          />
          <Bus size={13} className="text-[#065F46]" />
          <span className="truncate max-w-[240px] sm:max-w-xs">{label}</span>
        </button>
      </div>

      {/* Compact bus icon marker riding cleanly on the timeline rail without covering StopCard */}
      <div
        className={`pointer-events-auto absolute left-[64px] sm:left-[78px] z-20 ml-2 sm:ml-3 -translate-y-1/2 ${
          reducedMotion ? "" : "transition-[top] duration-1000 ease-linear"
        }`}
        style={{ top: `${Math.round(topPx)}px` }}
      >
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label={label}
          title={label}
          className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-md ring-2 ring-white transition ${
            isLive ? "bg-[#065F46]" : "bg-gray-500"
          }`}
        >
          {isLive && !reducedMotion && (
            <span className="absolute inset-0 rounded-full bg-[#10B981] opacity-40 motion-safe:animate-ping" />
          )}
          <Bus size={15} className="relative z-10" />
        </button>
      </div>

      <BusSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        busLocation={busLocation}
        busStatus={busStatus}
        ageSeconds={ageSeconds}
        projection={projection}
      />
    </>
  );
}
