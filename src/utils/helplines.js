import { supabase, isSupabaseConfigured } from "../lib/supabaseClient";
import { tripConfig } from "../config/tripConfig";

function getRoleTitle(row) {
  const role = String(row.role || "").trim().toLowerCase();
  const coordType = String(row.coordinator_type || "faculty").trim().toLowerCase();
  if (role === "admin") return "Chief Faculty Coordinator";
  if (coordType === "student") return "Student Coordinator";
  return "Faculty Coordinator";
}

function normalizePhoneHref(phone) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

async function getAuthToken() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) return data.session.access_token;
    } catch {
      // Ignore session read failure
    }
  }
  try {
    return localStorage.getItem("iv_auth_token") || "";
  } catch {
    return "";
  }
}

function mapCoordinatorRows(rows) {
  const mapped = [];
  for (const r of rows || []) {
    if (!r?.full_name) continue;
    if (String(r.role || "").toLowerCase() === "admin") continue;
    const rawPhone = String(r.phone || r.emergency_phone || "").trim();
    const cleanPhone = normalizePhoneHref(rawPhone);
    mapped.push({
      id: r.id,
      role: getRoleTitle(r),
      person: r.department ? `${r.full_name} (${r.department})` : r.full_name,
      fullName: r.full_name,
      phone: cleanPhone,
      display: rawPhone,
      department: r.department || "",
      rawRole: String(r.role || "").toLowerCase(),
      coordinatorType: String(r.coordinator_type || "faculty").toLowerCase(),
      isDynamic: true,
    });
  }
  return mapped;
}

/**
 * Fetches registered Chief Faculty, Faculty, and Student Coordinators from
 * GET /api/helplines (with fallback to get_trip_helplines RPC / profiles query)
 * and merges them with static tripConfig.coordinators & tripConfig.helplines.
 */
export async function loadTripHelplines() {
  const staticCoordinators = (tripConfig.coordinators || []).map((c, idx) => {
    const rawPhone = String(c.phone || "").trim();
    return {
      id: `cfg-coord-${idx}-${c.name || "coord"}`,
      role: c.role || "Faculty Coordinator",
      person: c.department ? `${c.name} (${c.department})` : c.name || "Coordinator",
      fullName: c.name || "Coordinator",
      phone: normalizePhoneHref(rawPhone),
      display: rawPhone,
      department: c.department || "",
      isDynamic: false,
    };
  });

  const staticList = (tripConfig.helplines || []).map((h) => ({
    id: `cfg-${h.role}-${h.phone}`,
    role: h.role,
    person: h.person,
    phone: normalizePhoneHref(h.phone),
    display: h.display || h.phone,
    department: "",
    isDynamic: false,
  }));

  let dynamicList = [];

  // 1. Primary: authenticated backend API (works for all roles & bypasses student RLS limits)
  try {
    const token = await getAuthToken();
    const apiBase = import.meta.env.VITE_API_URL
      ? import.meta.env.VITE_API_URL.replace(/\/$/, "")
      : "";
    if (token) {
      const res = await fetch(`${apiBase}/api/helplines`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (Array.isArray(json?.helplines)) {
          dynamicList = mapCoordinatorRows(json.helplines);
        }
      }
    }
  } catch {
    // Fall through to Supabase RPC fallback
  }

  // 2. Fallback: Supabase RPC / profiles query
  if (dynamicList.length === 0 && isSupabaseConfigured && supabase) {
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_trip_helplines");
      let rows = !rpcErr && Array.isArray(rpcData) ? rpcData : null;

      if (!rows) {
        const { data: profData, error: profErr } = await supabase
          .from("profiles")
          .select("*")
          .eq("role", "coordinator")
          .order("full_name", { ascending: true });

        if (!profErr && Array.isArray(profData)) {
          rows = profData.filter(
            (r) =>
              String(r.approval_status || "approved").toLowerCase() === "approved" &&
              r.is_active !== false
          );
        }
      }

      if (Array.isArray(rows)) {
        dynamicList = mapCoordinatorRows(rows);
      }
    } catch {
      // Non-blocking fallback to static tripConfig lists
    }
  }

  // Merge without duplicates by normalized phone or person name
  const seen = new Set();
  const merged = [];
  for (const item of [...dynamicList, ...staticCoordinators, ...staticList]) {
    const key = item.phone || (item.fullName || item.person || "").toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }

  return merged;
}
