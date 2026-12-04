-- ==============================================================================
-- IV CONNECT — USERNAME AUTHENTICATION MIGRATION
-- Replaces email-based login/identity with validated unique usernames while
-- maintaining internal Supabase Auth compatibility and legacy admin login.
--
-- Username rules:
--   1. 3 to 30 characters long
--   2. Lowercase letters (a-z), numbers (0-9), dots (.), and underscores (_) only
--   3. Must start and end with a letter or number
--   4. No spaces, @ symbols, or consecutive dots/underscores (.., __, ._, _.)
--   5. Unique across all users (case-insensitive)
-- ==============================================================================

-- 1. Helper to sanitize an arbitrary string into a valid username base
CREATE OR REPLACE FUNCTION public.sanitize_username_candidate(raw_input TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := lower(trim(coalesce(raw_input, '')));
  IF position('@' IN v_clean) > 0 THEN
    v_clean := split_part(v_clean, '@', 1);
  END IF;

  v_clean := regexp_replace(v_clean, '[^a-z0-9._]+', '_', 'g');
  v_clean := regexp_replace(v_clean, '\.{2,}', '.', 'g');
  v_clean := regexp_replace(v_clean, '_{2,}', '_', 'g');
  v_clean := regexp_replace(v_clean, '(\._|_\.)', '_', 'g');
  v_clean := regexp_replace(v_clean, '^[._]+|[._]+$', '', 'g');

  IF length(v_clean) < 3 THEN
    v_clean := coalesce(nullif(v_clean, ''), 'usr') || substr('000', 1, 3 - length(coalesce(nullif(v_clean, ''), 'usr')));
  END IF;

  IF length(v_clean) > 30 THEN
    v_clean := regexp_replace(substr(v_clean, 1, 30), '[._]+$', '', 'g');
  END IF;

  IF length(v_clean) < 3 THEN
    v_clean := 'user_001';
  END IF;

  RETURN v_clean;
END;
$$;

-- 2. Add username column to public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username TEXT;

-- 3. Backfill any existing profiles lacking a valid username (preserving 'admin' for Chief Admin)
DO $$
DECLARE
  rec RECORD;
  v_base TEXT;
  v_candidate TEXT;
  v_suffix INT;
BEGIN
  FOR rec IN
    SELECT id, email, role, username
    FROM public.profiles
    ORDER BY
      CASE WHEN lower(coalesce(email, '')) = 'admin@college.edu' OR role::text = 'admin' THEN 0 ELSE 1 END,
      created_at ASC
  LOOP
    IF rec.username IS NOT NULL AND rec.username ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$' AND rec.username !~ '(\.\.|__|_\.|\._)' THEN
      v_candidate := lower(rec.username);
    ELSIF lower(coalesce(rec.email, '')) = 'admin@college.edu' THEN
      v_candidate := 'admin';
    ELSE
      v_candidate := public.sanitize_username_candidate(rec.email);
    END IF;

    v_base := substr(v_candidate, 1, 24);
    v_base := regexp_replace(v_base, '[._]+$', '', 'g');
    IF length(v_base) < 3 THEN
      v_base := 'usr';
    END IF;

    v_suffix := 0;
    WHILE EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE lower(p.username) = lower(v_candidate)
        AND p.id <> rec.id
    ) LOOP
      v_suffix := v_suffix + 1;
      v_candidate := substr(v_base, 1, 30 - length(v_suffix::TEXT) - 1) || '_' || v_suffix::TEXT;
    END LOOP;

    UPDATE public.profiles
    SET username = lower(v_candidate)
    WHERE id = rec.id;
  END LOOP;
END;
$$;

-- 4. Enforce uniqueness and format constraints on public.profiles.username
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_uidx
  ON public.profiles (lower(username));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_username_format_chk;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format_chk
  CHECK (
    username ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$'
    AND username !~ '(\.\.|__|_\.|\._)'
  );

ALTER TABLE public.profiles
  ALTER COLUMN username SET NOT NULL;

-- 5. Sync username into auth.users metadata for existing rows
UPDATE auth.users u
SET raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p.username)
FROM public.profiles p
WHERE p.id = u.id
  AND coalesce(u.raw_user_meta_data->>'username', '') <> p.username;

-- 6. Update handle_new_user() trigger so sign-ups store validated username
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_username TEXT;
  v_username TEXT;
  v_base TEXT;
  v_suffix INT := 0;
  v_role TEXT;
BEGIN
  v_raw_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    split_part(new.email, '@', 1)
  );
  v_username := public.sanitize_username_candidate(v_raw_username);
  v_base := substr(v_username, 1, 24);
  v_base := regexp_replace(v_base, '[._]+$', '', 'g');
  IF length(v_base) < 3 THEN
    v_base := 'usr';
  END IF;

  WHILE EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE lower(p.username) = lower(v_username)
      AND p.id <> new.id
  ) LOOP
    v_suffix := v_suffix + 1;
    v_username := substr(v_base, 1, 30 - length(v_suffix::TEXT) - 1) || '_' || v_suffix::TEXT;
  END LOOP;

  v_role := lower(coalesce(nullif(new.raw_app_meta_data->>'role', ''), nullif(new.raw_user_meta_data->>'role', ''), 'student'));
  IF v_role NOT IN ('student', 'coordinator', 'admin') THEN
    v_role := 'student';
  END IF;

  INSERT INTO public.profiles (
    id,
    username,
    email,
    full_name,
    role,
    approval_status,
    is_active,
    must_change_password
  )
  VALUES (
    new.id,
    v_username,
    lower(new.email),
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), v_username),
    v_role::user_role,
    CASE WHEN v_role = 'admin' THEN 'approved' ELSE 'pending' END,
    CASE WHEN v_role = 'admin' THEN true ELSE false END,
    false
  )
  ON CONFLICT (id) DO UPDATE SET
    username = coalesce(public.profiles.username, EXCLUDED.username),
    email = EXCLUDED.email,
    full_name = coalesce(nullif(public.profiles.full_name, ''), EXCLUDED.full_name);

  RETURN new;
END;
$$;

-- 7. Update pre-login status RPC to resolve username -> account status & internal auth_email
DROP FUNCTION IF EXISTS public.get_account_login_status(TEXT) CASCADE;

CREATE OR REPLACE FUNCTION public.get_account_login_status(lookup_username TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lookup TEXT := lower(trim(coalesce(lookup_username, '')));
  rec RECORD;
BEGIN
  IF v_lookup = '' THEN
    RETURN jsonb_build_object('exists', false);
  END IF;

  SELECT username, email, approval_status, is_active, role::text AS role
  INTO rec
  FROM public.profiles
  WHERE lower(username) = v_lookup
     OR (v_lookup = 'admin' AND lower(email) = 'admin@college.edu')
     OR lower(email) = v_lookup
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('exists', false);
  END IF;

  RETURN jsonb_build_object(
    'exists', true,
    'username', rec.username,
    'auth_email', rec.email,
    'approval_status', coalesce(rec.approval_status, 'approved'),
    'is_active', coalesce(rec.is_active, true),
    'role', lower(coalesce(rec.role, 'student'))
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_account_login_status(TEXT) TO anon, authenticated;
