-- ==============================================================================
-- IV CONNECT — CLEAR ALL TRIAL STUDENTS & COORDINATORS (KEEP ADMIN & TRIP SETUP)
-- ==============================================================================
-- Open a NEW (+) SQL Editor tab in Supabase, paste this script, and click Run.
-- Safely removes all students & coordinators (profiles + auth.users) and resets
-- trial attendance/rooms/transport while preserving admin@college.edu & setup.
-- ==============================================================================

DO $$
DECLARE
  v_admin_id UUID;
  v_stmt TEXT;
  v_stmts TEXT[];
BEGIN
  SELECT id INTO v_admin_id
  FROM public.profiles
  WHERE role::text = 'admin'
  ORDER BY created_at ASC
  LIMIT 1;

  v_stmts := ARRAY[
    'DELETE FROM public.room_occupants WHERE user_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.room_occupants SET assigned_by = NULL WHERE assigned_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.rooms SET occupant_count = 0',
    'DELETE FROM public.room_audit_log',
    'DELETE FROM public.room_allocations',
    'DELETE FROM public.transport_allocations',
    'DELETE FROM public.trip_assignments WHERE user_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.push_subscriptions WHERE user_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.attendance_records',
    'DELETE FROM public.attendance_audit_log',
    'DELETE FROM public.attendance_session_secrets',
    'DELETE FROM public.attendance_sessions',
    'DELETE FROM public.bus_locations WHERE updated_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.visit_enrollments WHERE student_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.visit_enrollments SET approved_by = NULL WHERE approved_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.visit_coordinators WHERE faculty_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.student_details WHERE profile_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'DELETE FROM public.coordinator_details WHERE profile_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.profiles SET created_by = NULL WHERE created_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.audit_logs SET actor_id = NULL WHERE actor_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.itineraries SET created_by = $1 WHERE created_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.itinerary_stops SET updated_by = NULL WHERE updated_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.industrial_visits SET lead_coordinator_id = NULL WHERE lead_coordinator_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.industrial_visits SET created_by = $1 WHERE created_by IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')',
    'UPDATE public.announcements SET author_id = $1 WHERE author_id IN (SELECT id FROM public.profiles WHERE role::text <> ''admin'')'
  ];

  FOREACH v_stmt IN ARRAY v_stmts LOOP
    BEGIN
      IF position('$1' IN v_stmt) > 0 THEN
        EXECUTE v_stmt USING v_admin_id;
      ELSE
        EXECUTE v_stmt;
      END IF;
    EXCEPTION
      WHEN undefined_table OR undefined_column THEN
        NULL;
    END;
  END LOOP;

  DELETE FROM public.profiles WHERE role::text <> 'admin';
  DELETE FROM auth.users
  WHERE id NOT IN (SELECT id FROM public.profiles)
    AND COALESCE(raw_app_meta_data->>'role', raw_user_meta_data->>'role', 'student') <> 'admin';
END $$;
