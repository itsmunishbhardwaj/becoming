-- 030 — Becoming for Coaches: the coach's knowledge, as sources.
--
-- The PRD asks the AI twin to be trained on the coach's own IP: framework
-- documents, worksheets, slide decks, video and podcast transcripts (§3A
-- "Train it on the coach's IP"), with "a per-tenant persona record plus a
-- search index of the coach's uploaded content" (§5 "Under the hood").
--
-- This file holds the sources: one row per thing the coach put in. The text
-- that comes out of it lives in 031 (coach_knowledge_chunks), the index in
-- 031 and 033, the voice in 032.
--
-- Additive only. New table, new policies. Nothing existing changes.

create table if not exists public.coach_knowledge_sources (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches(id) on delete cascade,
  title        text not null,
  -- what it is, so extraction and the citation line know how to treat it
  kind         text not null default 'document'
               check (kind in ('document', 'link', 'note', 'lesson', 'transcript')),
  -- where the bytes are: a Supabase Storage path (owned by the content hub),
  -- a public URL to fetch, or nothing at all when the coach typed it in.
  storage_path text,
  source_url   text,
  mime_type    text,
  -- extraction state, so the studio can show "reading…" and then "ready"
  status       text not null default 'queued'
               check (status in ('queued', 'extracting', 'ready', 'failed')),
  error        text,
  bytes        int,
  chars        int not null default 0,
  chunks       int not null default 0,
  meta         jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint coach_knowledge_sources_has_a_body
    check (storage_path is not null or source_url is not null or kind = 'note')
);

create index if not exists coach_knowledge_sources_coach
  on public.coach_knowledge_sources (coach_id, created_at desc);

-- One coach cannot file the same document twice under the same path.
create unique index if not exists coach_knowledge_sources_path
  on public.coach_knowledge_sources (coach_id, storage_path)
  where storage_path is not null;

alter table public.coach_knowledge_sources enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_sources' and policyname = 'coach reads own knowledge') then
    create policy "coach reads own knowledge" on public.coach_knowledge_sources
      for select using (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_sources' and policyname = 'coach adds own knowledge') then
    create policy "coach adds own knowledge" on public.coach_knowledge_sources
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_sources' and policyname = 'coach updates own knowledge') then
    create policy "coach updates own knowledge" on public.coach_knowledge_sources
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_sources' and policyname = 'coach removes own knowledge') then
    create policy "coach removes own knowledge" on public.coach_knowledge_sources
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;
