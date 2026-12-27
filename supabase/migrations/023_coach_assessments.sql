-- 023 — Becoming for Coaches: quizzes, mock exams and the scores clients keep.
--
-- Additive only. New tables, new policies. Nothing existing changes.

-- ── An assessment: a quiz at the end of a module, or a timed mock exam ─────
create table if not exists public.coach_assessments (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  program_id uuid references public.coach_programs(id) on delete set null,
  module_id  uuid references public.coach_modules(id) on delete set null,
  kind       text not null default 'quiz' check (kind in ('quiz', 'exam')),
  title      text not null,
  minutes    int,
  pass_mark  int not null default 60 check (pass_mark between 0 and 100),
  created_at timestamptz not null default now()
);

create index if not exists coach_assessments_coach on public.coach_assessments (coach_id);
alter table public.coach_assessments enable row level security;

-- ── The question bank ──────────────────────────────────────────────────────
create table if not exists public.coach_questions (
  id            uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.coach_assessments(id) on delete cascade,
  position      int not null default 0,
  prompt        text not null,
  options       jsonb not null default '[]'::jsonb,
  correct_index int not null default 0,
  topic         text not null default '',
  explanation   text not null default ''
);

create index if not exists coach_questions_assessment on public.coach_questions (assessment_id, position);
alter table public.coach_questions enable row level security;

-- ── A client's attempt, with its score kept ────────────────────────────────
create table if not exists public.coach_attempts (
  id            uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.coach_assessments(id) on delete cascade,
  client_id     uuid not null references auth.users(id) on delete cascade,
  started_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  score         int,
  max_score     int,
  passed        boolean,
  answers       jsonb not null default '[]'::jsonb,
  weak_topics   text[] not null default '{}'
);

create index if not exists coach_attempts_client on public.coach_attempts (client_id, assessment_id);
alter table public.coach_attempts enable row level security;

-- ── Who may read and write what ────────────────────────────────────────────
create or replace function public.owns_assessment(a uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_assessments s where s.id = a and public.owns_coach(s.coach_id)) $$;

create or replace function public.reads_assessment(a uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_assessments s where s.id = a
        and (public.owns_coach(s.coach_id) or public.is_client_of(s.coach_id))) $$;

-- ── Policies ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_assessments' and policyname = 'coach reads own assessments') then
    create policy "coach reads own assessments" on public.coach_assessments
      for select using (public.owns_coach(coach_id) or public.is_client_of(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_assessments' and policyname = 'coach writes own assessments') then
    create policy "coach writes own assessments" on public.coach_assessments
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_assessments' and policyname = 'coach updates own assessments') then
    create policy "coach updates own assessments" on public.coach_assessments
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_assessments' and policyname = 'coach deletes own assessments') then
    create policy "coach deletes own assessments" on public.coach_assessments
      for delete using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_questions' and policyname = 'coach reads own questions') then
    create policy "coach reads own questions" on public.coach_questions
      for select using (public.reads_assessment(assessment_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_questions' and policyname = 'coach writes own questions') then
    create policy "coach writes own questions" on public.coach_questions
      for insert with check (public.owns_assessment(assessment_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_questions' and policyname = 'coach updates own questions') then
    create policy "coach updates own questions" on public.coach_questions
      for update using (public.owns_assessment(assessment_id)) with check (public.owns_assessment(assessment_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_questions' and policyname = 'coach deletes own questions') then
    create policy "coach deletes own questions" on public.coach_questions
      for delete using (public.owns_assessment(assessment_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_attempts' and policyname = 'client or coach reads attempts') then
    create policy "client or coach reads attempts" on public.coach_attempts
      for select using (client_id = auth.uid() or public.is_coach_for(client_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_attempts' and policyname = 'client records own attempt') then
    create policy "client records own attempt" on public.coach_attempts
      for insert with check (client_id = auth.uid() and public.reads_assessment(assessment_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_attempts' and policyname = 'client updates own attempt') then
    create policy "client updates own attempt" on public.coach_attempts
      for update using (client_id = auth.uid()) with check (client_id = auth.uid());
  end if;
end $$;
