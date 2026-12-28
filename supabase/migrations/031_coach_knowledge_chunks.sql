-- 031 — Becoming for Coaches: the searchable text, and the first search.
--
-- Extraction turns a source into passages ("chunks"). Each passage keeps a
-- heading (the nearest markdown heading, or the document's title) so a citation
-- can say "The Image pillar — Module 3" rather than "a document".
--
-- Search runs on Postgres full text from today, with no key and no external
-- service: the tsv column and its GIN index are always there. 033 adds the
-- pgvector column and the embedding search for when an embeddings key exists.
--
-- Additive only. New table, new indexes, new functions and policies.

create table if not exists public.coach_knowledge_chunks (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  source_id  uuid not null references public.coach_knowledge_sources(id) on delete cascade,
  position   int not null default 0,
  heading    text not null default '',
  content    text not null,
  chars      int not null generated always as (length(content)) stored,
  tsv        tsvector not null generated always as (
               to_tsvector('english', coalesce(heading, '') || ' ' || content)
             ) stored,
  created_at timestamptz not null default now()
);

create index if not exists coach_knowledge_chunks_source
  on public.coach_knowledge_chunks (source_id, position);
create index if not exists coach_knowledge_chunks_coach
  on public.coach_knowledge_chunks (coach_id);
create index if not exists coach_knowledge_chunks_tsv
  on public.coach_knowledge_chunks using gin (tsv);

alter table public.coach_knowledge_chunks enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_chunks' and policyname = 'coach reads own chunks') then
    create policy "coach reads own chunks" on public.coach_knowledge_chunks
      for select using (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_chunks' and policyname = 'coach writes own chunks') then
    create policy "coach writes own chunks" on public.coach_knowledge_chunks
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_knowledge_chunks' and policyname = 'coach replaces own chunks') then
    create policy "coach replaces own chunks" on public.coach_knowledge_chunks
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;

-- ── Search: ranked full text ───────────────────────────────────────────────
-- security definer so the server can search for a client on their coach's
-- behalf without the client ever holding a read policy on the coach's IP.
-- It takes a coach id explicitly; callers pass the coach of the person asking.
create or replace function public.coach_knowledge_search(
  p_coach uuid,
  p_query text,
  p_limit int default 6
) returns table (
  chunk_id    uuid,
  source_id   uuid,
  title       text,
  kind        text,
  heading     text,
  content     text,
  rank        real
) language sql stable security definer set search_path = public
as $$
  with q as (
    select websearch_to_tsquery('english', coalesce(btrim(p_query), '')) as ts
  )
  select c.id, s.id, s.title, s.kind, c.heading, c.content,
         ts_rank_cd(c.tsv, q.ts)::real as rank
    from public.coach_knowledge_chunks c
    join public.coach_knowledge_sources s on s.id = c.source_id
    cross join q
   where c.coach_id = p_coach
     and s.status = 'ready'
     and c.tsv @@ q.ts
   order by rank desc, c.position asc
   limit greatest(1, least(coalesce(p_limit, 6), 20))
$$;

-- ── Search: the fallback ───────────────────────────────────────────────────
-- A coach's material is full of names, frameworks and half-words that the
-- English stemmer drops ("EPICC", "skip-level"). When the ranked search finds
-- nothing, match the query's own words as substrings instead of giving up.
create or replace function public.coach_knowledge_search_loose(
  p_coach uuid,
  p_query text,
  p_limit int default 6
) returns table (
  chunk_id    uuid,
  source_id   uuid,
  title       text,
  kind        text,
  heading     text,
  content     text,
  rank        real
) language sql stable security definer set search_path = public
as $$
  with words as (
    select distinct w
      from regexp_split_to_table(lower(coalesce(p_query, '')), '[^a-z0-9]+') as w
     where length(w) >= 3
     limit 8
  )
  select c.id, s.id, s.title, s.kind, c.heading, c.content,
         (select count(*)::real from words where lower(c.content) like '%' || words.w || '%') as rank
    from public.coach_knowledge_chunks c
    join public.coach_knowledge_sources s on s.id = c.source_id
   where c.coach_id = p_coach
     and s.status = 'ready'
     and exists (select 1 from words where lower(c.content) like '%' || words.w || '%')
   order by rank desc, c.position asc
   limit greatest(1, least(coalesce(p_limit, 6), 20))
$$;
