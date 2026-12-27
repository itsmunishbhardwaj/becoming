-- 025 — Becoming for Coaches: the content library (PDFs, worksheets, audio, links).
--
-- Additive only. New table, new policies. Nothing existing changes.
--
-- One table holds two kinds of material, told apart by `area`:
--   'library'   what clients see on the Library card (worksheets, audio, links)
--   'knowledge' what the coach gave the AI to teach from (coach-only)
-- Both can point at a file in the coach-content bucket (`storage_path`) or at
-- an outside link (`link_url`).

create table if not exists public.coach_library (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches(id) on delete cascade,
  title        text not null,
  kind         text not null default 'document'
               check (kind in ('document', 'pdf', 'worksheet', 'audio', 'video', 'link', 'template', 'image', 'other')),
  area         text not null default 'library'
               check (area in ('library', 'knowledge')),
  description  text not null default '',
  link_url     text not null default '',
  storage_path text,
  file_name    text not null default '',
  mime_type    text not null default '',
  size_bytes   bigint not null default 0,
  position     int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists coach_library_coach on public.coach_library (coach_id, area, position);

alter table public.coach_library enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_library' and policyname = 'coach reads own library') then
    create policy "coach reads own library" on public.coach_library
      for select using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_library' and policyname = 'client reads shared library') then
    create policy "client reads shared library" on public.coach_library
      for select using (area = 'library' and public.is_client_of(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_library' and policyname = 'coach adds own library') then
    create policy "coach adds own library" on public.coach_library
      for insert with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_library' and policyname = 'coach updates own library') then
    create policy "coach updates own library" on public.coach_library
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_library' and policyname = 'coach deletes own library') then
    create policy "coach deletes own library" on public.coach_library
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;
