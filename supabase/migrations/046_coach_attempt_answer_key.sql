-- 046 — Becoming for Coaches: the server marks the answers it is given.
--
-- A client sat a three-question Exposure check, answered all three right, and
-- the paper was stored as score 0 of 3, percent 0. 043's marking looked the
-- answer up with `answers ->> q.position`, where position is an integer. That is
-- the array operator: given a JSON *object* keyed by position - which is what
-- the app sends - it returns NULL for every question, so every answer counted as
-- wrong and every topic came back weak. The review screen then drew the right
-- answer in green with nothing chosen, which read as "marked right" beside a 0%.
--
-- From here the lookup handles both shapes: an object keyed by position (the
-- app's shape) and an array indexed by position. Nothing else about the marking
-- changes: the count, the percentage, the pass mark, the weak topics and the
-- stored row are 043's.
--
-- Replaces two functions with the same names and the same arguments.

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
      -- answers arrive keyed by position. An object needs the key as text; an
      -- array needs the integer index. 043 used the integer form for both, so a
      -- client's paper scored zero however right they were.
      chosen := case
                  when answers is null then null
                  when jsonb_typeof(answers) = 'array' then nullif(answers ->> q.position, 'null')::int
                  else nullif(answers ->> (q.position::text), 'null')::int
                end;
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
               'chosen', case when (att.answers ->> (q.position::text)) ~ '^-?[0-9]+$'
                              then (att.answers ->> (q.position::text))::int else null end,
               'topic', q.topic,
               'explanation', q.explanation) order by q.position)
        from public.coach_questions q
       where q.assessment_id = att.assessment_id), '[]'::jsonb));
end $$;
