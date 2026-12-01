-- ==============================================================================
-- IV CONNECT — LOCK DOWN REMAINING PUBLIC TABLES WITH RLS (P2-5)
-- ==============================================================================
-- Enables Row Level Security on the 10 public tables that previously had
-- rls_enabled = false, and adds minimal scoped policies for authenticated
-- users/staff so anon requests return 0 rows everywhere.
-- Safe and idempotent to run in Supabase SQL Editor.
-- ==============================================================================

-- 1. Enable RLS on all remaining tables
ALTER TABLE IF EXISTS public.accommodations        ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.industrial_visits     ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.itinerary_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.room_allocations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.transport_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.vehicles              ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.visit_coordinators    ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.visit_days            ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.visit_enrollments     ENABLE ROW LEVEL SECURITY;

-- 2. audit_logs: admin read-only from client (writes happen via service_role)
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.current_user_role() = 'admin');

-- 3. industrial_visits: authenticated users can read; admins can manage
DROP POLICY IF EXISTS "industrial_visits_select_authenticated" ON public.industrial_visits;
CREATE POLICY "industrial_visits_select_authenticated"
  ON public.industrial_visits FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "industrial_visits_admin_all" ON public.industrial_visits;
CREATE POLICY "industrial_visits_admin_all"
  ON public.industrial_visits FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 4. visit_coordinators & visit_enrollments: own row or staff
DROP POLICY IF EXISTS "visit_coordinators_select_scoped" ON public.visit_coordinators;
CREATE POLICY "visit_coordinators_select_scoped"
  ON public.visit_coordinators FOR SELECT
  TO authenticated
  USING (
    faculty_id = auth.uid() OR
    public.current_user_role() IN ('admin', 'coordinator')
  );

DROP POLICY IF EXISTS "visit_enrollments_select_scoped" ON public.visit_enrollments;
CREATE POLICY "visit_enrollments_select_scoped"
  ON public.visit_enrollments FOR SELECT
  TO authenticated
  USING (
    student_id = auth.uid() OR
    public.current_user_role() IN ('admin', 'coordinator')
  );

-- 5. Legacy / staff-only tables: staff read-only (service_role handles writes)
DROP POLICY IF EXISTS "visit_days_select_authenticated" ON public.visit_days;
CREATE POLICY "visit_days_select_authenticated"
  ON public.visit_days FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "itinerary_items_select_authenticated" ON public.itinerary_items;
CREATE POLICY "itinerary_items_select_authenticated"
  ON public.itinerary_items FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "vehicles_select_staff" ON public.vehicles;
CREATE POLICY "vehicles_select_staff"
  ON public.vehicles FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('admin', 'coordinator'));

DROP POLICY IF EXISTS "accommodations_select_staff" ON public.accommodations;
CREATE POLICY "accommodations_select_staff"
  ON public.accommodations FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('admin', 'coordinator'));

DROP POLICY IF EXISTS "room_allocations_select_staff" ON public.room_allocations;
CREATE POLICY "room_allocations_select_staff"
  ON public.room_allocations FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('admin', 'coordinator'));

DROP POLICY IF EXISTS "transport_allocations_select_staff" ON public.transport_allocations;
CREATE POLICY "transport_allocations_select_staff"
  ON public.transport_allocations FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('admin', 'coordinator'));
