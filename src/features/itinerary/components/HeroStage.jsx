import { ArrowLeft, Compass, Radio } from "lucide-react";
import { getMediaUrls } from "../api/itineraryApi";
import { formatShortDate } from "../lib/time";
import NotchTitle from "./NotchTitle";
import HeroPanel from "./HeroPanel";

function resolveHeroImage(day, itinerary) {
  if (day?.hero_image_path) {
    return {
      path: day.hero_image_path,
      alt: day.hero_alt || day.title || "Day highlight",
      blur: day.hero_blur || null,
      focalX: day.focal_x ?? 50,
      focalY: day.focal_y ?? 50,
    };
  }
  const highlightStop = (day?.stops || []).find(
    (s) => s.is_highlight && s.image_path
  );
  if (highlightStop) {
    return {
      path: highlightStop.image_path,
      alt: highlightStop.image_alt || highlightStop.title || day?.title || "Stop highlight",
      blur: null,
      focalX: 50,
      focalY: 50,
    };
  }
  if (itinerary?.cover_image_path) {
    return {
      path: itinerary.cover_image_path,
      alt: itinerary.cover_alt || itinerary.title || "Trip cover",
      blur: null,
      focalX: 50,
      focalY: 50,
    };
  }
  return null;
}

export default function HeroStage({
  itinerary,
  day,
  isToday,
  nextStop,
  busLiveStatus = "offline",
  hasBusRow = false,
  isRealtimeLive = false,
  scrollProgress = 0,
  reducedMotion = false,
  topRightAction = null,
  onBack,
  onViewPlan,
}) {
  const media = resolveHeroImage(day, itinerary);
  const { heroUrl, thumbUrl } = media ? getMediaUrls(media.path) : { heroUrl: "", thumbUrl: "" };
  const dateLabel = formatShortDate(day?.date);
  const eyebrow = isToday
    ? `DAY ${day?.day_number ?? 1} · LIVE NOW`
    : `DAY ${day?.day_number ?? 1}${dateLabel ? ` · ${dateLabel}` : ""}`;

  const parallaxY = reducedMotion ? 0 : Math.round(scrollProgress * 8);

  return (
    <section
      aria-label={`Day ${day?.day_number ?? 1} overview`}
      className="relative flex min-h-[430px] sm:min-h-[480px] flex-col justify-between overflow-hidden bg-gradient-to-br from-[#065F46] via-[#064e3b] to-[#022c22] text-white"
    >
      {/* Background image or branded gradient */}
      {media && heroUrl ? (
        <div
          className="absolute inset-0 overflow-hidden"
          style={
            media.blur
              ? {
                  backgroundImage: `url("${media.blur}")`,
                  backgroundSize: "cover",
                  backgroundPosition: `${media.focalX}% ${media.focalY}%`,
                }
              : undefined
          }
        >
          <img
            src={heroUrl}
            srcSet={thumbUrl && thumbUrl !== heroUrl ? `${thumbUrl} 480w, ${heroUrl} 1600w` : undefined}
            sizes="100vw"
            alt={media.alt}
            fetchPriority="high"
            className="h-full w-full object-cover transition-opacity duration-300"
            style={{
              objectPosition: `${media.focalX}% ${media.focalY}%`,
              transform: reducedMotion ? "none" : `translateY(${parallaxY}%) scale(1.06)`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#022018]/60 via-[#022018]/45 to-[#022018]/95" />
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center opacity-15 pointer-events-none">
          <Compass size={220} className="text-emerald-200" />
        </div>
      )}

      {/* Floating Left/Right Top Controls (never overlap the centered white notch) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 px-3 pt-3 sm:px-6">
        <div className="pointer-events-auto">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#022018]/70 text-white ring-1 ring-white/20 backdrop-blur-md transition hover:bg-[#065F46]"
            >
              <ArrowLeft size={17} />
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {topRightAction}
          {(busLiveStatus === "live" || busLiveStatus === "stale" || isRealtimeLive) ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#022018]/75 px-2.5 py-1.5 text-[11px] font-extrabold text-white ring-1 ring-white/25 backdrop-blur-md">
              <span
                className={`h-2 w-2 rounded-full ${
                  busLiveStatus === "stale"
                    ? "bg-gray-300"
                    : "bg-[#10B981] motion-safe:animate-pulse"
                }`}
              />
              <Radio size={11} className="text-emerald-300" />
              <span>{busLiveStatus === "stale" ? "Stale" : "Live"}</span>
            </span>
          ) : hasBusRow && busLiveStatus === "offline" ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1.5 text-[10px] font-bold text-gray-200 ring-1 ring-white/20 backdrop-blur-md">
              Bus offline
            </span>
          ) : null}
        </div>
      </div>

      {/* Centered White Crest Notch + Day Title (flush to top, zero negative-margin collision) */}
      <div className="relative z-10 flex flex-col items-center justify-center pb-2">
        <NotchTitle
          eyebrow={eyebrow}
          title={day?.title || `Day ${day?.day_number ?? 1}`}
          isToday={isToday}
        />
        {day?.subtitle && (
          <p className="mt-1.5 max-w-md px-5 text-center text-xs sm:text-sm font-medium text-white/95 drop-shadow">
            {day.subtitle}
          </p>
        )}
      </div>

      {/* Bottom Hero Panel */}
      <HeroPanel
        itineraryTitle={itinerary?.title}
        itinerarySubtitle={itinerary?.subtitle}
        dayTitle={day?.title}
        nextStop={nextStop}
        onViewPlan={onViewPlan}
      />
    </section>
  );
}
