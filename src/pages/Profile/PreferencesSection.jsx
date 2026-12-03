import { Utensils, ShieldCheck, Check } from "lucide-react";

const DIETARY_OPTIONS = [
  { value: "Veg", label: "Veg" },
  { value: "Non-veg", label: "Non-veg" },
];

/**
 * ==============================================================================
 * PreferencesSection Component
 * ==============================================================================
 * Handles:
 * 1. Dietary preference (Veg / Non-veg)
 * 2. Optional food allergy details
 * 3. Formal Data Privacy & Emergency Consent Agreement
 */
export default function PreferencesSection({ facultyMode = false, formData, errors, onChange, embedded = false }) {
  const dietaryValue = DIETARY_OPTIONS.some((opt) => opt.value === formData.dietary_preference)
    ? formData.dietary_preference
    : "Veg";

  const body = (
    <>
      {!embedded && (
        <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-100 text-teal-800 shadow-inner">
            <Utensils size={18} />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-emerald-950">
              {facultyMode ? "Food Preference" : "Food Preference & Trip Consent"}
            </h3>
            <p className="text-xs text-gray-500">
              {facultyMode
                ? "Meal choice and optional food allergies"
                : "Meal choice, optional food allergies, and data consent"}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {/* Dietary Preference (Veg / Non-veg only) */}
        <div>
          <label className="block text-xs font-bold text-gray-700 mb-1">
            Food Preference
          </label>
          <select
            value={dietaryValue}
            onChange={(e) => onChange("dietary_preference", e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 text-xs font-semibold text-gray-900 transition focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
          >
            {DIETARY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-gray-400">
            Communicated to catering &amp; hotel staff for meal planning.
          </p>
        </div>

        {/* Food Allergies (Optional) */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-bold text-gray-700">
              Food Allergies (Optional)
            </label>
            <span className="text-[10px] text-gray-400">
              {(formData.food_allergies || "").length}/200
            </span>
          </div>
          <input
            type="text"
            maxLength={200}
            value={formData.food_allergies || ""}
            onChange={(e) => onChange("food_allergies", e.target.value)}
            placeholder="e.g., Peanuts, dairy, shellfish (leave blank if none)"
            className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 text-xs font-semibold text-gray-900 transition focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
          />
          <p className="mt-1 text-[11px] text-gray-400">
            Any ingredient or food sensitivity to avoid during meals.
          </p>
        </div>
      </div>

        {/* Mandatory Consent Block (Students & Student Coordinators) */}
        {!facultyMode && (
          <div className={`rounded-2xl border p-4 sm:p-5 transition ${errors.consent_given ? "border-red-300 bg-red-50/30" : "border-emerald-200 bg-emerald-50/30"
            }`}>
            <div className="flex items-start gap-3">
              <div className="pt-0.5">
                <input
                  id="consent-checkbox"
                  type="checkbox"
                  checked={formData.consent_given}
                  onChange={(e) => onChange("consent_given", e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer mt-0.5"
                />
              </div>
              <div className="flex-1 text-xs">
                <label htmlFor="consent-checkbox" className="font-bold text-emerald-950 cursor-pointer flex items-center gap-1.5">
                  <ShieldCheck size={16} className="text-emerald-700" />
                  <span>Trip Safety & Emergency Consent Agreement <span className="text-red-500">*</span></span>
                </label>
                <p className="text-gray-600 mt-1 leading-relaxed text-[11px]">
                  I declare that the personal, emergency contact, and medical information provided above is accurate.
                  I authorize the College Tour Coordinators, faculty mentors, and medical emergency staff to access and use
                  this information strictly in the event of an emergency or health incident during the Industrial Visit.
                  I understand this data is retained exclusively for trip duration and deleted following event completion.
                </p>

                {errors.consent_given && (
                  <p className="mt-2 text-xs font-bold text-red-600">
                    {errors.consent_given}
                  </p>
                )}

                {formData.consent_given && (
                  <p className="mt-2 text-[11px] font-semibold text-emerald-800 flex items-center gap-1">
                    <Check size={13} strokeWidth={3} />
                    <span>Consent given and recorded.</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );

    if (embedded) return body;
    return (
      <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 sm:p-7 space-y-6">
        {body}
      </div>
    );
  }
