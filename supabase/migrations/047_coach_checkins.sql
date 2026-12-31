-- 047 — Becoming for Coaches: the daily check-in, stored.
--
-- PRD §3B "Daily check-in and levers" and §3E "Coach KPIs". Until now the
-- morning question on the client's Today screen was a fixed string in
-- brand.ts and the answer was thrown away, so a coach's dashboard had no
-- client activity to read: "what a client does today shows up on the coach's
-- dashboard tonight" could not be true.
--
-- Two tables and the functions around them:
--   coach_prompts   the coach's own questions, in their order (PRD §3C
--                   "coach-written reflection prompts")
--   coach_checkins  one row per client per day: the question asked, the
--                   answer, and how the day felt
--
-- The question of the day is chosen in TypeScript (src/app/core/checkin.ts)
-- and passed in, so the rule lives in one place with its tests rather than
-- being written twice in two languages.
--
-- Additive only.

-- ── The coach's questions ──────────────────────────────────────────────────
create table if not exists public.coach_prompts (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  text       text not null,
  position   int  not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists coach_prompts_coach on public.coach_prompts (coach_id, position);

alter table public.coach_prompts enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_prompts' and policyname = 'coach reads own prompts') then
    create policy "coach reads own prompts" on public.coach_prompts
      for select using (public.owns_coach(coach_id) or public.is_client_of(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_prompts' and policyname = 'coach writes own prompts') then
    create policy "coach writes own prompts" on public.coach_prompts
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
end $$;

-- ── The check-in itself ────────────────────────────────────────────────────
create table if not exists public.coach_checkins (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  client_id  uuid not null references auth.users(id) on delete cascade,
  on_date    date not null default current_date,
  question   text not null default '',
  answer     text not null default '',
  mood       smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint coach_checkins_once_per_day unique (client_id, on_date)
);

create index if not exists coach_checkins_client on public.coach_checkins (client_id, on_date desc);
create index if not exists coach_checkins_coach  on public.coach_checkins (coach_id, on_date desc);

alter table public.coach_checkins enable row level security;

do $$
begin
  -- The client owns their own answers, and only their own.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_checkins' and policyname = 'client reads own checkins') then
    create policy "client reads own checkins" on public.coach_checkins
      for select using (client_id = auth.uid());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_checkins' and policyname = 'client writes own checkins') then
    create policy "client writes own checkins" on public.coach_checkins
      for insert with check (client_id = auth.uid() and public.is_client_of(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_checkins' and policyname = 'client updates own checkins') then
    create policy "client updates own checkins" on public.coach_checkins
      for update using (client_id = auth.uid()) with check (client_id = auth.uid());
  end if;

  -- The coach reads the check-ins of their own clients, and nobody else's.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_checkins' and policyname = 'coach reads client checkins') then
    create policy "coach reads client checkins" on public.coach_checkins
      for select using (public.owns_coach(coach_id));
  end if;
end $$;

-- ── Writing one ────────────────────────────────────────────────────────────
-- The client saves today's answer. The coach comes from their own membership,
-- never from the client, so a row cannot be written into someone else's tenant.
create or replace function public.coach_save_checkin(
  p_question text,
  p_answer   text,
  p_mood     int default null,
  p_on       date default null
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  me  uuid := auth.uid();
  t   uuid;
  day date := coalesce(p_on, current_date);
  row public.coach_checkins;
begin
  if me is null then return null; end if;
  t := public.my_coach();
  if t is null then return null; end if;

  insert into public.coach_checkins (coach_id, client_id, on_date, question, answer, mood)
  values (t, me, day, coalesce(p_question, ''), coalesce(p_answer, ''), p_mood)
  on conflict (client_id, on_date) do update
    set answer     = excluded.answer,
        question   = excluded.question,
        mood       = coalesce(excluded.mood, public.coach_checkins.mood),
        updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'on_date', row.on_date, 'question', row.question, 'answer', row.answer, 'mood', row.mood);
end $$;

-- ── Reading one's own ──────────────────────────────────────────────────────
create or replace function public.my_checkin(p_on date default null) returns jsonb
  language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('on_date', k.on_date, 'question', k.question,
                            'answer', k.answer, 'mood', k.mood)
    from public.coach_checkins k
   where k.client_id = auth.uid() and k.on_date = coalesce(p_on, current_date)
   limit 1
$$;

-- The days a client has answered, newest first, for their own streak and the
-- coach's numbers. Sixty days is enough for a seven-day rate and a streak.
create or replace function public.my_checkin_days() returns jsonb
  language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(k.on_date order by k.on_date desc), '[]'::jsonb)
    from public.coach_checkins k
   where k.client_id = auth.uid() and k.on_date >= current_date - 60
$$;

-- ── Reading all of them, as a coach ────────────────────────────────────────
-- One row per client: when they joined, and the days they answered. The maths
-- (rate, streak, weekly active, quiet) is in src/app/core/checkin.ts.
create or replace function public.coach_checkin_days(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'client_id', p.client_id,
             'name', p.name,
             'joined', to_char(coalesce(p.joined_at, p.invited_at, p.created_at)::date, 'YYYY-MM-DD'),
             'dates', coalesce((
               select jsonb_agg(to_char(k.on_date, 'YYYY-MM-DD') order by k.on_date desc)
                 from public.coach_checkins k
                where k.coach_id = c and k.client_id = p.client_id
                  and k.on_date >= current_date - 60), '[]'::jsonb))
           order by p.name)
      from (
        select cc.client_id,
               coalesce(nullif(cc.name, ''), cc.email, 'Client') as name,
               cc.joined_at, cc.invited_at, cc.created_at
          from public.coach_clients cc
         where cc.coach_id = c and cc.client_id is not null
      ) p), '[]'::jsonb);
end $$;
