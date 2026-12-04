/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { isTokenExpired } from '../lib/authToken';
import { api } from '../services/api';
import {
  validateUsername,
  toInternalAuthEmail,
  formatDisplayNameFromUsername,
  getProfileUsername,
} from '../../shared/username';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  // Retrieve full profile from public.profiles
  const loadProfile = useCallback(async (userId, authUser) => {
    if (!supabase || !userId) return null;

    try {
      let { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      // Fallback lookup by email if ID mismatch occurred from an older seed
      if ((!data || error) && authUser?.email) {
        const byEmail = await supabase
          .from('profiles')
          .select('*')
          .eq('email', authUser.email.toLowerCase())
          .maybeSingle();
        if (byEmail.data) {
          data = byEmail.data;
          error = null;
        }
      }

      if (error) {
        console.warn('[AuthContext] Error fetching profile:', error.message);
      }

      if (!data) {
        // Profile missing or RLS blocked despite valid auth user — auto-construct safe profile so user is never falsely locked out
        const appRole = authUser?.app_metadata?.role || authUser?.user_metadata?.role || 'student';
        const derivedUsername = getProfileUsername(authUser);
        const derivedName =
          authUser?.user_metadata?.full_name ||
          formatDisplayNameFromUsername(derivedUsername);

        // Attempt background heal so database row is synced
        try {
          const healRow = {
            id: userId,
            username: derivedUsername || undefined,
            email: authUser?.email,
            full_name: derivedName,
            role: appRole,
            approval_status: 'approved',
            is_active: true,
          };
          supabase
            .from('profiles')
            .upsert(healRow)
            .then(() => { });
        } catch {
          // Ignore non-blocking profile heal failure
        }

        return {
          id: userId,
          username: derivedUsername,
          email: authUser?.email,
          full_name: derivedName,
          role: appRole,
          approval_status: 'approved',
          is_active: true,
          must_change_password: false,
        };
      }

      const normalizedRole = String(data.role || 'student').toLowerCase();

      // Enforce approval & activation for students and coordinators
      if (normalizedRole !== 'admin') {
        if (data.approval_status === 'pending') {
          setAuthError(
            'Your access request is currently pending Admin approval. You will be able to log in as soon as the administrator approves your request.'
          );
          await supabase.auth.signOut();
          setProfile(null);
          setSession(null);
          setUser(null);
          return null;
        }

        if (data.approval_status === 'rejected') {
          setAuthError('Your access request was declined by the administrator.');
          await supabase.auth.signOut();
          setProfile(null);
          setSession(null);
          setUser(null);
          return null;
        }

        if (data.is_active === false) {
          setAuthError('Your account has been deactivated. Please contact your administrator.');
          await supabase.auth.signOut();
          setProfile(null);
          setSession(null);
          setUser(null);
          return null;
        }
      }

      const resolved = {
        ...data,
        username: getProfileUsername(data) || getProfileUsername(authUser),
        role: normalizedRole,
      };
      localStorage.setItem('iv_user', JSON.stringify(resolved));
      return resolved;
    } catch (err) {
      console.warn('[AuthContext] Error loading user profile:', err);
      return null;
    }
  }, []);

  // Initial session hydration & auth listener
  useEffect(() => {
    let mounted = true;

    const restoreFallbackSession = () => {
      const storedUser = localStorage.getItem('iv_user');
      const storedToken = localStorage.getItem('iv_auth_token');
      if (storedUser && storedToken) {
        try {
          const parsed = JSON.parse(storedUser);
          if (isSupabaseConfigured && storedToken.startsWith('demo_token_')) {
            localStorage.removeItem('iv_auth_token');
            localStorage.removeItem('iv_user');
            return false;
          }
          if (storedToken.startsWith('ivsrv.')) {
            if (isTokenExpired(storedToken, 5_000)) {
              localStorage.removeItem('iv_auth_token');
              localStorage.removeItem('iv_user');
              return false;
            }
          } else if (storedToken.split('.').length === 3 && isTokenExpired(storedToken, 5_000)) {
            localStorage.removeItem('iv_auth_token');
            return false;
          }

          if (storedToken.startsWith('ivsrv.') || !isTokenExpired(storedToken, 5_000) || !isSupabaseConfigured) {
            setProfile({ ...parsed, username: getProfileUsername(parsed) });
            setUser({
              id: parsed.id,
              username: getProfileUsername(parsed),
              email: parsed.email,
              user_metadata: { username: getProfileUsername(parsed), full_name: parsed.full_name },
            });
            setSession({ access_token: storedToken });
            return true;
          }
        } catch (e) {
          console.warn('Error reading stored session:', e);
        }
      }
      return false;
    };

    if (!isSupabaseConfigured || !supabase) {
      Promise.resolve().then(() => {
        if (!mounted) return;
        restoreFallbackSession();
        setLoading(false);
      });
      return () => {
        mounted = false;
      };
    }

    let initialHydrationDone = false;

    supabase.auth
      .getSession()
      .then(async ({ data: { session: initialSession } }) => {
        if (!mounted) return;

        let activeSession = initialSession;
        if (activeSession?.access_token && isTokenExpired(activeSession.access_token, 60_000)) {
          const { data: refreshed } = await supabase.auth.refreshSession().catch(() => ({ data: null }));
          if (refreshed?.session?.user) {
            activeSession = refreshed.session;
          } else {
            activeSession = null;
          }
        }

        if (activeSession?.user) {
          setSession(activeSession);
          setUser(activeSession.user);
          if (activeSession.access_token) {
            localStorage.setItem('iv_auth_token', activeSession.access_token);
          }
          const userProfile = await loadProfile(activeSession.user.id, activeSession.user);
          if (mounted && userProfile) {
            setProfile(userProfile);
          }
        } else {
          // Restore signed server/admin fallback session across page refreshes
          restoreFallbackSession();
        }
        initialHydrationDone = true;
        if (mounted) setLoading(false);
      })
      .catch((err) => {
        console.warn('[AuthContext] Session retrieval error:', err);
        if (mounted) {
          restoreFallbackSession();
          initialHydrationDone = true;
          setLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, currentSession) => {
      if (!mounted) return;

      // Let getSession() finish initial hydration + loadProfile before clearing loading
      if (event === 'INITIAL_SESSION') {
        return;
      }

      if (event === 'SIGNED_OUT') {
        localStorage.removeItem('iv_auth_token');
        localStorage.removeItem('iv_user');
        setSession(null);
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      if (currentSession?.user) {
        setSession(currentSession);
        setUser(currentSession.user);
        // Keep token fresh whenever Supabase auto-refreshes after 1 hour
        if (currentSession.access_token) {
          localStorage.setItem('iv_auth_token', currentSession.access_token);
        }
        if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
          const userProfile = await loadProfile(currentSession.user.id, currentSession.user);
          if (mounted && userProfile) {
            setProfile(userProfile);
          }
        }
      }

      if (mounted && initialHydrationDone) setLoading(false);
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, [loadProfile]);

  // Sign in using username -> Supabase Auth (with Railway backend fallback)
  const login = async (username, password, preloadedAuth = null) => {
    setAuthError(null);
    const check = validateUsername(username);
    if (!check.valid) {
      throw new Error(check.error);
    }
    const cleanUsername = check.normalized;
    const authEmail =
      preloadedAuth?.auth_email ||
      (cleanUsername === 'admin' ? 'admin@college.edu' : toInternalAuthEmail(cleanUsername));

    // If signInOrRequest already authenticated and loaded the profile, avoid duplicate round-trip
    if (preloadedAuth?.alreadyAuthenticated && preloadedAuth.profile && preloadedAuth.session) {
      const normalizedProf = {
        ...preloadedAuth.profile,
        username: getProfileUsername(preloadedAuth.profile) || cleanUsername,
        role: String(preloadedAuth.profile.role).toLowerCase(),
      };
      setSession(preloadedAuth.session);
      setUser(preloadedAuth.user);
      setProfile(normalizedProf);
      if (preloadedAuth.session.access_token) {
        localStorage.setItem('iv_auth_token', preloadedAuth.session.access_token);
        localStorage.setItem('iv_user', JSON.stringify(normalizedProf));
      }
      return { user: preloadedAuth.user, profile: normalizedProf };
    }

    // 1. Live Supabase Auth
    if (isSupabaseConfigured && supabase) {
      try {
        let { data, error } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password,
        });

        // If admin wasn't migrated with admin@college.edu, also check internal domain
        if (error && cleanUsername === 'admin' && authEmail === 'admin@college.edu') {
          const alt = await supabase.auth.signInWithPassword({
            email: toInternalAuthEmail('admin'),
            password,
          });
          if (!alt.error && alt.data?.user) {
            data = alt.data;
            error = null;
          }
        }

        if (!error && data?.user) {
          const userProfile = await loadProfile(data.user.id, data.user);
          if (!userProfile) {
            throw new Error(
              'Your access request is currently pending Admin approval, or your profile could not be verified.'
            );
          }

          setSession(data.session);
          setUser(data.user);
          setProfile(userProfile);

          if (data.session?.access_token) {
            localStorage.setItem('iv_auth_token', data.session.access_token);
            localStorage.setItem('iv_user', JSON.stringify(userProfile));
          }

          return { user: data.user, profile: userProfile };
        } else if (error) {
          if (error.message?.toLowerCase().includes('email not confirmed')) {
            console.warn('[AuthContext] Email not confirmed yet. Checking backend auto-confirm...');
          } else if (!error.message.includes('fetch')) {
            setAuthError(error.message);
            throw error;
          }
        }
      } catch (err) {
        if (err.message?.toLowerCase().includes('email not confirmed')) {
          console.warn('[AuthContext] Catch: Email not confirmed. Trying backend...');
        } else if (
          err.message &&
          (err.message.includes('pending Admin approval') ||
            err.message.includes('declined') ||
            err.message.includes('deactivated'))
        ) {
          setAuthError(err.message);
          throw err;
        } else if (err.message && !err.message.includes('fetch')) {
          setAuthError(err.message);
          throw err;
        }
      }
    }

    // 2. Try Railway Backend API Authentication
    try {
      const backendRes = await api.login(cleanUsername, password);
      if (backendRes?.token && backendRes?.user) {
        // Hydrate Supabase client if Railway returned a real Supabase session!
        if (isSupabaseConfigured && supabase && backendRes.session?.access_token && backendRes.session?.refresh_token) {
          await supabase.auth.setSession({
            access_token: backendRes.session.access_token,
            refresh_token: backendRes.session.refresh_token,
          });
        }

        const loggedUser = {
          ...backendRes.user,
          username: getProfileUsername(backendRes.user) || cleanUsername,
          full_name: backendRes.user.full_name || backendRes.user.name || formatDisplayNameFromUsername(cleanUsername),
          role: String(backendRes.user.role || 'student').toLowerCase(),
          approval_status: backendRes.user.approval_status || 'approved',
          is_active: backendRes.user.is_active !== false,
          must_change_password: Boolean(backendRes.user.must_change_password),
        };

        setSession(backendRes.session || { access_token: backendRes.token, user: loggedUser });
        setUser(loggedUser);
        setProfile(loggedUser);
        localStorage.setItem('iv_auth_token', backendRes.token);
        localStorage.setItem('iv_user', JSON.stringify(loggedUser));
        return { user: loggedUser, profile: loggedUser };
      }
    } catch (bErr) {
      if (
        bErr.message &&
        (bErr.message.includes('pending Admin approval') ||
          bErr.message.includes('declined') ||
          bErr.message.includes('deactivated') ||
          bErr.message.includes('Invalid'))
      ) {
        setAuthError(bErr.message);
        throw bErr;
      }
    }

    // 3. Offline Dev Mode Fallbacks (ONLY when Supabase isn't configured and explicit dev env password set)
    if (!isSupabaseConfigured) {
      const adminPassword = import.meta.env.VITE_ADMIN_FALLBACK_PASSWORD || '';
      if (adminPassword && cleanUsername === 'admin' && password === adminPassword) {
        const adminProfile = {
          id: 'usr_admin_01',
          username: 'admin',
          email: toInternalAuthEmail('admin'),
          full_name: 'Chief Administrator',
          role: 'admin',
          approval_status: 'approved',
          is_active: true,
          must_change_password: false,
        };
        const adminUser = {
          id: 'usr_admin_01',
          username: 'admin',
          email: adminProfile.email,
          user_metadata: { username: 'admin', full_name: 'Chief Administrator' },
        };
        setSession({ access_token: 'demo_token_admin', user: adminUser });
        setUser(adminUser);
        setProfile(adminProfile);
        localStorage.setItem('iv_auth_token', 'demo_token_admin');
        localStorage.setItem('iv_user', JSON.stringify(adminProfile));
        return { user: adminUser, profile: adminProfile };
      }

      const offlineUsers = JSON.parse(localStorage.getItem('iv_demo_users') || '[]');
      const found = offlineUsers.find((u) => getProfileUsername(u) === cleanUsername);

      if (found) {
        if (found.approval_status === 'pending') {
          throw new Error(
            'Your access request is currently pending Admin approval. You will be able to log in once approved.'
          );
        }
        if (found.approval_status === 'rejected') {
          throw new Error('Your access request was declined by the administrator.');
        }
        if (found.password && found.password !== password) {
          throw new Error('Invalid credentials. Password does not match.');
        }

        const normalizedFound = {
          ...found,
          username: getProfileUsername(found) || cleanUsername,
        };
        const userObj = {
          id: normalizedFound.id,
          username: normalizedFound.username,
          email: normalizedFound.email,
          user_metadata: {
            username: normalizedFound.username,
            full_name: normalizedFound.full_name || normalizedFound.name,
          },
        };
        setSession({ access_token: `demo_token_${normalizedFound.id}`, user: userObj });
        setUser(userObj);
        setProfile(normalizedFound);
        localStorage.setItem('iv_auth_token', `demo_token_${normalizedFound.id}`);
        localStorage.setItem('iv_user', JSON.stringify(normalizedFound));
        return { user: userObj, profile: normalizedFound };
      }
    }

    throw new Error(
      'Invalid credentials. Please verify your username and password, or contact your administrator.'
    );
  };

  const logout = async () => {
    localStorage.removeItem('iv_auth_token');
    localStorage.removeItem('iv_user');
    setProfile(null);
    setUser(null);
    setSession(null);
    setAuthError(null);

    if (supabase) {
      await supabase.auth.signOut().catch(() => { });
    }
  };

    const changePassword = async (newPassword, currentPassword = null) => {
      const token = session?.access_token || localStorage.getItem('iv_auth_token');
      const apiBase = import.meta.env.VITE_API_URL
        ? import.meta.env.VITE_API_URL.replace(/\/$/, '')
        : '';

      if (currentPassword !== null && currentPassword !== undefined) {
        const res = await fetch(`${apiBase}/api/auth/change-password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to update password.');
        }
        setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
        return { success: true, message: data.message };
      }

      if (!supabase) {
        setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
        return { success: true };
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;

      try {
          await fetch(`${apiBase}/api/auth/password-changed`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          });
        } catch (err) {
          console.warn('[AuthContext] Backend password-changed notification notice:', err);
        }

        setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
        return { success: true };
      };

      const refreshProfile = async () => {
        if (user?.id && supabase) {
          const refreshed = await loadProfile(user.id, user);
          if (refreshed) setProfile(refreshed);
          return refreshed;
        }
        return profile;
      };

      const value = {
        session,
        user,
        profile,
        loading,
        authError,
        setAuthError,
        login,
        logout,
        changePassword,
        refreshProfile,
        isConfigured: isSupabaseConfigured,
      };

      return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
    }

    export function useAuth() {
      const context = useContext(AuthContext);
      if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
      }
      return context;
    }
