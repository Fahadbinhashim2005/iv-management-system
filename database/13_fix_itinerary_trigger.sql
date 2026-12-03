-- ==============================================================================
-- IV CONNECT — FIX ITINERARY AUDIT TRIGGER (record "new" has no field status / status_override)
-- ==============================================================================
-- Fixes PL/pgSQL trigger public.log_itinerary_change() so table-specific
-- columns (status on itineraries, status_override on itinerary_stops,
-- itinerary_id on days/stops) are read safely from JSONB instead of typed
-- NEW/OLD record fields across itineraries, itinerary_days, and itinerary_stops.
-- Safe and idempotent to run directly in Supabase SQL Editor.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.log_itinerary_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entity TEXT;
  v_itinerary_id UUID;
  v_entity_id UUID;
  v_action TEXT;
  v_before JSONB;
  v_after JSONB;
BEGIN
  v_before := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_after := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;

  IF TG_TABLE_NAME = 'itineraries' THEN
    v_entity := 'itinerary';
    v_entity_id := COALESCE((v_after->>'id')::UUID, (v_before->>'id')::UUID);
    v_itinerary_id := v_entity_id;
  ELSIF TG_TABLE_NAME = 'itinerary_days' THEN
    v_entity := 'day';
    v_entity_id := COALESCE((v_after->>'id')::UUID, (v_before->>'id')::UUID);
    v_itinerary_id := COALESCE((v_after->>'itinerary_id')::UUID, (v_before->>'itinerary_id')::UUID);
  ELSE
    v_entity := 'stop';
    v_entity_id := COALESCE((v_after->>'id')::UUID, (v_before->>'id')::UUID);
    v_itinerary_id := COALESCE((v_after->>'itinerary_id')::UUID, (v_before->>'itinerary_id')::UUID);
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := 'create';
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'delete';
  ELSE
    v_action := 'update';
    IF v_entity = 'itinerary' AND (v_after->>'status') IS DISTINCT FROM (v_before->>'status') THEN
      IF (v_after->>'status') = 'published' THEN
        v_action := 'publish';
      ELSIF (v_before->>'status') = 'published' THEN
        v_action := 'unpublish';
      END IF;
    ELSIF v_entity = 'stop' AND (v_after->>'status_override') IS DISTINCT FROM (v_before->>'status_override') THEN
      v_action := 'override';
    END IF;
  END IF;

  INSERT INTO public.itinerary_changes (itinerary_id, entity, entity_id, action, before, after, actor)
  VALUES (v_itinerary_id, v_entity, v_entity_id, v_action, v_before, v_after, auth.uid());

  RETURN COALESCE(NEW, OLD);
END;
$$;
