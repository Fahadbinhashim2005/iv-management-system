export default function NotchTitle({ eyebrow, title, isToday = false }) {
  const parts = String(eyebrow || "").split("·").map((s) => s.trim());
  const dayPart = parts[0] || "";
  const statusPart = parts[1] || "";

  return (
    <div className="relative flex flex-col items-center text-center w-full">
      {/* Top white curved dome/crest flush at top edge of hero */}
      <div className="pointer-events-none relative flex w-full justify-center">
        <div className="relative flex flex-col items-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 320 108"
            className="h-20 w-52 sm:h-24 sm:w-64 drop-shadow-[0_6px_18px_rgba(0,0,0,0.22)]"
            preserveAspectRatio="none"
          >
            <path
              d="M0,0 L320,0 C280,0 264,106 160,106 C56,106 40,0 0,0 Z"
              fill="#ffffff"
            />
          </svg>

          {/* IV Connect circular crest */}
          <div className="absolute top-2 flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-full bg-[#065F46] text-white shadow-sm ring-2 ring-emerald-900/15">
            <span className="text-[6px] sm:text-[7px] font-extrabold uppercase tracking-widest text-emerald-100 leading-none">
              IV CONNECT
            </span>
            <span className="font-display text-lg sm:text-xl leading-none tracking-wider text-white mt-0.5">
              IV
            </span>
            <span className="text-[5px] sm:text-[6px] font-bold uppercase tracking-wider text-emerald-200 leading-none">
              TOUR
            </span>
          </div>

          {/* Eyebrow inside lower rim of white notch */}
          <p className="absolute bottom-2 flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-[#065F46]">
            <span>{dayPart}</span>
            {statusPart && (
              <>
                <span className="text-gray-400">•</span>
                <span className={isToday ? "text-[#F59E0B]" : "text-emerald-700"}>
                  {statusPart}
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      <h1 className="font-display mt-3 px-4 text-5xl sm:text-7xl leading-[0.88] text-white drop-shadow-[0_6px_22px_rgba(0,0,0,0.65)] uppercase break-words max-w-full">
        {title}
      </h1>
    </div>
  );
}
