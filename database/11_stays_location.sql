-- ==============================================================================
-- IV CONNECT — HOTEL LOCATION & AUTO-DERIVED ADDRESS ON STAYS
-- ==============================================================================
-- Adds optional location (text or Google Maps URL) and address columns to
-- public.stays so Admins can set Hotel Name & Location when starting room
-- allocation. Safe and idempotent to run in Supabase SQL Editor.
-- ==============================================================================

ALTER TABLE public.stays ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.stays ADD COLUMN IF NOT EXISTS address  TEXT;
