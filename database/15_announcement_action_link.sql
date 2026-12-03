-- ==============================================================================
-- IV CONNECT — OPTIONAL EXTERNAL / GROUP ACTION LINKS ON ANNOUNCEMENTS
-- ==============================================================================
-- Adds action_url and action_label to public.announcements so coordinators can
-- share WhatsApp group links, Google Drive folders, Photos, Forms, etc.
-- ==============================================================================

ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS action_url TEXT;
ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS action_label TEXT;
