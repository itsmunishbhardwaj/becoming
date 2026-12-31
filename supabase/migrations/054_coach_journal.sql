-- 054 — Becoming for Coaches: the coach's journal prompt, and their signature
-- exercise in the One-Day Reset slot.
--
-- PRD §5: Journal — "Coach-written prompts and schedule; One-Day Reset becomes a
-- coach 'signature exercise' slot". Both were fixed strings in the base app.
--
-- Additive only.

create table if not exists public.coach_journal_prompts (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  text       text not null,
  weekday    smallint,
  position   int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists coach_journal_prompts_coach on public.coach_journal_prompts (coach_id, position);
alter table public.coach_journal_prompts enable row level security;

create table if not exists public.coach_reset_exercises (
  coach_id   uuid primary key references public.coaches(id) on delete cascade,
  title      text not null default '',
  intro      text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.coach_reset_exercises enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_journal_prompts' and policyname = 'coach owns own journal prompts') then
    create policy "coach owns own journal prompts" on public.coach_journal_prompts
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_reset_exercises' and policyname = 'coach owns own reset exercise') then
    create policy "coach owns own reset exercise" on public.coach_reset_exercises
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
end $$;

/**
 * Today's journal prompt from the client's coach.
 *
 * A prompt written for today's weekday wins; otherwise the list rotates by day,
 * the same way the check-in question does, so a coach can write seven and leave
 * it. Null means the coach has written none and the app uses its own.
 */
create or replace function public.my_journal_prompt() returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  c     uuid := public.my_coach();
  today text := to_char(current_date, 'YYYY-MM-DD');
  rec   public.coach_journal_prompts;
  n     int;
  idx   int;
  h     int := 0;
  i     int;
begin
  if c is null then return null; end if;

  select * into rec from public.coach_journal_prompts p
   where p.coach_id = c and p.weekday = extract(dow from current_date)::smallint
   order by p.position limit 1;
  if found then
    return jsonb_build_object('text', rec.text, 'id', rec.id);
  end if;

  select count(*) into n from public.coach_journal_prompts p where p.coach_id = c;
  if n = 0 then return null; end if;

  for i in 1..length(today) loop
    h := (h * 31 + ascii(substr(today, i, 1))) % 1000003;
  end loop;
  idx := h % n;

  select * into rec from public.coach_journal_prompts p
   where p.coach_id = c order by p.position offset idx limit 1;
  if not found then return null; end if;
  return jsonb_build_object('text', rec.text, 'id', rec.id);
end $$;

/** The coach's signature exercise, if they have named one. */
create or replace function public.my_reset_exercise() returns jsonb
  language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('title', e.title, 'intro', e.intro)
    from public.coach_reset_exercises e
   where e.coach_id = public.my_coach() and coalesce(e.title, '') <> ''
   limit 1
$$;

create or replace function public.coach_save_reset_exercise(p_title text, p_intro text)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return null; end if;
  insert into public.coach_reset_exercises as e (coach_id, title, intro, updated_at)
  values (c, coalesce(btrim(p_title), ''), coalesce(btrim(p_intro), ''), now())
  on conflict (coach_id) do update
    set title = excluded.title, intro = excluded.intro, updated_at = now();
  return jsonb_build_object('title', coalesce(btrim(p_title), ''), 'intro', coalesce(btrim(p_intro), ''));
end $$;
