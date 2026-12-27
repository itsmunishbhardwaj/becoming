-- 044 — the drip rule, stated once on the server.
--
-- PRD 3B "Drip content: lessons unlock by day or by milestone".
--
-- 037 decided whether a lesson is open. This file keeps that answer and writes
-- the rule down in one place, so the database and the app (src/app/core/drip.ts)
-- work out the same day from the same setting:
--
--   the coach                     -> everything is open
--   unlocks_after_lesson set       -> open once that lesson is done
--   unlocks_day set (lesson)       -> open from joined + that many days
--   unlocks_week set (module)      -> open from joined + (week - 1) * 7 days
--   nothing set                    -> open
--
-- So the first module is open on the day someone joins, and a later module
-- opens at the start of its week: week 1 is day 0, week 3 is day 14 (not day
-- 21), week 5 is day 28. A fresh client can start on day one.
--
-- Nothing the coach set is changed by this migration: the columns, the values
-- and the precedence are 037's. Only the arithmetic moves into a named function
-- that both sides can be checked against.

create or replace function public.week_open_day(week int) returns int
  language sql immutable
as $$ select greatest(coalesce(week, 1) - 1, 0) * 7 $$;

comment on function public.week_open_day(int) is
  'Days after the client joined that a module set to this week opens: week 1 -> 0, week 3 -> 14. src/app/core/drip.ts weekOpenDay() returns the same numbers.';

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
  day      int;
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

  -- A lesson that opens N days after the client joined. Day 0 is the join day.
  if le.unlocks_day is not null then
    joined := public.client_joined_at(coach, uid);
    opens_at := coalesce(joined, now()) + make_interval(days => greatest(le.unlocks_day, 0));
    return jsonb_build_object(
      'unlocked', now() >= opens_at,
      'reason', 'day',
      'unlocks_at', opens_at,
      'unlocks_day', le.unlocks_day);
  end if;

  -- The module's week, counted from the join day: week 1 is day 0.
  week := le.unlocks_week;
  day := public.week_open_day(week);
  if day > 0 then
    joined := public.client_joined_at(coach, uid);
    opens_at := coalesce(joined, now()) + make_interval(days => day);
    return jsonb_build_object(
      'unlocked', now() >= opens_at,
      'reason', 'week',
      'unlocks_at', opens_at,
      'unlocks_week', week);
  end if;

  return jsonb_build_object('unlocked', true, 'reason', 'open');
end $$;

grant execute on function public.week_open_day(int) to authenticated, anon;

-- The whole program's lock state, unchanged: one call, every lesson.
create or replace function public.my_program_state(c uuid) returns jsonb
  language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(le.id, public.lesson_unlock_state(le.id)), '{}'::jsonb)
    from public.coach_lessons le
    join public.coach_modules mo on mo.id = le.module_id
    join public.coach_programs pr on pr.id = mo.program_id
   where pr.coach_id = c;
$$;
