import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Bus, TrainFront, X, Loader2, AlertCircle, Settings2, Grid3X3, Edit3 } from "lucide-react";
import { transportApi } from "../api/transportApi";
import { isValidCoachLabel, normalizeCoachLabel } from "../../../../shared/transport";

export default function SeatPickerModal({
  open,
  participant,
  units,
  coachesSchemaReady = true,
  onClose,
  onSaved,
  onOpenCoachManager,
}) {
  const initialAssignment = participant?.assignment || null;
  const initialMode =
    initialAssignment?.transport_mode ||
    (units.some((u) => u.mode === "train") ? "train" : "bus");
  const initialUnit =
    units.find((u) => u.id === initialAssignment?.transport_unit_id) ||
    units.find((u) => u.mode === initialMode) ||
    null;

  const [mode, setMode] = useState(initialMode);
  const [unitId, setUnitId] = useState(
    initialAssignment?.transport_unit_id || initialUnit?.id || ""
  );
  const [entryMode, setEntryMode] = useState(
    initialAssignment && !initialAssignment.seat_id && initialAssignment.coach_number
      ? "direct"
      : "grid"
  );
  const [coachesData, setCoachesData] = useState([]);
  const [coachesLoading, setCoachesLoading] = useState(false);
  const [selectedCoachId, setSelectedCoachId] = useState(initialAssignment?.coach_id || "");
  const [selectedSeatId, setSelectedSeatId] = useState(initialAssignment?.seat_id || "");

  // Direct Edit / Manual fields
  const [manualTrainName, setManualTrainName] = useState(
    initialAssignment?.train_name || (initialMode === "train" ? initialUnit?.name || "" : "")
  );
  const [manualTrainNumber, setManualTrainNumber] = useState(
    initialAssignment?.train_number || (initialMode === "train" ? initialUnit?.number || "" : "")
  );
  const [manualCoachNumber, setManualCoachNumber] = useState(
    initialAssignment?.coach_number || ""
  );
  const [manualBusName, setManualBusName] = useState(
    initialAssignment?.bus_name || (initialMode === "bus" ? initialUnit?.name || "" : "")
  );
  const [manualBusNumber, setManualBusNumber] = useState(
    initialAssignment?.bus_number ||
      initialAssignment?.bus_no ||
      (initialMode === "bus" ? initialUnit?.number || "" : "")
  );
  const [manualSeatNo, setManualSeatNo] = useState(initialAssignment?.seat_no || "");
  const [pnr, setPnr] = useState(initialAssignment?.pnr || "");
  const [boardingPoint, setBoardingPoint] = useState(initialAssignment?.boarding_point || "");

  const [saving, setSaving] = useState(false);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === unitId) || null,
    [units, unitId]
  );

  useEffect(() => {
    if (!open || !unitId || !coachesSchemaReady) return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (cancelled) return;
      setCoachesLoading(true);
      transportApi
        .getUnitCoaches(unitId)
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res?.coaches) ? res.coaches : [];
          setCoachesData(list);
          setSelectedCoachId((prev) =>
            prev && list.some((c) => c.id === prev) ? prev : list[0]?.id || ""
          );
        })
        .catch(() => {
          if (!cancelled) setCoachesData([]);
        })
        .finally(() => {
          if (!cancelled) setCoachesLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, unitId, coachesSchemaReady]);

  if (!open || !participant) return null;

  const handleModeSwitch = (nextMode) => {
    const firstUnit = units.find((u) => u.mode === nextMode) || null;
    setMode(nextMode);
    setUnitId(firstUnit?.id || "");
    setCoachesData([]);
    setSelectedCoachId("");
    setSelectedSeatId("");
    if (nextMode === "train") {
      setManualTrainName(firstUnit?.name || "");
      setManualTrainNumber(firstUnit?.number || "");
    } else {
      setManualBusName(firstUnit?.name || "");
      setManualBusNumber(firstUnit?.number || "");
    }
  };

  const handleUnitChange = (nextUnitId) => {
    const u = units.find((item) => item.id === nextUnitId) || null;
    setUnitId(nextUnitId);
    setCoachesData([]);
    setSelectedCoachId("");
    setSelectedSeatId("");
    if (u) {
      setMode(u.mode);
      if (u.mode === "train") {
        setManualTrainName(u.name || "");
        setManualTrainNumber(u.number || "");
      } else {
        setManualBusName(u.name || "");
        setManualBusNumber(u.number || "");
      }
    }
  };

  const hasStructuredCoaches = Boolean(unitId && coachesSchemaReady && coachesData.length > 0);
  const useGridPicker = hasStructuredCoaches && entryMode === "grid";
  const trainMissingCoaches = Boolean(
    mode === "train" &&
      unitId &&
      coachesSchemaReady &&
      !coachesLoading &&
      coachesData.length === 0 &&
      entryMode === "grid"
  );
  const activeCoach = coachesData.find((c) => c.id === selectedCoachId) || coachesData[0] || null;

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (trainMissingCoaches) {
      toast.error("Add coaches first, or switch to Direct Edit to enter Coach & Seat manually.");
      return;
    }

    if (useGridPicker) {
      if (!selectedSeatId) {
        toast.error("Please select an available seat from the grid.");
        return;
      }
      try {
        setSaving(true);
        await transportApi.assign({
          userId: participant.id,
          seatId: selectedSeatId,
          pnr: pnr.trim(),
          boardingPoint: boardingPoint.trim(),
        });
        toast.success(`Allocated seat for ${participant.full_name}.`);
        onClose();
        await onSaved?.();
      } catch (err) {
        toast.error(err?.message || "Failed to allocate seat.");
      } finally {
        setSaving(false);
      }
      return;
    }

    // Direct Edit / Manual entry
    if (mode === "train") {
      const cleanCoach = normalizeCoachLabel(manualCoachNumber);
      if (!manualTrainName.trim() || !manualTrainNumber.trim() || !cleanCoach || !manualSeatNo.trim()) {
        toast.error("Train Name, Train Number, Coach Number, and Seat Number are all required.");
        return;
      }
      if (!isValidCoachLabel(cleanCoach)) {
        toast.error("Coach number must be alphanumeric (e.g. M1, B4, S4, WL).");
        return;
      }
    } else if (!manualBusName.trim() || !manualBusNumber.trim()) {
      toast.error("Bus Name and Bus Number are required.");
      return;
    }

    try {
      setSaving(true);
      await transportApi.assign({
        userId: participant.id,
        unitId: unitId || undefined,
        mode,
        trainName: manualTrainName.trim(),
        trainNumber: manualTrainNumber.trim(),
        coachNumber: normalizeCoachLabel(manualCoachNumber),
        busName: manualBusName.trim(),
        busNumber: manualBusNumber.trim(),
        seatNo: manualSeatNo.trim(),
        pnr: pnr.trim(),
        boardingPoint: boardingPoint.trim(),
      });
      toast.success(`Saved ${mode} allocation for ${participant.full_name}.`);
      onClose();
      await onSaved?.();
    } catch (err) {
      toast.error(err?.message || "Failed to save assignment.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div>
            <h3 className="text-lg font-black text-emerald-950">Allocate / Edit Transport</h3>
            <p className="text-xs text-gray-500">
              {participant.full_name} ({participant.role})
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

        {/* Mode selector */}
        <div className="grid grid-cols-2 gap-2">
          {["train", "bus"].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => handleModeSwitch(m)}
              className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-extrabold capitalize transition ${
                mode === m
                  ? "border-emerald-700 bg-emerald-800 text-white"
                  : "border-gray-200 bg-gray-50 text-gray-700"
              }`}
            >
              {m === "train" ? <TrainFront size={15} /> : <Bus size={15} />}
              <span>{m}</span>
            </button>
          ))}
        </div>

        {/* Saved unit selector */}
        {units.some((u) => u.mode === mode) && (
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Select Saved {mode === "train" ? "Train" : "Bus"}
            </label>
            <select
              value={unitId}
              onChange={(e) => handleUnitChange(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-xs font-bold"
            >
              <option value="">Custom / Manual Entry</option>
              {units
                .filter((u) => u.mode === mode)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.number})
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* Switch between Seat Map and Direct Edit Coach/Seat */}
        {unitId && (
          <div className="flex items-center gap-2 rounded-xl bg-gray-100 p-1">
            <button
              type="button"
              onClick={() => setEntryMode("grid")}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                entryMode === "grid"
                  ? "bg-white text-emerald-950 shadow-2xs"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <Grid3X3 size={13} />
              <span>Pick from Seat Map</span>
            </button>
            <button
              type="button"
              onClick={() => setEntryMode("direct")}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                entryMode === "direct"
                  ? "bg-white text-emerald-950 shadow-2xs"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              <Edit3 size={13} />
              <span>Direct Edit Coach &amp; Seat</span>
            </button>
          </div>
        )}

        {/* Loading coaches */}
        {unitId && entryMode === "grid" && coachesLoading && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-100 p-6 text-xs text-gray-500">
            <Loader2 size={16} className="animate-spin text-emerald-700" />
            <span>Loading coaches &amp; seat map...</span>
          </div>
        )}

        {/* Train has no coaches yet */}
        {trainMissingCoaches && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2.5 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 text-amber-700 mt-0.5" />
              <div>
                <p className="font-extrabold">Add coaches first.</p>
                <p className="mt-0.5 text-amber-900">
                  This train has no coaches configured yet. Add coaches or use &ldquo;Direct Edit Coach &amp; Seat&rdquo; above.
                </p>
              </div>
            </div>
            {selectedUnit && onOpenCoachManager && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCoachManager(selectedUnit);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-900"
              >
                <Settings2 size={13} />
                <span>Manage Coaches for {selectedUnit.name}</span>
              </button>
            )}
          </div>
        )}

        {/* Interactive Coach & Seat Grid */}
        {useGridPicker && !coachesLoading && (
          <div className="space-y-3">
            {mode === "train" && (
              <div>
                <p className="text-xs font-bold text-gray-700 mb-1.5">Select Coach</p>
                <div className="flex flex-wrap gap-1.5">
                  {coachesData.map((c) => {
                    const isActive = activeCoach?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCoachId(c.id)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          isActive
                            ? "border-emerald-700 bg-emerald-800 text-white"
                            : "border-gray-200 bg-white text-gray-700 hover:bg-emerald-50"
                        }`}
                      >
                        {c.label}
                        {c.coach_class ? ` (${c.coach_class})` : ""} • {c.allocatedCount}/{c.seat_count}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeCoach && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-gray-700">
                    Select Seat in {mode === "train" ? `Coach ${activeCoach.label}` : "Bus"}
                  </p>
                  <div className="flex items-center gap-3 text-[10px] font-semibold text-gray-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded bg-white ring-1 ring-gray-300" /> Free
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded bg-emerald-700" /> Selected
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded bg-gray-200" /> Taken
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5 max-h-56 overflow-y-auto rounded-2xl border border-gray-100 bg-gray-50/70 p-3">
                  {activeCoach.seats.map((s) => {
                    const isMine = s.occupant?.userId === participant.id;
                    const isTakenByOther = s.isOccupied && !isMine;
                    const isSelected = selectedSeatId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={isTakenByOther}
                        onClick={() => setSelectedSeatId(s.id)}
                        title={
                          isTakenByOther
                            ? `Taken by ${s.occupant?.fullName || "another participant"}`
                            : isMine
                              ? `Currently assigned to ${participant.full_name}`
                              : `Seat ${s.seat_number}${s.berth ? ` (${s.berth})` : ""}`
                        }
                        className={`flex flex-col items-center justify-center rounded-xl border py-1.5 text-center transition ${
                          isSelected
                            ? "border-emerald-800 bg-emerald-800 text-white shadow-xs"
                            : isMine
                              ? "border-emerald-500 bg-emerald-100 text-emerald-950"
                              : isTakenByOther
                                ? "cursor-not-allowed border-gray-200 bg-gray-200/80 text-gray-400"
                                : "border-gray-200 bg-white text-gray-800 hover:border-emerald-500 hover:bg-emerald-50"
                        }`}
                      >
                        <span className="text-xs font-extrabold leading-tight">{s.seat_number}</span>
                        {s.berth && (
                          <span
                            className={`text-[9px] font-bold leading-none mt-0.5 ${
                              isSelected ? "text-emerald-100" : "text-gray-500"
                            }`}
                          >
                            {s.berth}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Direct Edit / Manual entry */}
        {!useGridPicker && !trainMissingCoaches && !(entryMode === "grid" && coachesLoading) && (
          <>
            {mode === "train" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Train Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualTrainName}
                      onChange={(e) => setManualTrainName(e.target.value)}
                      placeholder="e.g. TVCN SGNR EXP"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Train Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualTrainNumber}
                      onChange={(e) => setManualTrainNumber(e.target.value)}
                      placeholder="e.g. 16312"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Coach Number * <span className="text-[10px] text-gray-400">(Alphanumeric)</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={manualCoachNumber}
                      onChange={(e) => setManualCoachNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. M1 / B4 / S4 / WL"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Seat Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualSeatNo}
                      onChange={(e) => setManualSeatNo(e.target.value)}
                      placeholder="e.g. 27 (UB) or PQWL/1"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Bus Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualBusName}
                      onChange={(e) => setManualBusName(e.target.value)}
                      placeholder="e.g. Tourist Coach 1"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Bus Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={manualBusNumber}
                      onChange={(e) => setManualBusNumber(e.target.value)}
                      placeholder="e.g. KL-05-AB-2026"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Seat Number <span className="text-gray-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={manualSeatNo}
                    onChange={(e) => setManualSeatNo(e.target.value)}
                    placeholder="Leave blank for open bus seating"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                  />
                </div>
              </>
            )}
          </>
        )}

        {/* Optional per-passenger PNR & Boarding Point */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-gray-100 pt-3">
          {mode === "train" && (
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                PNR <span className="text-gray-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={pnr}
                onChange={(e) => setPnr(e.target.value)}
                placeholder="e.g. 4865999286"
                className="w-full rounded-xl border border-gray-200 px-3.5 py-2 text-xs font-mono font-semibold"
              />
            </div>
          )}
          <div className={mode === "train" ? "" : "sm:col-span-2"}>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Boarding Point <span className="text-gray-400 font-normal">(Optional override)</span>
            </label>
            <input
              type="text"
              value={boardingPoint}
              onChange={(e) => setBoardingPoint(e.target.value)}
              placeholder="e.g. KOTTAYAM (KTYM) / ERN 20:20"
              className="w-full rounded-xl border border-gray-200 px-3.5 py-2 text-xs font-semibold"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || trainMissingCoaches}
            className="rounded-xl bg-emerald-800 px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Allocation"}
          </button>
        </div>
      </form>
    </div>
  );
}
