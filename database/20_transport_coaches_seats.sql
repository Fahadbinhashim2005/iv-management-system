-- ==============================================================================
-- IV CONNECT — TRANSPORT COACHES, SEATS, TRACKING LINK & ATOMIC ALLOCATIONS
-- ==============================================================================
-- Extends 12_transport_allocation.sql:
-- 1. Adds tracking_url (Where Is My Train share link) to public.transport_units.
-- 2. Creates public.transport_coaches (alphanumeric labels per train, or 'Bus').
-- 3. Creates public.transport_seats (1..N seats per coach with optional berth).
-- 4. Extends public.trip_assignments with coach_id, seat_id (UNIQUE), and berth
--    so double-booking and holding two seats are impossible at DB level while
--    preserving all existing student/coordinator/profile queries & RLS.
-- 5. Provides atomic Postgres RPCs:
--    - create_coach_with_seats
--    - assign_transport_seat
--    - auto_assign_transport_seats
-- Safe and idempotent to run in Supabase SQL Editor.
-- ==============================================================================

-- 1. Extend public.transport_units with tracking_url and is_published
ALTER TABLE public.transport_units
  ADD COLUMN IF NOT EXISTS tracking_url TEXT,
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Coaches per transport unit
CREATE TABLE IF NOT EXISTS public.transport_coaches (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id     UUID NOT NULL REFERENCES public.transport_units(id) ON DELETE CASCADE,
  label       TEXT NOT NULL CHECK (
    char_length(trim(label)) BETWEEN 1 AND 20
    AND trim(label) ~ '^[A-Za-z0-9]+$'
  ),
  coach_class TEXT,
  seat_count  INT NOT NULL CHECK (seat_count > 0 AND seat_count <= 200),
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (unit_id, label)
);

CREATE INDEX IF NOT EXISTS idx_transport_coaches_unit
  ON public.transport_coaches (unit_id, sort_order, label);

ALTER TABLE public.transport_coaches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transport_coaches_select_authenticated" ON public.transport_coaches;
CREATE POLICY "transport_coaches_select_authenticated"
  ON public.transport_coaches FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "transport_coaches_admin_all" ON public.transport_coaches;
CREATE POLICY "transport_coaches_admin_all"
  ON public.transport_coaches FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 3. Seats generated per coach
CREATE TABLE IF NOT EXISTS public.transport_seats (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_id    UUID NOT NULL REFERENCES public.transport_coaches(id) ON DELETE CASCADE,
  seat_number INT NOT NULL CHECK (seat_number > 0),
  berth       TEXT CHECK (berth IS NULL OR berth IN ('LB', 'MB', 'UB', 'SL', 'SU')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (coach_id, seat_number)
);

CREATE INDEX IF NOT EXISTS idx_transport_seats_coach
  ON public.transport_seats (coach_id, seat_number);

ALTER TABLE public.transport_seats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transport_seats_select_authenticated" ON public.transport_seats;
CREATE POLICY "transport_seats_select_authenticated"
  ON public.transport_seats FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "transport_seats_admin_all" ON public.transport_seats;
CREATE POLICY "transport_seats_admin_all"
  ON public.transport_seats FOR ALL
  TO authenticated
  USING (public.current_user_role() = 'admin')
  WITH CHECK (public.current_user_role() = 'admin');

-- 4. Link public.trip_assignments to structured coach_id & unique seat_id
ALTER TABLE public.trip_assignments
  ADD COLUMN IF NOT EXISTS coach_id       UUID REFERENCES public.transport_coaches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS seat_id        UUID REFERENCES public.transport_seats(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS berth          TEXT,
  ADD COLUMN IF NOT EXISTS pnr            TEXT,
  ADD COLUMN IF NOT EXISTS boarding_point TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_trip_assignments_unique_seat_id
  ON public.trip_assignments (seat_id)
  WHERE seat_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trip_assignments_coach_id
  ON public.trip_assignments (coach_id);

-- 5. RPC: Create a coach and generate either 1..N seats OR explicit seat numbers atomically
CREATE OR REPLACE FUNCTION public.create_coach_with_seats(
  p_unit_id      UUID,
  p_label        TEXT,
  p_coach_class  TEXT DEFAULT NULL,
  p_seat_count   INT DEFAULT 72,
  p_use_berths   BOOLEAN DEFAULT FALSE,
  p_sort_order   INT DEFAULT NULL,
  p_seat_numbers INT[] DEFAULT NULL
)
RETURNS public.transport_coaches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_label TEXT;
  v_clean_class TEXT;
  v_sort_order  INT;
  v_seat_nums   INT[];
  v_final_count INT;
  v_coach       public.transport_coaches;
  v_berths      TEXT[] := ARRAY['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'];
BEGIN
  v_clean_label := upper(trim(coalesce(p_label, '')));
  IF v_clean_label = '' OR char_length(v_clean_label) > 20 OR v_clean_label !~ '^[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'Coach number must be alphanumeric (1-20 characters, e.g. S1, B2, A1).';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.transport_units WHERE id = p_unit_id) THEN
    RAISE EXCEPTION 'Transport unit not found.';
  END IF;

  IF p_seat_numbers IS NOT NULL AND coalesce(array_length(p_seat_numbers, 1), 0) > 0 THEN
    SELECT array_agg(DISTINCT n ORDER BY n)
      INTO v_seat_nums
      FROM unnest(p_seat_numbers) AS t(n)
     WHERE n BETWEEN 1 AND 200;

    v_final_count := coalesce(array_length(v_seat_nums, 1), 0);
    IF v_final_count < 1 OR v_final_count > 200 THEN
      RAISE EXCEPTION 'Explicit seat numbers must contain 1 to 200 valid seats (1..200).';
    END IF;
  ELSE
    IF p_seat_count IS NULL OR p_seat_count < 1 OR p_seat_count > 200 THEN
      RAISE EXCEPTION 'Seat count must be between 1 and 200.';
    END IF;
    SELECT array_agg(gs.n ORDER BY gs.n)
      INTO v_seat_nums
      FROM generate_series(1, p_seat_count) AS gs(n);
    v_final_count := p_seat_count;
  END IF;

  v_clean_class := NULLIF(upper(trim(coalesce(p_coach_class, ''))), '');

  IF p_sort_order IS NULL THEN
    SELECT coalesce(max(sort_order), 0) + 1
      INTO v_sort_order
      FROM public.transport_coaches
     WHERE unit_id = p_unit_id;
  ELSE
    v_sort_order := p_sort_order;
  END IF;

  INSERT INTO public.transport_coaches (unit_id, label, coach_class, seat_count, sort_order)
  VALUES (p_unit_id, v_clean_label, v_clean_class, v_final_count, v_sort_order)
  RETURNING * INTO v_coach;

  INSERT INTO public.transport_seats (coach_id, seat_number, berth)
  SELECT
    v_coach.id,
    n,
    CASE WHEN coalesce(p_use_berths, false) THEN v_berths[((n - 1) % 8) + 1] ELSE NULL END
  FROM unnest(v_seat_nums) AS t(n);

  RETURN v_coach;
END;
$$;

-- 6. RPC: Atomically assign or reassign one user to a specific transport seat
CREATE OR REPLACE FUNCTION public.assign_transport_seat(
  p_user_id        UUID,
  p_seat_id        UUID,
  p_allocated_by   UUID DEFAULT NULL,
  p_pnr            TEXT DEFAULT NULL,
  p_boarding_point TEXT DEFAULT NULL
)
RETURNS public.trip_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seat       RECORD;
  v_holder_id  UUID;
  v_seat_label TEXT;
  v_result     public.trip_assignments;
BEGIN
  SELECT
    s.id AS seat_id,
    s.seat_number,
    s.berth,
    c.id AS coach_id,
    c.label AS coach_label,
    u.id AS unit_id,
    u.mode,
    u.name AS unit_name,
    u.number AS unit_number
  INTO v_seat
  FROM public.transport_seats s
  JOIN public.transport_coaches c ON c.id = s.coach_id
  JOIN public.transport_units u ON u.id = c.unit_id
  WHERE s.id = p_seat_id
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seat not found.';
  END IF;

  SELECT user_id
    INTO v_holder_id
    FROM public.trip_assignments
   WHERE seat_id = p_seat_id
     AND user_id <> p_user_id
   FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'Seat already taken' USING ERRCODE = '23505';
  END IF;

  v_seat_label := CASE
    WHEN v_seat.berth IS NOT NULL THEN v_seat.seat_number::TEXT || ' (' || v_seat.berth || ')'
    ELSE v_seat.seat_number::TEXT
  END;

  INSERT INTO public.trip_assignments (
    user_id,
    transport_unit_id,
    transport_mode,
    train_name,
    train_number,
    coach_number,
    coach_id,
    seat_id,
    berth,
    pnr,
    boarding_point,
    bus_name,
    bus_number,
    bus_no,
    seat_no
  )
  VALUES (
    p_user_id,
    v_seat.unit_id,
    v_seat.mode,
    CASE WHEN v_seat.mode = 'train' THEN v_seat.unit_name ELSE NULL END,
    CASE WHEN v_seat.mode = 'train' THEN v_seat.unit_number ELSE NULL END,
    CASE WHEN v_seat.mode = 'train' THEN v_seat.coach_label ELSE NULL END,
    v_seat.coach_id,
    v_seat.seat_id,
    v_seat.berth,
    NULLIF(trim(coalesce(p_pnr, '')), ''),
    NULLIF(trim(coalesce(p_boarding_point, '')), ''),
    CASE WHEN v_seat.mode = 'bus' THEN v_seat.unit_name ELSE NULL END,
    CASE WHEN v_seat.mode = 'bus' THEN v_seat.unit_number ELSE NULL END,
    v_seat.unit_number,
    v_seat_label
  )
  ON CONFLICT (user_id) DO UPDATE SET
    transport_unit_id = EXCLUDED.transport_unit_id,
    transport_mode    = EXCLUDED.transport_mode,
    train_name        = EXCLUDED.train_name,
    train_number      = EXCLUDED.train_number,
    coach_number      = EXCLUDED.coach_number,
    coach_id          = EXCLUDED.coach_id,
    seat_id           = EXCLUDED.seat_id,
    berth             = EXCLUDED.berth,
    pnr               = COALESCE(EXCLUDED.pnr, public.trip_assignments.pnr),
    boarding_point    = COALESCE(EXCLUDED.boarding_point, public.trip_assignments.boarding_point),
    bus_name          = EXCLUDED.bus_name,
    bus_number        = EXCLUDED.bus_number,
    bus_no            = EXCLUDED.bus_no,
    seat_no           = EXCLUDED.seat_no
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- 7. RPC: Auto-assign next available seats in order (coach sort_order, then seat_number)
CREATE OR REPLACE FUNCTION public.auto_assign_transport_seats(
  p_unit_id      UUID,
  p_user_ids     UUID[],
  p_coach_id     UUID DEFAULT NULL,
  p_allocated_by UUID DEFAULT NULL
)
RETURNS SETOF public.trip_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_needed     INT;
  v_free_ids   UUID[];
  v_i          INT;
  v_row        public.trip_assignments;
BEGIN
  v_needed := coalesce(array_length(p_user_ids, 1), 0);
  IF v_needed = 0 THEN
    RETURN;
  END IF;

  -- Free existing seats held by target users first so reassigning within the same unit works cleanly
  UPDATE public.trip_assignments
     SET seat_id = NULL,
         coach_id = NULL,
         berth = NULL
   WHERE user_id = ANY(p_user_ids);

  SELECT array_agg(sub.id ORDER BY sub.sort_order, sub.label, sub.seat_number)
    INTO v_free_ids
    FROM (
      SELECT s.id, c.sort_order, c.label, s.seat_number
        FROM public.transport_seats s
        JOIN public.transport_coaches c ON c.id = s.coach_id
       WHERE c.unit_id = p_unit_id
         AND (p_coach_id IS NULL OR c.id = p_coach_id)
         AND NOT EXISTS (
           SELECT 1 FROM public.trip_assignments ta WHERE ta.seat_id = s.id
         )
       ORDER BY c.sort_order ASC, c.label ASC, s.seat_number ASC
       LIMIT v_needed
       FOR UPDATE OF s SKIP LOCKED
    ) sub;

  IF coalesce(array_length(v_free_ids, 1), 0) < v_needed THEN
    RAISE EXCEPTION 'Not enough available seats (% available, % needed).',
      coalesce(array_length(v_free_ids, 1), 0), v_needed;
  END IF;

  FOR v_i IN 1..v_needed LOOP
    v_row := public.assign_transport_seat(p_user_ids[v_i], v_free_ids[v_i], p_allocated_by);
    RETURN NEXT v_row;
  END LOOP;

  RETURN;
END;
$$;
