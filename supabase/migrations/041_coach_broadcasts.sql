-- 041 — Becoming for Coaches: the coach writes to one client, a group, or
-- everyone.
--
-- PRD 3E admin screen 3, "Messages: one client, a filtered group ('everyone
-- who hasn't finished Module 2') or the whole program".
--
-- A send is fanned out into the real threads, so the client's inbox shows a
-- normal message from their coach and the coach's side shows the same thread.
-- The record of what was sent lives in `coach_broadcasts`.
--
-- Additive only: one new table and new functions.

create table if not exists public.coach_broadcasts (
  id            uuid primary key default gen_random_uuid(),
  coach_id      uuid not null references public.coaches(id) on delete cascade,
  body          text not null,
  audience      text not null default 'all' check (audience in ('all', 'module', 'invited', 'behind')),
  audience_ref  uuid,
  sent_count    int not null default 0,
  sent_by       uuid references auth.users(id) on delete set null,
  sent_at       timestamptz not null default now()
);

create index if not exists coach_broadcasts_coach on public.coach_broadcasts (coach_id, sent_at desc);
alter table public.coach_broadcasts enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_broadcasts' and policyname = 'coach reads own broadcasts') then
    create policy "coach reads own broadcasts" on public.coach_broadcasts
      for select using (public.owns_coach(coach_id));
  end if;
end $$;

-- ── Who a send reaches ─────────────────────────────────────────────────────
-- all      every client who has joined
-- invited  only the rows still waiting on a person
-- module   clients who have not finished that module
-- behind   clients below the program's average progress
create or replace function public.coach_audience(c uuid, audience text, ref uuid)
  returns table (client_id uuid, name text)
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then
    return;
  end if;

  if audience = 'invited' then
    return query
      select cc.client_id, coalesce(nullif(cc.name, ''), cc.email, 'Client')
        from public.coach_clients cc
       where cc.coach_id = c and cc.client_id is null and cc.status = 'invited';
    return;
  end if;

  if audience = 'module' then
    return query
      select cc.client_id, coalesce(nullif(cc.name, ''), cc.email, 'Client')
        from public.coach_clients cc
       where cc.coach_id = c and cc.client_id is not null and cc.status = 'active'
         and coalesce((
           select round(avg(coalesce(lp.percent, 0)))::int
             from public.coach_lessons le
             left join public.coach_lesson_progress lp
                    on lp.lesson_id = le.id and lp.client_id = cc.client_id
            where le.module_id = ref), 0) < 100;
    return;
  end if;

  if audience = 'behind' then
    return query
      select cc.client_id, coalesce(nullif(cc.name, ''), cc.email, 'Client')
        from public.coach_clients cc
       where cc.coach_id = c and cc.client_id is not null and cc.status = 'active'
         and coalesce((
           select round(avg(coalesce(lp.percent, 0)))::int
             from public.coach_lesson_progress lp
             join public.coach_lessons le on le.id = lp.lesson_id
             join public.coach_modules mo on mo.id = le.module_id
             join public.coach_programs pr on pr.id = mo.program_id
            where pr.coach_id = c and lp.client_id = cc.client_id), 0) < 50;
    return;
  end if;

  return query
    select cc.client_id, coalesce(nullif(cc.name, ''), cc.email, 'Client')
      from public.coach_clients cc
     where cc.coach_id = c and cc.client_id is not null and cc.status = 'active';
end $$;

-- ── The send itself ────────────────────────────────────────────────────────
create or replace function public.coach_send(p_body text, p_audience text default 'all', p_ref uuid default null)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c       uuid := public.coach_tenant_id(auth.uid());
  who     record;
  th      uuid;
  n       int := 0;
  names   text[] := '{}';
  bcast   uuid;
begin
  if c is null then
    raise exception 'not a coach' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_body), '') = '' then
    raise exception 'empty message' using errcode = 'P0001';
  end if;

  for who in select * from public.coach_audience(c, coalesce(p_audience, 'all'), p_ref) loop
    if who.client_id is null then
      continue;
    end if;
    select th2.id into th
      from public.coach_threads th2
     where th2.coach_id = c and th2.client_id = who.client_id
     limit 1;
    if th is null then
      insert into public.coach_threads (coach_id, client_id)
      values (c, who.client_id)
      returning id into th;
    end if;
    insert into public.coach_messages (thread_id, sender_id, body)
    values (th, auth.uid(), btrim(p_body));
    n := n + 1;
    names := array_append(names, who.name);
  end loop;

  insert into public.coach_broadcasts (coach_id, body, audience, audience_ref, sent_count, sent_by)
  values (c, btrim(p_body), coalesce(p_audience, 'all'), p_ref, n, auth.uid())
  returning id into bcast;

  return jsonb_build_object('broadcast_id', bcast, 'sent', n, 'to', to_jsonb(names));
end $$;

-- ── How many people a send would reach, before it is sent ──────────────────
create or replace function public.coach_audience_size(p_audience text, p_ref uuid default null)
  returns int
  language plpgsql stable security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return 0; end if;
  return (select count(*) from public.coach_audience(c, coalesce(p_audience, 'all'), p_ref));
end $$;

-- ── Unread on the coach's side, for the header badge ───────────────────────
create or replace function public.coach_unread() returns int
  language sql stable security definer set search_path = public
as $$
  select coalesce(count(*), 0)::int
    from public.coach_messages m
    join public.coach_threads th on th.id = m.thread_id
   where public.owns_coach(th.coach_id)
     and m.sender_id <> auth.uid()
     and m.read_at is null;
$$;
