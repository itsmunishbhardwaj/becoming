-- 040 — Becoming for Coaches: the coach's home pulse and one client's page.
--
-- PRD 3E "Coach dashboard with a between-session brief" and admin screen 1,
-- "Home (the pulse): one line per client, sorted by needs me first".
--
-- Everything here is read-only and computed from the rows that already exist:
-- progress, messages, attempts and homework. No new tables.
--
-- Additive only: new functions.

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
               select max(t.score) from public.coach_attempts t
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
               p.since))) / 86400))::int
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

-- ── One client's page: what the coach reads before a session ───────────────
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
               'attempts', count(*), 'best', max(t.score),
               'last', (array_agg(t.score order by t.submitted_at desc))[1],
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
