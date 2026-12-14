-- ─────────────────────────────────────────────────────────────────────────────
-- Triton TA — Migration v4: explicit table privileges
-- Run in a TEST project first (see README "Testing against a Supabase test project").
-- ─────────────────────────────────────────────────────────────────────────────
--
-- schema.sql and migrations_v2.sql never granted table privileges; they relied
-- on Supabase's old default grants on the public schema. Newer projects don't
-- grant these automatically. On a new test project (checked 2026-11-20), even
-- service_role got "permission denied for table homework_errors", so every
-- backend read and write returned 503.
--
-- Only the backend queries these tables, using the service key. The frontend
-- and Chrome extension go through the backend API and never query tables
-- directly. So:
--   * service_role gets exactly what the backend uses;
--   * anon and authenticated get nothing, even on projects whose old default
--     grants gave it to them. The RLS policies stay as a second barrier.
--
-- Safe to re-run.

revoke all on table public.homework_errors    from anon, authenticated;
revoke all on table public.documents_registry from anon, authenticated;
revoke all on table public.assignments        from anon, authenticated;
revoke all on table public.courses            from anon, authenticated;   -- unused by the app

grant select, insert, update, delete on table public.homework_errors    to service_role;
grant select, insert, update, delete on table public.documents_registry to service_role;
grant select, insert, update, delete on table public.assignments        to service_role;
