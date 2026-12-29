-- ─────────────────────────────────────────────────────────────────────────────
-- Triton TA — Migration v6: everything in Supabase, for the hosted version
-- Run in a TEST project first (see docs/TECHNICAL.md "Testing against a Supabase test project").
-- ─────────────────────────────────────────────────────────────────────────────
--
-- Before this, three things were still saved as files on the server even in
-- Supabase mode: the course list, the searchable notes (ChromaDB) and old
-- syllabus files. With this migration the backend keeps nothing on disk when
-- Supabase is configured, so it can run on a host without permanent storage.
--
--   * courses          the course list (the table existed since v2 but was unused)
--   * document_chunks  uploaded notes, split into passages, with their embeddings
--   * match_document_chunks()  the similarity search the chat uses
--
-- Same access rules as migrations_v4: only the backend (service_role) can use
-- these; anon and authenticated get nothing, and RLS stays on as a second barrier.
--
-- Safe to re-run.

-- pgvector stores the embeddings (384 numbers per passage, from all-MiniLM-L6-v2)
create extension if not exists vector with schema extensions;


-- ── Courses ─────────────────────────────────────────────────────────────────
create table if not exists public.courses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete cascade not null,
  course_id   text not null,
  course_code text not null,
  course_name text default '',
  created_at  timestamptz default now(),
  unique (user_id, course_id)
);

-- Keeps the course list in the order the student sees it
alter table public.courses add column if not exists position int not null default 0;

alter table public.courses enable row level security;
revoke all on table public.courses from anon, authenticated;
grant select, insert, update, delete on table public.courses to service_role;


-- ── Searchable notes ────────────────────────────────────────────────────────
create table if not exists public.document_chunks (
  id          text primary key,              -- "<document_id>_<chunk_index>"
  user_id     text not null,
  course_id   text not null,
  document_id text not null,
  source_file text not null,
  chunk_index int  not null,
  text        text not null,
  embedding   extensions.vector(384) not null,
  created_at  timestamptz not null default now()
);

create index if not exists idx_chunks_user_course on public.document_chunks(user_id, course_id);
create index if not exists idx_chunks_user_course_file on public.document_chunks(user_id, course_id, source_file);

alter table public.document_chunks enable row level security;
drop policy if exists "users_own_chunks" on public.document_chunks;
create policy "users_own_chunks" on public.document_chunks
  for all using (user_id = auth.uid()::text);

revoke all on table public.document_chunks from anon, authenticated;
grant select, insert, update, delete on table public.document_chunks to service_role;


-- ── Similarity search ───────────────────────────────────────────────────────
-- Returns one user's passages for one course, closest to the question first.
-- The user and course filters are inside the function, so it can never return
-- another student's notes.
create or replace function public.match_document_chunks(
  p_user_id   text,
  p_course_id text,
  p_query     extensions.vector(384),
  p_count     int
)
returns table (text text, source_file text, chunk_index int, similarity float)
language sql stable
set search_path = public, extensions
as $$
  select c.text, c.source_file, c.chunk_index, 1 - (c.embedding <=> p_query) as similarity
  from public.document_chunks c
  where c.user_id = p_user_id and c.course_id = p_course_id
  order by c.embedding <=> p_query
  limit p_count;
$$;

revoke all on function public.match_document_chunks(text, text, extensions.vector, int) from public, anon, authenticated;
grant execute on function public.match_document_chunks(text, text, extensions.vector, int) to service_role;
