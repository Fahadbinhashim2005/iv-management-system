-- ==============================================================================
-- IV CONNECT — OPTIONAL FOOD ALLERGIES COLUMN ON PROFILES
-- ==============================================================================
-- Adds food_allergies TEXT to public.profiles so optional allergy details save
-- directly in Supabase (graceful client fallback exists even before running).
-- ==============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS food_allergies TEXT;
