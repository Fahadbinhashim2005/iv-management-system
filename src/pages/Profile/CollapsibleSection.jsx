import { useState } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Collapsible card container for Profile page detail sections.
 * Starts shrunk to a compact clickable summary row and expands on click.
 */
export default function CollapsibleSection({
  icon: Icon,
  iconTone = "bg-emerald-100 text-emerald-800",
  title,
  subtitle,
  hasError = false,
  defaultOpen = false,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);
  const isExpanded = open || hasError;

  return (
    <div
      className={`rounded-3xl bg-white shadow-sm ring-1 transition ${
        hasError ? "ring-red-300" : "ring-gray-100"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between gap-3 p-4 sm:p-5 text-left rounded-3xl hover:bg-gray-50/70 transition"
      >
        <div className="flex items-center gap-3 min-w-0">
          {Icon && (
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-inner ${iconTone}`}
            >
              <Icon size={18} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate font-extrabold text-sm sm:text-base text-emerald-950">
                {title}
              </h3>
              {hasError && (
                <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                  Needs attention
                </span>
              )}
            </div>
            {subtitle && (
              <p className="truncate text-[11px] sm:text-xs text-gray-500">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <ChevronDown
          size={18}
          className={`shrink-0 text-gray-400 transition-transform duration-200 ${
            isExpanded ? "rotate-180 text-emerald-700" : ""
          }`}
        />
      </button>

      {isExpanded && (
        <div className="border-t border-gray-100 px-5 pb-6 pt-5 sm:px-7 sm:pb-7 space-y-5">
          {children}
        </div>
      )}
    </div>
  );
}
