-- 038 — Becoming for Coaches: quizzes and the mock exam, scored on the server.
--
-- PRD 3B "Quizzes and mock exams: multiple choice, scenario questions, timed
-- exams, scoring, retakes, weak-area review" and the 5 row of the same name.
--
-- The question bank (023) is the coach's own rows. This migration adds the
-- three things the screens were missing: a client can list their assessments
-- without the answer key, a submission is scored by the database rather than
-- by the browser, and the coach can see every client's results.
--
-- Additive only: new functions. Nothing existing is altered or dropped.

-- ── What a client has to sit ───────────────────────────────────────────────
-- Questions come back without correct_index and without the explanation, so a
-- browser cannot read the answers out of the payload it renders.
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
           'best', (select max(t.score) from public.coach_attempts t
                     where t.assessment_id = m.id and t.client_id = (select uid from me)),
           'attempts', (select count(*) from public.coach_attempts t
                         where t.assessment_id = m.id and t.client_id = (select uid from me))
         ) order by m.kind desc, m.created_at), '[]'::jsonb)
    from mine m;
$$;

-- ── Score a submission in the database ─────────────────────────────────────
-- `answers` is the client's choices keyed by question position (an array or
-- an object; a missing or null answer counts as wrong). The attempt is written
-- with the score the database computed, so a browser cannot send its own mark.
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
    (assessment_id, client_id, submitted_at, score, max_score, passed, answers, weak_topics)
  values
    (a, uid, now(), pct, total, pct >= pass, coalesce(answers, '[]'::jsonb), weak)
  returning id into attempt;

  return jsonb_build_object(
    'attempt_id', attempt,
    'score', pct,
    'right', correct,
    'max_score', total,
    'pass_mark', pass,
    'passed', pct >= pass,
    'weak_topics', to_jsonb(weak));
end $$;

-- ── The marked paper, for the client and for the coach ─────────────────────
create or replace function public.coach_attempt_review(t uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  att    record;
  coach  uuid;
begin
  select t2.id, t2.assessment_id, t2.client_id, t2.answers, t2.score,
         t2.max_score, t2.passed, t2.submitted_at, s.coach_id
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

-- ── Every client's results, for the coach's side ───────────────────────────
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
             'best', max(t.score),
             'last', (array_agg(t.score order by t.submitted_at desc))[1],
             'passed', bool_or(coalesce(t.passed, false)),
             'weak_topics', (array_agg(t.weak_topics order by t.submitted_at desc))[1],
             'at', max(t.submitted_at))
           order by max(t.submitted_at) desc)
      from public.coach_attempts t
      join public.coach_assessments s on s.id = t.assessment_id
     where s.coach_id = c
     group by t.client_id, t.assessment_id, s.title, s.kind), '[]'::jsonb);
end $$;

-- ── The question bank is the coach's, and the key stays with it ────────────
-- 023 let anyone who could read an assessment read its questions, which meant a
-- signed-in client could select correct_index and explanation straight from the
-- database and undo the server-side marking above. The policy is replaced, not
-- the data: the rows stay exactly as they are, and the coach's own read is kept
-- through owns_assessment.
--
-- Before: "coach reads own questions" — for select using reads_assessment(assessment_id)
--         (the coach, and every client of that coach, could read every column)
-- After:  "only the coach reads the question bank" — for select using owns_assessment(assessment_id)
--
-- A client's questions now come from my_assessments() (above), which returns
-- prompt, options and topic but never the key, and from my_questions() below for
-- one paper. The marked paper comes from coach_attempt_review(), which returns
-- the key only for the attempt's own client, after they have sat it.

drop policy if exists "coach reads own questions" on public.coach_questions;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_questions' and policyname = 'only the coach reads the question bank') then
    create policy "only the coach reads the question bank" on public.coach_questions
      for select using (public.owns_assessment(assessment_id));
  end if;
end $$;

-- One paper's questions, for the client sitting it: no correct_index, no
-- explanation. Same shape as my_assessments() gives, for a screen that reloads
-- a single quiz.
create or replace function public.my_questions(a uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.reads_assessment(a) then
    return '[]'::jsonb;
  end if;
  if not (public.is_client_of((select s.coach_id from public.coach_assessments s where s.id = a))
          or public.owns_assessment(a)) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', q.id,
             'position', q.position,
             'prompt', q.prompt,
             'options', q.options,
             'topic', q.topic) order by q.position)
      from public.coach_questions q
     where q.assessment_id = a), '[]'::jsonb);
end $$;
