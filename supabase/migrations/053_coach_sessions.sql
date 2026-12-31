-- 053 — Becoming for Coaches: the next session, and the notes for it.
--
-- PRD §3B "Session hub: booking link, session notes, action items, replays" and
-- §5 Today ("next session countdown"). Today showed a fixed "Thursday, 2:00 PM,
-- 3 days" for everyone, and the coach had nowhere to write what the session was
-- about.
--
-- Additive only.

create table if not exists public.coach_sessions (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches(id) on delete cascade,
  client_id    uuid not null references auth.users(id) on delete cascade,
  starts_at    timestamptz not null,
  minutes      int not null default 60,
  notes        text not null default '',
  actions      text[] not null default '{}',
  replay_url   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists coach_sessions_coach on public.coach_sessions (coach_id, starts_at desc);
create index if not exists coach_sessions_client on public.coach_sessions (client_id, starts_at desc);

alter table public.coach_sessions enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_sessions' and policyname = 'coach owns own sessions') then
    create policy "coach owns own sessions" on public.coach_sessions
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  -- A client sees their own sessions, including the notes the coach wrote for
  -- them: PRD 3B puts "session notes, action items" in the client's hub too.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_sessions' and policyname = 'client reads own sessions') then
    create policy "client reads own sessions" on public.coach_sessions
      for select using (client_id = auth.uid());
  end if;
end $$;

create or replace function public.coach_next_session(c uuid, client uuid)
  returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  rec public.coach_sessions;
begin
  if not public.owns_coach(c) then return null; end if;

  select * into rec from public.coach_sessions
   where coach_id = c and client_id = client and starts_at >= now()
   order by starts_at limit 1;
  if not found then return null; end if;

  return jsonb_build_object('id', rec.id, 'starts_at', rec.starts_at, 'minutes', rec.minutes,
                            'notes', rec.notes, 'actions', rec.actions, 'replay_url', rec.replay_url);
end $$;

/** The client's own next session, with the coach's notes for it. */
create or replace function public.my_next_session() returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  rec public.coach_sessions;
begin
  select * into rec from public.coach_sessions
   where client_id = auth.uid() and starts_at >= now()
   order by starts_at limit 1;
  if not found then return null; end if;

  return jsonb_build_object('id', rec.id, 'starts_at', rec.starts_at, 'minutes', rec.minutes,
                            'notes', rec.notes, 'actions', rec.actions, 'replay_url', rec.replay_url);
end $$;

create or replace function public.coach_save_session(
  p_client   uuid,
  p_starts   timestamptz,
  p_minutes  int default 60,
  p_notes    text default '',
  p_actions  text[] default '{}',
  p_replay   text default ''
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  rec public.coach_sessions;
begin
  if c is null then return null; end if;
  if p_starts is null then return null; end if;
  if not exists (select 1 from public.coach_clients cc where cc.coach_id = c and cc.client_id = p_client) then
    return null;
  end if;

  insert into public.coach_sessions (coach_id, client_id, starts_at, minutes, notes, actions, replay_url)
  values (c, p_client, p_starts, coalesce(p_minutes, 60), coalesce(p_notes, ''),
          coalesce(p_actions, '{}'), coalesce(p_replay, ''))
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'starts_at', rec.starts_at);
end $$;
