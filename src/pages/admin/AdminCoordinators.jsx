import { useState, useEffect, useCallback } from "react";
import {
  Search,
  Phone,
  AtSign,
  Plus,
  RotateCcw,
  Ban,
  CheckCircle2,
  X,
  KeyRound,
  Copy,
  Printer,
  Clock,
  UserCheck,
  UserX,
  Edit3,
  Trash2,
  RefreshCw,
  Users,
  ShieldCheck,
} from "lucide-react";
import toast from "react-hot-toast";
import { api } from "../../services/api";
import { validateUsername, getProfileUsername, USERNAME_RULES_SUMMARY } from "../../../shared/username";

function generateRandomPassword(length = 12) {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*";
  let pw = "";
  for (let i = 0; i < length; i++) {
    pw += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pw;
}

export default function AdminCoordinators() {
  const [activeTab, setActiveTab] = useState("requests"); // 'requests' | 'approved'
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);

  const [pendingRequests, setPendingRequests] = useState([]);
  const [approvedCoordinators, setApprovedCoordinators] = useState([]);
  const [loadError, setLoadError] = useState(null);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCoord, setEditingCoord] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: "",
    phone: "",
    department: "",
    coordinator_type: "faculty",
    gender: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [credentialCard, setCredentialCard] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    full_name: "",
    username: "",
    gender: "",
    coordinator_type: "faculty",
    department: "Computer Science & Engineering",
    designation: "Assistant Professor",
    phone: "",
    password: generateRandomPassword(12),
  });

  const loadAllData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [reqRes, usersRes] = await Promise.all([
        api.getAccessRequests("coordinator"),
        api.getAdminUsers("coordinator", "approved"),
      ]);

      setPendingRequests(reqRes?.requests || []);
      setApprovedCoordinators(usersRes?.users || []);
    } catch (err) {
      console.warn("Failed to load coordinators data:", err);
      setLoadError(err?.message || "Failed to load coordinators from database.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAllData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAllData]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (credentialCard) setCredentialCard(null);
      else if (editingCoord) setEditingCoord(null);
      else if (showAddModal) setShowAddModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [credentialCard, editingCoord, showAddModal]);

  // 1. One-click Approve Request
  const handleApproveRequest = async (req) => {
    const uname = getProfileUsername(req);
    try {
      await api.approveAccessRequest(req.id, uname);
      toast.success(`Approved coordinator ${req.full_name} (@${uname}). They can now log in!`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to approve request.");
    }
  };

  // 2. Reject Request
  const handleRejectRequest = async (req) => {
    const uname = getProfileUsername(req);
    if (!window.confirm(`Decline access request from ${req.full_name} (@${uname})?`)) return;
    try {
      await api.rejectAccessRequest(req.id, uname);
      toast.success(`Declined request from @${uname}.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to decline request.");
    }
  };

  // 3. Add Coordinator Manually
  const handleAddCoordinator = async (e) => {
    e.preventDefault();
    const check = validateUsername(formData.username);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    const cleanUsername = check.normalized;

    try {
      setLoading(true);
      const res = await api.createAdminUser({
        username: cleanUsername,
        password: formData.password,
        full_name: formData.full_name,
        role: "coordinator",
        coordinator_type: formData.coordinator_type || "faculty",
        gender: formData.gender || null,
        phone: formData.phone,
        details: {
          department: formData.department,
          designation: formData.designation,
          coordinator_type: formData.coordinator_type || "faculty",
        },
      });

      if (res?.user) {
        setCredentialCard({
          full_name: formData.full_name,
          username: cleanUsername,
          password: res.user.initial_password || formData.password,
          designation: formData.designation,
        });
        toast.success(`Appointed approved coordinator: ${formData.full_name}`);
        setShowAddModal(false);
        setFormData({
          full_name: "",
          username: "",
          gender: "",
          coordinator_type: "faculty",
          department: "Computer Science & Engineering",
          designation: "Assistant Professor",
          phone: "",
          password: generateRandomPassword(12),
        });
        loadAllData();
      }
    } catch (err) {
      toast.error(err.message || "Failed to create coordinator account.");
    } finally {
      setLoading(false);
    }
  };

  // 4. Toggle activation
  const handleToggleActive = async (coord) => {
    try {
      const newStatus = !coord.is_active;
      await api.updateAdminUser(coord.id, { is_active: newStatus });
      toast.success(`${coord.full_name || coord.name} ${newStatus ? "activated" : "deactivated"}.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to toggle status.");
    }
  };

  const handleGenderChange = async (coord, genderValue) => {
    try {
      const nextGender = genderValue || null;
      await api.updateAdminUser(coord.id, { gender: nextGender });
      setApprovedCoordinators((prev) =>
        prev.map((c) => (c.id === coord.id ? { ...c, gender: nextGender } : c))
      );
      toast.success(`Updated gender for ${coord.full_name || coord.name}.`);
    } catch (err) {
      toast.error(err.message || "Failed to update gender.");
    }
  };

  const openEditCoordinator = (coord) => {
    setEditingCoord(coord);
    setEditForm({
      full_name: coord.full_name || coord.name || "",
      phone: coord.phone || "",
      department: coord.coordinator_details?.department || coord.department || "",
      coordinator_type: coord.coordinator_type || "faculty",
      gender: coord.gender || "",
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingCoord || !editForm.full_name.trim()) {
      toast.error("Full name is required.");
      return;
    }
    setSavingEdit(true);
    try {
      const updates = {
        full_name: editForm.full_name.trim(),
        phone: editForm.phone.trim() || null,
        department: editForm.department.trim() || null,
        coordinator_type: editForm.coordinator_type || "faculty",
        gender: editForm.gender || null,
      };
      await api.updateAdminUser(editingCoord.id, updates);
      setApprovedCoordinators((prev) =>
        prev.map((c) => (c.id === editingCoord.id ? { ...c, ...updates } : c))
      );
      toast.success(`Updated coordinator ${updates.full_name}.`);
      setEditingCoord(null);
    } catch (err) {
      toast.error(err.message || "Failed to update coordinator.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCoordinator = async (coord) => {
    const label = coord.full_name || coord.name || getProfileUsername(coord);
    if (!window.confirm(`Permanently remove coordinator "${label}"? This cannot be undone.`)) return;
    try {
      await api.deleteAdminUser(coord.id);
      toast.success(`Removed coordinator ${label}.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to remove coordinator.");
    }
  };

  // 5. Reset Password
  const handleResetPassword = async (coord) => {
    const tempPw = generateRandomPassword(12);
    if (!window.confirm(`Reset password for ${coord.full_name}?`)) return;

    try {
      const res = await api.resetUserPassword(coord.id, tempPw);
      setCredentialCard({
        full_name: coord.full_name,
        username: getProfileUsername(coord),
        password: res.temporary_password || tempPw,
        designation: coord.coordinator_details?.designation || "Tour Coordinator",
      });
      toast.success(`Password reset for ${coord.full_name}`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to reset password.");
    }
  };

  const filteredRequests = pendingRequests.filter((r) => {
    const s = searchTerm.toLowerCase();
    const uname = getProfileUsername(r);
    return (r.full_name || "").toLowerCase().includes(s) || uname.includes(s);
  });

  const filteredApproved = approvedCoordinators.filter((c) => {
    const s = searchTerm.toLowerCase();
    const name = c.full_name || c.name || "";
    const dept = c.coordinator_details?.department || c.department || "";
    const uname = getProfileUsername(c);
    return name.toLowerCase().includes(s) || dept.toLowerCase().includes(s) || uname.includes(s);
  });

  const facultyCount = approvedCoordinators.filter(
    (c) => String(c.coordinator_type || "faculty").toLowerCase() !== "student"
  ).length;
  const studentLeadCount = approvedCoordinators.filter(
    (c) => String(c.coordinator_type || "").toLowerCase() === "student"
  ).length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-emerald-950 sm:text-3xl">
            Faculty &amp; Coordinators
          </h1>
          <p className="mt-1 text-xs text-gray-500 sm:text-sm">
            Approve coordinator sign-ins and manage tour officers.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            aria-label="Refresh coordinators"
            title="Refresh"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-700 shadow-xs transition hover:bg-gray-50 active:scale-95 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            aria-label="Appoint coordinator"
            title="Appoint Coordinator"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-3 sm:px-3.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-900 active:scale-95 transition"
          >
            <Plus size={16} />
            <span className="hidden sm:inline">Appoint</span>
          </button>
        </div>
      </div>

      {/* Single-Row KPI Strip */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setActiveTab("approved")}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Approved</span>
            <Users size={14} className="shrink-0 text-emerald-700" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{approvedCoordinators.length}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Active</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("approved")}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Faculty</span>
            <ShieldCheck size={14} className="shrink-0 text-blue-700" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{facultyCount}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Staff</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("approved")}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Leads</span>
            <UserCheck size={14} className="shrink-0 text-purple-700" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{studentLeadCount}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Student</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-amber-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Pending</span>
            <Clock size={14} className="shrink-0 text-amber-600" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-amber-700">{pendingRequests.length}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Queue</p>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-900"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadAllData}
            className="rounded-xl bg-red-700 px-3 py-1.5 text-white hover:bg-red-800"
          >
            Retry
          </button>
        </div>
      )}

      {/* Tabs (Single Sliding Row) */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className={`shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition flex items-center gap-2 ${
            activeTab === "requests"
              ? "bg-emerald-800 text-white shadow-xs"
              : "bg-white text-gray-700 ring-1 ring-gray-100 hover:bg-emerald-50"
          }`}
        >
          <span>Pending Requests</span>
          {pendingRequests.length > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-white">
              {pendingRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("approved")}
          className={`shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition flex items-center gap-2 ${
            activeTab === "approved"
              ? "bg-emerald-800 text-white shadow-xs"
              : "bg-white text-gray-700 ring-1 ring-gray-100 hover:bg-emerald-50"
          }`}
        >
          <span>Approved Coordinators ({approvedCoordinators.length})</span>
        </button>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          placeholder="Search by faculty name or username..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-4 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none shadow-xs"
        />
      </div>

      {/* TAB 1: PENDING COORDINATOR REQUESTS */}
      {activeTab === "requests" && (
        <div className="space-y-4">
          {filteredRequests.length === 0 ? (
            <div className="rounded-3xl bg-white p-12 text-center shadow-xs border border-gray-100 space-y-2">
              <Clock size={36} className="mx-auto text-emerald-600 opacity-60" />
              <h3 className="font-bold text-gray-900 text-base">No Pending Coordinator Requests</h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto">
                When faculty sign in as a Coordinator for the first time, their approval request will appear here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-3xl bg-white p-5 shadow-xs border border-gray-100 space-y-3 hover:shadow-md transition"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-black text-emerald-950 text-base">{req.full_name}</h4>
                      <p className="text-xs text-gray-500 font-mono">@{getProfileUsername(req)}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                      <Clock size={11} />
                      Pending Approval
                    </span>
                  </div>

                  <p className="text-[11px] text-gray-500">
                    Requested on: {new Date(req.created_at).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </p>

                  <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => handleApproveRequest(req)}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-900 active:scale-95 transition"
                    >
                      <UserCheck size={14} />
                      <span>Approve Access</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRejectRequest(req)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 py-2.5 text-xs font-bold text-red-700 hover:bg-red-50 transition"
                    >
                      <UserX size={14} />
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: APPROVED COORDINATORS DIRECTORY */}
      {activeTab === "approved" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredApproved.length === 0 ? (
            <div className="col-span-full rounded-3xl bg-white p-12 text-center text-gray-500 border border-gray-100">
              No approved coordinators yet.
            </div>
          ) : (
            filteredApproved.map((faculty) => {
              const name = faculty.full_name || faculty.name || "Coordinator";
              const coordType = String(faculty.coordinator_type || "faculty").toLowerCase();
              const coordTypeLabel =
                coordType === "student" ? "Student Coordinator" : "Faculty Coordinator";
              const designation =
                faculty.coordinator_details?.designation || faculty.designation || coordTypeLabel;
              const dept = faculty.coordinator_details?.department || faculty.department || "Not set";
              const isActive = faculty.is_active !== false;

              return (
                <div
                  key={faculty.id}
                  className="rounded-3xl bg-white p-6 shadow-xs ring-1 ring-gray-100 space-y-4 hover:shadow-md transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 font-bold text-emerald-800 text-sm shadow-xs">
                        {name.split(" ")[1]?.[0] || name[0]}
                      </div>
                      <div>
                        <h3 className="font-bold text-emerald-950 text-base">{name}</h3>
                        <p className="text-xs text-gray-500">{designation}</p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          isActive ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
                        }`}
                      >
                        {isActive ? "Active Lead" : "Deactivated"}
                      </span>
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                        {coordTypeLabel}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-gray-50 p-3 text-xs space-y-2">
                    <div className="flex justify-between">
                      <span className="text-gray-400 font-semibold">Department:</span>
                      <span className="font-bold text-emerald-950">{dept}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-gray-400 font-semibold">Gender:</span>
                      <select
                        value={faculty.gender || ""}
                        onChange={(e) => handleGenderChange(faculty, e.target.value)}
                        aria-label={`Gender for ${name}`}
                        className="rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-bold text-gray-800 focus:border-emerald-600 focus:outline-none"
                      >
                        <option value="">Unset</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-600">
                    <span className="flex items-center gap-1.5 font-semibold text-gray-800">
                      <Phone size={13} className="shrink-0 text-emerald-700" />
                      {faculty.phone || "No phone added"}
                    </span>
                    <span className="flex items-center gap-1 min-w-0 font-mono break-all">
                      <AtSign size={13} className="shrink-0 text-emerald-700" />
                      {getProfileUsername(faculty)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-3 text-xs">
                    <button
                      type="button"
                      onClick={() => openEditCoordinator(faculty)}
                      className="flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100 transition"
                    >
                      <Edit3 size={12} />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleResetPassword(faculty)}
                      className="flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 transition"
                    >
                      <RotateCcw size={12} />
                      <span>Reset Password</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(faculty)}
                      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
                        isActive
                          ? "border-amber-200 text-amber-800 hover:bg-amber-50"
                          : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      }`}
                    >
                      {isActive ? <Ban size={12} /> : <CheckCircle2 size={12} />}
                      <span>{isActive ? "Deactivate" : "Activate"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteCoordinator(faculty)}
                      aria-label={`Delete coordinator ${name}`}
                      title="Delete Coordinator"
                      className="flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-red-700 hover:bg-red-50 transition"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Credential Card Modal */}
      {credentialCard && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Coordinator Credentials"
          onClick={() => setCredentialCard(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl border border-emerald-100 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-emerald-800">
                <KeyRound size={22} className="text-amber-600" />
                <h3 className="font-black text-lg text-emerald-950">Coordinator Credentials</h3>
              </div>
              <button
                type="button"
                aria-label="Close credentials modal"
                onClick={() => setCredentialCard(null)}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-2xl bg-gray-50 p-4 border border-gray-200 space-y-2.5 font-mono text-xs">
              <div className="flex justify-between items-center gap-2">
                <span className="text-gray-500">Officer:</span>
                <span className="font-bold text-gray-900 truncate">{credentialCard.full_name}</span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-gray-500">Username:</span>
                <span className="font-bold text-gray-900 select-all break-all text-right">{credentialCard.username}</span>
              </div>
              <div className="flex justify-between items-center gap-2 bg-amber-50 p-2 rounded-lg border border-amber-200">
                <span className="text-amber-900 font-sans font-bold">Password:</span>
                <span className="font-bold text-amber-950 text-sm select-all break-all">{credentialCard.password}</span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `IV Connect Faculty Credentials\nOfficer: ${credentialCard.full_name}\nUsername: ${credentialCard.username}\nPassword: ${credentialCard.password}`
                  );
                  toast.success("Copied to clipboard.");
                }}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-900"
              >
                <Copy size={14} />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
              >
                <Printer size={14} />
                <span>Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Coordinator Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Appoint Approved Coordinator"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-xl text-emerald-950">Appoint Approved Coordinator</h3>
                <p className="text-xs text-gray-500">Directly provision coordinator with immediate access.</p>
              </div>
              <button
                type="button"
                aria-label="Close appoint coordinator modal"
                onClick={() => setShowAddModal(false)}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddCoordinator} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  placeholder="e.g. Prof. Anitha Menon"
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.username}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    placeholder="e.g. prof.anitha"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-gray-400">{USERNAME_RULES_SUMMARY}</p>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="e.g. +91 9876543210"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Coordinator Role
                  </label>
                  <select
                    value={formData.coordinator_type}
                    onChange={(e) => setFormData({ ...formData, coordinator_type: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="faculty">Faculty Coordinator</option>
                    <option value="student">Student Coordinator</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Gender
                  </label>
                  <select
                    value={formData.gender}
                    onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="">Not specified</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={formData.department}
                    onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={formData.designation}
                    onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                    Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, password: generateRandomPassword(12) })}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900"
                  >
                    Generate
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs font-mono text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-900"
                >
                  {loading ? "Appointing..." : "Save Coordinator"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Coordinator Modal */}
      {editingCoord && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Coordinator"
          onClick={() => setEditingCoord(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-xl text-emerald-950">Edit Coordinator</h3>
                <p className="text-xs text-gray-500 font-mono">@{getProfileUsername(editingCoord)}</p>
              </div>
              <button
                type="button"
                aria-label="Close edit coordinator modal"
                onClick={() => setEditingCoord(null)}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.full_name}
                  onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Coordinator Role
                  </label>
                  <select
                    value={editForm.coordinator_type}
                    onChange={(e) => setEditForm({ ...editForm, coordinator_type: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="faculty">Faculty Coordinator</option>
                    <option value="student">Student Coordinator</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Gender
                  </label>
                  <select
                    value={editForm.gender}
                    onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="">Not specified</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    placeholder="e.g. +91 9876543210"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingCoord(null)}
                  className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-900 disabled:opacity-60"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
