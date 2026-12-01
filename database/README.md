# IV Connect Database Scripts & Apply Order

Apply the SQL files in **Supabase → SQL Editor** in the order below. All schema migrations are written to be idempotent (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`).

## Required Production Migrations (Apply in Order)

1. `schema.sql` — Base core schema (`profiles`, `industrial_visits`, `visit_enrollments`, base policies).
2. `01_auth_schema.sql` — Auth helpers (`jwt_role`, `handle_new_user`), `audit_logs`.
3. `03_editable_student_profiles.sql` — Student-editable profile columns (`roll_no`, `department`, `batch`, `semester`, `consent_given`, `avatar_*`), `trip_assignments`, and auto-confirm trigger.
4. `04_attendance.sql` — QR attendance tables (`attendance_sessions`, `attendance_session_secrets`, `attendance_records`, `attendance_audit_log`), RLS, and `supabase_realtime` publication.
5. `05_announcements_updates.sql` — Broadcast notices & Google Maps coordinates (`announcements`) + RLS.
6. `06_room_allocation.sql` — Gender-safe, atomic room selection (`stays`, `room_types`, `rooms`, `room_allocations`, `room_audit_log`, `select_room` / `switch_room` RPCs).
7. `07_coordinator_type.sql` — Adds `coordinator_type` (`faculty` | `student`) on `public.profiles`.
8. `07_itineraries.sql` *(also mirrored in `supabase/migrations/20261128095000_itineraries.sql`)* — Data-driven itinerary builder, `student_itinerary_stops` view (hides `staff_note`), live bus tracking (`bus_locations`), audit trail (`itinerary_changes`), `itinerary-media` storage bucket, and realtime publication.
9. `07_proposed_changes.sql` — `public.get_trip_helplines()` RPC (auto-exposes approved coordinator & chief faculty phones to authenticated users) + legacy `visit_days`/`itinerary_items` RLS.

## Optional Data Seed (Run Once Before Event If Needed)

- `08_seed_iv_2026.sql` — Idempotently seeds and activates **Industrial Visit 2026** (`2026-12-05` to `2026-12-14`, `Day 0`–`Day 9`, Rajasthan & Delhi route). Do **not** run again after admins start editing or uploading photos in `/admin/itineraries`, because it replaces the seeded itinerary ID.

## NEVER RUN ON PRODUCTION

- `02_reset_sample_data.sql` — **DESTRUCTIVE**: runs `TRUNCATE ... RESTART IDENTITY CASCADE` across all application tables including `public.profiles`. Only for local/staging resets.

## Verification

- `verify_rls.sql` — Read-only SQL checks to verify RLS is enabled on every table (`rowsecurity = true`) and sensitive tables expose no public/anon access.
