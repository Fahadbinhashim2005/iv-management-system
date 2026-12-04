import { createClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { getValidAccessToken, refreshAccessTokenOn401 } from '../lib/authToken';
import {
  normalizeUsername,
  validateUsername,
  toInternalAuthEmail,
  formatDisplayNameFromUsername,
  getProfileUsername,
} from '../../shared/username';

const RAILWAY_PROD_URL = 'https://iv-management-system-production.up.railway.app/api';

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
  : typeof window !== 'undefined' &&
      !window.location.hostname.includes('localhost') &&
      !window.location.hostname.includes('127.0.0.1')
    ? RAILWAY_PROD_URL
    : '/api';

// Temporary throwaway client so Admin creating new student accounts NEVER hijacks Admin's active session
function createNonPersistingSupabaseClient() {
  const url = import.meta.env.VITE_SUPABASE_URL || '';
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

async function request(endpoint, options = {}, retried401 = false) {
  const token = await getValidAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && !retried401) {
    const freshToken = await refreshAccessTokenOn401(token);
    if (freshToken) {
      return request(endpoint, options, true);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('API server returned non-JSON response.');
  }

  // Only clear localStorage tokens on unrecoverable 401 if we are NOT actively signed into Supabase Auth
  if (res.status === 401) {
    let hasSupabaseSession = false;
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.auth.getSession();
      hasSupabaseSession = Boolean(data?.session?.user);
    }
    if (!hasSupabaseSession) {
      localStorage.removeItem('iv_auth_token');
      localStorage.removeItem('iv_user');
    }
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const errorMsg = data?.error || `Request failed with status ${res.status}`;
    throw new Error(errorMsg);
  }

  return data;
}

export const api = {
  // Backend Login Endpoint
  async login(username, password) {
    return await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: normalizeUsername(username), password }),
    });
  },

  // Access Request Gateway
  async signInOrRequest(username, password, role, fullName) {
    const check = validateUsername(username);
    if (!check.valid) {
      throw new Error(check.error);
    }
    const cleanUsername = check.normalized;
    const internalEmail = toInternalAuthEmail(cleanUsername);
    const cleanRole = (role || 'student').toLowerCase();

    // 1. Direct Supabase Integration (Live Database)
    if (isSupabaseConfigured && supabase) {
      try {
        // Step A: Safe pre-login status check via RPC (never leaks PII and never blocked by RLS)
        const { data: rpcStatus, error: rpcErr } = await supabase.rpc('get_account_login_status', {
          lookup_username: cleanUsername,
        });

        if (!rpcErr && rpcStatus?.exists) {
          if (rpcStatus.approval_status === 'pending') {
            return {
              status: 'pending',
              exists: true,
              username: rpcStatus.username || cleanUsername,
              role: rpcStatus.role,
            };
          }
          if (rpcStatus.approval_status === 'rejected') {
            return {
              status: 'rejected',
              exists: true,
              username: rpcStatus.username || cleanUsername,
              role: rpcStatus.role,
            };
          }
          if (rpcStatus.is_active === false && rpcStatus.role !== 'admin') {
            return {
              status: 'inactive',
              exists: true,
              username: rpcStatus.username || cleanUsername,
              role: rpcStatus.role,
            };
          }
          return {
            status: rpcStatus.approval_status || 'approved',
            exists: true,
            username: rpcStatus.username || cleanUsername,
            auth_email: rpcStatus.auth_email || internalEmail,
            role: rpcStatus.role,
          };
        }

        // Step B: Fallback if RPC isn't installed yet or account wasn't in RPC:
        // NEVER overwrite existing users! Try signing in FIRST so auth.uid() is populated!
        if (cleanRole === 'admin') {
          return {
            status: 'approved',
            exists: true,
            username: cleanUsername,
            auth_email: cleanUsername === 'admin' ? 'admin@college.edu' : internalEmail,
            role: 'admin',
          };
        }

        const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
          email: internalEmail,
          password,
        });

        if (!signInErr && signInData?.user && signInData?.session) {
          // User ALREADY exists and password is valid! Now we have auth.uid(), so RLS allows reading own profile!
          const { data: ownProfile } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', signInData.user.id)
            .maybeSingle();

          const status = ownProfile?.approval_status || 'approved';
          const isActive = ownProfile?.is_active !== false;
          const profileRole = (ownProfile?.role || cleanRole).toLowerCase();

          if (profileRole !== 'admin') {
            if (status === 'pending') {
              await supabase.auth.signOut();
              return { status: 'pending', exists: true, username: cleanUsername, role: profileRole };
            }
            if (status === 'rejected') {
              await supabase.auth.signOut();
              return { status: 'rejected', exists: true, username: cleanUsername, role: profileRole };
            }
            if (!isActive) {
              await supabase.auth.signOut();
              return { status: 'inactive', exists: true, username: cleanUsername, role: profileRole };
            }
          }

          const normalizedProfile = ownProfile
            ? { ...ownProfile, username: getProfileUsername(ownProfile) || cleanUsername }
            : {
                id: signInData.user.id,
                username: cleanUsername,
                email: internalEmail,
                role: profileRole,
              };

          return {
            status: 'approved',
            exists: true,
            username: cleanUsername,
            auth_email: internalEmail,
            role: profileRole,
            alreadyAuthenticated: true,
            session: signInData.session,
            user: signInData.user,
            profile: normalizedProfile,
          };
        }

        // Handle "Email not confirmed" -> let login() resolve via backend
        if (signInErr?.message?.toLowerCase().includes('email not confirmed')) {
          return {
            status: 'approved',
            exists: true,
            username: cleanUsername,
            auth_email: internalEmail,
            role: cleanRole,
          };
        }

        // Handle user banned by legacy server.js -> pass through to backend / login check
        if (signInErr?.message?.toLowerCase().includes('banned')) {
          return { status: 'pending', exists: true, username: cleanUsername, role: cleanRole };
        }

        // Step C: Only reach here if signInWithPassword failed ("Invalid login credentials")
        // -> Check if genuinely new signup OR existing user with wrong password
        const derivedName = fullName?.trim() || formatDisplayNameFromUsername(cleanUsername);

        const tempClient = createNonPersistingSupabaseClient() || supabase;
        const { data: authData, error: authErr } = await tempClient.auth.signUp({
          email: internalEmail,
          password,
          options: {
            data: { username: cleanUsername, full_name: derivedName, role: cleanRole },
          },
        });

        // If user already existed in Supabase Auth, they typed the wrong password (or are pending)!
        const alreadyRegistered =
          authErr?.message?.toLowerCase().includes('already registered') ||
          authErr?.message?.toLowerCase().includes('already exists') ||
          (authData?.user && Array.isArray(authData.user.identities) && authData.user.identities.length === 0);

        if (alreadyRegistered) {
          return {
            status: 'wrong_password',
            exists: true,
            error: 'An account with this username already exists, or the password is incorrect.',
          };
        }

        if (authErr) {
          throw new Error(authErr.message);
        }

        const userId = authData?.user?.id;
        if (userId) {
          // Insert pending profile ONLY if not already existing (ignoreDuplicates protects existing approvals!)
          const pendingRow = {
            id: userId,
            username: cleanUsername,
            email: internalEmail,
            full_name: derivedName,
            role: cleanRole,
            approval_status: 'pending',
            is_active: false,
            must_change_password: false,
          };
          const { error: upErr } = await tempClient
            .from('profiles')
            .upsert(pendingRow, { onConflict: 'id', ignoreDuplicates: true });
          if (upErr && String(upErr.message || '').includes('username')) {
            const fallbackRow = { ...pendingRow };
            delete fallbackRow.username;
            await tempClient
              .from('profiles')
              .upsert(fallbackRow, { onConflict: 'id', ignoreDuplicates: true });
          }
        }

        return {
          success: true,
          status: 'request_created',
          username: cleanUsername,
          message: 'Access request submitted! Your account has been sent to the Admin for approval.',
        };
      } catch (err) {
        console.warn('[signInOrRequest Supabase note]:', err.message);
        if (err.message?.toLowerCase().includes('password') || err.message?.toLowerCase().includes('rate limit')) {
          throw err;
        }
      }
    }

    // 2. Try Node Backend API (Railway / localhost)
    try {
      return await request('/auth/sign-in-or-request', {
        method: 'POST',
        body: JSON.stringify({ username: cleanUsername, password, role, full_name: fullName }),
      });
    } catch (apiErr) {
      // If Supabase IS configured, never fabricate an offline local request
      if (isSupabaseConfigured) {
        throw apiErr;
      }

      // 3. Client-Side Offline Fallback (ONLY when Supabase is not configured at all)
      if (cleanRole === 'admin') {
        return { status: 'approved', exists: true, username: cleanUsername, role: 'admin' };
      }

      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const existing = offlineUsers.find((u) => getProfileUsername(u) === cleanUsername);

      if (existing) {
        return {
          status: existing.approval_status || 'approved',
          exists: true,
          username: cleanUsername,
          role: existing.role,
        };
      }

      const derivedName = fullName?.trim() || formatDisplayNameFromUsername(cleanUsername);

      const newUser = {
        id: `demo_${Date.now()}`,
        username: cleanUsername,
        email: internalEmail,
        password,
        full_name: derivedName,
        role: cleanRole,
        approval_status: 'pending',
        is_active: false,
        created_at: new Date().toISOString(),
      };
      offlineUsers.push(newUser);
      localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));

      return {
        success: true,
        status: 'request_created',
        username: cleanUsername,
        message: 'Access request submitted! Your account has been sent to the Admin for approval.',
      };
    }
  },

  // Access Request Approvals (Admin: all roles; Coordinator: students only)
  async getAccessRequests(role, { scope = 'admin' } = {}) {
    const isCoordinatorScope = scope === 'coordinator';
    const effectiveRole = isCoordinatorScope ? 'student' : role;
    const backendListUrl = isCoordinatorScope
      ? '/coordinator/requests'
      : `/admin/users/requests${effectiveRole ? `?role=${encodeURIComponent(effectiveRole)}` : ''}`;

    if (isSupabaseConfigured && supabase) {
      const runReqQuery = (includeCoordType, includeUsername) => {
        const userCol = includeUsername ? 'username, ' : '';
        const cols = includeCoordType
          ? `id, ${userCol}email, full_name, role, coordinator_type, gender, phone, roll_no, department, batch, semester, is_active, approval_status, created_at`
          : `id, ${userCol}email, full_name, role, gender, phone, roll_no, department, batch, semester, is_active, approval_status, created_at`;
        let q = supabase
          .from('profiles')
          .select(cols)
          .eq('approval_status', 'pending')
          .order('created_at', { ascending: false });
        if (effectiveRole) q = q.eq('role', effectiveRole.toLowerCase());
        return q;
      };

      let includeCoordType = true;
      let includeUsername = true;
      let { data, error } = await runReqQuery(includeCoordType, includeUsername);
      if (error && String(error.message || '').includes('coordinator_type')) {
        includeCoordType = false;
        ({ data, error } = await runReqQuery(includeCoordType, includeUsername));
      }
      if (error && String(error.message || '').includes('username')) {
        includeUsername = false;
        ({ data, error } = await runReqQuery(includeCoordType, includeUsername));
      }

      if (!error && Array.isArray(data)) {
        const normalized = data.map((r) => ({ ...r, username: getProfileUsername(r) }));
        if (normalized.length > 0) {
          return { success: true, count: normalized.length, requests: normalized };
        }
      }

      // Try backend API (which works with server token OR supabaseAdmin)
      try {
        const backendRes = await request(backendListUrl);
        if (backendRes?.requests) {
          return {
            ...backendRes,
            requests: backendRes.requests.map((r) => ({ ...r, username: getProfileUsername(r) })),
          };
        }
      } catch (e) {
        console.warn('[getAccessRequests Backend fallback note]:', e.message);
        if (error) {
          throw new Error(error.message || e.message, { cause: e });
        }
      }

      if (error) throw new Error(error.message);
      return {
        success: true,
        count: (data || []).length,
        requests: (data || []).map((r) => ({ ...r, username: getProfileUsername(r) })),
      };
    }

    // Non-Supabase / local dev fallback
    try {
      return await request(backendListUrl);
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      let pending = offlineUsers
        .filter((u) => u.approval_status === 'pending')
        .map((u) => ({ ...u, username: getProfileUsername(u) }));
      if (effectiveRole) {
        pending = pending.filter((u) => u.role?.toLowerCase() === effectiveRole.toLowerCase());
      }
      return { success: true, count: pending.length, requests: pending };
    }
  },

  async _reviewAccessRequest(id, identifier, decision, { scope = 'admin' } = {}) {
    const cleanId = normalizeUsername(identifier);
    const isCoordinatorScope = scope === 'coordinator';
    const isApprove = decision === 'approved';
    const actionSegment = isApprove ? 'approve' : 'reject';
    const backendPath = isCoordinatorScope
      ? `/coordinator/requests/${id}/${actionSegment}`
      : `/admin/users/requests/${id}/${actionSegment}`;

    if (isSupabaseConfigured && supabase) {
      let q = supabase
        .from('profiles')
        .update({ approval_status: decision, is_active: isApprove });

      if (id) {
        q = q.eq('id', id);
      } else if (cleanId) {
        q = q.eq('username', cleanId);
      }
      if (isCoordinatorScope) {
        q = q.eq('role', 'student');
      }

      let { data: updatedRows, error: sbErr } = await q.select();

      // If direct update was blocked for coordinator, try scoped SECURITY DEFINER RPC
      if (isCoordinatorScope && (sbErr || !updatedRows || updatedRows.length === 0) && id) {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('review_student_access_request', {
          target_user_id: id,
          decision,
        });
        if (!rpcErr && rpcRes?.success) {
          updatedRows = [rpcRes];
          sbErr = null;
        }
      }

      // Call backend too (especially to auto-confirm & unban in auth.users if service_role is on server)
      let backendOk = false;
      let backendErr = null;
      try {
        const res = await request(backendPath, {
          method: 'POST',
          body: JSON.stringify({ username: cleanId }),
        });
        backendOk = Boolean(res?.success);
      } catch (e) {
        backendErr = e.message;
      }

      if ((sbErr || !updatedRows || updatedRows.length === 0) && !backendOk) {
        throw new Error(
          sbErr?.message ||
            backendErr ||
            (isApprove
              ? 'Could not save approval to Supabase. Make sure you ran the latest SQL policies.'
              : 'Failed to decline request in database.')
        );
      }

      return {
        success: true,
        message: isApprove ? 'User approved permanently in database.' : 'User request declined.',
      };
    }

    // Non-Supabase dev fallback
    try {
      return await request(backendPath, {
        method: 'POST',
        body: JSON.stringify({ username: cleanId }),
      });
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const found = offlineUsers.find(
        (u) =>
          (u.id === id || (cleanId && getProfileUsername(u) === cleanId)) &&
          (!isCoordinatorScope || String(u.role || 'student').toLowerCase() === 'student')
      );
      if (found) {
        found.approval_status = decision;
        found.is_active = isApprove;
        localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));
      }
      return { success: true, message: isApprove ? 'User approved.' : 'User request declined.' };
    }
  },

  async approveAccessRequest(id, identifier, options = {}) {
    return this._reviewAccessRequest(id, identifier, 'approved', options);
  },

  async rejectAccessRequest(id, identifier, options = {}) {
    return this._reviewAccessRequest(id, identifier, 'rejected', options);
  },

  // Admin User Directory
  async getAdminUsers(role, status = 'approved') {
    if (isSupabaseConfigured && supabase) {
      const runUsersQuery = (includeCoordType, includeUsername) => {
        const userCol = includeUsername ? 'username, ' : '';
        const cols = includeCoordType
          ? `id, ${userCol}email, full_name, role, coordinator_type, gender, phone, roll_no, department, batch, semester, is_active, approval_status, avatar_type, avatar_url, created_at`
          : `id, ${userCol}email, full_name, role, gender, phone, roll_no, department, batch, semester, is_active, approval_status, avatar_type, avatar_url, created_at`;
        let q = supabase.from('profiles').select(cols).order('created_at', { ascending: false });
        if (status && status !== 'all') q = q.eq('approval_status', status);
        if (role) q = q.eq('role', role.toLowerCase());
        return q;
      };

      let includeCoordType = true;
      let includeUsername = true;
      let { data, error } = await runUsersQuery(includeCoordType, includeUsername);
      if (error && String(error.message || '').includes('coordinator_type')) {
        includeCoordType = false;
        ({ data, error } = await runUsersQuery(includeCoordType, includeUsername));
      }
      if (error && String(error.message || '').includes('username')) {
        includeUsername = false;
        ({ data, error } = await runUsersQuery(includeCoordType, includeUsername));
      }
      if (!error && Array.isArray(data) && data.length > 0) {
        const normalized = data.map((u) => ({ ...u, username: getProfileUsername(u) }));
        return { success: true, count: normalized.length, users: normalized };
      }

      // Try Backend API if browser client was blocked or returned empty
      try {
        const params = new URLSearchParams();
        if (role) params.append('role', role);
        if (status) params.append('status', status);
        const queryString = params.toString() ? `?${params.toString()}` : '';
        const backendRes = await request(`/admin/users${queryString}`);
        if (backendRes?.users) {
          return {
            ...backendRes,
            users: backendRes.users.map((u) => ({ ...u, username: getProfileUsername(u) })),
          };
        }
      } catch (e) {
        console.warn('[getAdminUsers Backend note]:', e.message);
        if (error) {
          throw new Error(error.message || e.message, { cause: e });
        }
      }

      if (error) throw new Error(error.message);
      return {
        success: true,
        count: (data || []).length,
        users: (data || []).map((u) => ({ ...u, username: getProfileUsername(u) })),
      };
    }

    // Pure offline fallback
    try {
      const params = new URLSearchParams();
      if (role) params.append('role', role);
      if (status) params.append('status', status);
      const queryString = params.toString() ? `?${params.toString()}` : '';
      return await request(`/admin/users${queryString}`);
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      let fallback = offlineUsers
        .filter((u) => u.approval_status === status)
        .map((u) => ({ ...u, username: getProfileUsername(u) }));
      if (role) fallback = fallback.filter((u) => u.role?.toLowerCase() === role.toLowerCase());
      return { success: true, count: fallback.length, users: fallback };
    }
  },

  // Read-only Approved Students directory (for Coordinator & Admin)
  async getApprovedStudents() {
    if (isSupabaseConfigured && supabase) {
      const runSelect = (includeAllergy, includeUsername, includeCoordType) =>
        supabase
          .from('profiles')
          .select(
            `id, ${includeUsername ? 'username, ' : ''}email, full_name, role, ${
              includeCoordType ? 'coordinator_type, ' : ''
            }gender, phone, roll_no, department, batch, semester, is_active, approval_status, guardian_name, guardian_relation, emergency_phone, blood_group, medical_notes, dietary_preference${
              includeAllergy ? ', food_allergies' : ''
            }, consent_given, consent_at, avatar_type, avatar_url, avatar_style, avatar_seed, created_at`
          )
          .in('role', ['student', 'coordinator'])
          .eq('approval_status', 'approved')
          .order('full_name', { ascending: true });

      let includeAllergy = true;
      let includeUsername = true;
      let includeCoordType = true;
      let { data: profiles, error: pErr } = await runSelect(includeAllergy, includeUsername, includeCoordType);
      if (pErr && String(pErr.message || '').includes('food_allergies')) {
        includeAllergy = false;
        ({ data: profiles, error: pErr } = await runSelect(includeAllergy, includeUsername, includeCoordType));
      }
      if (pErr && String(pErr.message || '').includes('username')) {
        includeUsername = false;
        ({ data: profiles, error: pErr } = await runSelect(includeAllergy, includeUsername, includeCoordType));
      }
      if (pErr && String(pErr.message || '').includes('coordinator_type')) {
        includeCoordType = false;
        ({ data: profiles, error: pErr } = await runSelect(includeAllergy, includeUsername, includeCoordType));
      }

      if (!pErr && Array.isArray(profiles)) {
        const normalized = profiles.map((p) => ({ ...p, username: getProfileUsername(p) }));
        return { success: true, count: normalized.length, students: normalized };
      }

      try {
        const backendRes = await request('/coordinator/students');
        if (backendRes?.students) {
          return {
            ...backendRes,
            students: backendRes.students.map((s) => ({ ...s, username: getProfileUsername(s) })),
          };
        }
      } catch (e) {
        console.warn('[getApprovedStudents Backend note]:', e.message);
      }

      return { success: true, count: 0, students: [] };
    }

    try {
      return await request('/coordinator/students');
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const fallback = offlineUsers
        .filter(
          (u) =>
            ['student', 'coordinator'].includes(String(u.role || '').toLowerCase()) &&
            (u.approval_status || 'approved') === 'approved'
        )
        .map((u) => ({ ...u, username: getProfileUsername(u) }));
      return { success: true, count: fallback.length, students: fallback };
    }
  },

  async createAdminUser(userData) {
    const check = validateUsername(userData.username);
    if (!check.valid) {
      throw new Error(check.error);
    }
    const username = check.normalized;
    const email = toInternalAuthEmail(username);
    const cleanPayload = { ...userData, username };

    if (isSupabaseConfigured) {
      // Prefer Backend API first (so service_role can create confirmed auth user cleanly)
      try {
        return await request('/admin/users', {
          method: 'POST',
          body: JSON.stringify(cleanPayload),
        });
      } catch (backendErr) {
        // Fallback: Use a NON-PERSISTING Supabase client so Admin's own session is NEVER overwritten!
        const tempClient = createNonPersistingSupabaseClient();
        if (!tempClient || !supabase) throw backendErr;

        const details = userData.details || {};
        const { data: authData, error: signUpErr } = await tempClient.auth.signUp({
          email,
          password: userData.password,
          options: {
            data: { username, full_name: userData.full_name, role: userData.role },
          },
        });

        if (signUpErr) throw new Error(signUpErr.message, { cause: backendErr });
        const userId = authData?.user?.id;
        if (!userId) throw new Error('Failed to register user in Supabase Auth.', { cause: backendErr });

        const profileRow = {
          id: userId,
          username,
          email,
          full_name: userData.full_name,
          role: userData.role,
          coordinator_type:
            userData.role === 'coordinator' ? userData.coordinator_type || 'faculty' : null,
          gender: userData.gender || null,
          phone: userData.phone || null,
          roll_no: details.roll_no || null,
          department: details.department || 'Computer Science & Engineering',
          batch: details.batch || '2023-27',
          semester: details.semester ? Number(details.semester) : null,
          approval_status: 'approved',
          is_active: true,
          must_change_password: false,
        };

        let { error: profErr } = await supabase.from('profiles').upsert(profileRow);
        if (profErr && String(profErr.message || '').includes('coordinator_type')) {
          const rest = { ...profileRow };
          delete rest.coordinator_type;
          ({ error: profErr } = await supabase.from('profiles').upsert(rest));
        }
        if (profErr && String(profErr.message || '').includes('username')) {
          const rest = { ...profileRow };
          delete rest.username;
          ({ error: profErr } = await supabase.from('profiles').upsert(rest));
        }

        if (profErr) {
          throw new Error(`Created auth user, but profile save failed: ${profErr.message}`, { cause: backendErr });
        }

        return {
          success: true,
          user: { ...cleanPayload, id: userId, username, initial_password: userData.password },
        };
      }
    }

    try {
      return await request('/admin/users', {
        method: 'POST',
        body: JSON.stringify(cleanPayload),
      });
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const newUser = {
        id: `demo_${Date.now()}`,
        ...cleanPayload,
        email,
        approval_status: 'approved',
        is_active: true,
      };
      offlineUsers.push(newUser);
      localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));
      return { success: true, user: newUser };
    }
  },

  async bulkCreateAdminUsers(users) {
    const cleanUsers = (users || []).map((u) => ({
      ...u,
      username: normalizeUsername(u.username),
    }));

    if (isSupabaseConfigured) {
      return await request('/admin/users/bulk', {
        method: 'POST',
        body: JSON.stringify({ users: cleanUsers }),
      });
    }

    try {
      return await request('/admin/users/bulk', {
        method: 'POST',
        body: JSON.stringify({ users: cleanUsers }),
      });
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const added = [];
      for (const u of cleanUsers) {
        const created = {
          id: `demo_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          username: u.username,
          email: toInternalAuthEmail(u.username),
          full_name: u.full_name,
          role: u.role || 'student',
          approval_status: 'approved',
          is_active: true,
          temporary_password: u.temporary_password || 'Password123!',
        };
        offlineUsers.push(created);
        added.push(created);
      }
      localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));
      return { success: true, succeededCount: added.length, users: added };
    }
  },

  async updateAdminUser(id, updates) {
    if (isSupabaseConfigured && supabase) {
      let { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', id)
        .select('id');
      if (error && String(error.message || '').includes('coordinator_type')) {
        const rest = { ...updates };
        delete rest.coordinator_type;
        ({ data, error } = await supabase
          .from('profiles')
          .update(rest)
          .eq('id', id)
          .select('id'));
      }
      if (!error && Array.isArray(data) && data.length > 0) {
        return { success: true };
      }
      try {
        return await request(`/admin/users/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
      } catch (backendErr) {
        throw new Error(error?.message || backendErr?.message || 'Failed to update user.', {
          cause: backendErr,
        });
      }
    }

    try {
      return await request(`/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
    } catch {
      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const found = offlineUsers.find((u) => u.id === id);
      if (found) {
        Object.assign(found, updates);
        localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));
      }
      return { success: true };
    }
  },

  async resetUserPassword(id, password) {
    return await request(`/admin/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  async deleteAdminUser(id) {
    if (isSupabaseConfigured) {
      try {
        return await request(`/admin/users/${id}`, { method: 'DELETE' });
      } catch (e) {
        if (supabase) {
          const { error } = await supabase.from('profiles').delete().eq('id', id);
          if (error) throw new Error(error.message, { cause: e });
          return { success: true };
        }
        throw e;
      }
    }

    try {
      return await request(`/admin/users/${id}`, { method: 'DELETE' });
    } catch {
      let offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      offlineUsers = offlineUsers.filter((u) => u.id !== id);
      localStorage.setItem('iv_demo_users', JSON.stringify(offlineUsers));
      return { success: true };
    }
  },

  // Operational items
  async getVisits() {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.from('industrial_visits').select('*');
      if (data && data.length > 0) return data;
    }
    const res = await request('/visits').catch(() => null);
    return res?.visits || [];
  },

  async createVisit(visitData) {
    return await request('/visits', {
      method: 'POST',
      body: JSON.stringify(visitData),
    });
  },

  async getParticipants() {
    return await request('/participants').catch(() => ({ participants: [] }));
  },

  async updateParticipantStatus(id, status) {
    return await request(`/participants/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  async getAttendance() {
    return await request('/attendance').catch(() => ({ records: [] }));
  },

  async recordCheckIn(checkpoint, rollNo, studentId, method) {
    return await request('/attendance/check-in', {
      method: 'POST',
      body: JSON.stringify({ checkpoint, rollNo, studentId, method }),
    });
  },

  async getAnnouncements() {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.from('announcements').select('*');
      if (data && data.length > 0) return data;
    }
    const res = await request('/announcements').catch(() => null);
    return res?.announcements || [];
  },

  async broadcastAnnouncement(announcement) {
    return await request('/announcements', {
      method: 'POST',
      body: JSON.stringify(announcement),
    });
  },

  async getLogistics() {
    const res = await request('/logistics').catch(() => null);
    return res?.logistics || null;
  },
};

export default api;
