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
  rec public.coach_templates;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;

  insert into public.coach_templates (coach_id, title, body, position)
  values (c, coalesce(p_title, ''), btrim(p_body),
          coalesce((select max(t.position) + 1 from public.coach_templates t where t.coach_id = c), 0))
  returning * into row;

  return jsonb_build_object('id', row.id, 'title', row.title, 'body', row.body, 'position', row.position);
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'title', rec.title, 'body', rec.body, 'position', rec.position);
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
  rec public.coach_scheduled;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;
  if p_send_at is null then return null; end if;

  insert into public.coach_scheduled (coach_id, body, audience, audience_ref, send_at, created_by)
  values (c, btrim(p_body), coalesce(p_audience, 'all'), p_ref, p_send_at, auth.uid())
  returning * into row;

  return jsonb_build_object('id', row.id, 'body', row.body, 'audience', row.audience,
                            'send_at', row.send_at, 'sent_at', row.sent_at, 'sent_count', row.sent_count);
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'body', rec.body, 'audience', rec.audience,
                            'send_at', rec.send_at, 'sent_at', rec.sent_at, 'sent_count', rec.sent_count);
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

 * The same send as coach_send(), but for a named coach and with an optional
 * sender, so the scheduler can send without a person signed in.
 *
 * coach_send() in migration 041 takes the coach from auth.uid(); a cron job has
 * no user, so the send itself lives here and both callers use it.
 */
create or replace function public.coach_send_as(
  c          uuid,
  p_body     text,
  p_audience text default 'all',
  p_ref      uuid default null,
  p_sender   uuid default null
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  who   record;
  th    uuid;
  n     int := 0;
  names text[] := '{}';
  bcast uuid;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;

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
    values (th, coalesce(p_sender, c), btrim(p_body));
    n := n + 1;
    names := array_append(names, who.name);
  end loop;

  insert into public.coach_broadcasts (coach_id, body, audience, audience_ref, sent_count, sent_by)
  values (c, btrim(p_body), coalesce(p_audience, 'all'), p_ref, n, p_sender)
  returning id into bcast;

  return jsonb_build_object('broadcast_id', bcast, 'sent', n, 'to', to_jsonb(names));
end $$;

/**
 * Send what has come due, for one coach or for every coach.
 *
 * A row is claimed (sent_at set) before it is sent, inside the same transaction,
 * so two runners - the coach opening the app, the five-minute cron, a second
 * browser tab - cannot send one message twice.
 */
create or replace function public.coach_send_due_one(c uuid) returns int
  language plpgsql security definer set search_path = public
as $$
declare
  due record;
  sent jsonb;
  n    int := 0;
  out jsonb;
  n   int := 0;
begin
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
    sent := public.coach_send_as(c, due.body, due.audience, due.audience_ref, due.created_by);
    update public.coach_scheduled
       set sent_at = now(),
           sent_count = coalesce((sent ->> 'sent')::int, 0)
    out := public.coach_send_as(c, due.body, due.audience, due.audience_ref, due.created_by);
    update public.coach_scheduled
       set sent_at = now(),
           sent_count = coalesce((out ->> 'sent')::int, 0)
     where id = due.id;
    n := n + 1;
  end loop;

  return n;
end $$;

/** Called when a coach opens Messages: sends their own due messages. */
create or replace function public.coach_send_due() returns int
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return 0; end if;
  return public.coach_send_due_one(c);
end $$;

/**
 * Called by the scheduler: every coach's due messages, whoever is signed in.
 *
 * The cron endpoint (api/cron/tick.ts) calls this with the service role, and
 * pg_cron calls it every five minutes when the extension is available, so a
 * scheduled message goes out on time even if the coach never opens the app.
 */
create or replace function public.coach_send_due_all() returns int
  language plpgsql security definer set search_path = public
as $$
declare
  co  uuid;
  n   int := 0;
begin
  for co in
    select distinct coach_id from public.coach_scheduled
     where sent_at is null and send_at <= now()
  loop
    n := n + public.coach_send_due_one(co);
  end loop;
  return n;
end $$;

-- ── On time, without anyone opening the app ────────────────────────────────
-- pg_cron runs inside Postgres, so a message goes out within five minutes of its
-- time with no worker to pay for. It is not on every plan: when it is missing,
-- the cron endpoint (api/cron/tick.ts) calls coach_send_due_all() on its own
-- schedule instead, and nothing here fails.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron is not available here; the cron endpoint will send scheduled messages';
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('becoming-scheduled-messages');
    exception when others then
      null;  -- nothing was scheduled under that name yet
    end;
    perform cron.schedule(
      'becoming-scheduled-messages',
      '*/5 * * * *',
      $cron$select public.coach_send_due_all();$cron$
    );
  end if;
end $$;
