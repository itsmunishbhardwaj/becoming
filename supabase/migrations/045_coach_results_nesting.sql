-- 045 — the coach's results and one client's page, readable again.
--
-- 043 rewrote coach_results and coach_client_page and put aggregate calls
-- (count, max, array_agg) inside jsonb_agg over a GROUP BY query. Postgres
-- refuses that with 42803 "aggregate function calls cannot be nested", so both
-- functions failed on every call: the coach's Results screen came back empty
-- and the client page showed zeros for lessons, scores and homework.
--
-- The fix is the same shape coach_pulse already uses: compute the grouped
-- numbers in a subquery, then aggregate the finished columns. Same names, same
-- arguments, same fields — a screen reading them sees no difference.

create or replace function public.coach_results(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'client_id', r.client_id,
             'assessment_id', r.assessment_id,
             'title', r.title,
             'kind', r.kind,
             'attempts', r.attempts,
             'best', r.best,
             'last', r.last,
             'best_right', r.best_right,
             'questions', r.questions,
             'passed', r.passed,
             'weak_topics', r.weak_topics,
             'at', r.at)
           order by r.at desc)
      from (
        select t.client_id,
               t.assessment_id,
               s.title,
               s.kind,
               count(*) as attempts,
               max(t.percent) as best,
               (array_agg(t.percent order by t.submitted_at desc))[1] as last,
               max(t.score) as best_right,
               max(t.max_score) as questions,
               bool_or(coalesce(t.passed, false)) as passed,
               (array_agg(t.weak_topics order by t.submitted_at desc))[1] as weak_topics,
               max(t.submitted_at) as at
          from public.coach_attempts t
          join public.coach_assessments s on s.id = t.assessment_id
         where s.coach_id = c
         group by t.client_id, t.assessment_id, s.title, s.kind
      ) r), '[]'::jsonb);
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
               'id', m.id, 'title', m.title, 'position', m.position,
               'percent', m.percent, 'lessons', m.lessons, 'done', m.done)
             order by m.position)
        from (
          select mo.id, mo.title, mo.position,
                 coalesce(round(avg(coalesce(lp.percent, 0)))::int, 0) as percent,
                 count(le.id) as lessons,
                 count(le.id) filter (where lp.status = 'done') as done
            from public.coach_modules mo
            join public.coach_programs pr on pr.id = mo.program_id
            left join public.coach_lessons le on le.module_id = mo.id
            left join public.coach_lesson_progress lp
                   on lp.lesson_id = le.id and lp.client_id = client
           where pr.coach_id = c
           group by mo.id, mo.title, mo.position
        ) m), '[]'::jsonb),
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
               'assessment_id', r.assessment_id, 'title', r.title, 'kind', r.kind,
               'attempts', r.attempts, 'best', r.best, 'last', r.last,
               'best_right', r.best_right, 'questions', r.questions,
               'weak_topics', r.weak_topics, 'at', r.at)
             order by r.at desc)
        from (
          select t.assessment_id, s.title, s.kind,
                 count(*) as attempts,
                 max(t.percent) as best,
                 (array_agg(t.percent order by t.submitted_at desc))[1] as last,
                 max(t.score) as best_right,
                 max(t.max_score) as questions,
                 (array_agg(t.weak_topics order by t.submitted_at desc))[1] as weak_topics,
                 max(t.submitted_at) as at
            from public.coach_attempts t
            join public.coach_assessments s on s.id = t.assessment_id
           where s.coach_id = c and t.client_id = client
           group by t.assessment_id, s.title, s.kind
        ) r), '[]'::jsonb),
    'messages', (select count(*) from public.coach_messages m
                   join public.coach_threads th on th.id = m.thread_id
                  where th.coach_id = c and th.client_id = client),
    'unread', (select count(*) from public.coach_messages m
                 join public.coach_threads th on th.id = m.thread_id
                where th.coach_id = c and th.client_id = client
                  and m.sender_id = client and m.read_at is null));
end $$;
