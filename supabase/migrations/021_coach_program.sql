-- 021 — Becoming for Coaches: the coach's program (modules, lessons, progress).
--
-- Additive only. New tables, new functions, new policies. Nothing existing is
-- altered or dropped.

-- ── Program ────────────────────────────────────────────────────────────────
create table if not exists public.coach_programs (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  name       text not null default '',
  blurb      text not null default '',
  weeks      int,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists coach_programs_coach on public.coach_programs (coach_id);
alter table public.coach_programs enable row level security;

-- ── Modules (a program's weeks) ────────────────────────────────────────────
create table if not exists public.coach_modules (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references public.coach_programs(id) on delete cascade,
  title        text not null,
  blurb        text not null default '',
  position     int not null default 0,
  unlocks_week int,
  created_at   timestamptz not null default now()
);

create index if not exists coach_modules_program on public.coach_modules (program_id, position);
alter table public.coach_modules enable row level security;

-- ── Lessons ────────────────────────────────────────────────────────────────
create table if not exists public.coach_lessons (
  id           uuid primary key default gen_random_uuid(),
  module_id    uuid not null references public.coach_modules(id) on delete cascade,
  title        text not null,
  kind         text not null default 'reading'
               check (kind in ('video', 'reading', 'practice', 'worksheet')),
  body         text not null default '',
  video_url    text,
  duration_min int,
  position     int not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists coach_lessons_module on public.coach_lessons (module_id, position);
alter table public.coach_lessons enable row level security;

-- ── A client's progress through a lesson ───────────────────────────────────
create table if not exists public.coach_lesson_progress (
  id         uuid primary key default gen_random_uuid(),
  lesson_id  uuid not null references public.coach_lessons(id) on delete cascade,
  client_id  uuid not null references auth.users(id) on delete cascade,
  status     text not null default 'not_started'
             check (status in ('not_started', 'in_progress', 'done')),
  percent    int not null default 0 check (percent between 0 and 100),
  updated_at timestamptz not null default now(),
  constraint coach_lesson_progress_unique unique (lesson_id, client_id)
);

create index if not exists coach_lesson_progress_client on public.coach_lesson_progress (client_id);
alter table public.coach_lesson_progress enable row level security;

-- ── Who may read and write what ────────────────────────────────────────────
create or replace function public.owns_program(p uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_programs pr where pr.id = p and public.owns_coach(pr.coach_id)) $$;

create or replace function public.reads_program(p uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_programs pr where pr.id = p
        and (public.owns_coach(pr.coach_id) or public.is_client_of(pr.coach_id))) $$;

create or replace function public.owns_module(m uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_modules mo where mo.id = m and public.owns_program(mo.program_id)) $$;

create or replace function public.reads_module(m uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_modules mo where mo.id = m and public.reads_program(mo.program_id)) $$;

create or replace function public.owns_lesson(l uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_lessons le where le.id = l and public.owns_module(le.module_id)) $$;

create or replace function public.reads_lesson(l uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_lessons le where le.id = l and public.reads_module(le.module_id)) $$;

-- ── Policies ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_programs' and policyname = 'coach reads own programs') then
    create policy "coach reads own programs" on public.coach_programs
      for select using (public.owns_coach(coach_id) or public.is_client_of(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_programs' and policyname = 'coach writes own programs') then
    create policy "coach writes own programs" on public.coach_programs
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_programs' and policyname = 'coach updates own programs') then
    create policy "coach updates own programs" on public.coach_programs
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_programs' and policyname = 'coach deletes own programs') then
    create policy "coach deletes own programs" on public.coach_programs
      for delete using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_modules' and policyname = 'coach reads own modules') then
    create policy "coach reads own modules" on public.coach_modules
      for select using (public.reads_program(program_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_modules' and policyname = 'coach writes own modules') then
    create policy "coach writes own modules" on public.coach_modules
      for insert with check (public.owns_program(program_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_modules' and policyname = 'coach updates own modules') then
    create policy "coach updates own modules" on public.coach_modules
      for update using (public.owns_program(program_id)) with check (public.owns_program(program_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_modules' and policyname = 'coach deletes own modules') then
    create policy "coach deletes own modules" on public.coach_modules
      for delete using (public.owns_program(program_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lessons' and policyname = 'coach reads own lessons') then
    create policy "coach reads own lessons" on public.coach_lessons
      for select using (public.reads_module(module_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lessons' and policyname = 'coach writes own lessons') then
    create policy "coach writes own lessons" on public.coach_lessons
      for insert with check (public.owns_module(module_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lessons' and policyname = 'coach updates own lessons') then
    create policy "coach updates own lessons" on public.coach_lessons
      for update using (public.owns_module(module_id)) with check (public.owns_module(module_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lessons' and policyname = 'coach deletes own lessons') then
    create policy "coach deletes own lessons" on public.coach_lessons
      for delete using (public.owns_module(module_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lesson_progress' and policyname = 'client reads own progress') then
    create policy "client reads own progress" on public.coach_lesson_progress
      for select using (client_id = auth.uid() or public.is_coach_for(client_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lesson_progress' and policyname = 'client writes own progress') then
    create policy "client writes own progress" on public.coach_lesson_progress
      for insert with check (client_id = auth.uid() and public.reads_lesson(lesson_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_lesson_progress' and policyname = 'client updates own progress') then
    create policy "client updates own progress" on public.coach_lesson_progress
      for update using (client_id = auth.uid()) with check (client_id = auth.uid());
  end if;
end $$;
