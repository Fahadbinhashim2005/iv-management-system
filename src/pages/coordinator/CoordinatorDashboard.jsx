import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../services/api";
import { useActiveSessions } from "../../features/attendance/hooks/useActiveSessions";
import { useAnnouncementAlerts } from "../../features/updates/hooks/useAnnouncementAlerts";
import { tripConfig } from "../../config/tripConfig";
import { getTripScheduleStatus } from "../../utils/tripDates";
import Avatar from "../../components/Avatar";
import { getProfileUsername, formatDisplayNameFromUsername } from "../../../shared/username";
import {
  Users,
  ClipboardCheck,
  Bus,
  BedDouble,
  Bell,
  ArrowRight,
  MapPin,
  Calendar,
  Clock,
  AlertCircle,
  ShieldCheck,
  FileSpreadsheet,
  UserCheck,
  Pin,
} from "lucide-react";

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function CoordinatorDashboard() {
  const navigate = useNavigate();
  const { profile, user } = useAuth();
  const { sessions, hasActive } = useActiveSessions({
    mode: "staff",
    pollIntervalMs: 15000,
  });
  const { announcements, unreadCount } = useAnnouncementAlerts({
    pollIntervalMs: 15000,
    enableAlerts: false,
  });

  const staffName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    formatDisplayNameFromUsername(getProfileUsername(profile) || getProfileUsername(user)) ||
    "Coordinator";
  const firstName = staffName.split(" ")[0] || "Coordinator";

  const [people, setPeople] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);

  const loadPeople = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const [res, reqRes] = await Promise.all([
        api.getApprovedStudents(),
        api.getAccessRequests("student", { scope: "coordinator" }).catch(() => ({ count: 0 })),
      ]);
      setPeople(Array.isArray(res?.students) ? res.students : []);
      setPendingCount(typeof reqRes?.count === "number" ? reqRes.count : reqRes?.requests?.length || 0);
    } catch (err) {
      setFetchError(err?.message || "Failed to load student and staff counts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadPeople, 0);
    return () => clearTimeout(t);
  }, [loadPeople]);

  const tripSchedule = getTripScheduleStatus(
    tripConfig.trip.startDate,
    tripConfig.trip.endDate
  );

  const isStudentCoord = (p) =>
    String(p.role || "").toLowerCase() === "coordinator" &&
    String(p.coordinator_type || "").toLowerCase() === "student";
  const studentsAndLeads = people.filter(
    (p) => String(p.role || "student").toLowerCase() === "student" || isStudentCoord(p)
  );
  const facultyOnly = people.filter(
    (p) => String(p.role || "").toLowerCase() === "coordinator" && !isStudentCoord(p)
  );

  const boysCount = studentsAndLeads.filter(
    (s) => (s.gender || "").toLowerCase() === "male"
  ).length;
  const girlsCount = studentsAndLeads.filter(
    (s) => (s.gender || "").toLowerCase() === "female"
  ).length;

  const readyStudentsCount = studentsAndLeads.filter(
    (s) => Boolean(s.guardian_name && s.emergency_phone && s.consent_given && s.gender)
  ).length;

  const showLiveAttendanceCard = hasActive;
  const showProfileReadinessCard =
    !loading && studentsAndLeads.length > 0 && readyStudentsCount < studentsAndLeads.length;

  const visibleKpiCount =
    2 + (showLiveAttendanceCard ? 1 : 0) + (showProfileReadinessCard ? 1 : 0);

  const kpiGridColsClass =
    visibleKpiCount === 4
      ? "grid-cols-4"
      : visibleKpiCount === 3
        ? "grid-cols-3"
        : "grid-cols-2";

  const latestNotice = announcements?.[0] || null;

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex items-center justify-between gap-4">
        <section>
          <p className="text-sm font-semibold tracking-wide text-emerald-700">
            Welcome Back!
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-emerald-950 sm:text-3xl">
            {getTimeGreeting()}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {profile?.department || "Department of Computer Science"} • Academic Year {tripConfig.trip.academicYear}
          </p>
        </section>

        <div className="hidden lg:flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/coordinator/announcements")}
            className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-gray-100 transition hover:bg-emerald-50 hover:text-emerald-700"
            aria-label={
              unreadCount > 0
                ? `View notices (${unreadCount} unread)`
                : "View notices"
            }
          >
            <Bell size={20} className="text-emerald-600" />
            <span aria-live="polite" className="contents">
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate("/coordinator/profile")}
            className="flex items-center justify-center rounded-2xl overflow-hidden shadow-sm ring-2 ring-emerald-200 transition hover:ring-emerald-400 active:scale-95"
            aria-label="View profile"
          >
            <Avatar profile={profile} size="sm" />
          </button>
        </div>
      </header>

      {/* Inline fetch error */}
      {fetchError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900"
        >
          <div className="flex items-center gap-2.5 font-semibold">
            <AlertCircle size={18} className="shrink-0 text-red-700" />
            <span>{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={loadPeople}
            className="self-start sm:self-auto rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 transition"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top Single-Row Live KPI Cards */}
      {pendingCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Clock size={18} className="shrink-0 text-amber-700" />
            <p className="font-bold truncate">
              {pendingCount} pending student access {pendingCount === 1 ? "request" : "requests"} awaiting approval
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/coordinator/students?tab=requests")}
            className="shrink-0 rounded-xl bg-amber-600 px-3.5 py-2 text-[11px] font-extrabold text-white shadow-xs hover:bg-amber-700 transition"
          >
            Review Now →
          </button>
        </div>
      )}

      <section className={`grid ${kpiGridColsClass} gap-2 sm:gap-4`}>
        <button
          type="button"
          onClick={() => navigate("/coordinator/students")}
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
            {loading ? "--" : studentsAndLeads.length}
          </p>
          <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
            <span className="truncate font-semibold text-emerald-700">
              <span className="sm:hidden">{boysCount}B · {girlsCount}G</span>
              <span className="hidden sm:inline">{boysCount} Boys • {girlsCount} Girls</span>
            </span>
            <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
              View →
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate("/coordinator/students")}
          className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
        >
          <div className="flex items-start justify-between gap-1.5 text-gray-500">
            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
              Coordinators
            </span>
            <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <UserCheck size={15} className="sm:hidden" />
              <UserCheck size={18} className="hidden sm:block" />
            </div>
          </div>
          <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
            {loading ? "--" : facultyOnly.length}
          </p>
          <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
            <span className="truncate">
              <span className="sm:hidden">Staff</span>
              <span className="hidden sm:inline">Approved Faculty</span>
            </span>
            <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
              View →
            </span>
          </div>
        </button>

        {showLiveAttendanceCard && (
          <button
            type="button"
            onClick={() => navigate("/coordinator/attendance")}
            className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
          >
            <div className="flex items-start justify-between gap-1.5 text-gray-500">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
                Live Attendance
              </span>
              <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <ClipboardCheck size={15} className="sm:hidden" />
                <ClipboardCheck size={18} className="hidden sm:block" />
              </div>
            </div>
            <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
              {sessions.length} Active
            </p>
            <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
              <span className="truncate font-semibold text-emerald-700">
                <span className="sm:hidden">Open</span>
                <span className="hidden sm:inline">Gate Open Now</span>
              </span>
              <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
                Scan →
              </span>
            </div>
          </button>
        )}

        {showProfileReadinessCard && (
          <button
            type="button"
            onClick={() => navigate("/coordinator/students")}
            className="flex flex-col justify-between rounded-2xl bg-white p-3 sm:p-5 text-left shadow-sm ring-1 ring-gray-100 transition hover:ring-emerald-200"
          >
            <div className="flex items-start justify-between gap-1.5 text-gray-500">
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider leading-tight">
                Profile Readiness
              </span>
              <div className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                <ShieldCheck size={15} className="sm:hidden" />
                <ShieldCheck size={18} className="hidden sm:block" />
              </div>
            </div>
            <p className="mt-2 sm:mt-3 text-xl sm:text-3xl font-black text-emerald-950">
              {readyStudentsCount}/{studentsAndLeads.length}
            </p>
            <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-1 text-[10px] sm:text-xs text-gray-500">
              <span className="truncate">
                <span className="sm:hidden">Pending</span>
                <span className="hidden sm:inline">Contacts &amp; Consent</span>
              </span>
              <span className="hidden sm:inline font-bold text-emerald-700 shrink-0">
                Inspect →
              </span>
            </div>
          </button>
        )}
      </section>

      {/* Active Visit & Itinerary Hero Card (Student UI Style) */}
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
          <div className="p-6 text-white sm:p-9">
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
              {tripConfig.trip.displayName}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85 sm:text-base">
              {tripConfig.trip.description}
            </p>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-xl">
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
                    {tripConfig.trip.dateRangeLabel}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={() => navigate("/coordinator/itinerary")}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-emerald-600 active:scale-95"
              >
                <span>View Full Itinerary</span>
                <ArrowRight size={18} />
              </button>
              <button
                type="button"
                onClick={() => navigate("/coordinator/announcements")}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-5 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/25 active:scale-95"
              >
                <Bell size={18} />
                <span>Broadcast Notice</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Two-Column Operational Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left: Broadcast Card */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-emerald-950">Broadcasts</h3>
              <p className="text-xs text-gray-500">
                Latest notice published to students &amp; coordinators.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/coordinator/announcements")}
              className="text-xs font-bold text-emerald-700 hover:underline shrink-0"
            >
              Manage Notices →
            </button>
          </div>

          <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-4 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-950">
                <Bell size={14} className="text-emerald-700" />
                Latest Broadcast
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  {unreadCount} New
                </span>
              )}
            </div>
            {latestNotice ? (
              <>
                <div className="flex items-center gap-2">
                  {latestNotice.isPinned && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      <Pin size={10} className="fill-amber-500 text-amber-700" /> Pinned
                    </span>
                  )}
                  <p className="text-sm font-semibold text-gray-900 truncate">{latestNotice.title}</p>
                </div>
                <p className="line-clamp-3 text-xs text-gray-500">{latestNotice.content}</p>
              </>
            ) : (
              <p className="text-xs text-gray-600">
                No notices published yet. Use Broadcast Notice to notify students while the app is open.
              </p>
            )}
          </div>
        </section>

        {/* Right: Icon-Based Quick Operations */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-4">
          <div>
            <h3 className="font-bold text-emerald-950">Quick Operations</h3>
            <p className="text-xs text-gray-500">
              Jump directly to key coordinator tools.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {[
              {
                label: "Attendance",
                path: "/coordinator/attendance",
                icon: ClipboardCheck,
                tone: "bg-emerald-50 text-emerald-700",
              },
              {
                label: "Students",
                path: "/coordinator/students",
                icon: Users,
                tone: "bg-teal-50 text-teal-700",
              },
              {
                label: "Transport",
                path: "/coordinator/transport",
                icon: Bus,
                tone: "bg-blue-50 text-blue-700",
              },
              {
                label: "Rooms",
                path: "/coordinator/accommodation",
                icon: BedDouble,
                tone: "bg-purple-50 text-purple-700",
              },
              {
                label: "Notices",
                path: "/coordinator/announcements",
                icon: Bell,
                tone: "bg-amber-50 text-amber-700",
              },
              {
                label: "Reports",
                path: "/coordinator/reports",
                icon: FileSpreadsheet,
                tone: "bg-slate-100 text-slate-700",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className="group flex flex-col items-center justify-center gap-2 rounded-2xl border border-gray-100 bg-gray-50/70 p-3.5 text-center transition hover:border-emerald-200 hover:bg-emerald-50/50 active:scale-95"
                >
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-xl transition group-hover:scale-105 ${item.tone}`}
                  >
                    <Icon size={20} />
                  </div>
                  <span className="text-xs font-bold text-emerald-950">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
