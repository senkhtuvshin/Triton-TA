-- ─────────────────────────────────────────────────────────────────────────────
-- Triton TA — Migration v5: keep Canvas assignment ids and exact due times
-- Run in a TEST project first (see README "Testing against a Supabase test project").
-- ─────────────────────────────────────────────────────────────────────────────
--
-- The Canvas import (POST /api/calendar/import/canvas) stores:
--   external_id  canvas:<host>:<canvas course>:<assignment id>. A repeat import
--                updates the row with the same (user, course, external_id).
--   due_at       the exact due instant from Canvas
--   timezone     the user's Canvas time zone (IANA name), used to show due_at
--                and to compute due_date
-- due_date stays the calendar date in that time zone, so existing code works.
-- Manual and older events leave these columns NULL. NULLs never conflict in a
-- unique constraint, so they are unaffected.
--
-- Safe to re-run.

alter table public.assignments add column if not exists external_id text;
alter table public.assignments add column if not exists due_at      timestamptz;
alter table public.assignments add column if not exists timezone    text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_user_course_external_id_key') then
    alter table public.assignments
      add constraint assignments_user_course_external_id_key unique (user_id, course_id, external_id);
  end if;
end $$;
