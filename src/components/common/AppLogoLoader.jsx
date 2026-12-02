/**
 * Branded app loading animation featuring the IV Connect logo
 * with a rotating progress ring and gentle breathing scale.
 */
export default function AppLogoLoader({
  label = "Loading IV Connect...",
  fullScreen = true,
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 bg-[#F4F8F5] ${
        fullScreen ? "min-h-screen px-6" : "min-h-[60vh] px-4"
      }`}
    >
      <div className="relative flex h-24 w-24 items-center justify-center">
        {/* Soft ambient halo */}
        <div
          aria-hidden="true"
          className="absolute inset-1 rounded-full bg-emerald-500/10 blur-md"
        />

        {/* Rotating progress ring */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-[3px] border-emerald-700/15 border-t-emerald-700 border-r-amber-400 animate-spin"
        />

        {/* Centered logo card */}
        <div className="relative flex h-18 w-18 items-center justify-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-emerald-900/5 iv-logo-breathe">
          <img
            src="/icon-192.png"
            alt="IV Connect Logo"
            className="h-full w-full object-contain"
          />
        </div>
      </div>

      <div className="flex flex-col items-center gap-1 text-center">
        <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-emerald-950">
          {label}
        </p>
        <span className="text-[11px] font-medium text-emerald-800/70">
          Industrial Visit 2026
        </span>
      </div>
    </div>
  );
}
