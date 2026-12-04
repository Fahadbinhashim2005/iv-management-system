import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Bus,
  TrainFront,
  Plus,
  RefreshCw,
  Download,
  Search,
  Edit3,
  Trash2,
  Users,
  CheckCircle2,
  X,
  Loader2,
  UserCheck,
  AlertCircle,
  Settings2,
  ExternalLink,
  Sparkles,
  Eye,
  EyeOff,
} from "lucide-react";
import { transportApi } from "../../features/transport/api/transportApi";
import { downloadCsvFile } from "../../lib/exportUtils";
import { getProfileUsername } from "../../../shared/username";
import {
  isValidCoachLabel,
  normalizeCoachLabel,
  parseSeatNumbersSpec,
  validateTrackingUrl,
} from "../../../shared/transport";
import CoachManagerModal from "../../features/transport/components/CoachManagerModal";
import SeatPickerModal from "../../features/transport/components/SeatPickerModal";

const EMPTY_UNIT_FORM = {
  id: null,
  mode: "train",
  name: "",
  number: "",
  departurePoint: "",
  departureTime: "",
  trackingUrl: "",
  notes: "",
  busSeatCount: "",
  coaches: [{ label: "", coachClass: "", seatSpec: "", seatCount: "72", useBerths: true }],
};

export default function AdminTransport() {
  const [units, setUnits] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [schemaError, setSchemaError] = useState("");
  const [coachesSchemaReady, setCoachesSchemaReady] = useState(true);

  // Filters & Selection
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("all"); // 'all' | 'student' | 'coordinator' | 'train' | 'bus' | 'unassigned'
  const [unitFilterId, setUnitFilterId] = useState("all");
  const [selectedIds, setSelectedIds] = useState([]);

  // Bulk assign bar
  const [bulkUnitId, setBulkUnitId] = useState("");
  const [bulkCoachId, setBulkCoachId] = useState("");
  const [bulkCoach, setBulkCoach] = useState("");
  const [bulkStartSeat, setBulkStartSeat] = useState("");

  // Modals
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [unitForm, setUnitForm] = useState(EMPTY_UNIT_FORM);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignParticipant, setAssignParticipant] = useState(null);
  const [coachManagerUnit, setCoachManagerUnit] = useState(null);

  const loadOverview = useCallback(async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      setSchemaError("");
      const data = await transportApi.getOverview();
      setUnits(Array.isArray(data?.units) ? data.units : []);
      setParticipants(Array.isArray(data?.participants) ? data.participants : []);
      setCoachesSchemaReady(data?.coachesSchemaReady !== false);
    } catch (err) {
      const msg = err?.message || "Failed to load transport data.";
      if (/12_transport_allocation/i.test(msg)) {
        setSchemaError(msg);
      } else {
        toast.error(msg);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview(false);
    }, 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const counts = useMemo(() => {
    const trainAssigned = participants.filter(
      (p) => p.assignment?.transport_mode === "train"
    ).length;
    const busAssigned = participants.filter(
      (p) => p.assignment?.transport_mode === "bus" || (!p.assignment?.transport_mode && p.assignment?.bus_no)
    ).length;
    const assigned = trainAssigned + busAssigned;
    return {
      total: participants.length,
      assigned,
      unassigned: participants.length - assigned,
      trainAssigned,
      busAssigned,
      trains: units.filter((u) => u.mode === "train").length,
      buses: units.filter((u) => u.mode === "bus").length,
    };
  }, [participants, units]);

  const unitCountsMap = useMemo(() => {
    const map = new Map();
    for (const p of participants) {
      const uid = p.assignment?.transport_unit_id;
      if (uid) map.set(uid, (map.get(uid) || 0) + 1);
    }
    return map;
  }, [participants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      const a = p.assignment;
      const mode = a?.transport_mode || (a?.bus_no ? "bus" : null);
      if (unitFilterId !== "all" && a?.transport_unit_id !== unitFilterId) {
        return false;
      }
      if (tab === "student" && p.role !== "student") return false;
      if (tab === "coordinator" && p.role !== "coordinator") return false;
      if (tab === "train" && mode !== "train") return false;
      if (tab === "bus" && mode !== "bus") return false;
      if (tab === "unassigned" && mode) return false;

      if (!q) return true;
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.roll_no.toLowerCase().includes(q) ||
        getProfileUsername(p).includes(q) ||
        p.department.toLowerCase().includes(q) ||
        (a?.train_name || "").toLowerCase().includes(q) ||
        (a?.train_number || "").toLowerCase().includes(q) ||
        (a?.coach_number || "").toLowerCase().includes(q) ||
        (a?.bus_name || "").toLowerCase().includes(q) ||
        (a?.bus_number || a?.bus_no || "").toLowerCase().includes(q) ||
        (a?.seat_no || "").toLowerCase().includes(q)
      );
    });
  }, [participants, search, tab, unitFilterId]);

  const openCreateUnit = (defaultMode = "train") => {
    setUnitForm({
      ...EMPTY_UNIT_FORM,
      mode: defaultMode,
      coaches: [{ label: "", coachClass: "", seatSpec: "", seatCount: "72", useBerths: true }],
    });
    setUnitModalOpen(true);
  };

  const TRAIN_PRESETS = {
    "16312": {
      name: "TVCN SGNR EXP",
      number: "16312",
      departurePoint: "KOTTAYAM (KTYM)",
      departureTime: "18:35 05-Dec-2026",
      coaches: [
        { label: "M1", coachClass: "3E", seatSpec: "1-6, 17-24, 27, 30-32, 57-62", seatCount: "24", useBerths: true },
        { label: "B2", coachClass: "3A", seatSpec: "5-6, 53, 56", seatCount: "4", useBerths: true },
        { label: "B3", coachClass: "3A", seatSpec: "64", seatCount: "1", useBerths: true },
        { label: "B4", coachClass: "3A", seatSpec: "1-6, 12, 16, 24, 26-27, 29-30, 32, 48, 54, 56, 63-64", seatCount: "19", useBerths: true },
        { label: "S4", coachClass: "SL", seatSpec: "6, 47-48, 52, 78, 80", seatCount: "6", useBerths: true },
      ],
    },
    "12622": {
      name: "TAMILNADU SF EXP",
      number: "12622",
      departurePoint: "NEW DELHI (NDLS)",
      departureTime: "21:05 11-Dec-2026",
      coaches: [
        { label: "B2", coachClass: "3A", seatSpec: "17-22, 25-30", seatCount: "12", useBerths: true },
        { label: "B4", coachClass: "3A", seatSpec: "28-30, 32, 56, 58-62, 64-70, 72", seatCount: "18", useBerths: true },
        { label: "B5", coachClass: "3A", seatSpec: "34-38, 40, 42-46, 48-56, 65-70", seatCount: "26", useBerths: true },
      ],
    },
    "22637": {
      name: "WESTCOAST SF EXP",
      number: "22637",
      departurePoint: "MGR CHENNAI CTL (MAS)",
      departureTime: "13:25 13-Dec-2026",
      coaches: [
        { label: "S1", coachClass: "SL", seatSpec: "1-6, 9-14, 17-22, 25-30, 34, 36-37, 66-70, 72-78", seatCount: "39", useBerths: true },
        { label: "S2", coachClass: "SL", seatSpec: "1-3, 6-8, 25-30, 33-38", seatCount: "18", useBerths: true },
      ],
    },
  };

  const applyTrainPreset = (code) => {
    const preset = TRAIN_PRESETS[code];
    if (!preset) return;
    setUnitForm((f) => ({
      ...f,
      mode: "train",
      name: preset.name,
      number: preset.number,
      departurePoint: preset.departurePoint,
      departureTime: preset.departureTime,
      coaches: preset.coaches.map((c) => ({ ...c })),
    }));
    const total = preset.coaches.reduce((s, c) => s + Number(c.seatCount || 0), 0);
    toast.success(`Loaded ${preset.number} ${preset.name} (${total} booked seats).`);
  };

  const handleTogglePublish = async (u) => {
    try {
      setSaving(true);
      const nextState = !u.is_published;
      await transportApi.updateUnit(u.id, { isPublished: nextState });
      toast.success(
        nextState
          ? `Published "${u.name}" — now visible to students.`
          : `Unpublished "${u.name}" — hidden from students.`
      );
      await loadOverview(true);
    } catch (err) {
      toast.error(err?.message || "Failed to update publish status.");
    } finally {
      setSaving(false);
    }
  };

  const openEditUnit = (u) => {
    setUnitForm({
      id: u.id,
      mode: u.mode,
      name: u.name || "",
      number: u.number || "",
      departurePoint: u.departure_point || "",
      departureTime: u.departure_time || "",
      trackingUrl: u.tracking_url || "",
      notes: u.notes || "",
      busSeatCount: "",
      coaches: [],
    });
    setUnitModalOpen(true);
  };

  const handleSaveUnit = async (e) => {
    e.preventDefault();
    if (!unitForm.name.trim() || !unitForm.number.trim()) {
      toast.error("Please fill both name and number.");
      return;
    }

    const trackingCheck = validateTrackingUrl(unitForm.trackingUrl);
    if (!trackingCheck.valid) {
      toast.error(trackingCheck.error);
      return;
    }

    let initialCoaches = [];
    if (!unitForm.id && unitForm.mode === "train") {
      const nonEmptyRows = (unitForm.coaches || []).filter(
        (c) => String(c.label || "").trim() !== ""
      );
      const seen = new Set();
      for (const row of nonEmptyRows) {
        const cleanLabel = normalizeCoachLabel(row.label);
        if (!isValidCoachLabel(cleanLabel)) {
          toast.error("Coach number must be alphanumeric (e.g. S1, B2, A1).");
          return;
        }
        if (seen.has(cleanLabel)) {
          toast.error(`Duplicate coach number "${cleanLabel}".`);
          return;
        }
        seen.add(cleanLabel);
        let seatNumbers = null;
        let sc = Number(row.seatCount);
        if (String(row.seatSpec || "").trim()) {
          const parsed = parseSeatNumbersSpec(row.seatSpec);
          if (!parsed.valid) {
            toast.error(`Coach ${cleanLabel}: ${parsed.error}`);
            return;
          }
          seatNumbers = parsed.seats;
          sc = parsed.seats.length;
        } else if (!Number.isInteger(sc) || sc < 1 || sc > 200) {
          toast.error(`Seat count for coach ${cleanLabel} must be between 1 and 200.`);
          return;
        }
        initialCoaches.push({
          label: cleanLabel,
          coachClass: String(row.coachClass || "").trim() || null,
          seatCount: sc,
          seatNumbers,
          useBerths: Boolean(row.useBerths),
        });
      }
    }

    let cleanBusSeatCount = null;
    if (!unitForm.id && unitForm.mode === "bus" && String(unitForm.busSeatCount || "").trim() !== "") {
      const sc = Number(unitForm.busSeatCount);
      if (!Number.isInteger(sc) || sc < 1 || sc > 200) {
        toast.error("Bus seat count must be between 1 and 200.");
        return;
      }
      cleanBusSeatCount = sc;
    }

    try {
      setSaving(true);
      if (unitForm.id) {
        await transportApi.updateUnit(unitForm.id, {
          name: unitForm.name.trim(),
          number: unitForm.number.trim(),
          departurePoint: unitForm.departurePoint.trim(),
          departureTime: unitForm.departureTime.trim(),
          trackingUrl: unitForm.trackingUrl.trim(),
          notes: unitForm.notes.trim(),
        });
        toast.success(`Updated ${unitForm.mode === "train" ? "Train" : "Bus"} "${unitForm.name.trim()}".`);
      } else {
        await transportApi.createUnit({
          mode: unitForm.mode,
          name: unitForm.name.trim(),
          number: unitForm.number.trim(),
          departurePoint: unitForm.departurePoint.trim(),
          departureTime: unitForm.departureTime.trim(),
          trackingUrl: unitForm.trackingUrl.trim(),
          notes: unitForm.notes.trim(),
          coaches: initialCoaches,
          busSeatCount: cleanBusSeatCount,
        });
        toast.success(`Added ${unitForm.mode === "train" ? "Train" : "Bus"} "${unitForm.name.trim()}".`);
      }
      setUnitModalOpen(false);
      await loadOverview(true);
    } catch (err) {
      toast.error(err?.message || "Failed to save transport unit.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUnit = async (u) => {
    if (!window.confirm(`Delete ${u.mode.toUpperCase()} "${u.name}" (${u.number})? Assigned participants will become unassigned.`)) {
      return;
    }
    try {
      setSaving(true);
      await transportApi.deleteUnit(u.id);
      if (unitFilterId === u.id) setUnitFilterId("all");
      toast.success(`Deleted "${u.name}".`);
      await loadOverview(true);
    } catch (err) {
      toast.error(err?.message || "Failed to delete unit.");
    } finally {
      setSaving(false);
    }
  };

  const openAssignModal = (p) => {
    setAssignParticipant(p);
    setAssignModalOpen(true);
  };

  const handleClearAssignment = async (p) => {
    if (!window.confirm(`Clear transport allocation for ${p.full_name}?`)) return;
    try {
      setSaving(true);
      await transportApi.clearAssignment(p.id);
      toast.success(`Cleared transport for ${p.full_name}.`);
      await loadOverview(true);
    } catch (err) {
      toast.error(err?.message || "Failed to clear allocation.");
    } finally {
      setSaving(false);
    }
  };

  const selectedBulkUnit = units.find((u) => u.id === bulkUnitId) || null;
  const bulkHasStructuredCoaches = Boolean(
    selectedBulkUnit && coachesSchemaReady && selectedBulkUnit.coaches?.length > 0
  );

  const handleBulkAssign = async () => {
    if (selectedIds.length === 0) return;
    if (!selectedBulkUnit) {
      toast.error("Select a Train or Bus unit first.");
      return;
    }

    if (bulkHasStructuredCoaches) {
      const targetCoach = selectedBulkUnit.coaches.find((c) => c.id === bulkCoachId) || null;
      const availableSeats = targetCoach
        ? (Number(targetCoach.seat_count) || 0) - (Number(targetCoach.allocatedCount) || 0)
        : (Number(selectedBulkUnit.totalSeats) || 0) - (Number(selectedBulkUnit.allocatedSeats) || 0);

      if (availableSeats < selectedIds.length) {
        toast.error(
          `Only ${Math.max(0, availableSeats)} free seat(s) available in ${
            targetCoach ? `Coach ${targetCoach.label}` : selectedBulkUnit.name
          }, but ${selectedIds.length} selected.`
        );
        return;
      }

      const scopeLabel = targetCoach
        ? `Coach ${targetCoach.label}`
        : `all coaches in order (${selectedBulkUnit.coaches.map((c) => c.label).join(", ")})`;
      if (
        !window.confirm(
          `Auto-assign ${selectedIds.length} participant(s) to the next available seats in ${selectedBulkUnit.name} (${scopeLabel})?`
        )
      ) {
        return;
      }

      try {
        setSaving(true);
        await transportApi.autoAssign({
          unitId: selectedBulkUnit.id,
          coachId: bulkCoachId || undefined,
          userIds: selectedIds,
        });
        toast.success(`Auto-assigned ${selectedIds.length} participant(s) to ${selectedBulkUnit.name}.`);
        setSelectedIds([]);
        setBulkCoachId("");
        await loadOverview(true);
      } catch (err) {
        toast.error(err?.message || "Auto-assignment failed.");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (selectedBulkUnit.mode === "train") {
      if (coachesSchemaReady) {
        toast.error("Add coaches first to this train before bulk assigning seats.");
        return;
      }
      const cleanCoach = normalizeCoachLabel(bulkCoach);
      if (!isValidCoachLabel(cleanCoach) || !bulkStartSeat.trim()) {
        toast.error("Enter an alphanumeric Coach Number (e.g. B3) and Starting Seat Number.");
        return;
      }
      const startNum = Number(bulkStartSeat.trim());
      if (!Number.isFinite(startNum) || startNum < 1) {
        toast.error("Starting Seat Number must be a positive number (e.g. 1).");
        return;
      }
      const assignments = selectedIds.map((userId, idx) => ({
        userId,
        unitId: selectedBulkUnit.id,
        mode: "train",
        trainName: selectedBulkUnit.name,
        trainNumber: selectedBulkUnit.number,
        coachNumber: cleanCoach,
        seatNo: String(startNum + idx),
      }));
      try {
        setSaving(true);
        await transportApi.assign({ assignments });
        toast.success(`Assigned ${assignments.length} participant(s) to ${selectedBulkUnit.name}.`);
        setSelectedIds([]);
        setBulkCoach("");
        setBulkStartSeat("");
        await loadOverview(true);
      } catch (err) {
        toast.error(err?.message || "Bulk assignment failed.");
      } finally {
        setSaving(false);
      }
    } else {
      const startNum = bulkStartSeat.trim() ? Number(bulkStartSeat.trim()) : null;
      const assignments = selectedIds.map((userId, idx) => ({
        userId,
        unitId: selectedBulkUnit.id,
        mode: "bus",
        busName: selectedBulkUnit.name,
        busNumber: selectedBulkUnit.number,
        seatNo:
          startNum !== null && Number.isFinite(startNum) && startNum > 0
            ? String(startNum + idx)
            : "",
      }));
      try {
        setSaving(true);
        await transportApi.assign({ assignments });
        toast.success(`Assigned ${assignments.length} participant(s) to ${selectedBulkUnit.name}.`);
        setSelectedIds([]);
        setBulkStartSeat("");
        await loadOverview(true);
      } catch (err) {
        toast.error(err?.message || "Bulk assignment failed.");
      } finally {
        setSaving(false);
      }
    }
  };

  const toggleSelectAllFiltered = () => {
    const visibleIds = filtered.map((p) => p.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      toast("No participants in current view.", { icon: "ℹ️" });
      return;
    }
    downloadCsvFile(
      `IV2026_Transport_Allocation_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Name",
        "Role",
        "Roll No",
        "Department",
        "Mode",
        "Train / Bus Name",
        "Train / Bus Number",
        "Coach No",
        "Seat No",
        "PNR",
        "Boarding Point",
        "Phone",
      ],
      filtered.map((p) => {
        const a = p.assignment;
        const mode = a?.transport_mode || (a?.bus_no ? "bus" : "unassigned");
        return [
          p.full_name,
          p.role,
          p.roll_no || "",
          p.department || "",
          mode,
          mode === "train" ? a?.train_name || "" : a?.bus_name || "",
          mode === "train" ? a?.train_number || "" : a?.bus_number || a?.bus_no || "",
          mode === "train" ? a?.coach_number || "" : "",
          a?.seat_no || (mode === "bus" ? "Open Seating" : ""),
          a?.pnr || "",
          a?.boarding_point || "",
          p.phone || "",
        ];
      })
    );
    toast.success(`Exported ${filtered.length} transport record(s) to CSV.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-emerald-950 sm:text-3xl">
            Transport Allocation
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">
            Configure Trains &amp; Buses and allocate coaches and seats for all students and coordinators.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => openCreateUnit("train")}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-900 active:scale-95 transition"
          >
            <Plus size={15} />
            <span className="hidden sm:inline">Add Train / Bus</span>
          </button>
          <button
            type="button"
            onClick={() => loadOverview(true)}
            disabled={refreshing}
            aria-label="Refresh transport list"
            title="Refresh"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-700 shadow-xs hover:bg-gray-50 disabled:opacity-60"
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            aria-label="Export transport CSV"
            title="Export CSV"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 shadow-xs hover:bg-emerald-100"
          >
            <Download size={16} />
          </button>
        </div>
      </div>

      {schemaError && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <AlertCircle size={18} className="shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-extrabold">Database migration required</p>
            <p className="mt-0.5 text-amber-900">{schemaError}</p>
          </div>
        </div>
      )}

      {!schemaError && !coachesSchemaReady && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <AlertCircle size={18} className="shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-extrabold">Coaches &amp; tracking SQL migration pending</p>
            <p className="mt-0.5 text-amber-900">
              Run <code>database/20_transport_coaches_seats.sql</code> in Supabase SQL Editor to enable train coaches, seat maps, and tracking links.
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <div className="rounded-2xl bg-white p-3 sm:p-4 shadow-xs ring-1 ring-gray-100">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase text-gray-500 truncate">People</p>
          <p className="mt-1 text-lg sm:text-2xl font-black text-emerald-950">{counts.total}</p>
          <p className="text-[10px] text-gray-500 truncate">Students &amp; staff</p>
        </div>
        <div className="rounded-2xl bg-white p-3 sm:p-4 shadow-xs ring-1 ring-gray-100">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase text-gray-500 truncate">Allocated</p>
          <p className="mt-1 text-lg sm:text-2xl font-black text-emerald-700">{counts.assigned}</p>
          <p className="text-[10px] text-gray-500 truncate">
            {counts.trainAssigned} train • {counts.busAssigned} bus
          </p>
        </div>
        <div className="rounded-2xl bg-white p-3 sm:p-4 shadow-xs ring-1 ring-gray-100">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase text-gray-500 truncate">Unassigned</p>
          <p className="mt-1 text-lg sm:text-2xl font-black text-amber-600">{counts.unassigned}</p>
          <p className="text-[10px] text-gray-500 truncate">Pending seat</p>
        </div>
        <div className="rounded-2xl bg-white p-3 sm:p-4 shadow-xs ring-1 ring-gray-100">
          <p className="text-[10px] sm:text-[11px] font-bold uppercase text-gray-500 truncate">Units</p>
          <p className="mt-1 text-lg sm:text-2xl font-black text-emerald-950">{units.length}</p>
          <p className="text-[10px] text-gray-500 truncate">
            {counts.trains} train • {counts.buses} bus
          </p>
        </div>
      </div>

      {/* Configured Trains & Buses */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-emerald-950">Configured Trains &amp; Buses</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openCreateUnit("train")}
              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
            >
              <TrainFront size={13} /> + Train
            </button>
            <button
              type="button"
              onClick={() => openCreateUnit("bus")}
              className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
            >
              <Bus size={13} /> + Bus
            </button>
          </div>
        </div>

        {units.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center text-xs text-gray-500">
            No Trains or Buses added yet. Click <strong>+ Train</strong> or <strong>+ Bus</strong> to start allocating seats.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {units.map((u) => {
              const isTrain = u.mode === "train";
              const isFiltered = unitFilterId === u.id;
              const passengerCount = unitCountsMap.get(u.id) || 0;
              return (
                <div
                  key={u.id}
                  className={`rounded-2xl bg-white p-4 shadow-xs ring-1 transition ${
                    isFiltered ? "ring-2 ring-emerald-600 bg-emerald-50/30" : "ring-gray-100"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setUnitFilterId(isFiltered ? "all" : u.id)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isTrain ? "bg-indigo-100 text-indigo-800" : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {isTrain ? <TrainFront size={18} /> : <Bus size={18} />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${
                              isTrain ? "bg-indigo-100 text-indigo-800" : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {isTrain ? "Train" : "Bus"} • {u.number}
                          </span>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-black uppercase ${
                              u.is_published
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {u.is_published ? "Published" : "Draft"}
                          </span>
                        </div>
                        <h3 className="mt-1 truncate text-sm font-extrabold text-emerald-950">
                          {u.name}
                        </h3>
                        <p className="text-[11px] text-gray-500">
                          {u.totalSeats > 0
                            ? `${passengerCount}/${u.totalSeats} seats allocated`
                            : `${passengerCount} assigned`}
                          {u.departure_point ? ` • ${u.departure_point}` : ""}
                          {u.departure_time ? ` (${u.departure_time})` : ""}
                        </p>
                        {isTrain && u.coaches?.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {u.coaches.map((c) => (
                              <span
                                key={c.id}
                                className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-800"
                              >
                                {c.label} ({c.allocatedCount || 0}/{c.seat_count})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleTogglePublish(u)}
                        title={
                          u.is_published
                            ? "Unpublish (hide from students)"
                            : "Publish (make visible to students)"
                        }
                        aria-label={u.is_published ? `Unpublish ${u.name}` : `Publish ${u.name}`}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                          u.is_published
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        }`}
                      >
                        {u.is_published ? <EyeOff size={12} /> : <Eye size={12} />}
                        <span>{u.is_published ? "Unpublish" : "Publish"}</span>
                      </button>
                      {isTrain && coachesSchemaReady && (
                        <button
                          type="button"
                          onClick={() => setCoachManagerUnit(u)}
                          title="Manage Coaches & Seats"
                          aria-label={`Manage coaches for ${u.name}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100"
                        >
                          <Settings2 size={12} />
                          <span>Coaches</span>
                        </button>
                      )}
                      {u.tracking_url && (
                        <a
                          href={u.tracking_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open Where Is My Train tracking link"
                          className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50"
                        >
                          <ExternalLink size={14} />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditUnit(u)}
                        aria-label={`Edit ${u.name}`}
                        className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-emerald-800"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUnit(u)}
                        aria-label={`Delete ${u.name}`}
                        className="rounded-lg p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bulk Assign Toolbar */}
      {selectedIds.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-emerald-950">
              {selectedIds.length} participant(s) selected for quick allocation
            </p>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-bold text-emerald-800 hover:underline"
            >
              Clear selection
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            <select
              value={bulkUnitId}
              onChange={(e) => {
                setBulkUnitId(e.target.value);
                setBulkCoachId("");
              }}
              className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-emerald-950"
            >
              <option value="">Choose Train or Bus...</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  [{u.mode.toUpperCase()}] {u.name} ({u.number})
                </option>
              ))}
            </select>

            {bulkHasStructuredCoaches ? (
              selectedBulkUnit?.mode === "train" && (
                <select
                  value={bulkCoachId}
                  onChange={(e) => setBulkCoachId(e.target.value)}
                  className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-emerald-950"
                >
                  <option value="">All coaches in order</option>
                  {selectedBulkUnit.coaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      Coach {c.label} ({c.allocatedCount || 0}/{c.seat_count} filled)
                    </option>
                  ))}
                </select>
              )
            ) : (
              <>
                {selectedBulkUnit?.mode === "train" && !coachesSchemaReady && (
                  <input
                    type="text"
                    value={bulkCoach}
                    onChange={(e) => setBulkCoach(e.target.value.toUpperCase())}
                    placeholder="Coach No. * (e.g. B3)"
                    className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold uppercase"
                  />
                )}

                {selectedBulkUnit && (selectedBulkUnit.mode === "bus" || !coachesSchemaReady) && (
                  <input
                    type="text"
                    value={bulkStartSeat}
                    onChange={(e) => setBulkStartSeat(e.target.value)}
                    placeholder={
                      selectedBulkUnit.mode === "train"
                        ? "Start Seat No. * (e.g. 1)"
                        : "Start Seat No. (Optional)"
                    }
                    className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold"
                  />
                )}
              </>
            )}

            <button
              type="button"
              disabled={saving || !bulkUnitId}
              onClick={handleBulkAssign}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              {bulkHasStructuredCoaches ? <Sparkles size={14} /> : <CheckCircle2 size={14} />}
              <span>
                {bulkHasStructuredCoaches
                  ? `Auto-Assign ${selectedIds.length} Selected`
                  : `Assign ${selectedIds.length} Selected`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Tabs */}
      <div className="space-y-3">
        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student/coordinator name, roll no, train/bus, coach, or seat..."
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-4 text-xs text-gray-900 shadow-2xs focus:border-emerald-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {[
            { id: "all", label: `All (${counts.total})` },
            { id: "student", label: "Students" },
            { id: "coordinator", label: "Coordinators" },
            { id: "train", label: `Train (${counts.trainAssigned})` },
            { id: "bus", label: `Bus (${counts.busAssigned})` },
            { id: "unassigned", label: `Unassigned (${counts.unassigned})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? "bg-emerald-800 text-white shadow-xs"
                  : "bg-white text-gray-700 ring-1 ring-gray-100 hover:bg-emerald-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Roster Table */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl bg-white p-12 text-xs font-semibold text-gray-500 ring-1 ring-gray-100">
          <Loader2 size={18} className="animate-spin text-emerald-700" />
          <span>Loading students and coordinators...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl bg-white p-10 text-center ring-1 ring-gray-100 space-y-2">
          <Users size={34} className="mx-auto text-gray-400" />
          <p className="text-sm font-bold text-gray-700">No participants match this view</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl bg-white shadow-xs ring-1 ring-gray-100">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-gray-100 bg-gray-50/70 text-[11px] font-bold uppercase text-gray-500">
                <tr>
                  <th className="p-3.5 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible participants"
                      checked={
                        filtered.length > 0 &&
                        filtered.every((p) => selectedIds.includes(p.id))
                      }
                      onChange={toggleSelectAllFiltered}
                    />
                  </th>
                  <th className="p-3.5">Participant</th>
                  <th className="p-3.5">Mode</th>
                  <th className="p-3.5">Train / Bus Details</th>
                  <th className="p-3.5">Coach &amp; Seat</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((p) => {
                  const a = p.assignment;
                  const mode = a?.transport_mode || (a?.bus_no ? "bus" : null);
                  const isTrain = mode === "train";
                  const isBus = mode === "bus";
                  return (
                    <tr key={p.id} className="hover:bg-emerald-50/20 transition">
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.full_name}`}
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleSelectOne(p.id)}
                        />
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-emerald-950">{p.full_name}</span>
                          {p.role === "coordinator" && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-black uppercase text-amber-900">
                              <UserCheck size={10} /> Coordinator
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500">
                          {p.roll_no || `@${getProfileUsername(p)}`}
                          {p.department ? ` • ${p.department}` : ""}
                        </p>
                      </td>
                      <td className="p-3.5">
                        {isTrain ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold text-indigo-800">
                            <TrainFront size={11} /> Train
                          </span>
                        ) : isBus ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-extrabold text-blue-800">
                            <Bus size={11} /> Bus
                          </span>
                        ) : (
                          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[10px] font-bold text-gray-500">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {isTrain ? (
                          <div>
                            <p className="font-bold text-emerald-950">{a.train_name}</p>
                            <p className="text-[11px] font-mono text-gray-500">Train #{a.train_number}</p>
                          </div>
                        ) : isBus ? (
                          <div>
                            <p className="font-bold text-emerald-950">{a.bus_name || a.bus_no}</p>
                            <p className="text-[11px] font-mono text-gray-500">
                              Bus #{a.bus_number || a.bus_no}
                            </p>
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {isTrain ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1 font-bold text-indigo-900">
                              Coach {a.coach_number} • Seat {a.seat_no}
                            </span>
                            {(a.pnr || a.boarding_point) && (
                              <p className="mt-1 text-[10px] text-gray-500">
                                {a.pnr ? `PNR ${a.pnr}` : ""}
                                {a.pnr && a.boarding_point ? " • " : ""}
                                {a.boarding_point || ""}
                              </p>
                            )}
                          </div>
                        ) : isBus ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 font-bold text-blue-900">
                            {a.seat_no ? `Seat ${a.seat_no}` : "Open Seating"}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAssignModal(p)}
                            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            {mode ? "Edit" : "Assign"}
                          </button>
                          {mode && (
                            <button
                              type="button"
                              onClick={() => handleClearAssignment(p)}
                              aria-label={`Clear allocation for ${p.full_name}`}
                              className="rounded-xl border border-red-100 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Train or Bus Modal */}
      {unitModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSaveUnit}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-lg font-black text-emerald-950">
                {unitForm.id ? "Edit Transport Unit" : "Add Train or Bus"}
              </h3>
              <button
                type="button"
                onClick={() => setUnitModalOpen(false)}
                className="rounded-xl p-1.5 text-gray-400 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            {!unitForm.id && (
              <div className="grid grid-cols-2 gap-2">
                {["train", "bus"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setUnitForm((f) => ({ ...f, mode: m }))}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-extrabold capitalize transition ${
                      unitForm.mode === m
                        ? "border-emerald-700 bg-emerald-800 text-white"
                        : "border-gray-200 bg-gray-50 text-gray-700"
                    }`}
                  >
                    {m === "train" ? <TrainFront size={15} /> : <Bus size={15} />}
                    <span>{m}</span>
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                {unitForm.mode === "train" ? "Train Name *" : "Bus Name *"}
              </label>
              <input
                type="text"
                required
                value={unitForm.name}
                onChange={(e) => setUnitForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={
                  unitForm.mode === "train"
                    ? "e.g. Kerala Express / Rajdhani"
                    : "e.g. Tourist Coach 1"
                }
                className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                {unitForm.mode === "train" ? "Train Number *" : "Bus Number *"}
              </label>
              <input
                type="text"
                required
                value={unitForm.number}
                onChange={(e) => setUnitForm((f) => ({ ...f, number: e.target.value }))}
                placeholder={
                  unitForm.mode === "train" ? "e.g. 12625" : "e.g. KL-05-AB-2026"
                }
                className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Boarding Point
                </label>
                <input
                  type="text"
                  value={unitForm.departurePoint}
                  onChange={(e) =>
                    setUnitForm((f) => ({ ...f, departurePoint: e.target.value }))
                  }
                  placeholder="e.g. Kottayam Rly Stn"
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Departure Time
                </label>
                <input
                  type="text"
                  value={unitForm.departureTime}
                  onChange={(e) =>
                    setUnitForm((f) => ({ ...f, departureTime: e.target.value }))
                  }
                  placeholder="e.g. 05 Dec, 6:30 PM"
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                />
              </div>
            </div>

            {/* Tracking Link */}
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Tracking Link{" "}
                <span className="font-normal text-gray-400">(Where Is My Train share link)</span>
              </label>
              <input
                type="url"
                value={unitForm.trackingUrl}
                onChange={(e) =>
                  setUnitForm((f) => ({ ...f, trackingUrl: e.target.value }))
                }
                placeholder="https://whereismytrain.in/..."
                className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
              />
              <p className="mt-1 text-[11px] text-gray-500">
                Paste the share link from Where Is My Train (must start with https://).
              </p>
            </div>

            {!unitForm.id && unitForm.mode === "train" && coachesSchemaReady && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2">
                <div>
                  <p className="text-[11px] font-extrabold text-emerald-950">
                    Load Booked Seats From Tickets
                  </p>
                  <p className="text-[10px] text-emerald-800">
                    Pre-fill train details and only the exact booked seats from your IRCTC PDFs.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyTrainPreset("16312")}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-900"
                  >
                    <Sparkles size={11} />
                    <span>16312 TVCN SGNR (54 seats)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTrainPreset("12622")}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-900"
                  >
                    <Sparkles size={11} />
                    <span>12622 Tamilnadu (56 seats)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTrainPreset("22637")}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-900"
                  >
                    <Sparkles size={11} />
                    <span>22637 Westcoast (57 seats)</span>
                  </button>
                </div>
              </div>
            )}

            {/* Initial Coaches & Seats (Train create) */}
            {!unitForm.id && unitForm.mode === "train" && coachesSchemaReady && (
              <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-extrabold text-emerald-950">
                      Coaches &amp; Booked Seats
                    </p>
                    <p className="text-[11px] text-gray-500">
                      Alphanumeric Coach No. (e.g. B2, B4, B5) + specific booked seats (e.g. 17-22, 25-30) or total count.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setUnitForm((f) => ({
                        ...f,
                        coaches: [
                          ...(f.coaches || []),
                          { label: "", coachClass: "", seatSpec: "", seatCount: "72", useBerths: true },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50"
                  >
                    <Plus size={12} /> Add Coach
                  </button>
                </div>

                <div className="space-y-2">
                  {(unitForm.coaches || []).map((row, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 items-center gap-2 rounded-xl bg-white p-2 ring-1 ring-gray-100"
                    >
                      <div className="col-span-3">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setUnitForm((f) => ({
                              ...f,
                              coaches: f.coaches.map((item, i) =>
                                i === idx ? { ...item, label: val } : item
                              ),
                            }));
                          }}
                          placeholder="Coach (B2)"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-bold uppercase"
                        />
                      </div>
                      <div className="col-span-4">
                        <input
                          type="text"
                          value={row.seatSpec ?? ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUnitForm((f) => ({
                              ...f,
                              coaches: f.coaches.map((item, i) =>
                                i === idx ? { ...item, seatSpec: val } : item
                              ),
                            }));
                          }}
                          placeholder="17-22, 25-30"
                          title="Booked seat numbers/ranges (leave blank to use default seat count)"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-semibold"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="text"
                          value={row.coachClass}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setUnitForm((f) => ({
                              ...f,
                              coaches: f.coaches.map((item, i) =>
                                i === idx ? { ...item, coachClass: val } : item
                              ),
                            }));
                          }}
                          placeholder="3A"
                          className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs font-semibold uppercase"
                        />
                      </div>
                      <label className="col-span-2 flex items-center justify-center gap-1 text-[10px] font-bold text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(row.useBerths)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setUnitForm((f) => ({
                              ...f,
                              coaches: f.coaches.map((item, i) =>
                                i === idx ? { ...item, useBerths: checked } : item
                              ),
                            }));
                          }}
                        />
                        <span>Berth</span>
                      </label>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setUnitForm((f) => ({
                              ...f,
                              coaches: f.coaches.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label="Remove coach row"
                          className="rounded-lg p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Optional Seat Count for Bus create */}
            {!unitForm.id && unitForm.mode === "bus" && coachesSchemaReady && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Seat Count <span className="font-normal text-gray-400">(Optional — leave blank for open seating)</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={unitForm.busSeatCount}
                  onChange={(e) =>
                    setUnitForm((f) => ({ ...f, busSeatCount: e.target.value }))
                  }
                  placeholder="e.g. 45"
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-semibold"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUnitModalOpen(false)}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-emerald-800 px-5 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                {saving ? "Saving..." : unitForm.id ? "Save Changes" : "Create Unit"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Visual Seat Picker / Allocation Modal */}
      {assignModalOpen && assignParticipant && (
        <SeatPickerModal
          key={`${assignParticipant.id}_${assignParticipant.assignment?.seat_id || "none"}`}
          open={assignModalOpen}
          participant={assignParticipant}
          units={units}
          coachesSchemaReady={coachesSchemaReady}
          onClose={() => setAssignModalOpen(false)}
          onSaved={() => loadOverview(true)}
          onOpenCoachManager={(u) => setCoachManagerUnit(u)}
        />
      )}

      {/* Coach & Seat Manager Modal */}
      <CoachManagerModal
        unit={coachManagerUnit}
        open={Boolean(coachManagerUnit)}
        onClose={() => setCoachManagerUnit(null)}
        onChanged={() => loadOverview(true)}
      />
    </div>
  );
}
