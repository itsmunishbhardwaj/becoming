-- 048 — Becoming for Coaches: message templates and scheduled sends.
--
-- PRD §3E, admin screen 3, Messages: "Saved templates and scheduled sends
-- ('Week 4 nudge')". The Messages screen had a hardcoded list of saved lines and
-- a Schedule button that only flipped a flag, so nothing a coach wrote was kept
-- and nothing ever went out later.
--
-- Two tables and the functions around them:
--   coach_templates  the coach's saved messages, in their order
--   coach_scheduled  a message waiting for its moment, and what became of it
--
-- Sending is the existing coach_send() from migration 041, so a scheduled
-- message lands in exactly the same inboxes as one sent by hand.
--
-- Additive only.

create table if not exists public.coach_templates (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  title      text not null default '',
  body       text not null,
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists coach_templates_coach on public.coach_templates (coach_id, position);

alter table public.coach_templates enable row level security;

create table if not exists public.coach_scheduled (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references public.coaches(id) on delete cascade,
  body         text not null,
  audience     text not null default 'all' check (audience in ('all', 'module', 'invited', 'behind')),
  audience_ref uuid,
  send_at      timestamptz not null,
  sent_at      timestamptz,
  sent_count   int,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists coach_scheduled_coach on public.coach_scheduled (coach_id, send_at);

alter table public.coach_scheduled enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_templates' and policyname = 'coach owns own templates') then
    create policy "coach owns own templates" on public.coach_templates
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_scheduled' and policyname = 'coach owns own scheduled') then
    create policy "coach owns own scheduled" on public.coach_scheduled
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
end $$;

-- ── Templates ──────────────────────────────────────────────────────────────

create or replace function public.coach_save_template(p_title text, p_body text)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  row public.coach_templates;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;

  insert into public.coach_templates (coach_id, title, body, position)
  values (c, coalesce(p_title, ''), btrim(p_body),
          coalesce((select max(t.position) + 1 from public.coach_templates t where t.coach_id = c), 0))
  returning * into row;

  return jsonb_build_object('id', row.id, 'title', row.title, 'body', row.body, 'position', row.position);
end $$;

create or replace function public.coach_delete_template(p_id uuid) returns boolean
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return false; end if;
  delete from public.coach_templates where id = p_id and coach_id = c;
  return found;
end $$;

-- ── Scheduling ─────────────────────────────────────────────────────────────

create or replace function public.coach_schedule(
  p_body     text,
  p_audience text default 'all',
  p_ref      uuid default null,
  p_send_at  timestamptz default null
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  row public.coach_scheduled;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;
  if p_send_at is null then return null; end if;

  insert into public.coach_scheduled (coach_id, body, audience, audience_ref, send_at, created_by)
  values (c, btrim(p_body), coalesce(p_audience, 'all'), p_ref, p_send_at, auth.uid())
  returning * into row;

  return jsonb_build_object('id', row.id, 'body', row.body, 'audience', row.audience,
                            'send_at', row.send_at, 'sent_at', row.sent_at, 'sent_count', row.sent_count);
end $$;

create or replace function public.coach_cancel_scheduled(p_id uuid) returns boolean
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return false; end if;
  delete from public.coach_scheduled where id = p_id and coach_id = c and sent_at is null;
  return found;
end $$;

/** What is waiting, and the last few that went. */
create or replace function public.coach_scheduled_list(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id, 'body', s.body, 'audience', s.audience,
             'send_at', s.send_at, 'sent_at', s.sent_at, 'sent_count', s.sent_count)
           order by coalesce(s.sent_at, s.send_at) desc)
      from (select * from public.coach_scheduled where coach_id = c
             order by (sent_at is null) desc, send_at asc
             limit 50) s), '[]'::jsonb);
end $$;

/**
 * Send everything that is due for this coach.
 *
 * Called when the coach opens Messages and from the cron endpoint, so a
 * scheduled message does not need a worker of its own. A row is claimed before
 * it is sent, so two open tabs cannot send the same message twice.
 */
create or replace function public.coach_send_due() returns int
  language plpgsql security definer set search_path = public
as $$
declare
  c     uuid := public.coach_tenant_id(auth.uid());
  due   record;
  out   jsonb;
  n     int := 0;
begin
  if c is null then return 0; end if;

  for due in
    select * from public.coach_scheduled
     where coach_id = c and sent_at is null and send_at <= now()
     order by send_at
     for update skip locked
  loop
    out := public.coach_send(due.body, due.audience, due.audience_ref);
    update public.coach_scheduled
       set sent_at = now(),
           sent_count = coalesce((out ->> 'sent')::int, 0)
     where id = due.id;
    n := n + 1;
  end loop;

  return n;
end $$;
