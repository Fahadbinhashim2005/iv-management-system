-- ==============================================================================
-- IV CONNECT — STUDENT COORDINATOR GENDER-BASED ROOM ELIGIBILITY
-- Rules:
--   - Student coordinators (role = 'coordinator' AND coordinator_type = 'student')
--     are treated as students for room selection: they can occupy Boys / Girls
--     rooms matching their gender, and CANNOT select Staff rooms.
--   - Only faculty coordinators (role = 'coordinator' AND coordinator_type <> 'student')
--     can choose Staff rooms (and optionally Boys/Girls if stay allows).
-- ==============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS coordinator_type TEXT DEFAULT 'faculty';

DROP FUNCTION IF EXISTS public._check_room_eligibility(TEXT, TEXT, TEXT, TEXT[], TEXT[], BOOLEAN);
DROP FUNCTION IF EXISTS public._check_room_eligibility(TEXT, TEXT, TEXT, TEXT[], TEXT[], BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION public._check_room_eligibility(
  p_role TEXT,
  p_gender TEXT,
  p_type_key TEXT,
  p_allowed_roles TEXT[],
  p_allowed_genders TEXT[],
  p_coord_gender_rooms BOOLEAN,
  p_coordinator_type TEXT DEFAULT 'faculty'
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_raw_role TEXT := lower(coalesce(p_role, 'student'));
  v_coord_type TEXT := lower(coalesce(nullif(trim(p_coordinator_type), ''), 'faculty'));
  v_effective_role TEXT := CASE
    WHEN v_raw_role = 'coordinator' AND v_coord_type = 'student' THEN 'student'
    ELSE v_raw_role
  END;
  v_gender TEXT := lower(nullif(trim(coalesce(p_gender, '')), ''));
  v_role_ok BOOLEAN := FALSE;
BEGIN
  v_role_ok := (v_effective_role = ANY(p_allowed_roles))
    OR (v_effective_role = 'coordinator' AND coalesce(p_coord_gender_rooms, FALSE) = TRUE AND p_type_key IN ('girls', 'boys'));

  IF NOT v_role_ok THEN
    IF v_raw_role = 'coordinator' AND v_coord_type = 'student' THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'code', 'INELIGIBLE_ROLE',
        'message', 'Staff rooms are reserved for faculty coordinators only.'
      );
    END IF;
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INELIGIBLE_ROLE',
      'message', format('This room type is not open to %ss.', v_effective_role)
    );
  END IF;

  IF p_allowed_genders IS NOT NULL AND cardinality(p_allowed_genders) > 0 THEN
    IF v_gender IS NULL OR v_gender NOT IN ('male', 'female', 'other') THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'code', 'GENDER_REQUIRED',
        'message', 'Contact admin to update your profile.'
      );
    END IF;

    IF NOT (v_gender = ANY(p_allowed_genders)) THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'code', 'INELIGIBLE_GENDER',
        'message', format('This room is restricted to %s occupants.', array_to_string(p_allowed_genders, ' / '))
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.select_room(p_user UUID, p_room UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET lock_timeout = '3s'
SET statement_timeout = '5s'
AS $$
DECLARE
  v_room RECORD;
  v_user RECORD;
  v_elig JSONB;
  v_existing RECORD;
  v_updated public.rooms%ROWTYPE;
BEGIN
  SELECT
    r.*,
    s.selection_status,
    s.opens_at,
    s.closes_at,
    s.coordinator_can_use_gender_rooms,
    rt.key AS type_key,
    rt.label AS type_label,
    rt.color_hex,
    rt.allowed_roles,
    rt.allowed_genders
  INTO v_room
  FROM public.rooms r
  JOIN public.stays s ON s.id = r.stay_id
  JOIN public.room_types rt ON rt.id = r.room_type_id
  WHERE r.id = p_room
  FOR UPDATE OF r;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_NOT_FOUND', 'message', 'Room not found.');
  END IF;

  SELECT id, role::text AS role, coordinator_type, gender, approval_status, is_active
  INTO v_user
  FROM public.profiles
  WHERE id = p_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'USER_NOT_FOUND', 'message', 'User profile not found.');
  END IF;

  IF lower(v_user.role) <> 'admin' AND (v_user.approval_status <> 'approved' OR v_user.is_active = FALSE) THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'USER_INACTIVE', 'message', 'Your account is not active.');
  END IF;

  IF v_room.selection_status <> 'open' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'WINDOW_CLOSED', 'message', 'Room selection is currently closed.');
  END IF;
  IF v_room.opens_at IS NOT NULL AND NOW() < v_room.opens_at THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'WINDOW_NOT_OPEN', 'message', 'Room selection has not opened yet.');
  END IF;
  IF v_room.closes_at IS NOT NULL AND NOW() > v_room.closes_at THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'WINDOW_CLOSED', 'message', 'Room selection deadline has passed.');
  END IF;
  IF v_room.is_locked THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_LOCKED', 'message', 'This room is locked by the administrator.');
  END IF;

  v_elig := public._check_room_eligibility(
    v_user.role,
    v_user.gender,
    v_room.type_key,
    v_room.allowed_roles,
    v_room.allowed_genders,
    v_room.coordinator_can_use_gender_rooms,
    v_user.coordinator_type
  );
  IF NOT (v_elig->>'ok')::BOOLEAN THEN
    RETURN v_elig;
  END IF;

  SELECT ro.room_id, r2.room_no
  INTO v_existing
  FROM public.room_occupants ro
  JOIN public.rooms r2 ON r2.id = ro.room_id
  WHERE ro.stay_id = v_room.stay_id AND ro.user_id = p_user
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'ALREADY_HAS_ROOM',
      'message', format('You already hold Room %s. Switch rooms instead.', v_existing.room_no),
      'currentRoomId', v_existing.room_id,
      'currentRoomNo', v_existing.room_no
    );
  END IF;

  IF v_room.occupant_count >= v_room.capacity THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_FULL', 'message', 'Just taken, pick another.');
  END IF;

  BEGIN
    INSERT INTO public.room_occupants (room_id, stay_id, user_id, assigned_by)
    VALUES (p_room, v_room.stay_id, p_user, NULL);
  EXCEPTION WHEN unique_violation THEN
    SELECT ro.room_id, r2.room_no
    INTO v_existing
    FROM public.room_occupants ro
    JOIN public.rooms r2 ON r2.id = ro.room_id
    WHERE ro.stay_id = v_room.stay_id AND ro.user_id = p_user
    LIMIT 1;

    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'ALREADY_HAS_ROOM',
      'message', format('You already hold Room %s.', coalesce(v_existing.room_no, '')),
      'currentRoomId', v_existing.room_id,
      'currentRoomNo', v_existing.room_no
    );
  END;

  UPDATE public.rooms
  SET occupant_count = occupant_count + 1,
      version = version + 1
  WHERE id = p_room
  RETURNING * INTO v_updated;

  INSERT INTO public.room_audit_log (stay_id, room_id, user_id, actor_id, action, detail)
  VALUES (v_room.stay_id, p_room, p_user, p_user, 'select', jsonb_build_object('room_no', v_room.room_no));

  RETURN jsonb_build_object(
    'ok', TRUE,
    'room', jsonb_build_object(
      'id', v_updated.id,
      'stay_id', v_updated.stay_id,
      'room_no', v_updated.room_no,
      'floor', v_updated.floor,
      'capacity', v_updated.capacity,
      'occupant_count', v_updated.occupant_count,
      'is_locked', v_updated.is_locked,
      'version', v_updated.version,
      'room_type_id', v_updated.room_type_id,
      'is_mine', TRUE
    )
  );
EXCEPTION
  WHEN lock_not_available OR query_canceled THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'BUSY_RETRY', 'message', 'High traffic on this room. Retrying...');
END;
$$;

CREATE OR REPLACE FUNCTION public.switch_room(p_user UUID, p_from UUID, p_to UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET lock_timeout = '3s'
SET statement_timeout = '5s'
AS $$
DECLARE
  v_first UUID;
  v_second UUID;
  v_from RECORD;
  v_to RECORD;
  v_user RECORD;
  v_elig JSONB;
  v_occ_id UUID;
  v_updated_from public.rooms%ROWTYPE;
  v_updated_to public.rooms%ROWTYPE;
BEGIN
  IF p_from = p_to THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'SAME_ROOM', 'message', 'Target room is the same as your current room.');
  END IF;

  IF p_from < p_to THEN
    v_first := p_from;
    v_second := p_to;
  ELSE
    v_first := p_to;
    v_second := p_from;
  END IF;

  PERFORM 1 FROM public.rooms WHERE id = v_first FOR UPDATE;
  PERFORM 1 FROM public.rooms WHERE id = v_second FOR UPDATE;

  SELECT r.*, s.selection_status, s.opens_at, s.closes_at
  INTO v_from
  FROM public.rooms r
  JOIN public.stays s ON s.id = r.stay_id
  WHERE r.id = p_from;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_NOT_FOUND', 'message', 'Source room not found.');
  END IF;

  SELECT r.*, s.selection_status, s.opens_at, s.closes_at, s.coordinator_can_use_gender_rooms,
         rt.key AS type_key, rt.allowed_roles, rt.allowed_genders
  INTO v_to
  FROM public.rooms r
  JOIN public.stays s ON s.id = r.stay_id
  JOIN public.room_types rt ON rt.id = r.room_type_id
  WHERE r.id = p_to;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_NOT_FOUND', 'message', 'Target room not found.');
  END IF;

  IF v_from.stay_id <> v_to.stay_id THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'STAY_MISMATCH', 'message', 'Cannot switch rooms across different stays.');
  END IF;

  SELECT id, role::text AS role, coordinator_type, gender, approval_status, is_active
  INTO v_user
  FROM public.profiles
  WHERE id = p_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'USER_NOT_FOUND', 'message', 'User profile not found.');
  END IF;

  IF v_to.selection_status <> 'open'
     OR (v_to.opens_at IS NOT NULL AND NOW() < v_to.opens_at)
     OR (v_to.closes_at IS NOT NULL AND NOW() > v_to.closes_at) THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'WINDOW_CLOSED', 'message', 'Room selection is currently closed.');
  END IF;

  IF v_from.is_locked THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_LOCKED', 'message', 'Your current room is locked by the administrator.');
  END IF;
  IF v_to.is_locked THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_LOCKED', 'message', 'Target room is locked by the administrator.');
  END IF;

  SELECT id INTO v_occ_id
  FROM public.room_occupants
  WHERE room_id = p_from AND user_id = p_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_IN_ROOM', 'message', 'You are no longer in the source room.');
  END IF;

  v_elig := public._check_room_eligibility(
    v_user.role,
    v_user.gender,
    v_to.type_key,
    v_to.allowed_roles,
    v_to.allowed_genders,
    v_to.coordinator_can_use_gender_rooms,
    v_user.coordinator_type
  );
  IF NOT (v_elig->>'ok')::BOOLEAN THEN
    RETURN v_elig;
  END IF;

  IF v_to.occupant_count >= v_to.capacity THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ROOM_FULL', 'message', 'Target room is full. Just taken, pick another.');
  END IF;

  UPDATE public.room_occupants
  SET room_id = p_to, assigned_by = NULL, created_at = NOW()
  WHERE id = v_occ_id;

  UPDATE public.rooms
  SET occupant_count = GREATEST(0, occupant_count - 1),
      version = version + 1
  WHERE id = p_from
  RETURNING * INTO v_updated_from;

  UPDATE public.rooms
  SET occupant_count = occupant_count + 1,
      version = version + 1
  WHERE id = p_to
  RETURNING * INTO v_updated_to;

  INSERT INTO public.room_audit_log (stay_id, room_id, user_id, actor_id, action, detail)
  VALUES (
    v_to.stay_id, p_to, p_user, p_user, 'switch',
    jsonb_build_object('from_room_id', p_from, 'from_room_no', v_from.room_no, 'to_room_id', p_to, 'to_room_no', v_to.room_no)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'fromRoom', jsonb_build_object('id', v_updated_from.id, 'occupant_count', v_updated_from.occupant_count, 'version', v_updated_from.version),
    'room', jsonb_build_object(
      'id', v_updated_to.id,
      'stay_id', v_updated_to.stay_id,
      'room_no', v_updated_to.room_no,
      'floor', v_updated_to.floor,
      'capacity', v_updated_to.capacity,
      'occupant_count', v_updated_to.occupant_count,
      'is_locked', v_updated_to.is_locked,
      'version', v_updated_to.version,
      'room_type_id', v_updated_to.room_type_id,
      'is_mine', TRUE
    )
  );
EXCEPTION
  WHEN lock_not_available OR query_canceled THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'BUSY_RETRY', 'message', 'Server busy. Retrying...');
END;
$$;

REVOKE ALL ON FUNCTION public.select_room(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.switch_room(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.select_room(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.switch_room(UUID, UUID, UUID) TO service_role;

-- Ensure get_trip_helplines returns coordinator_type so Student Coordinators
-- are labelled "Student Coordinator" instead of "Faculty Coordinator".
DROP FUNCTION IF EXISTS public.get_trip_helplines() CASCADE;

CREATE OR REPLACE FUNCTION public.get_trip_helplines()
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  role TEXT,
  coordinator_type TEXT,
  department TEXT,
  phone TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.full_name,
    p.role::text AS role,
    coalesce(nullif(trim(p.coordinator_type), ''), 'faculty') AS coordinator_type,
    p.department,
    p.phone
  FROM public.profiles p
  WHERE p.approval_status = 'approved'
    AND coalesce(p.is_active, TRUE) = TRUE
    AND p.role::text IN ('admin', 'coordinator')
  ORDER BY
    CASE
      WHEN p.role::text = 'admin' THEN 1
      WHEN lower(coalesce(nullif(trim(p.coordinator_type), ''), 'faculty')) = 'faculty' THEN 2
      ELSE 3
    END,
    p.full_name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_trip_helplines() TO authenticated;
