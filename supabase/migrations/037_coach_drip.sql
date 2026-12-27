-- 037 — Becoming for Coaches: drip content, enforced.
--
-- PRD 3B "Drip content: lessons unlock by day or by milestone" and the 5 row
-- "Content hub: modules, video lessons with progress, library, drip schedule".
--
-- The coach's setting lives where the content hub puts it: on the lesson
-- (unlocks_day, unlocks_after_lesson) and on the module (unlocks_week, which
-- has existed since 021). This migration adds nothing the coach edits; it
-- decides, on the server, whether a lesson is open for a given client, and
-- refuses progress on a lesson that is not.
--
-- The two lesson columns belong to 026 (content hub). They are created here
-- only if that migration has not run yet, so this file works on its own and
-- changes nothing when 026 is already in.

alter table public.coach_lessons add column if not exists unlocks_day int;
alter table public.coach_lessons add column if not exists unlocks_after_lesson uuid
  references public.coach_lessons(id) on delete set null;

-- ── When this client started ───────────────────────────────────────────────
create or replace function public.client_joined_at(c uuid, client uuid) returns timestamptz
  language sql stable security definer set search_path = public
as $$ select coalesce(cc.joined_at, cc.invited_at, cc.created_at)
       from public.coach_clients cc
       where cc.coach_id = c and cc.client_id = client
       limit 1 $$;

-- ── Is this lesson open for the signed-in client? ──────────────────────────
-- The order of precedence: the coach always sees everything; a lesson-level
-- day or milestone beats the module's week; the module's week beats nothing.
-- A rule that is set but whose lesson has no progress yet stays closed.
create or replace function public.lesson_unlock_state(l uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  uid      uuid := auth.uid();
  le       record;
  coach    uuid;
  joined   timestamptz;
  opens_at timestamptz;
  done     boolean;
  week     int;
begin
  select le2.id, le2.module_id, le2.title, le2.unlocks_day, le2.unlocks_after_lesson,
         mo.program_id, mo.unlocks_week, pr.coach_id
    into le
    from public.coach_lessons le2
    join public.coach_modules mo on mo.id = le2.module_id
    join public.coach_programs pr on pr.id = mo.program_id
   where le2.id = l;
  if le.id is null then
    return jsonb_build_object('unlocked', false, 'reason', 'missing');
  end if;

  coach := le.coach_id;
  if uid is null then
    return jsonb_build_object('unlocked', false, 'reason', 'signed_out');
  end if;
  if public.owns_coach(coach) then
    return jsonb_build_object('unlocked', true, 'reason', 'coach');
  end if;
  if not public.is_client_of(coach) then
    return jsonb_build_object('unlocked', false, 'reason', 'not_a_client');
  end if;

  -- A lesson that opens after another lesson is done.
  if le.unlocks_after_lesson is not null then
    select exists (
      select 1 from public.coach_lesson_progress p
       where p.lesson_id = le.unlocks_after_lesson
         and p.client_id = uid
         and p.status = 'done') into done;
    return jsonb_build_object(
      'unlocked', done,
      'reason', case when done then 'milestone_met' else 'milestone' end,
      'after_lesson', le.unlocks_after_lesson);
  end if;

  -- A lesson that opens N days after the client joined.
  if le.unlocks_day is not null then
    joined := public.client_joined_at(coach, uid);
    opens_at := coalesce(joined, now()) + make_interval(days => greatest(le.unlocks_day, 0));
    return jsonb_build_object(
      'unlocked', now() >= opens_at,
      'reason', 'day',
      'unlocks_at', opens_at,
      'unlocks_day', le.unlocks_day);
  end if;

  -- The module's week, counted from the day the client joined.
  week := le.unlocks_week;
  if week is not null and week > 1 then
    joined := public.client_joined_at(coach, uid);
    opens_at := coalesce(joined, now()) + make_interval(days => (week - 1) * 7);
    return jsonb_build_object(
      'unlocked', now() >= opens_at,
      'reason', 'week',
      'unlocks_at', opens_at,
      'unlocks_week', week);
  end if;

  return jsonb_build_object('unlocked', true, 'reason', 'open');
end $$;

create or replace function public.coach_lesson_unlocked(l uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select coalesce((public.lesson_unlock_state(l) ->> 'unlocked')::boolean, false) $$;

-- ── Progress on a locked lesson is refused, not just hidden ────────────────
create or replace function public.coach_progress_gate() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  -- The coach looking at their own program is never gated.
  if public.owns_coach((select pr.coach_id
                          from public.coach_lessons le
                          join public.coach_modules mo on mo.id = le.module_id
                          join public.coach_programs pr on pr.id = mo.program_id
                         where le.id = new.lesson_id)) then
    return new;
  end if;
  if not public.coach_lesson_unlocked(new.lesson_id) then
    raise exception 'lesson_locked: this lesson is not open yet'
      using errcode = 'P0001',
            hint = 'the coach unlocks it by day, by week or after another lesson';
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'coach_progress_gate_lesson') then
    create trigger coach_progress_gate_lesson
      before insert or update on public.coach_lesson_progress
      for each row execute function public.coach_progress_gate();
  end if;
end $$;

-- ── The whole program's lock state, in one call ────────────────────────────
-- The Learn screen asks once and draws every module: open, locked by day with
-- the date it opens, or locked behind a lesson.
create or replace function public.my_program_state(c uuid) returns jsonb
  language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(le.id, public.lesson_unlock_state(le.id)), '{}'::jsonb)
    from public.coach_lessons le
    join public.coach_modules mo on mo.id = le.module_id
    join public.coach_programs pr on pr.id = mo.program_id
   where pr.coach_id = c;
$$;
