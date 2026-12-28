-- 020 — Becoming for Coaches: the tenant model (coach, clients, invite).
--
-- Additive only. This file creates new tables, functions and policies; it does
-- not alter, rewrite or drop anything the live app already uses. Undo it with
-- `drop table public.coach_clients, public.coaches cascade;` plus the functions
-- it defines.

-- ── The coach, one row per tenant ──────────────────────────────────────────
create table if not exists public.coaches (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  name          text not null default '',
  slug          text not null,
  headline      text not null default '',
  bio           text not null default '',
  credentials   text[] not null default '{}',
  focus         text[] not null default '{}',
  booking_url   text not null default '',
  contact_email text not null default '',
  contact_phone text not null default '',
  brand         jsonb not null default '{}'::jsonb,   -- app name, colour, font, domain, sender, widgets
  invite_code   text not null,
  program_name  text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint coaches_slug_key unique (slug),
  constraint coaches_owner_key unique (owner_id)
);

alter table public.coaches enable row level security;

-- ── A coach's clients ──────────────────────────────────────────────────────
create table if not exists public.coach_clients (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  client_id  uuid references auth.users(id) on delete set null,
  email      text,
  name       text not null default '',
  status     text not null default 'invited'
             check (status in ('invited', 'active', 'paused', 'ended')),
  goal       text not null default '',
  invited_at timestamptz not null default now(),
  joined_at  timestamptz,
  created_at timestamptz not null default now(),
  constraint coach_clients_unique unique (coach_id, client_id)
);

create index if not exists coach_clients_coach on public.coach_clients (coach_id);
create index if not exists coach_clients_client on public.coach_clients (client_id);

alter table public.coach_clients enable row level security;

-- ── Who is who ─────────────────────────────────────────────────────────────
-- security definer so a policy on one table can ask about another without
-- recursing through that table's own policies.

create or replace function public.coach_tenant_id(uid uuid) returns uuid
  language sql stable security definer set search_path = public
as $$ select c.id from public.coaches c where c.owner_id = uid limit 1 $$;

create or replace function public.owns_coach(c uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coaches t where t.id = c and t.owner_id = auth.uid()) $$;

create or replace function public.is_client_of(c uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.coach_clients cc where cc.coach_id = c and cc.client_id = auth.uid()) $$;

create or replace function public.is_coach_for(client uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coach_clients cc
         join public.coaches t on t.id = cc.coach_id
        where cc.client_id = client and t.owner_id = auth.uid()) $$;

create or replace function public.my_coach() returns uuid
  language sql stable security definer set search_path = public
as $$ select cc.coach_id from public.coach_clients cc
       where cc.client_id = auth.uid() order by cc.created_at limit 1 $$;

-- A client joins with the coach's invite code. The coach's row is created by
-- the coach; a client can only attach themselves, never add someone else.
create or replace function public.join_coach(invite text) returns uuid
  language plpgsql security definer set search_path = public
as $$
declare t uuid; r uuid;
begin
  if auth.uid() is null then return null; end if;
  select c.id into t from public.coaches c
   where upper(c.invite_code) = upper(btrim(invite)) limit 1;
  if t is null then return null; end if;
  select cc.id into r from public.coach_clients cc
   where cc.coach_id = t and cc.client_id = auth.uid() limit 1;
  if r is null then
    insert into public.coach_clients (coach_id, client_id, status, joined_at)
    values (t, auth.uid(), 'active', now());
  end if;
  return t;
end $$;

-- ── Policies ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coaches' and policyname = 'coach reads own tenant') then
    create policy "coach reads own tenant" on public.coaches
      for select using (owner_id = auth.uid() or public.is_client_of(id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coaches' and policyname = 'coach creates own tenant') then
    create policy "coach creates own tenant" on public.coaches
      for insert with check (owner_id = auth.uid());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coaches' and policyname = 'coach updates own tenant') then
    create policy "coach updates own tenant" on public.coaches
      for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_clients' and policyname = 'coach reads own clients') then
    create policy "coach reads own clients" on public.coach_clients
      for select using (public.owns_coach(coach_id) or client_id = auth.uid());
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_clients' and policyname = 'coach adds own clients') then
    create policy "coach adds own clients" on public.coach_clients
      for insert with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_clients' and policyname = 'coach updates own clients') then
    create policy "coach updates own clients" on public.coach_clients
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_clients' and policyname = 'coach removes own clients') then
    create policy "coach removes own clients" on public.coach_clients
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;
