import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  Users,
  ShieldCheck,
  Lock,
  Clock,
  ArrowRight,
  BedDouble,
  Map,
  MapPin,
  Calendar,
  QrCode,
  Edit3,
  RefreshCw,
  TrainFront,
  Coins,
  Activity,
} from "lucide-react";
import { api } from "../../services/api";
import { itineraryApi } from "../../features/itinerary/api/itineraryApi";
import { attendanceApi } from "../../features/attendance/api/attendanceApi";
import { tripConfig } from "../../config/tripConfig";
import { getTripScheduleStatus } from "../../utils/tripDates";
import { getProfileUsername } from "../../../shared/username";
import { formatShortDate } from "../../features/itinerary/lib/time";

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [registrationsLocked, setRegistrationsLocked] = useState(() => {
    try {
      return localStorage.getItem("iv_admin_roster_locked") === "true";
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(true);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [students, setStudents] = useState([]);
  const [coordinators, setCoordinators] = useState([]);
  const [itineraries, setItineraries] = useState([]);
  const [sessions, setSessions] = useState([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, stuRes, coordRes, itinRes, sessRes] = await Promise.all([
        api.getAccessRequests().catch(() => ({ count: 0 })),
        api.getAdminUsers("student", "approved").catch(() => ({ users: [] })),
        api.getAdminUsers("coordinator", "approved").catch(() => ({ users: [] })),
        itineraryApi.listAll().catch(() => []),
        attendanceApi.listSessions().catch(() => []),
      ]);

      setPendingRequestsCount(reqRes?.count || 0);
      setStudents(Array.isArray(stuRes?.users) ? stuRes.users : []);
      setCoordinators(Array.isArray(coordRes?.users) ? coordRes.users : []);
      setItineraries(Array.isArray(itinRes) ? itinRes : []);
      setSessions(Array.isArray(sessRes) ? sessRes : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const handleToggleLock = () => {
    const next = !registrationsLocked;
    setRegistrationsLocked(next);
    try {
      localStorage.setItem("iv_admin_roster_locked", String(next));
    } catch {
      // Ignore storage write errors
    }
    toast.success(
      next
        ? "Roster lock flag saved locally. New sign-ins still require manual approval."
        : "Roster lock cleared."
    );
  };

  const facultyCount = coordinators.filter(
    (c) => (c.coordinator_type || "faculty") === "faculty"
  ).length;
  const studentLeads = coordinators.filter(
    (c) => String(c.coordinator_type || "").toLowerCase() === "student"
  );
  const studentLeadCount = studentLeads.length;
  const studentRoster = [...students, ...studentLeads];
  const boysCount = studentRoster.filter(
    (s) => (s.gender || "").toLowerCase() === "male"
  ).length;
  const girlsCount = studentRoster.filter(
    (s) => (s.gender || "").toLowerCase() === "female"
  ).length;

  const activeSessionsCount = sessions.filter(
    (s) => (s.effectiveStatus || s.status) === "active"
  ).length;
  const activeItinerary =
    itineraries.find((i) => i.is_active && i.status === "published") ||
    itineraries.find((i) => i.status === "published") ||
    itineraries[0] ||
    null;

  const tripSchedule = getTripScheduleStatus(
    activeItinerary?.start_date || tripConfig.trip.startDate,
    activeItinerary?.end_date || tripConfig.trip.endDate
  );

  const showLiveAttendanceCard = activeSessionsCount > 0;
  const showPendingApprovalsCard = !loading && pendingRequestsCount > 0;
  const visibleKpiCount =
    2 + (showLiveAttendanceCard ? 1 : 0) + (showPendingApprovalsCard ? 1 : 0);

  const kpiGridColsClass =
    visibleKpiCount === 4
      ? "grid-cols-4"
      : visibleKpiCount === 3
        ? "grid-cols-3"
        : "grid-cols-2";

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-emerald-950 sm:text-3xl">
            Chief Admin Console
          </h1>
          <p className="mt-1 truncate text-xs text-gray-500 sm:text-sm">
            {tripConfig.trip.displayName} ({tripConfig.trip.route})
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            aria-label="Refresh dashboard data"
            title="Refresh"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-700 shadow-xs transition hover:bg-gray-50 active:scale-95 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>

          <button
            type="button"
            onClick={handleToggleLock}
            aria-pressed={registrationsLocked}
            aria-label={registrationsLocked ? "Roster Frozen" : "Freeze Rosters"}
            title={registrationsLocked ? "Roster Frozen (click to unfreeze)" : "Freeze Rosters"}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl shadow-xs transition active:scale-95 ${
              registrationsLocked
                ? "bg-red-600 text-white hover:bg-red-700"
                : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-emerald-900"
            }`}
          >
            <Lock size={16} />
          </button>
        </div>
      </header>

      {/* Single-Row Conditional Live KPI Cards */}
      <section className={`grid ${kpiGridColsClass} gap-2 sm:gap-4`}>
        <button
          type="button"
          onClick={() => navigate("/admin/students")}
          className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
        >
          <div className="flex items-start justify-between gap-1.5 text-gray-500">
            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
              Total Students
            </span>
            <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Users size={15} className="sm:hidden" />
              <Users size={18} className="hidden sm:block" />
            </div>
          </div>
          <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
            {loading ? "--" : studentRoster.length}
          </p>
          <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
            <span className="truncate font-semibold text-emerald-700">
              <span className="sm:hidden">{boysCount}B · {girlsCount}G</span>
              <span className="hidden sm:inline">{boysCount} Boys • {girlsCount} Girls</span>
            </span>
            <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
              Roster →
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate("/admin/coordinators")}
          className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
        >
          <div className="flex items-start justify-between gap-1.5 text-gray-500">
            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
              Coordinators
            </span>
            <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <ShieldCheck size={15} className="sm:hidden" />
              <ShieldCheck size={18} className="hidden sm:block" />
            </div>
          </div>
          <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
            {loading ? "--" : coordinators.length}
          </p>
          <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
            <span className="truncate font-semibold text-blue-700">
              <span className="sm:hidden">{facultyCount}F · {studentLeadCount}L</span>
              <span className="hidden sm:inline">{facultyCount} Faculty • {studentLeadCount} Leads</span>
            </span>
            <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
              Staff →
            </span>
          </div>
        </button>

        {showLiveAttendanceCard && (
          <button
            type="button"
            onClick={() => navigate("/admin/attendance")}
            className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
          >
            <div className="flex items-start justify-between gap-1.5 text-gray-500">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
                Live Attendance
              </span>
              <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                <QrCode size={15} className="sm:hidden" />
                <QrCode size={18} className="hidden sm:block" />
              </div>
            </div>
            <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
              {activeSessionsCount} Active
            </p>
            <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
              <span className="truncate font-semibold text-emerald-700">
                <span className="sm:hidden">Open</span>
                <span className="hidden sm:inline">Gate Open Now</span>
              </span>
              <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
                Inspect →
              </span>
            </div>
          </button>
        )}

        {showPendingApprovalsCard && (
          <button
            type="button"
            onClick={() => navigate("/admin/students")}
            className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-amber-200 transition hover:ring-amber-400"
          >
            <div className="flex items-start justify-between gap-1.5 text-gray-500">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
                Pending Approvals
              </span>
              <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Clock size={15} className="sm:hidden" />
                <Clock size={18} className="hidden sm:block" />
              </div>
            </div>
            <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-amber-900">
              {pendingRequestsCount}
            </p>
            <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
              <span className="truncate font-semibold text-amber-700">
                <span className="sm:hidden">Review</span>
                <span className="hidden sm:inline">Access Queue</span>
              </span>
              <span className="hidden sm:inline font-bold text-amber-800 shrink-0">
                Approve →
              </span>
            </div>
          </button>
        )}
      </section>

      {/* Active Visit & Itinerary Glimpse Card */}
      <section>
        <div
          className="overflow-hidden rounded-3xl bg-emerald-900 shadow-lg"
          style={{
            backgroundImage:
              "linear-gradient(90deg, rgba(5,35,27,0.90) 0%, rgba(5,35,27,0.72) 45%, rgba(5,35,27,0.38) 75%, rgba(5,35,27,0.18) 100%), url('/images/itinerary-bg.webp')",
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          <div className="p-6 text-white sm:p-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-50/95 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-800 shadow-sm backdrop-blur-sm">
                  {tripSchedule.status === "upcoming"
                    ? "Upcoming Visit"
                    : tripSchedule.status === "ongoing"
                      ? "Live Now"
                      : "Completed"}
                </span>
                {tripConfig.trip.ivCode && (
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-sm">
                    IV Code: {tripConfig.trip.ivCode}
                  </span>
                )}
              </div>
              <span className="flex items-center gap-1.5 text-xs text-white/85">
                <Clock size={14} />
                {tripSchedule.durationCountdownLabel}
              </span>
            </div>

            <h2 className="text-2xl font-extrabold sm:text-3xl text-white">
              {activeItinerary?.title || tripConfig.trip.displayName}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85 sm:text-base">
              {activeItinerary?.subtitle || tripConfig.trip.description}
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-xl">
              <div className="flex items-center gap-3.5 rounded-2xl border border-white/20 bg-white/10 p-3.5 backdrop-blur-md">
                <div className="shrink-0 rounded-xl bg-white p-2.5 text-emerald-700 shadow-sm">
                  <MapPin size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/90">
                    Destination
                  </p>
                  <p className="truncate text-sm font-bold text-white sm:text-base">
                    {tripConfig.trip.destination}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3.5 rounded-2xl border border-white/20 bg-white/10 p-3.5 backdrop-blur-md">
                <div className="shrink-0 rounded-xl bg-white p-2.5 text-emerald-700 shadow-sm">
                  <Calendar size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/90">
                    Travel Date
                  </p>
                  <p className="truncate text-sm font-bold text-white sm:text-base">
                    {activeItinerary?.start_date && activeItinerary?.end_date
                      ? `${formatShortDate(activeItinerary.start_date)} – ${formatShortDate(activeItinerary.end_date)}`
                      : tripConfig.trip.dateRangeLabel}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  navigate(
                    activeItinerary
                      ? `/admin/itineraries/${activeItinerary.id}`
                      : "/admin/itineraries"
                  )
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-600 active:scale-95"
              >
                <Edit3 size={17} />
                <span>{activeItinerary ? "Edit Active Itinerary" : "Open Itinerary Builder"}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/admin/itineraries")}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-5 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/25 active:scale-95"
              >
                <span>All Itineraries</span>
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Operational Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Icon-Based Quick Operations */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-4">
          <div>
            <h3 className="font-bold text-emerald-950">Quick Operations</h3>
            <p className="text-xs text-gray-500">
              Jump directly to chief admin modules.
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2 sm:gap-3">
            {[
              {
                label: "Students",
                path: "/admin/students",
                icon: Users,
                tone: "bg-emerald-50 text-emerald-700",
              },
              {
                label: "Coordinators",
                path: "/admin/coordinators",
                icon: ShieldCheck,
                tone: "bg-teal-50 text-teal-700",
              },
              {
                label: "Attendance",
                path: "/admin/attendance",
                icon: QrCode,
                tone: "bg-purple-50 text-purple-700",
              },
              {
                label: "Rooms",
                path: "/admin/rooms",
                icon: BedDouble,
                tone: "bg-amber-50 text-amber-700",
              },
              {
                label: "Transport",
                path: "/admin/transport",
                icon: TrainFront,
                tone: "bg-blue-50 text-blue-700",
              },
              {
                label: "Itinerary",
                path: "/admin/itineraries",
                icon: Map,
                tone: "bg-indigo-50 text-indigo-700",
              },
              {
                label: "Budgets",
                path: "/admin/finances",
                icon: Coins,
                tone: "bg-yellow-50 text-yellow-700",
              },
              {
                label: "Audit Logs",
                path: "/admin/logs",
                icon: Activity,
                tone: "bg-slate-100 text-slate-700",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-gray-100 bg-gray-50/70 p-2.5 sm:p-3.5 text-center transition hover:border-emerald-200 hover:bg-emerald-50/50 active:scale-95"
                >
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl transition group-hover:scale-105 ${item.tone}`}
                  >
                    <Icon size={18} />
                  </div>
                  <span className="truncate max-w-full text-[11px] font-bold text-emerald-950">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Registered Coordinators */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-emerald-950">Registered Coordinators</h3>
            <button
              type="button"
              onClick={() => navigate("/admin/coordinators")}
              className="text-xs font-bold text-emerald-700 hover:underline"
            >
              Manage →
            </button>
          </div>

          {coordinators.length === 0 ? (
            <p className="rounded-xl bg-gray-50 p-4 text-xs text-gray-500">
              No approved coordinators registered yet.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {coordinators.slice(0, 5).map((coord) => (
                <div
                  key={coord.id}
                  className="flex items-center justify-between rounded-xl bg-gray-50 p-3 gap-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-emerald-950">
                      {coord.full_name || getProfileUsername(coord)}
                    </p>
                    <p className="truncate text-[10px] text-gray-500">
                      {coord.department || "Department not set"}
                      {coord.phone ? ` • ${coord.phone}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                    {coord.coordinator_type === "student" ? "Student Lead" : "Faculty Lead"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
