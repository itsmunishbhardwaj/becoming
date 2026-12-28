-- 036 — Becoming for Coaches: homework with feedback.
--
-- PRD 3B "Homework with feedback: client submits text, file or voice note;
-- coach or AI replies" and 5 "Coach messages to clients".
--
-- Additive only: new tables, new functions, new policies on the storage
-- objects the content hub owns (bucket `coach-content`, paths
-- <coach_id>/homework/<client_id>/<file>). Nothing existing is altered or
-- dropped. Undo with
--   drop table public.coach_homework_entries, public.coach_homework cascade;

-- ── A piece of homework a coach sets ───────────────────────────────────────
create table if not exists public.coach_homework (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  module_id  uuid references public.coach_modules(id) on delete set null,
  lesson_id  uuid references public.coach_lessons(id) on delete set null,
  title      text not null,
  brief      text not null default '',
  -- what the client may send back; 'any' lets them choose
  kind       text not null default 'any' check (kind in ('any', 'text', 'file', 'voice')),
  due_at     timestamptz,
  position   int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists coach_homework_coach on public.coach_homework (coach_id, position);
create index if not exists coach_homework_module on public.coach_homework (module_id);
alter table public.coach_homework enable row level security;

-- ── The thread under it: the client's submission, the coach's reply ────────
-- One row per turn, so both sides read the same thread in the same order.
create table if not exists public.coach_homework_entries (
  id            uuid primary key default gen_random_uuid(),
  homework_id   uuid not null references public.coach_homework(id) on delete cascade,
  client_id     uuid not null references auth.users(id) on delete cascade,
  author_id     uuid not null references auth.users(id) on delete cascade,
  role          text not null check (role in ('submission', 'feedback')),
  body          text not null default '',
  file_path     text,
  file_name     text,
  file_type     text,
  file_bytes    bigint,
  voice_path    text,
  voice_seconds int,
  created_at    timestamptz not null default now()
);

create index if not exists coach_homework_entries_thread
  on public.coach_homework_entries (homework_id, created_at);
create index if not exists coach_homework_entries_client
  on public.coach_homework_entries (client_id, created_at desc);
alter table public.coach_homework_entries enable row level security;

-- ── Who may read and write what ────────────────────────────────────────────
create or replace function public.owns_homework(h uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coach_homework w
        where w.id = h and public.owns_coach(w.coach_id)) $$;

create or replace function public.reads_homework(h uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coach_homework w
        where w.id = h
          and (public.owns_coach(w.coach_id) or public.is_client_of(w.coach_id))) $$;

create or replace function public.homework_coach(h uuid) returns uuid
  language sql stable security definer set search_path = public
as $$ select w.coach_id from public.coach_homework w where w.id = h $$;

-- ── Policies ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework' and policyname = 'coach and client read homework') then
    create policy "coach and client read homework" on public.coach_homework
      for select using (public.reads_homework(id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework' and policyname = 'coach sets homework') then
    create policy "coach sets homework" on public.coach_homework
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework' and policyname = 'coach edits own homework') then
    create policy "coach edits own homework" on public.coach_homework
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework' and policyname = 'coach deletes own homework') then
    create policy "coach deletes own homework" on public.coach_homework
      for delete using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework_entries' and policyname = 'thread is readable to both sides') then
    create policy "thread is readable to both sides" on public.coach_homework_entries
      for select using (public.reads_homework(homework_id) and (client_id = auth.uid() or public.owns_homework(homework_id)));
  end if;
  -- A client submits as themselves, on homework set by their own coach.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework_entries' and policyname = 'client submits their own work') then
    create policy "client submits their own work" on public.coach_homework_entries
      for insert with check (
        role = 'submission'
        and client_id = auth.uid()
        and author_id = auth.uid()
        and public.is_client_of(public.homework_coach(homework_id)));
  end if;
  -- The coach replies in the same thread, as themselves, to that client.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework_entries' and policyname = 'coach replies to a submission') then
    create policy "coach replies to a submission" on public.coach_homework_entries
      for insert with check (
        role = 'feedback'
        and author_id = auth.uid()
        and public.owns_homework(homework_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_homework_entries' and policyname = 'author edits their own turn') then
    create policy "author edits their own turn" on public.coach_homework_entries
      for update using (author_id = auth.uid()) with check (author_id = auth.uid());
  end if;
end $$;

-- ── The files a submission can carry ───────────────────────────────────────
-- The bucket belongs to the content hub (026). These policies only cover the
-- homework prefix inside it: <coach_id>/homework/<client_id>/<file>.
create or replace function public.safe_uuid(t text) returns uuid
  language plpgsql immutable
as $$ begin
  return t::uuid;
exception when others then
  return null;
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'homework files: client writes their own') then
      create policy "homework files: client writes their own" on storage.objects
        for insert to authenticated with check (
          bucket_id = 'coach-content'
          and (storage.foldername(name))[2] = 'homework'
          and public.safe_uuid((storage.foldername(name))[3]) = auth.uid()
          and public.is_client_of(public.safe_uuid((storage.foldername(name))[1])));
    end if;

    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'homework files: both sides read') then
      create policy "homework files: both sides read" on storage.objects
        for select to authenticated using (
          bucket_id = 'coach-content'
          and (storage.foldername(name))[2] = 'homework'
          and (public.owns_coach(public.safe_uuid((storage.foldername(name))[1]))
               or public.safe_uuid((storage.foldername(name))[3]) = auth.uid()));
    end if;

    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'homework files: client replaces their own') then
      create policy "homework files: client replaces their own" on storage.objects
        for update to authenticated using (
          bucket_id = 'coach-content'
          and (storage.foldername(name))[2] = 'homework'
          and public.safe_uuid((storage.foldername(name))[3]) = auth.uid())
        with check (
          bucket_id = 'coach-content'
          and (storage.foldername(name))[2] = 'homework'
          and public.safe_uuid((storage.foldername(name))[3]) = auth.uid());
    end if;
  end if;
end $$;

-- ── What a client sees on their side ───────────────────────────────────────
-- One row per piece of homework for one client: the homework, their latest
-- submission, whether the coach has replied, and the count of turns.
create or replace function public.my_homework() returns jsonb
  language sql stable security definer set search_path = public
as $$
  with me as (select auth.uid() as uid),
  mine as (
    select w.*, cc.joined_at
      from public.coach_homework w
      join public.coach_clients cc on cc.coach_id = w.coach_id and cc.client_id = (select uid from me)
  )
  select coalesce(jsonb_agg(row order by due), '[]'::jsonb) from (
    select jsonb_build_object(
             'id', m.id,
             'title', m.title,
             'brief', m.brief,
             'kind', m.kind,
             'due_at', m.due_at,
             'module_id', m.module_id,
             'turns', (select count(*) from public.coach_homework_entries e
                        where e.homework_id = m.id and e.client_id = m.client_id_of),
             'submitted_at', (select max(e.created_at) from public.coach_homework_entries e
                               where e.homework_id = m.id and e.client_id = m.client_id_of and e.role = 'submission'),
             'replied_at', (select max(e.created_at) from public.coach_homework_entries e
                             where e.homework_id = m.id and e.client_id = m.client_id_of and e.role = 'feedback')
           ) as row,
           m.due_at as due
      from (select w.*, (select uid from me) as client_id_of from mine w) m
  ) s;
$$;
