-- 033 — Becoming for Coaches: the vector index, when the project can run it.
--
-- The PRD's storage decision names "a vector store (pgvector) for the coach's
-- uploaded content" (§5 "Under the hood"). pgvector is an extension, and the
-- app must work on a project that does not have it, so this migration tries to
-- install it and degrades to the full-text search from 031 when it cannot.
--
-- Nothing here is required for search to work. When the extension installs,
-- the embedding column, its index and the vector search function appear; when
-- it does not, `coach_has_vector()` returns false and the app keeps using
-- coach_knowledge_search / coach_knowledge_search_loose.
--
-- Additive only. A guarded extension, a guarded column, a guarded index, and a
-- function created only when the extension is there.

do $$
begin
  create extension if not exists vector;
exception
  when others then
    raise notice 'pgvector not available on this project: %', sqlerrm;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'vector') then
    execute 'alter table public.coach_knowledge_chunks add column if not exists embedding vector(1536)';
    -- ivfflat needs no rows to be created; it is rebuilt as the coach adds material.
    execute 'create index if not exists coach_knowledge_chunks_embedding
               on public.coach_knowledge_chunks using ivfflat (embedding vector_cosine_ops)
               with (lists = 100)';
  end if;
end $$;

create or replace function public.coach_has_vector() returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from pg_extension where extname = 'vector') $$;

-- The embedding column is only added when the extension installed, so the
-- function that reads it is created in the same guarded branch. The embedding
-- arrives as text (a JSON array) and is cast here: that keeps the function
-- signature free of the vector type.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'vector') then
    execute $fn$
      create or replace function public.coach_knowledge_search_vector(
        p_coach uuid,
        p_embedding text,
        p_limit int default 6
      ) returns table (
        chunk_id  uuid,
        source_id uuid,
        title     text,
        kind      text,
        heading   text,
        content   text,
        rank      real
      ) language sql stable security definer set search_path = public
      as $body$
        select c.id, s.id, s.title, s.kind, c.heading, c.content,
               (1 - (c.embedding <=> p_embedding::vector))::real as rank
          from public.coach_knowledge_chunks c
          join public.coach_knowledge_sources s on s.id = c.source_id
         where c.coach_id = p_coach
           and s.status = 'ready'
           and c.embedding is not null
         order by c.embedding <=> p_embedding::vector
         limit greatest(1, least(coalesce(p_limit, 6), 20))
      $body$;
    $fn$;
  end if;
end $$;
