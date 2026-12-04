import { Compass } from "lucide-react";
import { getMediaUrls } from "../api/itineraryApi";

export default function HeroStage({ itinerary }) {
  const posterPath =
    itinerary?.cover_image_path || itinerary?.days?.[0]?.hero_image_path || "";
  const posterAlt =
    itinerary?.cover_alt ||
    itinerary?.days?.[0]?.hero_alt ||
    itinerary?.title ||
    "Trip poster";
  const { heroUrl, thumbUrl } = posterPath ? getMediaUrls(posterPath) : { heroUrl: "", thumbUrl: "" };

  if (heroUrl) {
    return (
      <section
        aria-label={`${itinerary?.title || "Trip"} poster`}
        className="w-full overflow-hidden bg-[#022c22]"
      >
        <img
          src={heroUrl}
          srcSet={thumbUrl && thumbUrl !== heroUrl ? `${thumbUrl} 480w, ${heroUrl} 1600w` : undefined}
          sizes="100vw"
          alt={posterAlt}
          fetchPriority="high"
          className="block w-full max-h-[84dvh] object-cover object-center"
        />
      </section>
    );
  }

  return (
    <section
      aria-label={`${itinerary?.title || "Trip"} overview`}
      className="relative flex min-h-[220px] flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#065F46] via-[#064e3b] to-[#022c22] px-6 py-12 text-center text-white"
    >
      <Compass size={120} className="pointer-events-none absolute opacity-10 text-emerald-200" />
      <p className="text-[11px] font-extrabold uppercase tracking-widest text-emerald-200">
        IV Connect Itinerary
      </p>
      <h1 className="font-display mt-2 text-4xl sm:text-6xl tracking-wide text-white uppercase">
        {itinerary?.title || "Industrial Visit"}
      </h1>
      {itinerary?.subtitle && (
        <p className="mt-2 max-w-xl text-xs sm:text-sm font-medium text-emerald-100/90">
          {itinerary.subtitle}
        </p>
      )}
    </section>
  );
}
