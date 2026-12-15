-- ─────────────────────────────────────────────────────────────────────────────
-- Triton TA — Migration v3: remove the pooled trending_topics view
-- Run in a TEST project first (see README "Testing against a Supabase test project").
-- ─────────────────────────────────────────────────────────────────────────────
--
-- migrations_v2.sql created `trending_topics`, a view counting every user's
-- unresolved homework errors by course and topic. A Postgres view runs with
-- its owner's privileges, so it skips the row-level security on
-- homework_errors. If the API roles can select from it (Supabase's default
-- grants on the public schema usually allow this), anyone holding the
-- project's public anon key can read every course's free-text topic names and
-- counts, without signing in.
--
-- The backend never used this view and no longer pools topics across users,
-- so it is dropped rather than secured.

drop view if exists public.trending_topics;
