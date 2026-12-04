import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { X, Plus, Layers, Edit3, Trash2, Loader2, Check } from "lucide-react";
import { transportApi } from "../api/transportApi";
import {
  isValidCoachLabel,
  normalizeCoachLabel,
  parseSeatNumbersSpec,
} from "../../../../shared/transport";

export default function CoachManagerModal({ unit, open, onClose, onChanged }) {
  const [coaches, setCoaches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("single"); // 'single' | 'bulk'

  // Single add state
  const [label, setLabel] = useState("");
  const [coachClass, setCoachClass] = useState("");
  const [seatMode, setSeatMode] = useState("specific"); // 'specific' | 'count'
  const [seatSpec, setSeatSpec] = useState("");
  const [seatCount, setSeatCount] = useState("72");
  const [useBerths, setUseBerths] = useState(true);

  // Bulk add state
  const [prefix, setPrefix] = useState("S");
  const [startIndex, setStartIndex] = useState("1");
  const [bulkCount, setBulkCount] = useState("3");
  const [bulkSeats, setBulkSeats] = useState("72");
  const [bulkClass, setBulkClass] = useState("SL");
  const [bulkBerths, setBulkBerths] = useState(true);

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ label: "", coachClass: "", seatCount: "" });

  const unitId = unit?.id || "";

  const loadCoaches = useCallback(async () => {
    if (!unitId) return;
    try {
      setLoading(true);
      const data = await transportApi.getUnitCoaches(unitId);
      setCoaches(Array.isArray(data?.coaches) ? data.coaches : []);
    } catch (err) {
      toast.error(err?.message || "Failed to load coaches.");
    } finally {
      setLoading(false);
    }
  }, [unitId]);

  useEffect(() => {
    if (!open || !unitId) return;
    const t = setTimeout(() => {
      void loadCoaches();
    }, 0);
    return () => clearTimeout(t);
  }, [open, unitId, loadCoaches]);

  if (!open || !unit) return null;

  const handleAddSingle = async (e) => {
    e.preventDefault();
    const cleanLabel = normalizeCoachLabel(label);
    if (!isValidCoachLabel(cleanLabel)) {
      toast.error("Coach number must be alphanumeric (e.g. S1, B2, A1).");
      return;
    }

    let seatNumbers = null;
    let count = Number(seatCount);
    if (seatMode === "specific") {
      const parsed = parseSeatNumbersSpec(seatSpec);
      if (!parsed.valid) {
        toast.error(parsed.error);
        return;
      }
      seatNumbers = parsed.seats;
      count = parsed.seats.length;
    } else if (!Number.isInteger(count) || count < 1 || count > 200) {
      toast.error("Seat count must be between 1 and 200.");
      return;
    }

    try {
      setSaving(true);
      await transportApi.createCoach(unit.id, {
        label: cleanLabel,
        coachClass: coachClass.trim() || null,
        seatCount: count,
        seatNumbers,
        useBerths,
      });
      toast.success(`Added coach ${cleanLabel} (${count} seats).`);
      setLabel("");
      setSeatSpec("");
      await loadCoaches();
      onChanged?.();
    } catch (err) {
      toast.error(err?.message || "Failed to add coach.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddBulk = async (e) => {
    e.preventDefault();
    const cleanPrefix = normalizeCoachLabel(prefix);
    if (!isValidCoachLabel(cleanPrefix)) {
      toast.error("Prefix must be alphanumeric (e.g. S, B, A).");
      return;
    }
    const cCount = Number(bulkCount);
    const sCount = Number(bulkSeats);
    const start = Number(startIndex);
    if (!Number.isInteger(cCount) || cCount < 1 || cCount > 20) {
      toast.error("Number of coaches must be between 1 and 20.");
      return;
    }
    if (!Number.isInteger(sCount) || sCount < 1 || sCount > 200) {
      toast.error("Seats per coach must be between 1 and 200.");
      return;
    }
    if (!Number.isInteger(start) || start < 0 || start > 100) {
      toast.error("Start number must be between 0 and 100.");
      return;
    }
    try {
      setSaving(true);
      const created = await transportApi.bulkCreateCoaches(unit.id, {
        prefix: cleanPrefix,
        count: cCount,
        seatCount: sCount,
        coachClass: bulkClass.trim() || null,
        useBerths: bulkBerths,
        startIndex: start,
      });
      toast.success(`Added ${created.length} coach(es) (${cleanPrefix}${start}–${cleanPrefix}${start + cCount - 1}).`);
      await loadCoaches();
      onChanged?.();
    } catch (err) {
      toast.error(err?.message || "Failed to bulk create coaches.");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (c) => {
    setEditingId(c.id);
    setEditForm({
      label: c.label || "",
      coachClass: c.coach_class || "",
      seatCount: String(c.seat_count || ""),
    });
  };

  const handleSaveEdit = async (coachId) => {
    const cleanLabel = normalizeCoachLabel(editForm.label);
    if (!isValidCoachLabel(cleanLabel)) {
      toast.error("Coach number must be alphanumeric (e.g. S1, B2, A1).");
      return;
    }
    const nextCount = Number(editForm.seatCount);
    if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 200) {
      toast.error("Seat count must be between 1 and 200.");
      return;
    }
    try {
      setSaving(true);
      await transportApi.updateCoach(coachId, {
        label: cleanLabel,
        coachClass: editForm.coachClass.trim() || null,
        seatCount: nextCount,
      });
      toast.success(`Updated coach ${cleanLabel}.`);
      setEditingId(null);
      await loadCoaches();
      onChanged?.();
    } catch (err) {
      toast.error(err?.message || "Failed to update coach.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCoach = async (c) => {
    const warn =
      c.allocatedCount > 0
        ? `Delete coach ${c.label}? This will unassign ${c.allocatedCount} allocated passenger(s).`
        : `Delete coach ${c.label} and its ${c.seat_count} seats?`;
    if (!window.confirm(warn)) return;
    try {
      setSaving(true);
      await transportApi.deleteCoach(c.id);
      toast.success(`Deleted coach ${c.label}.`);
      await loadCoaches();
      onChanged?.();
    } catch (err) {
      toast.error(err?.message || "Failed to delete coach.");
    } finally {
      setSaving(false);
    }
  };

  const bulkPreviewStart = `${normalizeCoachLabel(prefix) || "S"}${Number(startIndex) || 1}`;
  const bulkPreviewEnd = `${normalizeCoachLabel(prefix) || "S"}${(Number(startIndex) || 1) + Math.max(1, Number(bulkCount) || 1) - 1}`;

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div>
            <h3 className="text-lg font-black text-emerald-950">
              Coaches &amp; Seats — {unit.name}
            </h3>
            <p className="text-xs text-gray-500">
              Train #{unit.number} • Coach numbers must be alphanumeric (e.g. S1, B2, A1)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-gray-400 hover:bg-gray-100"
          >
            <X size={18} />
          </button>
        </div>

        {/* Existing Coaches List */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">
            Configured Coaches ({coaches.length})
          </h4>
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-100 p-6 text-xs text-gray-500">
              <Loader2 size={16} className="animate-spin text-emerald-700" />
              <span>Loading coaches...</span>
            </div>
          ) : coaches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/60 p-5 text-center text-xs text-gray-500">
              No coaches added yet. Add a single coach or bulk-generate coaches below.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-gray-100">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-[11px] font-bold uppercase text-gray-500 border-b border-gray-100">
                  <tr>
                    <th className="px-3.5 py-2.5">Coach No.</th>
                    <th className="px-3.5 py-2.5">Class</th>
                    <th className="px-3.5 py-2.5">Seats</th>
                    <th className="px-3.5 py-2.5">Allocated</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {coaches.map((c) => {
                    const isEditing = editingId === c.id;
                    return (
                      <tr key={c.id}>
                        <td className="px-3.5 py-2.5 font-extrabold text-emerald-950">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.label}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, label: e.target.value.toUpperCase() }))
                              }
                              className="w-24 rounded-lg border border-emerald-300 px-2 py-1 text-xs font-bold uppercase"
                            />
                          ) : (
                            <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-indigo-900">
                              {c.label}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-gray-600">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.coachClass}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, coachClass: e.target.value.toUpperCase() }))
                              }
                              placeholder="SL / 3A"
                              className="w-20 rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold uppercase"
                            />
                          ) : (
                            c.coach_class || "—"
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-gray-800">
                          {isEditing ? (
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={editForm.seatCount}
                              onChange={(e) =>
                                setEditForm((f) => ({ ...f, seatCount: e.target.value }))
                              }
                              className="w-20 rounded-lg border border-gray-200 px-2 py-1 text-xs font-semibold"
                            />
                          ) : (
                            c.seat_count
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            {c.allocatedCount || 0} / {c.seat_count}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleSaveEdit(c.id)}
                                className="rounded-lg bg-emerald-800 p-1.5 text-white hover:bg-emerald-900"
                                title="Save coach"
                              >
                                <Check size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-lg border border-gray-200 p-1.5 text-gray-500 hover:bg-gray-100"
                                title="Cancel edit"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEdit(c)}
                                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-emerald-800"
                                title="Edit coach"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleDeleteCoach(c)}
                                className="rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-700"
                                title="Delete coach"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Add Coach Tabs */}
        <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("single")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                tab === "single"
                  ? "bg-emerald-800 text-white"
                  : "bg-white text-gray-700 ring-1 ring-gray-200"
              }`}
            >
              <Plus size={13} />
              Add Single Coach
            </button>
            <button
              type="button"
              onClick={() => setTab("bulk")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                tab === "bulk"
                  ? "bg-emerald-800 text-white"
                  : "bg-white text-gray-700 ring-1 ring-gray-200"
              }`}
            >
              <Layers size={13} />
              Add Multiple Coaches
            </button>
          </div>

          {tab === "single" ? (
            <form onSubmit={handleAddSingle} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Coach Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value.toUpperCase())}
                    placeholder="e.g. B2, B4, B5, M1, S4"
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Class <span className="font-normal text-gray-400">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={coachClass}
                    onChange={(e) => setCoachClass(e.target.value.toUpperCase())}
                    placeholder="e.g. 3E, 3A, SL"
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold uppercase"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-bold text-gray-700">
                    Seats to Add *
                  </label>
                  <div className="flex items-center gap-1 rounded-lg bg-white p-0.5 ring-1 ring-gray-200 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setSeatMode("specific")}
                      className={`rounded-md px-2 py-0.5 transition ${
                        seatMode === "specific" ? "bg-emerald-800 text-white" : "text-gray-600"
                      }`}
                    >
                      Only Booked Seats
                    </button>
                    <button
                      type="button"
                      onClick={() => setSeatMode("count")}
                      className={`rounded-md px-2 py-0.5 transition ${
                        seatMode === "count" ? "bg-emerald-800 text-white" : "text-gray-600"
                      }`}
                    >
                      All Seats (1..N)
                    </button>
                  </div>
                </div>

                {seatMode === "specific" ? (
                  <div>
                    <input
                      type="text"
                      required
                      value={seatSpec}
                      onChange={(e) => setSeatSpec(e.target.value)}
                      placeholder="e.g. 17-22, 25-30 (only these seats will be available)"
                      className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    {seatSpec.trim() && (() => {
                      const p = parseSeatNumbersSpec(seatSpec);
                      return p.valid ? (
                        <p className="mt-1 text-[11px] font-semibold text-emerald-800">
                          {p.seats.length} seat(s): {p.seats.join(", ")}
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] font-semibold text-red-600">{p.error}</p>
                      );
                    })()}
                  </div>
                ) : (
                  <input
                    type="number"
                    required
                    min={1}
                    max={200}
                    value={seatCount}
                    onChange={(e) => setSeatCount(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold"
                  />
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useBerths}
                  onChange={(e) => setUseBerths(e.target.checked)}
                  className="rounded border-gray-300 text-emerald-700"
                />
                <span>Use Sleeper / 3AC berth pattern (LB, MB, UB, LB, MB, UB, SL, SU)</span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-60"
                >
                  <Plus size={14} />
                  <span>{saving ? "Adding..." : "Add Coach & Generate Seats"}</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAddBulk} className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Prefix *
                  </label>
                  <input
                    type="text"
                    required
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                    placeholder="e.g. S"
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Start No. *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    value={startIndex}
                    onChange={(e) => setStartIndex(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    How Many *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={20}
                    value={bulkCount}
                    onChange={(e) => setBulkCount(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Seats Each *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={200}
                    value={bulkSeats}
                    onChange={(e) => setBulkSeats(e.target.value)}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Class
                  </label>
                  <input
                    type="text"
                    value={bulkClass}
                    onChange={(e) => setBulkClass(e.target.value.toUpperCase())}
                    placeholder="SL"
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold uppercase"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkBerths}
                    onChange={(e) => setBulkBerths(e.target.checked)}
                    className="rounded border-gray-300 text-emerald-700"
                  />
                  <span>Use berth pattern</span>
                </label>
                <span className="text-[11px] font-bold text-emerald-800">
                  Preview: {bulkPreviewStart} … {bulkPreviewEnd}
                </span>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-60"
                >
                  <Layers size={14} />
                  <span>{saving ? "Creating..." : "Create Coaches"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
