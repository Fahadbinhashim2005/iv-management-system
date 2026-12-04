-- ==============================================================================
-- IV CONNECT — COORDINATOR STUDENT ACCESS APPROVALS
-- Allows approved coordinators to review, approve, and decline pending student
-- access requests directly (matching admin approval power for students only),
-- while keeping coordinator/admin management restricted to administrators.
-- ==============================================================================

-- 1. Scoped RLS Update policy on public.profiles for coordinators (pending students only)
DROP POLICY IF EXISTS "coordinator review student requests" ON public.profiles;

CREATE POLICY "coordinator review student requests"
  ON public.profiles FOR UPDATE
  USING (
    public.current_user_role() = 'coordinator'
    AND role::text = 'student'
    AND approval_status = 'pending'
  )
  WITH CHECK (
    public.current_user_role() = 'coordinator'
    AND role::text = 'student'
    AND approval_status IN ('approved', 'rejected')
  );

-- 2. Scoped SECURITY DEFINER RPC for reliable student approval / rejection
DROP FUNCTION IF EXISTS public.review_student_access_request(UUID, TEXT) CASCADE;

CREATE OR REPLACE FUNCTION public.review_student_access_request(
  target_user_id UUID,
  decision TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_role TEXT := lower(coalesce(public.current_user_role(), ''));
  v_decision TEXT := lower(trim(coalesce(decision, '')));
  v_target RECORD;
BEGIN
  IF v_actor_role NOT IN ('admin', 'coordinator') THEN
    RAISE EXCEPTION 'Forbidden: only coordinators or admins can review student access requests.';
  END IF;

  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision: must be approved or rejected.';
  END IF;

  SELECT id, role::text AS role, approval_status
  INTO v_target
  FROM public.profiles
  WHERE id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found.';
  END IF;

  IF lower(coalesce(v_target.role, 'student')) <> 'student' THEN
    RAISE EXCEPTION 'Forbidden: only pending student access requests can be reviewed here.';
  END IF;

  UPDATE public.profiles
  SET
    approval_status = v_decision,
    is_active = CASE WHEN v_decision = 'approved' THEN TRUE ELSE FALSE END
  WHERE id = target_user_id
    AND role::text = 'student';

  RETURN jsonb_build_object(
    'success', TRUE,
    'id', target_user_id,
    'approval_status', v_decision,
    'is_active', (v_decision = 'approved')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.review_student_access_request(UUID, TEXT) TO authenticated;
