-- ==============================================================================
-- IV CONNECT — READ-ONLY RLS VERIFICATION SCRIPT
-- ==============================================================================
-- Run in Supabase SQL Editor before event launch to confirm:
--   1. Every public table has Row Level Security enabled.
--   2. Sensitive tables have zero unintended anon/public grants.
-- ==============================================================================

-- 1. Verify RLS is enabled on all tables in public schema
SELECT
  schemaname,
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verify policies present per table
SELECT
  tablename,
  policyname,
  cmd AS command,
  roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. Confirm anon role does NOT have SELECT/INSERT/UPDATE/DELETE on sensitive tables
SELECT
  table_name,
  grantee,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'anon'
  AND table_name IN (
    'profiles',
    'student_details',
    'coordinator_details',
    'trip_assignments',
    'attendance_sessions',
    'attendance_session_secrets',
    'attendance_records',
    'attendance_audit_log',
    'room_allocations',
    'room_audit_log',
    'itinerary_changes',
    'audit_logs'
  )
ORDER BY table_name, privilege_type;
