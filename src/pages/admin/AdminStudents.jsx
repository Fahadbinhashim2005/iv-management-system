import { useState, useEffect, useId, useCallback } from "react";
import {
  Search,
  CheckCircle2,
  Clock,
  UserPlus,
  Upload,
  KeyRound,
  Copy,
  Printer,
  Ban,
  RotateCcw,
  X,
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  UserCheck,
  UserX,
  FileSpreadsheet,
  Edit3,
  Trash2,
  RefreshCw,
  Users,
  GraduationCap,
  HeartPulse,
} from "lucide-react";
import toast from "react-hot-toast";
import { api } from "../../services/api";
import { downloadCsvFile } from "../../lib/exportUtils";
import {
  validateUsername,
  getProfileUsername,
  USERNAME_RULES_SUMMARY,
} from "../../../shared/username";

function generateRandomPassword(length = 12) {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*";
  let pw = "";
  for (let i = 0; i < length; i++) {
    pw += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pw;
}

export default function AdminStudents() {
  const fileInputId = useId();
  const [activeTab, setActiveTab] = useState("requests"); // 'requests' | 'approved'
  const [genderFilter, setGenderFilter] = useState("all"); // 'all' | 'male' | 'female' | 'unset'
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(false);

  // Real Data State from Database
  const [pendingRequests, setPendingRequests] = useState([]);
  const [approvedStudents, setApprovedStudents] = useState([]);
  const [loadError, setLoadError] = useState(null);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: "",
    roll_no: "",
    department: "",
    batch: "",
    semester: "",
    phone: "",
    gender: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [credentialCard, setCredentialCard] = useState(null);

  // Add Single Student Form
  const [formData, setFormData] = useState({
    full_name: "",
    username: "",
    roll_no: "",
    gender: "",
    department: "Computer Science & Engineering",
    batch: "Batch 2023-27",
    phone: "",
    password: generateRandomPassword(12),
  });
  const [showPw, setShowPw] = useState(false);

  // Bulk CSV Upload State
  const [csvFile, setCsvFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [bulkErrors, setBulkErrors] = useState([]);
  const [bulkResult, setBulkResult] = useState(null);

  // Load both pending requests and approved students
  const loadAllData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [reqRes, usersRes, coordRes] = await Promise.all([
        api.getAccessRequests("student"),
        api.getAdminUsers("student", "approved"),
        api.getAdminUsers("coordinator", "approved").catch(() => ({ users: [] })),
      ]);

      const regularStudents = usersRes?.users || [];
      const studentCoords = (coordRes?.users || []).filter(
        (c) => String(c.coordinator_type || "").toLowerCase() === "student"
      );
      const merged = [];
      const seenIds = new Set();
      for (const u of [...regularStudents, ...studentCoords]) {
        if (u?.id && !seenIds.has(u.id)) {
          seenIds.add(u.id);
          merged.push(u);
        }
      }
      merged.sort((a, b) => (a.full_name || "").localeCompare(b.full_name || ""));

      setPendingRequests(reqRes?.requests || []);
      setApprovedStudents(merged);
    } catch (err) {
      console.warn("Failed to load student data:", err);
      setLoadError(err?.message || "Failed to load student roster from database.");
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
      else if (editingStudent) setEditingStudent(null);
      else if (showAddModal) setShowAddModal(false);
      else if (showBulkModal) {
        setShowBulkModal(false);
        setBulkResult(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [credentialCard, editingStudent, showAddModal, showBulkModal]);

  // 1. One-click Approve Request
  const handleApproveRequest = async (req) => {
    const uname = getProfileUsername(req);
    try {
      await api.approveAccessRequest(req.id, uname);
      toast.success(`Approved ${req.full_name} (@${uname}). They can now sign in!`);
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

  // 3. Add single student manually (pre-approved)
  const handleAddStudent = async (e) => {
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
        role: "student",
        gender: formData.gender || null,
        phone: formData.phone,
        details: {
          roll_no: formData.roll_no,
          department: formData.department,
          batch: formData.batch,
        },
      });

      if (res?.user) {
        setCredentialCard({
          full_name: formData.full_name,
          username: cleanUsername,
          password: res.user.initial_password || formData.password,
          roll_no: formData.roll_no,
        });
        toast.success(`Provisioned approved account for ${formData.full_name}`);
        setShowAddModal(false);
        setShowPw(false);
        setFormData({
          full_name: "",
          username: "",
          roll_no: "",
          gender: "",
          department: "Computer Science & Engineering",
          batch: "Batch 2023-27",
          phone: "",
          password: generateRandomPassword(12),
        });
        loadAllData();
      }
    } catch (err) {
      toast.error(err.message || "Failed to create student account.");
    } finally {
      setLoading(false);
    }
  };

  // 4. Toggle activation for approved student
  const handleToggleActive = async (student) => {
    try {
      const newStatus = !student.is_active;
      await api.updateAdminUser(student.id, { is_active: newStatus });
      toast.success(`Account for ${student.full_name} ${newStatus ? "activated" : "deactivated"}.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to update account status.");
    }
  };

  // 4b. Update student gender (for room eligibility)
  const handleGenderChange = async (student, genderValue) => {
    try {
      const nextGender = genderValue || null;
      await api.updateAdminUser(student.id, { gender: nextGender });
      setApprovedStudents((prev) =>
        prev.map((s) => (s.id === student.id ? { ...s, gender: nextGender } : s))
      );
      toast.success(`Updated gender for ${student.full_name}.`);
    } catch (err) {
      toast.error(err.message || "Failed to update gender.");
    }
  };

  const openEditStudent = (student) => {
    setEditingStudent(student);
    setEditForm({
      full_name: student.full_name || "",
      roll_no: student.roll_no || student.student_details?.roll_no || student.roll_number || "",
      department: student.department || student.student_details?.department || "",
      batch: student.batch || "",
      semester: student.semester != null ? String(student.semester) : "",
      phone: student.phone || "",
      gender: student.gender || "",
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingStudent || !editForm.full_name.trim()) {
      toast.error("Student full name is required.");
      return;
    }
    const semRaw = editForm.semester.trim();
    const semVal = semRaw ? Number(semRaw) : null;
    if (semVal !== null && (!Number.isInteger(semVal) || semVal < 1 || semVal > 8)) {
      toast.error("Semester must be between 1 and 8.");
      return;
    }
    setSavingEdit(true);
    try {
      const updates = {
        full_name: editForm.full_name.trim(),
        roll_no: editForm.roll_no.trim() || null,
        department: editForm.department.trim() || null,
        batch: editForm.batch.trim() || null,
        semester: semVal,
        phone: editForm.phone.trim() || null,
        gender: editForm.gender || null,
      };
      await api.updateAdminUser(editingStudent.id, updates);
      setApprovedStudents((prev) =>
        prev.map((s) => (s.id === editingStudent.id ? { ...s, ...updates } : s))
      );
      toast.success(`Updated ${updates.full_name}.`);
      setEditingStudent(null);
    } catch (err) {
      toast.error(err.message || "Failed to update student.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStudent = async (student) => {
    const label = student.full_name || getProfileUsername(student);
    if (!window.confirm(`Permanently remove student "${label}"? This cannot be undone.`)) return;
    try {
      await api.deleteAdminUser(student.id);
      toast.success(`Removed ${label}.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to remove student.");
    }
  };

  // 5. Reset password
  const handleResetPassword = async (student) => {
    const tempPw = generateRandomPassword(12);
    if (!window.confirm(`Reset password for ${student.full_name}? A new temporary password will be generated.`)) return;

    try {
      const res = await api.resetUserPassword(student.id, tempPw);
      setCredentialCard({
        full_name: student.full_name,
        username: getProfileUsername(student),
        password: res.temporary_password || tempPw,
        roll_no: student.student_details?.roll_no || student.roll_number || "Student",
      });
      toast.success(`Password reset for ${student.full_name}`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Failed to reset password.");
    }
  };

  // CSV Parsing
  const handleCsvChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFile(file);
    setBulkErrors([]);
    setBulkResult(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (!text) return;

      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length <= 1) {
        setBulkErrors(["The uploaded CSV file is empty or missing headers."]);
        return;
      }

      const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/['"]+/g, ''));
      const required = ["full_name", "username", "roll_no"];
      const missing = required.filter((r) => !headers.includes(r));

      if (missing.length > 0) {
        setBulkErrors([`Missing required headers: ${missing.join(", ")}. Expected: full_name, username, roll_no, department, batch, phone`]);
        return;
      }

      const parsed = [];
      const validationErrors = [];
      const seenUsernames = new Set();

      for (let i = 1; i < lines.length; i++) {
        const row = lines[i].split(",").map((c) => c.trim().replace(/^["']|["']$/g, ''));
        if (row.length < 3) continue;

        const rowObj = {};
        headers.forEach((h, index) => {
          rowObj[h] = row[index] || "";
        });

        const unameCheck = validateUsername(rowObj.username);
        if (!rowObj.full_name) {
          validationErrors.push(`Row ${i + 1}: Missing student full name.`);
        } else if (!unameCheck.valid) {
          validationErrors.push(`Row ${i + 1}: ${unameCheck.error}`);
        } else if (seenUsernames.has(unameCheck.normalized)) {
          validationErrors.push(`Row ${i + 1}: Duplicate username (${unameCheck.normalized}) in file.`);
        } else {
          seenUsernames.add(unameCheck.normalized);
          rowObj.username = unameCheck.normalized;
          rowObj.temporary_password = generateRandomPassword(12);
          parsed.push(rowObj);
        }
      }

      setParsedRows(parsed);
      setBulkErrors(validationErrors);
    };
    reader.readAsText(file);
  };

  const handleDownloadCsvTemplate = () => {
    downloadCsvFile(
      "student_bulk_import_template.csv",
      ["full_name", "username", "roll_no", "gender", "department", "batch", "phone"],
      [
        ["Aarav Menon", "aarav-menon", "MGP23CS014", "male", "Computer Science & Engineering", "Batch 2023-27", "+91 9876543210"],
        ["Ananya Nair", "ananya-nair", "MGP23CS015", "female", "Computer Science & Engineering", "Batch 2023-27", "+91 9876543211"],
      ]
    );
    toast.success("Downloaded sample CSV template.");
  };

  const handleBulkSubmit = async () => {
    if (parsedRows.length === 0) return;
    try {
      setLoading(true);
      const res = await api.bulkCreateAdminUsers(parsedRows);
      setBulkResult(res);
      toast.success(`Bulk provisioned: ${res.succeededCount} students added.`);
      loadAllData();
    } catch (err) {
      toast.error(err.message || "Bulk import failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadBulkCredentials = () => {
    if (!bulkResult?.users || bulkResult.users.length === 0) return;
    downloadCsvFile(
      `student_credentials_${Date.now()}.csv`,
      ["full_name", "username", "roll_no", "department", "temporary_password"],
      bulkResult.users.map((u) => [
        u.full_name,
        getProfileUsername(u),
        u.roll_no,
        u.department,
        u.temporary_password,
      ])
    );
    toast.success("Credentials CSV downloaded.");
  };

  // Filter
  const filteredRequests = pendingRequests.filter((r) => {
    const s = searchTerm.toLowerCase();
    return (r.full_name || "").toLowerCase().includes(s) || getProfileUsername(r).includes(s);
  });

  const filteredApproved = approvedStudents.filter((a) => {
    const s = searchTerm.toLowerCase();
    const roll = a.roll_no || a.student_details?.roll_no || a.roll_number || "";
    const matchesSearch =
      (a.full_name || "").toLowerCase().includes(s) ||
      getProfileUsername(a).includes(s) ||
      roll.toLowerCase().includes(s);
    if (!matchesSearch) return false;
    const g = (a.gender || "").toLowerCase();
    if (genderFilter === "male") return g === "male";
    if (genderFilter === "female") return g === "female";
    if (genderFilter === "unset") return g !== "male" && g !== "female";
    return true;
  });

  const boysCount = approvedStudents.filter((s) => (s.gender || "").toLowerCase() === "male").length;
  const girlsCount = approvedStudents.filter((s) => (s.gender || "").toLowerCase() === "female").length;
  const unsetGenderCount = approvedStudents.filter((s) => {
    const g = (s.gender || "").toLowerCase();
    return g !== "male" && g !== "female";
  }).length;

  const handleExportApprovedCsv = () => {
    if (filteredApproved.length === 0) {
      toast("No approved students in current view.", { icon: "ℹ️" });
      return;
    }
    downloadCsvFile(
      `IV2026_Students_${new Date().toISOString().slice(0, 10)}.csv`,
      ["Name", "Roll No", "Username", "Department", "Batch", "Semester", "Gender", "Phone", "Status"],
      filteredApproved.map((s) => [
        s.full_name || "",
        s.roll_no || s.student_details?.roll_no || s.roll_number || "",
        getProfileUsername(s),
        s.department || s.student_details?.department || "",
        s.batch || "",
        s.semester ?? "",
        s.gender || "Unset",
        s.phone || "",
        s.is_active === false ? "Deactivated" : "Approved",
      ])
    );
    toast.success(`Exported ${filteredApproved.length} student(s) to CSV.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black text-emerald-950 sm:text-3xl">
            Students List
          </h1>
          <p className="mt-1 text-xs text-gray-500 sm:text-sm">
            Review sign-in requests and manage approved students.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            aria-label="Refresh students"
            title="Refresh"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-700 shadow-xs transition hover:bg-gray-50 active:scale-95 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>

          <button
            type="button"
            onClick={handleExportApprovedCsv}
            aria-label="Export students CSV"
            title="Export CSV"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 shadow-xs transition hover:bg-emerald-100 active:scale-95"
          >
            <Download size={16} />
          </button>

          <button
            type="button"
            onClick={() => setShowBulkModal(true)}
            aria-label="Bulk upload CSV"
            title="Bulk CSV"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-emerald-800 shadow-xs transition hover:bg-gray-50 active:scale-95"
          >
            <Upload size={16} />
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            aria-label="Add student"
            title="Add Student"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-3 sm:px-3.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-900 active:scale-95 transition"
          >
            <UserPlus size={15} />
            <span className="hidden sm:inline">Add</span>
          </button>
        </div>
      </div>

      {/* Single-Row KPI Strip */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("approved");
            setGenderFilter("all");
          }}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Approved</span>
            <Users size={14} className="shrink-0 text-emerald-700" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{approvedStudents.length}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Students</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("approved");
            setGenderFilter("male");
          }}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Boys</span>
            <GraduationCap size={14} className="shrink-0 text-blue-700" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{boysCount}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Male</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("approved");
            setGenderFilter("female");
          }}
          className="rounded-2xl bg-white p-2.5 sm:p-4 text-left shadow-xs ring-1 ring-gray-100 min-w-0 transition hover:ring-emerald-200"
        >
          <div className="flex items-center justify-between gap-1 text-gray-500">
            <span className="truncate text-[9px] sm:text-[11px] font-bold uppercase tracking-wider">Girls</span>
            <HeartPulse size={14} className="shrink-0 text-pink-600" />
          </div>
          <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-black text-emerald-950">{girlsCount}</p>
          <p className="mt-0.5 truncate text-[9px] sm:text-[11px] text-gray-500">Female</p>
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
          <span>Approved Students ({approvedStudents.length})</span>
        </button>
      </div>

      {/* Search & Gender Filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search by student name, username, or roll..."
            aria-label="Search students by name, username, or roll number"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-10 pr-4 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none shadow-xs"
          />
        </div>

        {activeTab === "approved" && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: "all", label: `All (${approvedStudents.length})` },
              { id: "male", label: `Boys (${boysCount})` },
              { id: "female", label: `Girls (${girlsCount})` },
              ...(unsetGenderCount > 0 ? [{ id: "unset", label: `Unset (${unsetGenderCount})` }] : []),
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                aria-pressed={genderFilter === pill.id}
                onClick={() => setGenderFilter(pill.id)}
                className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  genderFilter === pill.id
                    ? "bg-emerald-800 text-white shadow-xs"
                    : "bg-white text-gray-700 ring-1 ring-gray-100 hover:bg-emerald-50"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: PENDING REQUESTS QUEUE */}
      {activeTab === "requests" && (
        <div className="space-y-4">
          {filteredRequests.length === 0 ? (
            <div className="rounded-3xl bg-white p-12 text-center shadow-xs border border-gray-100 space-y-2">
              <Clock size={36} className="mx-auto text-emerald-600 opacity-60" />
              <h3 className="font-bold text-gray-900 text-base">No Pending Student Requests</h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto">
                When a student signs in for the first time with their username and password, their request will appear here for your one-click approval.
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
                      <h4 className="font-black text-emerald-950 text-base">{req.full_name || getProfileUsername(req)}</h4>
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
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-900 active:scale-95 transition"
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

      {/* TAB 2: APPROVED STUDENTS DIRECTORY */}
      {activeTab === "approved" && (
        <div className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-gray-100">
          {/* Mobile Card Layout */}
          <div className="divide-y divide-gray-100 md:hidden">
            {filteredApproved.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-gray-500">
                {loading ? "Loading..." : "No approved students in the database yet. Approve pending requests to populate."}
              </div>
            ) : (
              filteredApproved.map((student) => {
                const roll = student.roll_no || student.student_details?.roll_no || student.roll_number || "Roll N/A";
                const dept = student.department || student.student_details?.department || "Department not set";
                const isActive = student.is_active !== false;

                return (
                  <div key={student.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate font-bold text-emerald-950 text-sm">{student.full_name}</p>
                          {String(student.role || "").toLowerCase() === "coordinator" && (
                            <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-900">
                              Student Coord
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-gray-500">{roll}</p>
                        <p className="mt-0.5 truncate text-xs text-gray-600 font-mono">@{getProfileUsername(student)}</p>
                        <p className="text-[11px] text-gray-400">
                          {dept}{student.batch ? ` • ${student.batch}` : ""}{student.phone ? ` • ${student.phone}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          isActive ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
                        }`}
                      >
                        {isActive ? <CheckCircle2 size={11} /> : <Ban size={11} />}
                        {isActive ? "Active" : "Deactivated"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-gray-100 pt-2.5">
                      <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-500">
                        <span>Gender:</span>
                        <select
                          value={student.gender || ""}
                          onChange={(e) => handleGenderChange(student, e.target.value)}
                          aria-label={`Gender for ${student.full_name}`}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold focus:border-emerald-600 focus:outline-none ${
                            !student.gender
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : "border-gray-200 bg-white text-gray-800"
                          }`}
                        >
                          <option value="">Unset</option>
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                          <option value="other">Other</option>
                        </select>
                      </label>

                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditStudent(student)}
                          aria-label={`Edit ${student.full_name}`}
                          title="Edit Student"
                          className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-1.5 text-emerald-800 hover:bg-emerald-100 transition"
                        >
                          <Edit3 size={14} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleResetPassword(student)}
                          aria-label={`Reset password for ${student.full_name}`}
                          title="Reset Password"
                          className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100 hover:text-emerald-800 transition"
                        >
                          <RotateCcw size={14} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleActive(student)}
                          aria-label={`${isActive ? "Deactivate" : "Activate"} account for ${student.full_name}`}
                          title={isActive ? "Deactivate Account" : "Activate Account"}
                          className={`rounded-lg border p-1.5 transition ${
                            isActive
                              ? "border-amber-200 text-amber-800 hover:bg-amber-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          {isActive ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteStudent(student)}
                          aria-label={`Delete ${student.full_name}`}
                          title="Delete Student"
                          className="rounded-lg border border-red-200 p-1.5 text-red-700 hover:bg-red-50 transition"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table Layout */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-gray-100 bg-gray-50/70 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                <tr>
                  <th className="px-5 py-3.5">Student Details</th>
                  <th className="px-5 py-3.5">Contact / Department</th>
                  <th className="px-5 py-3.5">Gender</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredApproved.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-gray-500">
                      {loading ? "Loading..." : "No approved students in the database yet. Approve pending requests to populate."}
                    </td>
                  </tr>
                ) : (
                  filteredApproved.map((student) => {
                    const roll = student.roll_no || student.student_details?.roll_no || student.roll_number || "Roll N/A";
                    const dept = student.department || student.student_details?.department || "Department not set";
                    const isActive = student.is_active !== false;

                    return (
                      <tr key={student.id} className="hover:bg-gray-50/60 transition">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-emerald-950 text-sm">{student.full_name}</p>
                            {String(student.role || "").toLowerCase() === "coordinator" && (
                              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-900">
                                Student Coord
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-gray-500">{roll}</p>
                        </td>

                        <td className="px-5 py-4">
                          <p className="text-gray-900 font-medium font-mono">@{getProfileUsername(student)}</p>
                          <p className="text-[11px] text-gray-500">
                            {dept}{student.batch ? ` • ${student.batch}` : ""}{student.phone ? ` • ${student.phone}` : ""}
                          </p>
                        </td>

                        <td className="px-5 py-4">
                          <select
                            value={student.gender || ""}
                            onChange={(e) => handleGenderChange(student, e.target.value)}
                            aria-label={`Gender for ${student.full_name}`}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold focus:border-emerald-600 focus:outline-none ${
                              !student.gender
                                ? "border-amber-300 bg-amber-50 text-amber-800"
                                : "border-gray-200 bg-white text-gray-800"
                            }`}
                          >
                            <option value="">Unset</option>
                            <option value="female">Female</option>
                            <option value="male">Male</option>
                            <option value="other">Other</option>
                          </select>
                        </td>

                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              isActive ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
                            }`}
                          >
                            {isActive ? <CheckCircle2 size={11} /> : <Ban size={11} />}
                            {isActive ? "Active" : "Deactivated"}
                          </span>
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditStudent(student)}
                              aria-label={`Edit ${student.full_name}`}
                              title="Edit Student"
                              className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-1.5 text-emerald-800 hover:bg-emerald-100 transition"
                            >
                              <Edit3 size={13} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleResetPassword(student)}
                              title="Reset Password"
                              className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100 hover:text-emerald-800 transition"
                            >
                              <RotateCcw size={13} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleActive(student)}
                              title={isActive ? "Deactivate Account" : "Activate Account"}
                              className={`rounded-lg border p-1.5 transition ${
                                isActive
                                  ? "border-amber-200 text-amber-800 hover:bg-amber-50"
                                  : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                              }`}
                            >
                              {isActive ? <Ban size={13} /> : <CheckCircle2 size={13} />}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(student)}
                              aria-label={`Delete ${student.full_name}`}
                              title="Delete Student"
                              className="rounded-lg border border-red-200 p-1.5 text-red-700 hover:bg-red-50 transition"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Credential Card Modal */}
      {credentialCard && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Student Credentials"
          onClick={() => setCredentialCard(null)}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl border border-emerald-100 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-emerald-800">
                <KeyRound size={22} className="text-amber-600" />
                <h3 className="font-black text-lg text-emerald-950">Student Credentials</h3>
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
                <span className="text-gray-500">Student:</span>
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
                    `IV Connect Student Credentials\nName: ${credentialCard.full_name}\nUsername: ${credentialCard.username}\nPassword: ${credentialCard.password}`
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

      {/* Manual Add Student Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Approved Student"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-xl text-emerald-950">Add Approved Student</h3>
                <p className="text-xs text-gray-500">Directly add a student with instant approval.</p>
              </div>
              <button
                type="button"
                aria-label="Close add student modal"
                onClick={() => setShowAddModal(false)}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddStudent} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.full_name}
                    onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                    placeholder="e.g. John Doe"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Roll Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.roll_no}
                    onChange={(e) => setFormData({ ...formData, roll_no: e.target.value })}
                    placeholder="e.g. CS-2026-001"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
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
                    placeholder="e.g. a-man-govind"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-gray-400">{USERNAME_RULES_SUMMARY}</p>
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                    Batch
                  </label>
                  <input
                    type="text"
                    value={formData.batch}
                    onChange={(e) => setFormData({ ...formData, batch: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Phone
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

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider">
                    Initial Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, password: generateRandomPassword(12) })}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900"
                  >
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPw ? "text" : "password"}
                    required
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 pr-10 text-xs font-mono text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((prev) => !prev)}
                    aria-label={showPw ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-gray-400 hover:text-gray-700"
                  >
                    {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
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
                  {loading ? "Adding..." : "Add & Approve"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Modal */}
      {showBulkModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Bulk Student CSV Import"
          onClick={() => { setShowBulkModal(false); setBulkResult(null); }}
        >
          <div
            className="w-full max-w-2xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-xl text-emerald-950">Bulk Student CSV Import</h3>
                <p className="text-xs text-gray-500">Upload a spreadsheet containing student roster data.</p>
              </div>
              <button
                type="button"
                aria-label="Close bulk import modal"
                onClick={() => { setShowBulkModal(false); setBulkResult(null); }}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gray-50 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-gray-700">
                <FileSpreadsheet size={16} className="text-emerald-700" />
                <span>Need the expected column headers?</span>
              </div>
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50"
              >
                <Download size={13} />
                Download Sample Template
              </button>
            </div>

            <div className="rounded-2xl border-2 border-dashed border-gray-200 p-6 text-center hover:border-emerald-600 transition">
              <input
                id={fileInputId}
                type="file"
                accept=".csv"
                onChange={handleCsvChange}
                className="hidden"
              />
              <label htmlFor={fileInputId} className="cursor-pointer space-y-2 block">
                <Upload size={32} className="mx-auto text-emerald-700" />
                <p className="text-xs font-bold text-gray-700">
                  {csvFile ? `Selected: ${csvFile.name} (${parsedRows.length} valid rows)` : "Click to choose CSV file"}
                </p>
                <p className="text-[11px] text-gray-400">full_name, username, roll_no, gender (optional), department, batch, phone</p>
                <p className="text-[10px] text-emerald-700">{USERNAME_RULES_SUMMARY}</p>
              </label>
            </div>

            {bulkErrors.length > 0 && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle size={15} className="shrink-0 text-red-600" />
                  <span>CSV Validation Issues ({bulkErrors.length})</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5 max-h-28 overflow-y-auto text-[11px]">
                  {bulkErrors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {bulkResult && (
              <div className="rounded-2xl bg-emerald-50 p-4 border border-emerald-200 text-xs space-y-2">
                <p className="font-bold text-emerald-900">Successfully imported {bulkResult.succeededCount} students.</p>
                <button
                  type="button"
                  onClick={handleDownloadBulkCredentials}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-900"
                >
                  <Download size={14} />
                  <span>Download Credentials CSV</span>
                </button>
              </div>
            )}

            <div className="flex gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => { setShowBulkModal(false); setBulkResult(null); }}
                className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-50"
              >
                Close
              </button>
              {!bulkResult && (
                <button
                  type="button"
                  disabled={parsedRows.length === 0 || loading}
                  onClick={handleBulkSubmit}
                  className="flex-1 rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-900 disabled:opacity-50"
                >
                  {loading ? "Importing..." : `Import ${parsedRows.length} Students`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Edit Student Modal */}
      {editingStudent && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Student"
          onClick={() => setEditingStudent(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-gray-100 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-black text-xl text-emerald-950">Edit Student Profile</h3>
                <p className="text-xs text-gray-500 font-mono">@{getProfileUsername(editingStudent)}</p>
              </div>
              <button
                type="button"
                aria-label="Close edit student modal"
                onClick={() => setEditingStudent(null)}
                className="rounded-full p-1 text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Roll Number
                  </label>
                  <input
                    type="text"
                    value={editForm.roll_no}
                    onChange={(e) => setEditForm({ ...editForm, roll_no: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Batch
                  </label>
                  <input
                    type="text"
                    value={editForm.batch}
                    onChange={(e) => setEditForm({ ...editForm, batch: e.target.value })}
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Semester (1-8)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={editForm.semester}
                    onChange={(e) => setEditForm({ ...editForm, semester: e.target.value })}
                    placeholder="e.g. 5"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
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
                    <option value="">Unset</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    placeholder="e.g. +91 9876543210"
                    className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-xs text-gray-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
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
