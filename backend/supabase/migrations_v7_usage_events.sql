-- ─────────────────────────────────────────────────────────────────────────────
-- Triton TA — Migration v7: usage events (per-person limits and pilot stats)
-- Run in a TEST project first, then the pilot project.
-- ─────────────────────────────────────────────────────────────────────────────
--
-- One row per action: WHO (user id), WHAT KIND (e.g. "question", "upload")
-- and WHEN. Never the content: no question text, file names, notes or grades.
--
-- Used for:
--   * per-person daily limits (so one account can't use up the AI budget);
--   * the pilot's numbers (sign-ups, imports, people still active after N weeks).
--
-- When someone deletes their account, their rows are kept but re-labelled with
-- a random id that can't be linked back to them, so totals stay honest.
--
-- Same access rules as v4/v6: only the backend (service_role). Safe to re-run.

create table if not exists public.usage_events (
  id         bigint generated always as identity primary key,
  user_id    text not null,
  kind       text not null,
  amount     int  not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_user_kind_time on public.usage_events(user_id, kind, created_at);
create index if not exists idx_usage_time on public.usage_events(created_at);

alter table public.usage_events enable row level security;
revoke all on table public.usage_events from anon, authenticated;
grant select, insert, update, delete on table public.usage_events to service_role;
