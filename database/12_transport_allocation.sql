-- ==============================================================================
-- IV CONNECT — TRANSPORT ALLOCATION (TRAIN + BUS FOR STUDENTS & COORDINATORS)
-- ==============================================================================
-- 1. Creates public.transport_units for Admins to define Trains and Buses.
-- 2. Extends public.trip_assignments with explicit train/bus fields while
--    preserving existing bus_no / seat_no compatibility and RLS guarantees.
-- Safe and idempotent to run in Supabase SQL Editor.
-- ==============================================================================

-- 1. Transport Units (Trains & Buses managed by Admin)
CREATE TABLE IF NOT EXISTS public.transport_units (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mode            TEXT NOT NULL CHECK (mode IN ('train', 'bus')),
  name            TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  number          TEXT NOT NULL CHECK (char_length(trim(number)) BETWEEN 1 AND 60),
  departure_point TEXT,
  departure_time  TEXT,
  notes           TEXT,
  created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transport_units_mode ON public.transport_units (mode, created_at DESC);

DROP TRIGGER IF EXISTS set_transport_units_updated_at ON public.transport_units;
CREATE TRIGGER set_transport_units_updated_at
  BEFORE UPDATE ON public.transport_units
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.transport_units ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transport_units_select_authenticated" ON public.transport_units;
CREATE POLICY "transport_units_select_authenticated"
  ON public.transport_units FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "transport_units_admin_all" ON public.transport_units;
CREATE POLICY "transport_units_admin_all"
  ON public.transport_units FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 2. Extend public.trip_assignments with Train + Bus allocation columns
ALTER TABLE public.trip_assignments
  ADD COLUMN IF NOT EXISTS transport_unit_id UUID REFERENCES public.transport_units(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS transport_mode    TEXT CHECK (transport_mode IS NULL OR transport_mode IN ('train', 'bus')),
  ADD COLUMN IF NOT EXISTS train_name        TEXT,
  ADD COLUMN IF NOT EXISTS train_number      TEXT,
  ADD COLUMN IF NOT EXISTS coach_number      TEXT,
  ADD COLUMN IF NOT EXISTS bus_name          TEXT,
  ADD COLUMN IF NOT EXISTS bus_number        TEXT;

CREATE INDEX IF NOT EXISTS idx_trip_assignments_unit ON public.trip_assignments (transport_unit_id);
CREATE INDEX IF NOT EXISTS idx_trip_assignments_mode ON public.trip_assignments (transport_mode);
