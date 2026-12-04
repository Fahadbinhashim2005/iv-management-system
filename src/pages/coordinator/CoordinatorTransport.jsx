import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { downloadCsvFile } from "../../lib/exportUtils";
import { transportApi } from "../../features/transport/api/transportApi";
import { attendanceApi } from "../../features/attendance/api/attendanceApi";
import { tripConfig } from "../../config/tripConfig";
import { getProfileUsername } from "../../../shared/username";
import { validateTrackingUrl } from "../../../shared/transport";
import { useProfile } from "../../hooks/useProfile";
import MyTransportCard from "../../features/transport/components/MyTransportCard";
import { downloadCoordinatorManifestPdf } from "../../features/transport/utils/ticketPdf";
import {
  Bus,
  TrainFront,
  MapPin,
  Clock,
  CheckCircle2,
  Search,
  Download,
  RefreshCw,
  Loader2,
  UserCheck,
  FileText,
  Navigation,
  Users,
} from "lucide-react";

export default function CoordinatorTransport() {
  const { profile } = useProfile();
  const [selectedUnitKey, setSelectedUnitKey] = useState("");
  const [units, setUnits] = useState([]);
  const [unallocatedList, setUnallocatedList] = useState([]);
  const [summaryCounts, setSummaryCounts] = useState({ total: 0, allocated: 0, unallocated: 0 });
  const [myAssignment, setMyAssignment] = useState(null);
  const [rawUnits, setRawUnits] = useState([]);
  const [showUnallocated, setShowUnallocated] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [manifestSearch, setManifestSearch] = useState("");
  const [coachFilter, setCoachFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [boardingSession, setBoardingSession] = useState(null);
  const [togglingId, setTogglingId] = useState(null);

  const loadTransportData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const overview = await transportApi.getOverview();
      const loadedUnits = Array.isArray(overview?.units) ? overview.units : [];
      const participants = Array.isArray(overview?.participants) ? overview.participants : [];
      setRawUnits(loadedUnits);
      setMyAssignment(overview?.myAssignment || null);

      let activeSession = null;
      const presentUserIds = new Set();
      try {
        const sessions = await attendanceApi.listSessions({ status: "active" });
        const list = Array.isArray(sessions) ? sessions : [];
        activeSession =
          list.find((s) => s.purpose === "boarding") ||
          list.find((s) => s.purpose === "departure") ||
          list[0] ||
          null;
        if (activeSession?.id) {
          const roster = await attendanceApi.getRoster(activeSession.id, { status: "present" });
          const presentRows = roster?.students || roster?.rows || [];
          presentRows.forEach((row) => {
            if (row?.id) presentUserIds.add(row.id);
            if (row?.student_id) presentUserIds.add(row.student_id);
          });
        }
      } catch {
        // Attendance optional
      }
      setBoardingSession(activeSession);

      const unitMap = new Map();
      for (const u of loadedUnits) {
        unitMap.set(u.id, {
          key: u.id,
          id: u.id,
          mode: u.mode,
          name: u.name,
          number: u.number,
          pickupPoint: u.departure_point || "",
          pickupTime: u.departure_time || "",
          trackingUrl: u.tracking_url || "",
          coaches: u.coaches || [],
          totalSeats: u.totalSeats || 0,
          manifest: [],
        });
      }

      const pendingUnallocated = [];
      let allocatedCounter = 0;

      for (const p of participants) {
        const a = p.assignment;
        const mode = a?.transport_mode || (a?.bus_no ? "bus" : null);
        if (!a || !mode) {
          pendingUnallocated.push({
            userId: p.id,
            role: p.role,
            student: p.full_name,
            roll: p.roll_no || (getProfileUsername(p) ? `@${getProfileUsername(p)}` : "--"),
            department: p.department || "",
          });
          continue;
        }

        allocatedCounter += 1;
        const key =
          a.transport_unit_id ||
          `${mode}:${mode === "train" ? a.train_number || a.train_name : a.bus_number || a.bus_no || a.bus_name}`;

        if (!unitMap.has(key)) {
          const cfg = a.bus_no ? tripConfig.buses?.[a.bus_no] || {} : {};
          unitMap.set(key, {
            key,
            id: a.transport_unit_id || key,
            mode,
            name:
              mode === "train"
                ? a.train_name || "Assigned Train"
                : a.bus_name || cfg.name || a.bus_no || "Assigned Bus",
            number:
              mode === "train"
                ? a.train_number || ""
                : a.bus_number || a.bus_no || cfg.regNo || "",
            pickupPoint: cfg.boardingPoint || "",
            pickupTime: cfg.boardingTime || "",
            trackingUrl: "",
            coaches: [],
            totalSeats: 0,
            manifest: [],
          });
        }

        const bucket = unitMap.get(key);
        bucket.manifest.push({
          userId: p.id,
          role: p.role,
          student: p.full_name,
          roll: p.roll_no || (getProfileUsername(p) ? `@${getProfileUsername(p)}` : "--"),
          coach: mode === "train" ? a.coach_number || "" : "",
          seat: a.seat_no || (mode === "bus" ? "Open Seating" : "--"),
          checkedIn: presentUserIds.has(p.id),
        });
      }

      const built = Array.from(unitMap.values()).map((unit) => ({
        ...unit,
        allocated: unit.manifest.length,
        manifest: unit.manifest.sort((a, b) => {
          const cDiff = String(a.coach).localeCompare(String(b.coach), undefined, { numeric: true });
          if (cDiff !== 0) return cDiff;
          return String(a.seat).localeCompare(String(b.seat), undefined, { numeric: true });
        }),
      }));

      setUnits(built);
      setUnallocatedList(pendingUnallocated);
      setSummaryCounts({
        total: participants.length,
        allocated: allocatedCounter,
        unallocated: pendingUnallocated.length,
      });
      setSelectedUnitKey((prev) =>
        built.some((u) => u.key === prev) ? prev : built[0]?.key || ""
      );
    } catch (err) {
      setError(err?.message || "Failed to load transport allocations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadTransportData, 0);
    return () => clearTimeout(t);
  }, [loadTransportData]);

  const currentUnit = useMemo(
    () => units.find((u) => u.key === selectedUnitKey) || units[0] || null,
    [units, selectedUnitKey]
  );

  const availableCoaches = useMemo(() => {
    if (!currentUnit || currentUnit.mode !== "train") return [];
    const set = new Set();
    (currentUnit.coaches || []).forEach((c) => {
      if (c.label) set.add(c.label);
    });
    currentUnit.manifest.forEach((p) => {
      if (p.coach) set.add(p.coach);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [currentUnit]);

  const filteredManifest = useMemo(() => {
    if (!currentUnit) return [];
    const q = manifestSearch.trim().toLowerCase();
    return currentUnit.manifest.filter((p) => {
      if (coachFilter !== "all" && p.coach !== coachFilter) return false;
      if (roleFilter !== "all" && p.role !== roleFilter) return false;
      if (!q) return true;
      return (
        p.student.toLowerCase().includes(q) ||
        p.roll.toLowerCase().includes(q) ||
        p.coach.toLowerCase().includes(q) ||
        p.seat.toLowerCase().includes(q)
      );
    });
  }, [currentUnit, manifestSearch, coachFilter, roleFilter]);

  const filteredUnallocated = useMemo(() => {
    const q = manifestSearch.trim().toLowerCase();
    return unallocatedList.filter((p) => {
      if (roleFilter !== "all" && p.role !== roleFilter) return false;
      if (!q) return true;
      return (
        p.student.toLowerCase().includes(q) ||
        p.roll.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q)
      );
    });
  }, [unallocatedList, manifestSearch, roleFilter]);

  const checkedInCount = currentUnit
    ? currentUnit.manifest.filter((p) => p.checkedIn).length
    : 0;

  const myLinkedUnit = useMemo(
    () => rawUnits.find((u) => u.id === myAssignment?.transport_unit_id) || null,
    [rawUnits, myAssignment]
  );

  const unitTrackingCheck = validateTrackingUrl(currentUnit?.trackingUrl || "");
  const hasUnitTracking = Boolean(currentUnit?.trackingUrl && unitTrackingCheck.valid);

  const togglePassengerCheckIn = async (passenger) => {
    if (!boardingSession?.id) return;
    setTogglingId(passenger.userId);
    try {
      if (passenger.checkedIn) {
        await attendanceApi.manualUnmark(
          boardingSession.id,
          passenger.userId,
          "Removed from transport boarding manifest"
        );
      } else {
        await attendanceApi.manualMark(boardingSession.id, {
          studentIds: [passenger.userId],
          reason: "Verified on transport boarding manifest",
        });
      }
      setUnits((prev) =>
        prev.map((unit) => {
          if (unit.key !== currentUnit.key) return unit;
          return {
            ...unit,
            manifest: unit.manifest.map((p) =>
              p.userId === passenger.userId ? { ...p, checkedIn: !p.checkedIn } : p
            ),
          };
        })
      );
      toast.success(
        `${passenger.student}: ${!passenger.checkedIn ? "Marked Boarded" : "Unmarked"}`
      );
    } catch (err) {
      toast.error(err?.message || "Failed to update boarding status.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleExportManifest = () => {
    if (!currentUnit || filteredManifest.length === 0) {
      toast("No passengers assigned to export.", { icon: "ℹ️" });
      return;
    }
    const headers =
      currentUnit.mode === "train"
        ? ["Coach", "Seat", "Name", "Role", "Roll / Username", "Boarding Status"]
        : ["Seat", "Name", "Role", "Roll / Username", "Boarding Status"];

    downloadCsvFile(
      `${currentUnit.name.replace(/\s+/g, "_")}_Manifest.csv`,
      headers,
      filteredManifest.map((p) =>
        currentUnit.mode === "train"
          ? [
              p.coach,
              p.seat,
              p.student,
              p.role,
              p.roll,
              boardingSession ? (p.checkedIn ? "Verified" : "Pending") : "Not Started",
            ]
          : [
              p.seat,
              p.student,
              p.role,
              p.roll,
              boardingSession ? (p.checkedIn ? "Verified" : "Pending") : "Not Started",
            ]
      )
    );
    toast.success(`Exported ${currentUnit.name} manifest CSV.`);
  };

  const handleExportPdf = () => {
    if (!currentUnit || filteredManifest.length === 0) {
      toast("No passengers to export.", { icon: "ℹ️" });
      return;
    }
    downloadCoordinatorManifestPdf({ unit: currentUnit, manifest: filteredManifest });
    toast.success(`Exported ${currentUnit.name} manifest PDF.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-emerald-800">Fleet &amp; Rail Logistics</p>
          <h1 className="mt-1 text-2xl font-extrabold text-emerald-950 sm:text-3xl">
            Transport &amp; Seating
          </h1>
          <p className="mt-1 text-xs text-gray-500 sm:text-sm">
            Live Train &amp; Bus manifests for students and coordinators.
          </p>
        </div>

        <button
          type="button"
          onClick={loadTransportData}
          disabled={loading}
          aria-label="Refresh transport data"
          title="Refresh"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-700 shadow-xs hover:bg-gray-50 disabled:opacity-60"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {/* Allocated / Unallocated Counts */}
      {!loading && !error && (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-gray-100">
            <p className="text-[10px] font-bold uppercase text-gray-500">Total</p>
            <p className="mt-1 text-xl font-black text-emerald-950">{summaryCounts.total}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowUnallocated(false)}
            className={`rounded-2xl bg-white p-3.5 text-left shadow-xs ring-1 transition ${
              !showUnallocated ? "ring-2 ring-emerald-600" : "ring-gray-100"
            }`}
          >
            <p className="text-[10px] font-bold uppercase text-gray-500">Allocated</p>
            <p className="mt-1 text-xl font-black text-emerald-700">{summaryCounts.allocated}</p>
          </button>
          <button
            type="button"
            onClick={() => setShowUnallocated(true)}
            className={`rounded-2xl bg-white p-3.5 text-left shadow-xs ring-1 transition ${
              showUnallocated ? "ring-2 ring-amber-500" : "ring-gray-100"
            }`}
          >
            <p className="text-[10px] font-bold uppercase text-gray-500">Unallocated</p>
            <p className="mt-1 text-xl font-black text-amber-600">{summaryCounts.unallocated}</p>
          </button>
        </div>
      )}

      {/* Coordinator's Own Ticket Card */}
      {!loading && !error && (
        <section className="space-y-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
            My Ticket
          </h2>
          <MyTransportCard
            assignment={myAssignment}
            linkedUnit={myLinkedUnit}
            profile={profile}
            compact
          />
        </section>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl bg-white p-12 text-xs font-semibold text-gray-500 shadow-sm ring-1 ring-gray-100">
          <Loader2 size={18} className="animate-spin text-emerald-700" />
          <span>Loading live transport allocations...</span>
        </div>
      ) : error ? (
        <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
          <p className="text-xs font-bold text-red-900">{error}</p>
          <button
            type="button"
            onClick={loadTransportData}
            className="rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"
          >
            Retry
          </button>
        </div>
      ) : showUnallocated ? (
        <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-amber-600" />
              <h2 className="text-base font-extrabold text-emerald-950">
                Unallocated Participants ({filteredUnallocated.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={manifestSearch}
                  onChange={(e) => setManifestSearch(e.target.value)}
                  placeholder="Search name, roll..."
                  className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700"
              >
                <option value="all">All Roles</option>
                <option value="student">Students</option>
                <option value="coordinator">Coordinators</option>
              </select>
            </div>
          </div>

          {filteredUnallocated.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 p-8 text-center text-xs text-gray-500">
              Everyone is allocated!
            </div>
          ) : (
            <div className="divide-y divide-gray-100 rounded-2xl border border-gray-100">
              {filteredUnallocated.map((p) => (
                <div key={p.userId} className="flex items-center justify-between p-3 text-xs">
                  <div>
                    <span className="font-bold text-emerald-950">{p.student}</span>
                    {p.role === "coordinator" && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-black uppercase text-amber-900">
                        Coordinator
                      </span>
                    )}
                    <p className="font-mono text-[11px] text-gray-500">
                      {p.roll}
                      {p.department ? ` • ${p.department}` : ""}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800">
                    Unallocated
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : units.length === 0 ? (
        <div className="rounded-3xl bg-white p-10 text-center shadow-sm ring-1 ring-gray-100">
          <Bus size={36} className="mx-auto text-emerald-600 opacity-60" />
          <h2 className="mt-3 text-base font-bold text-emerald-950">No Transport Assigned Yet</h2>
          <p className="mt-1 text-xs text-gray-500 max-w-md mx-auto">
            Once the Administrator creates Trains/Buses and allocates seats, manifests will appear here automatically.
          </p>
        </div>
      ) : (
        <>
          {/* Unit Selection Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {units.map((unit) => {
              const isSelected = unit.key === currentUnit?.key;
              const isTrain = unit.mode === "train";
              return (
                <button
                  key={unit.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedUnitKey(unit.key);
                    setCoachFilter("all");
                  }}
                  className={`w-full text-left rounded-2xl p-5 transition shadow-sm ring-1 ${
                    isSelected
                      ? "bg-emerald-800 text-white ring-emerald-800 shadow-md"
                      : "bg-white text-gray-900 ring-gray-100 hover:shadow hover:ring-emerald-200"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        isSelected
                          ? "bg-emerald-900 text-emerald-200"
                          : isTrain
                            ? "bg-indigo-100 text-indigo-800"
                            : "bg-blue-100 text-blue-800"
                      }`}
                    >
                      {isTrain ? <TrainFront size={12} /> : <Bus size={12} />}
                      {isTrain ? "Train" : "Bus"} {unit.number ? `• ${unit.number}` : ""}
                    </span>
                    <span className={`text-xs font-semibold ${isSelected ? "text-emerald-200" : "text-gray-500"}`}>
                      {unit.totalSeats > 0
                        ? `${unit.allocated}/${unit.totalSeats} seats`
                        : `${unit.allocated} assigned`}
                    </span>
                  </div>

                  <h3 className="mt-3 text-base font-bold sm:text-lg">{unit.name}</h3>
                  {unit.pickupPoint && (
                    <p className={`text-xs mt-1 ${isSelected ? "text-emerald-100" : "text-gray-500"}`}>
                      {unit.pickupPoint}
                      {unit.pickupTime ? ` • ${unit.pickupTime}` : ""}
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Unit Inspection & Passenger Manifest */}
          {currentUnit && (
            <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 sm:p-8 space-y-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-gray-100 pb-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-800 text-white shadow-sm">
                    {currentUnit.mode === "train" ? <TrainFront size={24} /> : <Bus size={24} />}
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-emerald-950">{currentUnit.name}</h2>
                    <p className="text-xs text-gray-500">
                      {currentUnit.mode === "train" ? "Train Number" : "Bus Number"}:{" "}
                      <strong>{currentUnit.number || "—"}</strong>
                    </p>
                  </div>
                </div>

                {currentUnit.mode === "train" && (
                  <button
                    type="button"
                    disabled={!hasUnitTracking}
                    onClick={() =>
                      hasUnitTracking &&
                      window.open(unitTrackingCheck.value, "_blank", "noopener,noreferrer")
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      hasUnitTracking
                        ? "border border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100"
                        : "cursor-not-allowed border border-gray-200 bg-gray-100 text-gray-400"
                    }`}
                  >
                    <Navigation size={14} />
                    <span>{hasUnitTracking ? "Track Train" : "Tracking link not added yet"}</span>
                  </button>
                )}
              </div>

              {(currentUnit.pickupPoint || currentUnit.pickupTime) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-xl bg-gray-50 p-3.5">
                    <span className="text-gray-500 font-semibold uppercase">Boarding Point</span>
                    <p className="mt-1 font-bold text-emerald-950 flex items-center gap-1.5">
                      <MapPin size={14} className="text-emerald-700" />
                      {currentUnit.pickupPoint || "Not assigned yet"}
                    </p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3.5">
                    <span className="text-gray-500 font-semibold uppercase">Departure Time</span>
                    <p className="mt-1 font-bold text-emerald-950 flex items-center gap-1.5">
                      <Clock size={14} className="text-emerald-700" />
                      {currentUnit.pickupTime || "Not assigned yet"}
                    </p>
                  </div>
                </div>
              )}

              {/* Manifest */}
              <div className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-bold text-emerald-950 text-sm">
                      Passenger Manifest ({checkedInCount}/{currentUnit.manifest.length} Verified)
                    </h3>
                    <p className="text-[11px] text-gray-500">
                      {boardingSession
                        ? `Linked to active attendance session: ${boardingSession.title}`
                        : "Open a boarding attendance session to verify passengers."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:w-48">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        value={manifestSearch}
                        onChange={(e) => setManifestSearch(e.target.value)}
                        placeholder="Search coach, seat, name..."
                        className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>
                    {availableCoaches.length > 0 && (
                      <select
                        value={coachFilter}
                        onChange={(e) => setCoachFilter(e.target.value)}
                        className="rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs font-bold text-gray-700"
                      >
                        <option value="all">All Coaches</option>
                        {availableCoaches.map((c) => (
                          <option key={c} value={c}>
                            Coach {c}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value)}
                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs font-bold text-gray-700"
                    >
                      <option value="all">All Roles</option>
                      <option value="student">Students</option>
                      <option value="coordinator">Coordinators</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleExportManifest}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
                    >
                      <Download size={14} className="text-emerald-700" />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      <FileText size={14} />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>

                {filteredManifest.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 p-8 text-center text-xs text-gray-500">
                    No passengers match this filter.
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="space-y-2 md:hidden">
                      {filteredManifest.map((passenger) => (
                        <div
                          key={passenger.userId}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-gray-100 bg-gray-50/70 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="rounded-lg bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-black text-emerald-900">
                                {currentUnit.mode === "train"
                                  ? `${passenger.coach} • ${passenger.seat}`
                                  : passenger.seat}
                              </span>
                              <span className="truncate font-bold text-gray-900">{passenger.student}</span>
                              {passenger.role === "coordinator" && (
                                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-900">
                                  Coord
                                </span>
                              )}
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-gray-500">{passenger.roll}</p>
                          </div>

                          {boardingSession ? (
                            <button
                              type="button"
                              disabled={togglingId === passenger.userId}
                              onClick={() => togglePassengerCheckIn(passenger)}
                              className={`shrink-0 inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 py-1 text-[10px] font-bold transition disabled:opacity-50 ${
                                passenger.checkedIn
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {passenger.checkedIn ? (
                                <>
                                  <CheckCircle2 size={11} />
                                  Verified
                                </>
                              ) : (
                                "Mark Boarded"
                              )}
                            </button>
                          ) : (
                            <span className="shrink-0 rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-600">
                              Assigned
                            </span>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto rounded-2xl border border-gray-100">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50 text-[11px] font-bold uppercase tracking-wider text-gray-500 border-b border-gray-100">
                          <tr>
                            {currentUnit.mode === "train" && <th className="px-4 py-3">Coach</th>}
                            <th className="px-4 py-3">Seat</th>
                            <th className="px-4 py-3">Passenger</th>
                            <th className="px-4 py-3">Roll / ID</th>
                            <th className="px-4 py-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {filteredManifest.map((passenger) => (
                            <tr key={passenger.userId} className="hover:bg-gray-50/50">
                              {currentUnit.mode === "train" && (
                                <td className="px-4 py-3 font-bold text-indigo-800">
                                  {passenger.coach}
                                </td>
                              )}
                              <td className="px-4 py-3 font-bold text-emerald-900">{passenger.seat}</td>
                              <td className="px-4 py-3 font-semibold text-gray-900">
                                <span className="inline-flex items-center gap-1.5">
                                  {passenger.student}
                                  {passenger.role === "coordinator" && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-black uppercase text-amber-900">
                                      <UserCheck size={10} /> Coordinator
                                    </span>
                                  )}
                                </span>
                              </td>
                              <td className="px-4 py-3 font-mono text-gray-500">{passenger.roll}</td>
                              <td className="px-4 py-3">
                                {boardingSession ? (
                                  <button
                                    type="button"
                                    disabled={togglingId === passenger.userId}
                                    onClick={() => togglePassengerCheckIn(passenger)}
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition disabled:opacity-50 ${
                                      passenger.checkedIn
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-amber-100 text-amber-800"
                                    }`}
                                  >
                                    {passenger.checkedIn ? (
                                      <>
                                        <CheckCircle2 size={11} />
                                        Verified
                                      </>
                                    ) : (
                                      "Pending — Mark Boarded"
                                    )}
                                  </button>
                                ) : (
                                  <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-600">
                                    Assigned
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
