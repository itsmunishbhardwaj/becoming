-- 043 — Becoming for Coaches: a score means the same thing everywhere.
--
-- A five-question paper was being stored as score = 20 against max_score = 5:
-- the percentage in one column and the question count in the other, so the two
-- could not be read together, and the coach's screen and the client's screen
-- disagreed about what "20" was.
--
-- From here:
--   score      the number of questions answered right (0 … max_score)
--   max_score  how many questions the paper had
--   percent    the percentage (0 … 100), which is what a screen shows and what
--              the pass mark is compared against
--
-- Existing rows are migrated, not guessed at: before this file, score held the
-- percentage and max_score the question count, so percent := old score and
-- score := the count that percentage came from.
--
-- Additive: one new column, and three functions replaced with the same names and
-- the same arguments.

alter table public.coach_attempts add column if not exists percent int;

-- ── What the rows already recorded mean ────────────────────────────────────
-- Only rows written before this migration have no percent: score was the
-- percentage, max_score the question count. Turn that into a count, and keep the
-- percentage in its own column.
update public.coach_attempts
   set percent = least(100, greatest(0, coalesce(score, 0))),
       score   = case
                   when max_score is null or max_score <= 0 then null
                   else round(least(100, greatest(0, coalesce(score, 0))) * max_score / 100.0)::int
                 end
 where percent is null;

-- A paper with no question count keeps its percentage and reports no count,
-- rather than a count that cannot be trusted.
update public.coach_attempts
   set max_score = null
 where max_score is not null and max_score <= 0;

-- ── Marking: the count and the percentage, both ────────────────────────────
create or replace function public.coach_submit_attempt(a uuid, answers jsonb)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  uid    uuid := auth.uid();
  q      record;
  chosen int;
  total  int := 0;
  correct int := 0;
  weak   text[] := '{}';
  pass   int;
  pct    int;
  attempt uuid;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = 'P0001';
  end if;
  if not public.reads_assessment(a) then
    raise exception 'not your assessment' using errcode = 'P0001';
  end if;

  select coalesce(pass_mark, 60) into pass from public.coach_assessments where id = a;

  for q in
    select position, correct_index, topic
      from public.coach_questions
     where assessment_id = a
     order by position
  loop
    total := total + 1;
    begin
      chosen := nullif(answers ->> q.position, 'null')::int;
    exception when others then
      chosen := null;
    end;
    if chosen is not null and chosen = q.correct_index then
      correct := correct + 1;
    else
      weak := array_append(weak, coalesce(nullif(btrim(q.topic), ''), 'general'));
    end if;
  end loop;

  pct := case when total = 0 then 0 else round(100.0 * correct / total)::int end;

  insert into public.coach_attempts
    (assessment_id, client_id, submitted_at, score, max_score, percent, passed, answers, weak_topics)
  values
    (a, uid, now(), correct, total, pct, pct >= pass, coalesce(answers, '[]'::jsonb), weak)
  returning id into attempt;

  return jsonb_build_object(
    'attempt_id', attempt,
    'score', correct,        -- questions right
    'right', correct,
    'max_score', total,      -- questions on the paper
    'percent', pct,          -- what the screen shows
    'pass_mark', pass,
    'passed', pct >= pass,
    'weak_topics', to_jsonb(weak));
end $$;

-- ── The marked paper carries the same three numbers ────────────────────────
create or replace function public.coach_attempt_review(t uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  att    record;
begin
  select t2.id, t2.assessment_id, t2.client_id, t2.answers, t2.score,
         t2.max_score, t2.percent, t2.passed, t2.submitted_at, s.coach_id
    into att
    from public.coach_attempts t2
    join public.coach_assessments s on s.id = t2.assessment_id
   where t2.id = t;
  if att.id is null then return null; end if;
  if not (att.client_id = auth.uid() or public.owns_coach(att.coach_id)) then return null; end if;

  return jsonb_build_object(
    'attempt_id', att.id,
    'score', att.score,
    'max_score', att.max_score,
    'percent', att.percent,
    'passed', att.passed,
    'submitted_at', att.submitted_at,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', q.position,
               'prompt', q.prompt,
               'options', q.options,
               'correct', q.correct_index,
               'chosen', case when (att.answers ->> q.position) ~ '^-?[0-9]+$'
                              then (att.answers ->> q.position)::int else null end,
               'topic', q.topic,
               'explanation', q.explanation) order by q.position)
        from public.coach_questions q
       where q.assessment_id = att.assessment_id), '[]'::jsonb));
end $$;

-- ── The coach's view: percentages, with the counts beside them ─────────────
create or replace function public.coach_results(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'client_id', t.client_id,
             'assessment_id', t.assessment_id,
             'title', s.title,
             'kind', s.kind,
             'attempts', count(*),
             'best', max(t.percent),
             'last', (array_agg(t.percent order by t.submitted_at desc))[1],
             'best_right', max(t.score),
             'questions', max(t.max_score),
             'passed', bool_or(coalesce(t.passed, false)),
             'weak_topics', (array_agg(t.weak_topics order by t.submitted_at desc))[1],
             'at', max(t.submitted_at))
           order by max(t.submitted_at) desc)
      from public.coach_attempts t
      join public.coach_assessments s on s.id = t.assessment_id
     where s.coach_id = c
     group by t.client_id, t.assessment_id, s.title, s.kind), '[]'::jsonb);
end $$;

-- ── The pulse and one client's page: the same percentage ──────────────────
create or replace function public.coach_pulse(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    with people as (
      select cc.id, cc.client_id, cc.name, cc.email, cc.status, cc.goal,
             coalesce(cc.joined_at, cc.invited_at, cc.created_at) as since
        from public.coach_clients cc
       where cc.coach_id = c
    ),
    lessons as (
      select mo.id as module_id, mo.title, mo.position,
             count(le.id) as lessons
        from public.coach_modules mo
        join public.coach_programs pr on pr.id = mo.program_id
        left join public.coach_lessons le on le.module_id = mo.id
       where pr.coach_id = c
       group by mo.id, mo.title, mo.position
    ),
    total as (select coalesce(sum(lessons), 0) as n from lessons)
    select jsonb_agg(jsonb_build_object(
             'client_id', p.client_id,
             'row_id', p.id,
             'name', coalesce(nullif(p.name, ''), p.email, 'Client'),
             'email', p.email,
             'status', p.status,
             'goal', p.goal,
             'since', p.since,
             'lessons_done', (
               select count(*) from public.coach_lesson_progress lp
                join public.coach_lessons le on le.id = lp.lesson_id
                join public.coach_modules mo on mo.id = le.module_id
                join public.coach_programs pr on pr.id = mo.program_id
               where pr.coach_id = c and lp.client_id = p.client_id and lp.status = 'done'),
             'lessons_total', (select n from total),
             'module', (
               select mo.title from public.coach_modules mo
                 join public.coach_programs pr on pr.id = mo.program_id
                 left join public.coach_lessons le on le.module_id = mo.id
                 left join public.coach_lesson_progress lp
                        on lp.lesson_id = le.id and lp.client_id = p.client_id
                where pr.coach_id = c
                group by mo.id, mo.title, mo.position
                having coalesce(avg(coalesce(lp.percent, 0)), 0) < 100
                order by mo.position
                limit 1),
             'last_seen', greatest(
               coalesce((select max(lp.updated_at) from public.coach_lesson_progress lp
                          join public.coach_lessons le on le.id = lp.lesson_id
                          join public.coach_modules mo on mo.id = le.module_id
                          join public.coach_programs pr on pr.id = mo.program_id
                         where pr.coach_id = c and lp.client_id = p.client_id), 'epoch'::timestamptz),
               coalesce((select max(m.created_at) from public.coach_messages m
                          join public.coach_threads th on th.id = m.thread_id
                         where th.coach_id = c and th.client_id = p.client_id), 'epoch'::timestamptz),
               coalesce((select max(t.submitted_at) from public.coach_attempts t
                          join public.coach_assessments s on s.id = t.assessment_id
                         where s.coach_id = c and t.client_id = p.client_id), 'epoch'::timestamptz),
               coalesce((select max(e.created_at) from public.coach_homework_entries e
                          join public.coach_homework w on w.id = e.homework_id
                         where w.coach_id = c and e.client_id = p.client_id), 'epoch'::timestamptz),
               p.since),
             'unread_from_client', (
               select count(*) from public.coach_messages m
                 join public.coach_threads th on th.id = m.thread_id
                where th.coach_id = c and th.client_id = p.client_id
                  and m.sender_id = p.client_id and m.read_at is null),
             'awaiting_feedback', (
               select count(*) from public.coach_homework_entries e
                 join public.coach_homework w on w.id = e.homework_id
                where w.coach_id = c and e.client_id = p.client_id and e.role = 'submission'
                  and not exists (select 1 from public.coach_homework_entries f
                                   where f.homework_id = e.homework_id
                                     and f.client_id = e.client_id
                                     and f.role = 'feedback'
                                     and f.created_at > e.created_at)),
             'best_score', (
               select max(t.percent) from public.coach_attempts t
                 join public.coach_assessments s on s.id = t.assessment_id
                where s.coach_id = c and t.client_id = p.client_id),
             'quiet_days', floor(extract(epoch from (now() - greatest(
               coalesce((select max(lp.updated_at) from public.coach_lesson_progress lp
                          join public.coach_lessons le on le.id = lp.lesson_id
                          join public.coach_modules mo on mo.id = le.module_id
                          join public.coach_programs pr on pr.id = mo.program_id
                         where pr.coach_id = c and lp.client_id = p.client_id), 'epoch'::timestamptz),
               coalesce((select max(m.created_at) from public.coach_messages m
                          join public.coach_threads th on th.id = m.thread_id
                         where th.coach_id = c and th.client_id = p.client_id), 'epoch'::timestamptz),
               p.since))) / 86400)::int
           ) order by
             case when p.status = 'invited' then 0
                  when not exists (select 1 from public.coach_messages m
                                     join public.coach_threads th on th.id = m.thread_id
                                    where th.coach_id = c and th.client_id = p.client_id
                                      and m.sender_id = p.client_id and m.read_at is null) then 1
                  else 2 end,
             p.since desc)
      from people p), '[]'::jsonb);
end $$;

create or replace function public.coach_client_page(c uuid, client uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then return null; end if;

  return jsonb_build_object(
    'client', (select jsonb_build_object(
                 'name', coalesce(nullif(cc.name, ''), cc.email, 'Client'),
                 'email', cc.email, 'status', cc.status, 'goal', cc.goal,
                 'since', coalesce(cc.joined_at, cc.invited_at, cc.created_at))
               from public.coach_clients cc
              where cc.coach_id = c and cc.client_id = client limit 1),
    'modules', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', mo.id, 'title', mo.title, 'position', mo.position,
               'percent', coalesce(round(avg(coalesce(lp.percent, 0)))::int, 0),
               'lessons', count(le.id),
               'done', count(le.id) filter (where lp.status = 'done'))
             order by mo.position)
        from public.coach_modules mo
        join public.coach_programs pr on pr.id = mo.program_id
        left join public.coach_lessons le on le.module_id = mo.id
        left join public.coach_lesson_progress lp
               on lp.lesson_id = le.id and lp.client_id = client
       where pr.coach_id = c
       group by mo.id, mo.title, mo.position), '[]'::jsonb),
    'homework', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'title', w.title, 'brief', w.brief, 'kind', w.kind, 'due_at', w.due_at,
               'turns', (select count(*) from public.coach_homework_entries e
                          where e.homework_id = w.id and e.client_id = client),
               'last_role', (select e.role from public.coach_homework_entries e
                              where e.homework_id = w.id and e.client_id = client
                              order by e.created_at desc limit 1))
             order by w.position)
        from public.coach_homework w
       where w.coach_id = c), '[]'::jsonb),
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
               'assessment_id', t.assessment_id, 'title', s.title, 'kind', s.kind,
               'attempts', count(*), 'best', max(t.percent),
               'last', (array_agg(t.percent order by t.submitted_at desc))[1],
               'best_right', max(t.score), 'questions', max(t.max_score),
               'weak_topics', (array_agg(t.weak_topics order by t.submitted_at desc))[1],
               'at', max(t.submitted_at)))
        from public.coach_attempts t
        join public.coach_assessments s on s.id = t.assessment_id
       where s.coach_id = c and t.client_id = client
       group by t.assessment_id, s.title, s.kind), '[]'::jsonb),
    'messages', (select count(*) from public.coach_messages m
                   join public.coach_threads th on th.id = m.thread_id
                  where th.coach_id = c and th.client_id = client),
    'unread', (select count(*) from public.coach_messages m
                 join public.coach_threads th on th.id = m.thread_id
                where th.coach_id = c and th.client_id = client
                  and m.sender_id = client and m.read_at is null));
end $$;

-- ── The client's own papers read the same way ──────────────────────────────
create or replace function public.my_assessments() returns jsonb
  language sql stable security definer set search_path = public
as $$
  with me as (select auth.uid() as uid),
  mine as (
    select a.*
      from public.coach_assessments a
      join public.coach_clients cc on cc.coach_id = a.coach_id
     where cc.client_id = (select uid from me)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id,
           'kind', m.kind,
           'title', m.title,
           'minutes', m.minutes,
           'pass_mark', m.pass_mark,
           'module_id', m.module_id,
           'questions', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', q.id,
                      'position', q.position,
                      'prompt', q.prompt,
                      'options', q.options,
                      'topic', q.topic) order by q.position)
               from public.coach_questions q
              where q.assessment_id = m.id), '[]'::jsonb),
           'best', (select max(t.percent) from public.coach_attempts t
                     where t.assessment_id = m.id and t.client_id = (select uid from me)),
           'attempts', (select count(*) from public.coach_attempts t
                         where t.assessment_id = m.id and t.client_id = (select uid from me))
         ) order by m.kind desc, m.created_at), '[]'::jsonb)
    from mine m;
$$;
