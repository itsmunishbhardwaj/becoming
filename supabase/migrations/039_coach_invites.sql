-- 039 — Becoming for Coaches: the invite, from the coach's link to the first
-- lesson.
--
-- PRD 5 "Sign-in: coach branding, invite-code join to a coach's program" and
-- the setup studio's last step, "invite clients".
--
-- 020 gave us the code (`coaches.invite_code`) and `join_coach`. What it does
-- not do is carry an invitation: the coach's row in `coach_clients` sits there
-- as 'invited' with an email on it, and the person who joins by code gets a
-- second row instead of the one the coach made. This adds a token per
-- invitation so the link the coach sends lands on the row the coach created,
-- with the name and the goal they typed.
--
-- Additive only: a new table and new functions.

create table if not exists public.coach_invites (
  id          uuid primary key default gen_random_uuid(),
  coach_id    uuid not null references public.coaches(id) on delete cascade,
  client_row  uuid references public.coach_clients(id) on delete set null,
  token       text not null,
  email       text,
  name        text not null default '',
  note        text not null default '',
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  constraint coach_invites_token_key unique (token)
);

create index if not exists coach_invites_coach on public.coach_invites (coach_id, created_at desc);
alter table public.coach_invites enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_invites' and policyname = 'coach reads own invites') then
    create policy "coach reads own invites" on public.coach_invites
      for select using (public.owns_coach(coach_id) or accepted_by = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_invites' and policyname = 'coach writes own invites') then
    create policy "coach writes own invites" on public.coach_invites
      for insert with check (public.owns_coach(coach_id) and created_by = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_invites' and policyname = 'coach revokes own invites') then
    create policy "coach revokes own invites" on public.coach_invites
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;

-- ── The coach makes an invitation ──────────────────────────────────────────
-- It also creates the row in `coach_clients` the coach will see on their home
-- screen, so "invited" means something before the client ever signs up.
create or replace function public.coach_new_invite(p_name text, p_email text, p_goal text default '')
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  t      uuid := public.coach_tenant_id(auth.uid());
  row_id uuid;
  tok    text;
begin
  if t is null then
    raise exception 'not a coach' using errcode = 'P0001';
  end if;

  select cc.id into row_id
    from public.coach_clients cc
   where cc.coach_id = t
     and ((p_email is not null and btrim(p_email) <> '' and lower(cc.email) = lower(btrim(p_email)))
          or (coalesce(p_email, '') = '' and cc.name = coalesce(p_name, '') and cc.client_id is null))
   limit 1;

  if row_id is null then
    insert into public.coach_clients (coach_id, name, email, status, goal)
    values (t, coalesce(p_name, ''), nullif(btrim(coalesce(p_email, '')), ''), 'invited', coalesce(p_goal, ''))
    returning id into row_id;
  end if;

  tok := replace(gen_random_uuid()::text, '-', '');
  insert into public.coach_invites (coach_id, client_row, token, email, name, note, created_by, expires_at)
  values (t, row_id, tok, nullif(btrim(coalesce(p_email, '')), ''), coalesce(p_name, ''), coalesce(p_goal, ''),
          auth.uid(), now() + interval '30 days');

  return jsonb_build_object('token', tok, 'client_row', row_id, 'coach_id', t);
end $$;

-- ── What the link shows before anything is saved ───────────────────────────
-- Works signed out: the page can say who is inviting you before you sign up.
create or replace function public.coach_invite_preview(p_token text) returns jsonb
  language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
           'valid', i.id is not null
                    and i.accepted_at is null
                    and (i.expires_at is null or i.expires_at > now()),
           'name', i.name,
           'email', i.email,
           'note', i.note,
           'coach_name', coalesce(nullif(c.name, ''), 'Your coach'),
           'headline', c.headline,
           'program_name', coalesce(nullif(c.program_name, ''), nullif(c.brand ->> 'appName', ''), 'the program'),
           'brand', c.brand,
           'already_member', exists (
             select 1 from public.coach_clients cc
              where cc.coach_id = c.id and cc.client_id = auth.uid()))
    from public.coach_invites i
    join public.coaches c on c.id = i.coach_id
   where i.token = p_token
   limit 1;
$$;

-- ── Accepting it ───────────────────────────────────────────────────────────
-- Links the invitation's row to the person who signed in. If they joined by
-- code first, their own row is kept and the invitation's row is merged away
-- rather than leaving two.
create or replace function public.coach_accept_invite(p_token text) returns uuid
  language plpgsql security definer set search_path = public
as $$
declare
  uid     uuid := auth.uid();
  inv     record;
  mine    uuid;
begin
  if uid is null then
    raise exception 'sign in first' using errcode = 'P0001';
  end if;

  select * into inv
    from public.coach_invites
   where token = p_token
     and accepted_at is null
     and (expires_at is null or expires_at > now())
   limit 1;
  if inv.id is null then
    return null;
  end if;

  select cc.id into mine
    from public.coach_clients cc
   where cc.coach_id = inv.coach_id and cc.client_id = uid
   limit 1;

  if mine is not null then
    -- Already on the program: fill in what the coach typed, keep their row.
    update public.coach_clients
       set name = case when coalesce(name, '') = '' then inv.name else name end,
           status = case when status = 'invited' then 'active' else status end,
           joined_at = coalesce(joined_at, now())
     where id = mine;
    if inv.client_row is not null and inv.client_row <> mine then
      delete from public.coach_clients where id = inv.client_row and client_id is null;
    end if;
  elsif inv.client_row is not null then
    update public.coach_clients
       set client_id = uid,
           status = 'active',
           joined_at = now(),
           name = case when coalesce(name, '') = '' then inv.name else name end
     where id = inv.client_row;
  else
    insert into public.coach_clients (coach_id, client_id, name, email, status, joined_at)
    values (inv.coach_id, uid, inv.name, inv.email, 'active', now());
  end if;

  update public.coach_invites
     set accepted_at = now(), accepted_by = uid
   where id = inv.id;

  return inv.coach_id;
end $$;

-- ── A coach's open invitations, for their own screen ───────────────────────
create or replace function public.coach_invites_for(c uuid) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', i.id, 'token', i.token, 'name', i.name, 'email', i.email,
             'created_at', i.created_at, 'expires_at', i.expires_at,
             'accepted_at', i.accepted_at)
           order by i.created_at desc)
      from public.coach_invites i
     where i.coach_id = c), '[]'::jsonb);
end $$;
