import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import dotenv from 'dotenv';
import { pathToFileURL } from 'node:url';
import {
  requireAuth,
  requireRole,
  supabaseAdmin,
  supabasePublic,
  isSupabaseConfiguredOnServer,
  issueServerToken,
} from './middleware/auth.js';
import adminUsersRouter from './routes/adminUsers.js';
import attendanceRouter from './routes/attendance.js';
import announcementsRouter from './routes/announcements.js';
import roomsRouter from './routes/rooms.js';
import pushRouter from './routes/push.js';
import transportRouter from './routes/transport.js';
import { isPushConfigured } from './services/pushService.js';
import {
  normalizeUsername,
  validateUsername,
  toInternalAuthEmail,
  formatDisplayNameFromUsername,
  getProfileUsername,
} from '../shared/username.js';

dotenv.config();

/**
 * Validate required environment variables before booting the server.
 * Refuses to start with insecure/missing secrets or DB configuration.
 */
export function validateServerStartupEnv(env = process.env) {
  const missing = [];
  if (!String(env.JWT_SECRET || '').trim()) {
    missing.push('JWT_SECRET');
  }
  if (!String(env.ADMIN_INITIAL_PASSWORD || '').trim()) {
    missing.push('ADMIN_INITIAL_PASSWORD');
  }
  const hasUrl = Boolean(String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim());
  if (!hasUrl) {
    missing.push('SUPABASE_URL');
  }
  if (!String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required server environment variable(s): ${missing.join(', ')}. Refusing to start.`
    );
  }
}

/**
 * Build an origin checker that strictly allows configured production origin(s)
 * and rejects wildcard '*' or arbitrary *.vercel.app sites.
 */
export function createCorsOriginChecker(env = process.env) {
  const isProd = env.NODE_ENV === 'production';
  const configured = String(env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o && o !== '*');

  const allowedOrigins = configured.length > 0 ? configured : ['https://ivconnect.vercel.app'];

  return (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    if (allowedOrigins.includes(cleanOrigin)) {
      return callback(null, true);
    }
    if (
      !isProd &&
      (cleanOrigin.startsWith('http://localhost:') || cleanOrigin.startsWith('http://127.0.0.1:'))
    ) {
      return callback(null, true);
    }
    const err = new Error('Origin not allowed by CORS');
    err.statusCode = 403;
    return callback(err);
  };
}

/**
 * Paginated lookup across all Supabase Auth users (handles >50 users cleanly).
 */
async function findAuthUserByEmail(adminClient, targetEmail) {
  const clean = targetEmail.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const users = data?.users || [];
    const match = users.find((u) => u.email?.toLowerCase() === clean);
    if (match) return match;
    if (users.length < perPage) break;
  }
  return null;
}

/**
 * Resolve profile by username (or internal/legacy email fallback) gracefully.
 */
async function findProfileByUsername(adminClient, rawUsername) {
  const clean = normalizeUsername(rawUsername);
  if (!clean) return null;

  const { data: byUsername, error: uErr } = await adminClient
    .from('profiles')
    .select('*')
    .eq('username', clean)
    .maybeSingle();

  if (!uErr && byUsername) return byUsername;

  const candidateEmails =
    clean === 'admin'
      ? ['admin@college.edu', toInternalAuthEmail('admin')]
      : [toInternalAuthEmail(clean)];

  if (clean.includes('@')) {
    candidateEmails.unshift(clean);
  }

  for (const em of candidateEmails) {
    const { data: byEmail } = await adminClient
      .from('profiles')
      .select('*')
      .eq('email', em)
      .maybeSingle();
    if (byEmail) return byEmail;
  }

  return null;
}

/**
 * Resolve or provision a real UUID Supabase user/profile for bootstrap Chief Admin.
 * Never returns synthetic non-UUID ids like 'usr_admin_01'.
 */
async function resolveOrProvisionBootstrapAdmin(adminClient, identifier, password) {
  const cleanUsername = normalizeUsername(identifier) === 'admin@college.edu' ? 'admin' : normalizeUsername(identifier);
  const existingProfile = await findProfileByUsername(adminClient, cleanUsername);

  if (existingProfile?.id) {
    return {
      ...existingProfile,
      username: getProfileUsername(existingProfile) || 'admin',
    };
  }

  const internalEmail = toInternalAuthEmail(cleanUsername);
  let authUser =
    (await findAuthUserByEmail(adminClient, internalEmail)) ||
    (cleanUsername === 'admin' ? await findAuthUserByEmail(adminClient, 'admin@college.edu') : null);

  if (!authUser) {
    const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      app_metadata: { role: 'admin' },
      user_metadata: { username: cleanUsername, full_name: 'Chief Administrator', role: 'admin' },
    });
    if (createErr) throw createErr;
    authUser = createdAuth.user;
  }

  const payload = {
    id: authUser.id,
    username: cleanUsername,
    email: authUser.email || internalEmail,
    full_name: 'Chief Administrator',
    role: 'admin',
    approval_status: 'approved',
    is_active: true,
    must_change_password: false,
  };

  let { data: upserted, error: upsertErr } = await adminClient
    .from('profiles')
    .upsert(payload)
    .select('*')
    .single();

  if (upsertErr && String(upsertErr.message || '').includes('username')) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.username;
    ({ data: upserted, error: upsertErr } = await adminClient
      .from('profiles')
      .upsert(fallbackPayload)
      .select('*')
      .single());
  }

  if (upsertErr) throw upsertErr;
  return {
    ...upserted,
    username: getProfileUsername(upserted) || cleanUsername,
  };
}

export function createApp({ env = process.env } = {}) {
  const app = express();

  // Behind Railway/Vercel reverse proxy so req.ip reflects caller IP
  app.set('trust proxy', 1);

  // 1. Security HTTP Headers
  app.use(helmet());

  // 2. Strict CORS Policy
  app.use(
    cors({
      origin: createCorsOriginChecker(env),
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })
  );

  // 3. Body parser
  app.use(express.json());

  // 4. Rate Limiting (shared campus/hotel NAT safe + per-account brute-force throttle)
  const authIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts from this network. Please try again later.' },
  });

  const authAccountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const rawAcct = normalizeUsername(req.body?.username || req.body?.email || '');
      return rawAcct ? `acct:${rawAcct}` : ipKeyGenerator(req.ip || '');
    },
    message: { error: 'Too many sign-in attempts for this account. Please wait 15 minutes.' },
  });

  const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many administrative requests. Please slow down.' },
  });

  // ---------------------------------------------------------------------------
  // Core System & Health Endpoints
  // ---------------------------------------------------------------------------
  app.get('/', (req, res) => {
    res.json({
      service: 'IV Connect Core API',
      status: 'online',
      version: '2.3.0',
      supabaseAdminReady: Boolean(supabaseAdmin),
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      status: 'online',
      service: 'IV Connect Core API',
      version: '2.3.0',
      supabaseAdminReady: Boolean(supabaseAdmin),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      status: 'online',
      service: 'IV Connect Core API',
      version: '2.3.0',
      supabaseAdminReady: Boolean(supabaseAdmin),
      pushConfigured: isPushConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  // ---------------------------------------------------------------------------
  // Self-Registration / Access Request & Sign-in Gateway
  // ---------------------------------------------------------------------------
  app.post('/api/auth/sign-in-or-request', authIpLimiter, authAccountLimiter, async (req, res) => {
    try {
      const { username, password, role, full_name } = req.body || {};
      const check = validateUsername(username);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }

      const normalizedUsername = check.normalized;
      const internalEmail = toInternalAuthEmail(normalizedUsername);
      const normalizedRole = (role || 'student').toLowerCase();

      if (!['student', 'coordinator', 'admin'].includes(normalizedRole)) {
        return res.status(400).json({ error: 'Invalid role selection.' });
      }

      if (!supabaseAdmin) {
        return res.status(503).json({
          error: 'Backend requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY configuration.',
        });
      }

      const profile = await findProfileByUsername(supabaseAdmin, normalizedUsername);

      if (profile) {
        if (profile.approval_status === 'pending') {
          return res.json({
            status: 'pending',
            exists: true,
            username: getProfileUsername(profile) || normalizedUsername,
            role: profile.role,
            message:
              'Your access request is currently pending Admin approval. You will be able to log in once the administrator approves your request.',
          });
        }
        if (profile.approval_status === 'rejected') {
          return res.status(403).json({
            status: 'rejected',
            exists: true,
            username: getProfileUsername(profile) || normalizedUsername,
            error: 'Your access request was declined by the administrator.',
          });
        }
        if (profile.is_active === false && String(profile.role).toLowerCase() !== 'admin') {
          return res.status(403).json({
            status: 'inactive',
            exists: true,
            username: getProfileUsername(profile) || normalizedUsername,
            error: 'Your account has been deactivated by the administrator.',
          });
        }

        try {
          await supabaseAdmin.auth.admin.updateUserById(profile.id, {
            email_confirm: true,
            ban_duration: 'none',
          });
        } catch {
          // Ignore non-fatal auth confirm note
        }

        return res.json({
          status: 'approved',
          exists: true,
          username: getProfileUsername(profile) || normalizedUsername,
          role: profile.role,
          message: 'Account is approved. Please sign in.',
        });
      }

      if (!password || password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }

      if (normalizedRole === 'admin') {
        return res.status(403).json({
          error: 'Administrator accounts cannot self-register. Please sign in with approved admin credentials.',
        });
      }

      const derivedName = full_name?.trim() || formatDisplayNameFromUsername(normalizedUsername);

      let authUserId = null;
      const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email: internalEmail,
        password,
        email_confirm: true,
        app_metadata: { role: normalizedRole },
        user_metadata: { username: normalizedUsername, full_name: derivedName, role: normalizedRole },
      });

      if (authErr) {
        const existingAuthUser = await findAuthUserByEmail(supabaseAdmin, internalEmail);
        if (existingAuthUser) {
          authUserId = existingAuthUser.id;
          await supabaseAdmin.auth.admin.updateUserById(authUserId, {
            email_confirm: true,
            ban_duration: 'none',
          });
        } else {
          return res.status(400).json({ error: authErr.message });
        }
      } else {
        authUserId = authData.user.id;
      }

      const profileInsert = {
        id: authUserId,
        username: normalizedUsername,
        email: internalEmail,
        full_name: derivedName,
        role: normalizedRole,
        approval_status: 'pending',
        is_active: false,
        must_change_password: false,
      };

      let { error: pErr } = await supabaseAdmin
        .from('profiles')
        .upsert(profileInsert, { onConflict: 'id', ignoreDuplicates: true });

      if (pErr && String(pErr.message || '').includes('username')) {
        const fallbackInsert = { ...profileInsert };
        delete fallbackInsert.username;
        ({ error: pErr } = await supabaseAdmin
          .from('profiles')
          .upsert(fallbackInsert, { onConflict: 'id', ignoreDuplicates: true }));
      }

      if (pErr) {
        console.warn('[sign-in-or-request profile insert note]:', pErr.message);
      }

      await supabaseAdmin.from('audit_logs').insert({
        action: 'SUBMIT_ACCESS_REQUEST',
        resource_type: 'user',
        resource_id: authUserId,
        details: { username: normalizedUsername, role: normalizedRole, full_name: derivedName },
      });

      return res.status(201).json({
        success: true,
        status: 'request_created',
        username: normalizedUsername,
        message:
          'Access request submitted! Your account has been sent to the Admin for approval. Once approved, you can log in directly with this password.',
      });
    } catch (err) {
      console.error('[sign-in-or-request error]:', err);
      return res.status(500).json({ error: 'Server error processing request.' });
    }
  });

  /**
   * POST /api/auth/login
   * Unified username sign-in endpoint with real password verification
   */
  app.post('/api/auth/login', authIpLimiter, authAccountLimiter, async (req, res) => {
    try {
      const { username, password } = req.body || {};
      if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }
      const check = validateUsername(username);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      const cleanUsername = check.normalized;

      if (!isSupabaseConfiguredOnServer || !supabasePublic || !supabaseAdmin) {
        return res.status(503).json({
          error: 'Authentication service is not configured. Missing Supabase credentials.',
        });
      }

      const existingProfile = await findProfileByUsername(supabaseAdmin, cleanUsername);
      const candidateAuthEmail =
        existingProfile?.email ||
        (cleanUsername === 'admin' ? 'admin@college.edu' : toInternalAuthEmail(cleanUsername));

      // 1. Primary Supabase Auth password check
      let { data: authData, error: authErr } = await supabasePublic.auth.signInWithPassword({
        email: candidateAuthEmail,
        password,
      });

      // Fallback try for newly seeded admin using internal domain if legacy admin@college.edu wasn't found
      if (authErr && !existingProfile && cleanUsername === 'admin') {
        const alt = await supabasePublic.auth.signInWithPassword({
          email: toInternalAuthEmail('admin'),
          password,
        });
        if (!alt.error && alt.data?.user) {
          authData = alt.data;
          authErr = null;
        }
      }

      if (authErr && authErr.message?.toLowerCase().includes('email not confirmed') && existingProfile) {
        if (existingProfile.role === 'admin' || existingProfile.approval_status === 'approved') {
          await supabaseAdmin.auth.admin.updateUserById(existingProfile.id, {
            email_confirm: true,
            ban_duration: 'none',
          });
          const retry = await supabasePublic.auth.signInWithPassword({
            email: candidateAuthEmail,
            password,
          });
          authData = retry.data;
          authErr = retry.error;
        }
      }

      if (!authErr && authData?.user && authData?.session) {
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('id', authData.user.id)
          .maybeSingle();

        const resolvedProfile = profile
          ? {
              ...profile,
              username: getProfileUsername(profile) || cleanUsername,
            }
          : {
              id: authData.user.id,
              username: cleanUsername,
              email: authData.user.email,
              full_name: authData.user.user_metadata?.full_name || formatDisplayNameFromUsername(cleanUsername),
              role: authData.user.app_metadata?.role || 'student',
              approval_status: 'approved',
              is_active: true,
            };

        if (String(resolvedProfile.role).toLowerCase() !== 'admin') {
          if (resolvedProfile.approval_status === 'pending') {
            return res.status(403).json({ error: 'Your access request is currently pending Admin approval.' });
          }
          if (resolvedProfile.approval_status === 'rejected') {
            return res.status(403).json({ error: 'Your access request was declined by the administrator.' });
          }
          if (resolvedProfile.is_active === false) {
            return res.status(403).json({ error: 'Your account has been deactivated.' });
          }
        }

        return res.json({
          success: true,
          token: authData.session.access_token,
          session: {
            access_token: authData.session.access_token,
            refresh_token: authData.session.refresh_token,
          },
          user: resolvedProfile,
        });
      }

      // 2. Configured bootstrap admin credential (requires ADMIN_INITIAL_PASSWORD env var; real UUID only)
      const adminInitialPassword = String(env.ADMIN_INITIAL_PASSWORD || '').trim();
      if (adminInitialPassword && cleanUsername === 'admin' && password === adminInitialPassword) {
        const adminProfile = await resolveOrProvisionBootstrapAdmin(
          supabaseAdmin,
          cleanUsername,
          adminInitialPassword
        );
        return res.json({
          success: true,
          token: issueServerToken(adminProfile),
          user: adminProfile,
        });
      }

      return res.status(401).json({ error: authErr?.message || 'Invalid login credentials.' });
    } catch (err) {
      return res.status(500).json({ error: 'Login failed: ' + err.message });
    }
  });

  // ---------------------------------------------------------------------------
  // Authentication Profile & Password Confirmation
  // ---------------------------------------------------------------------------
  app.post('/api/auth/password-changed', authIpLimiter, requireAuth, async (req, res) => {
    try {
      const sb = req.supabase || supabaseAdmin;
      if (!sb) return res.status(503).json({ error: 'Database unavailable.' });
      await sb.from('profiles').update({ must_change_password: false }).eq('id', req.user.id);
      return res.json({ success: true, message: 'Password update confirmed.' });
    } catch {
      return res.status(500).json({ error: 'Failed to record password change.' });
    }
  });

  app.post('/api/auth/change-password', authIpLimiter, requireAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({ error: 'Current password is required.' });
      }
      if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      }
      if (newPassword === currentPassword) {
        return res.status(400).json({ error: 'New password must be different from your current password.' });
      }
      if (!supabaseAdmin || !supabasePublic) {
        return res.status(503).json({ error: 'Authentication service unavailable.' });
      }

      const email = String(
        req.user?.email || toInternalAuthEmail(req.user?.username || '')
      ).trim().toLowerCase();
      if (!email) {
        return res.status(400).json({ error: 'Account authentication identity is missing.' });
      }

      const { data: authCheck, error: checkErr } = await supabasePublic.auth.signInWithPassword({
        email,
        password: currentPassword,
      });

      if (checkErr || !authCheck?.user || authCheck.user.id !== req.user.id) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(req.user.id, {
        password: newPassword,
      });
      if (updateErr) {
        return res.status(400).json({ error: updateErr.message || 'Failed to update password.' });
      }

      await supabaseAdmin
        .from('profiles')
        .update({ must_change_password: false })
        .eq('id', req.user.id);

      try {
        await supabaseAdmin.from('audit_logs').insert({
          actor_id: req.user.id,
          action: 'password_changed',
          target_type: 'profile',
          target_id: req.user.id,
        });
      } catch {
        // Non-blocking audit log
      }

      return res.json({ success: true, message: 'Password updated successfully.' });
    } catch {
      return res.status(500).json({ error: 'Failed to update password.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req, res) => {
    try {
      const sb = req.supabase || supabaseAdmin;
      if (sb) {
        const { data: profile } = await sb
          .from('profiles')
          .select('*')
          .eq('id', req.user.id)
          .maybeSingle();
        if (profile) {
          return res.json({ success: true, user: profile });
        }
      }
      return res.json({ success: true, user: req.user });
    } catch {
      return res.status(500).json({ error: 'Failed to retrieve profile.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Trip Helplines & Coordinator Contacts (Authenticated Participants)
  // ---------------------------------------------------------------------------
  app.get('/api/helplines', requireAuth, async (req, res) => {
    try {
      const sb = supabaseAdmin || req.supabase;
      if (!sb) {
        return res.status(503).json({ error: 'Database unavailable.' });
      }
      const { data, error } = await sb
        .from('profiles')
        .select('*')
        .eq('role', 'coordinator')
        .order('full_name', { ascending: true });

      if (error) {
        return res.status(500).json({ error: 'Failed to load coordinator contacts.' });
      }

      const rank = (row) => {
        const ct = String(row.coordinator_type || 'faculty').toLowerCase();
        return ct === 'faculty' ? 1 : 2;
      };

      const sorted = (data || [])
        .filter((r) => {
          if (!r?.full_name && !r?.name && !r?.username && !r?.email) return false;
          if (String(r.role || '').toLowerCase() !== 'coordinator') return false;
          const status = String(r.approval_status || 'approved').toLowerCase();
          return status === 'approved' && r.is_active !== false;
        })
        .sort((a, b) =>
          rank(a) - rank(b) ||
          String(a.full_name || a.name || getProfileUsername(a)).localeCompare(
            String(b.full_name || b.name || getProfileUsername(b))
          )
        )
        .map((r) => ({
          id: r.id,
          username: getProfileUsername(r),
          full_name: r.full_name || r.name || getProfileUsername(r) || 'Coordinator',
          role: r.role,
          coordinator_type: r.coordinator_type || 'faculty',
          department: r.department || '',
          phone: r.phone || '',
          emergency_phone: r.emergency_phone || '',
        }));

      return res.json({ success: true, helplines: sorted });
    } catch {
      return res.status(500).json({ error: 'Failed to load helplines.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Modular API Routers
  // ---------------------------------------------------------------------------
  app.use('/api/admin/users', adminLimiter, requireAuth, requireRole('admin'), adminUsersRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/announcements', announcementsRouter);
  app.use('/api/push', pushRouter);
  app.use('/api/transport', transportRouter);
  app.use('/api', roomsRouter);

  // ---------------------------------------------------------------------------
  // Role-Specific Sub-APIs
  // ---------------------------------------------------------------------------
  const studentRouter = express.Router();
  studentRouter.get('/my-status', (req, res) => {
    res.json({
      success: true,
      studentId: req.user.id,
      role: req.user.role,
      approval_status: req.user.approval_status,
      verified: true,
    });
  });
  app.use('/api/student', requireAuth, requireRole('student', 'admin'), studentRouter);

  const coordinatorRouter = express.Router();
  coordinatorRouter.get('/overview', async (req, res) => {
    const sb = req.supabase || supabaseAdmin;
    if (!sb) return res.status(503).json({ error: 'Database client unavailable.' });
    const [{ count: visitsCount }, { count: participantsCount }] = await Promise.all([
      sb.from('industrial_visits').select('*', { count: 'exact', head: true }),
      sb
        .from('profiles')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'student')
        .eq('approval_status', 'approved')
        .neq('is_active', false),
    ]);
    res.json({
      success: true,
      coordinatorId: req.user.id,
      assignedVisits: visitsCount || 0,
      participants: participantsCount || 0,
    });
  });

  coordinatorRouter.get('/students', async (req, res) => {
    try {
      const sb = req.supabase || supabaseAdmin;
      if (!sb) {
        return res.status(503).json({ error: 'Database client unavailable.' });
      }

      const runSelect = (includeUsername, includeCoordType) =>
        sb
          .from('profiles')
          .select(
            `id, ${includeUsername ? 'username, ' : ''}email, full_name, role, ${
              includeCoordType ? 'coordinator_type, ' : ''
            }gender, phone, roll_no, department, batch, semester, is_active, approval_status, guardian_name, guardian_relation, emergency_phone, blood_group, medical_notes, dietary_preference, consent_given, consent_at, avatar_type, avatar_url, avatar_style, avatar_seed, created_at`
          )
          .in('role', ['student', 'coordinator'])
          .eq('approval_status', 'approved')
          .order('full_name', { ascending: true });

      let includeUsername = true;
      let includeCoordType = true;
      let { data: profiles, error: pErr } = await runSelect(includeUsername, includeCoordType);
      if (pErr && String(pErr.message || '').includes('username')) {
        includeUsername = false;
        ({ data: profiles, error: pErr } = await runSelect(includeUsername, includeCoordType));
      }
      if (pErr && String(pErr.message || '').includes('coordinator_type')) {
        includeCoordType = false;
        ({ data: profiles, error: pErr } = await runSelect(includeUsername, includeCoordType));
      }

      if (pErr) {
        return res.status(500).json({ error: pErr.message });
      }

      const normalized = (profiles || []).map((p) => ({
        ...p,
        username: getProfileUsername(p),
      }));

      return res.json({ success: true, count: normalized.length, students: normalized });
    } catch (err) {
      console.error('[GET /api/coordinator/students Error]:', err);
      return res.status(500).json({ error: 'Failed to retrieve approved students.' });
    }
  });

  coordinatorRouter.get('/requests', async (req, res) => {
    try {
      const sb = req.supabase || supabaseAdmin;
      if (!sb) {
        return res.status(503).json({ error: 'Database client unavailable.' });
      }

      const runQuery = (includeUsername) =>
        sb
          .from('profiles')
          .select(
            `id, ${includeUsername ? 'username, ' : ''}email, full_name, role, gender, phone, roll_no, department, batch, semester, is_active, approval_status, created_at`
          )
          .eq('role', 'student')
          .eq('approval_status', 'pending')
          .order('created_at', { ascending: false });

      let { data, error } = await runQuery(true);
      if (error && String(error.message || '').includes('username')) {
        ({ data, error } = await runQuery(false));
      }
      if (error) {
        return res.status(500).json({ error: error.message });
      }

      const requests = (data || []).map((r) => ({
        ...r,
        username: getProfileUsername(r),
      }));
      return res.json({ success: true, count: requests.length, requests });
    } catch (err) {
      console.error('[GET /api/coordinator/requests Error]:', err);
      return res.status(500).json({ error: 'Failed to retrieve pending student requests.' });
    }
  });

  async function handleCoordinatorStudentDecision(req, res, decision) {
    try {
      const { id } = req.params;
      const { username } = req.body || {};
      const sb = req.supabase || supabaseAdmin;
      if (!isSupabaseConfiguredOnServer || !sb) {
        return res.status(503).json({ error: 'Database client unavailable.' });
      }

      let lookup = sb.from('profiles').select('id, username, email, role, approval_status');
      if (id && id.includes('-')) {
        lookup = lookup.eq('id', id);
      } else if (username) {
        lookup = lookup.eq('username', normalizeUsername(username));
      } else {
        lookup = lookup.eq('id', id);
      }

      const { data: target, error: findErr } = await lookup.maybeSingle();
      if (findErr) {
        return res.status(500).json({ error: findErr.message });
      }
      if (!target) {
        return res.status(404).json({ error: 'Student access request not found.' });
      }
      if (String(target.role || '').toLowerCase() !== 'student') {
        return res.status(403).json({
          error: 'Coordinators can only approve or decline student access requests.',
        });
      }

      const isApprove = decision === 'approved';
      let { data: updated, error: upErr } = await sb
        .from('profiles')
        .update({
          approval_status: decision,
          is_active: isApprove,
        })
        .eq('id', target.id)
        .eq('role', 'student')
        .select()
        .maybeSingle();

      if (upErr || !updated) {
        const { data: rpcRes, error: rpcErr } = await sb.rpc('review_student_access_request', {
          target_user_id: target.id,
          decision,
        });
        if (rpcErr || !rpcRes?.success) {
          return res.status(500).json({
            error: upErr?.message || rpcErr?.message || 'Failed to update student request.',
          });
        }
        updated = {
          ...target,
          approval_status: decision,
          is_active: isApprove,
        };
      }

      if (isApprove && supabaseAdmin) {
        try {
          await supabaseAdmin.auth.admin.updateUserById(target.id, {
            email_confirm: true,
            ban_duration: 'none',
          });
        } catch {
          // Non-fatal auto-confirm
        }
      }

      try {
        await sb.from('audit_logs').insert({
          actor_id: /^[0-9a-f-]{36}$/i.test(String(req.user?.id || '')) ? req.user.id : null,
          action: isApprove ? 'APPROVE_USER_REQUEST' : 'REJECT_USER_REQUEST',
          resource_type: 'user',
          resource_id: String(target.id),
          details: {
            username: getProfileUsername(updated),
            role: 'student',
            reviewed_by_role: req.user?.role,
          },
        });
      } catch {
        // Non-blocking audit log
      }

      return res.json({
        success: true,
        message: isApprove ? 'Student account approved.' : 'Student request declined.',
        user: { ...updated, username: getProfileUsername(updated) },
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Failed to process student request.' });
    }
  }

  coordinatorRouter.post('/requests/:id/approve', (req, res) =>
    handleCoordinatorStudentDecision(req, res, 'approved')
  );
  coordinatorRouter.post('/requests/:id/reject', (req, res) =>
    handleCoordinatorStudentDecision(req, res, 'rejected')
  );
  app.use('/api/coordinator', requireAuth, requireRole('coordinator', 'admin'), coordinatorRouter);

  const adminRouter = express.Router();
  adminRouter.get('/system-metrics', async (req, res) => {
    const sb = req.supabase || supabaseAdmin;
    if (!sb) return res.status(503).json({ error: 'Database client unavailable.' });

    const [{ count: pendingCount }, { count: visitsCount }, { count: studentCount }] =
      await Promise.all([
        sb
          .from('profiles')
          .select('*', { count: 'exact', head: true })
          .eq('approval_status', 'pending'),
        sb.from('industrial_visits').select('*', { count: 'exact', head: true }),
        sb
          .from('profiles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'student')
          .eq('approval_status', 'approved')
          .neq('is_active', false),
      ]);

    res.json({
      success: true,
      activeVisits: visitsCount || 0,
      totalStudents: studentCount || 0,
      pendingAccessRequests: pendingCount || 0,
      securityLevel: 'RLS_ENFORCED',
    });
  });
  app.use('/api/admin', requireAuth, requireRole('admin'), adminRouter);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Clean error handler (including strict CORS 403 rejections)
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err?.statusCode || 500;
    return res.status(status).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

let app = null;
if (isMainModule) {
  validateServerStartupEnv();
  app = createApp();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(
      `[IV Connect API Server] running on http://localhost:${PORT} (Supabase: ${
        supabaseAdmin ? 'ADMIN_SERVICE_ROLE' : 'UNCONFIGURED'
      })`
    );
  });
}

export default app;
