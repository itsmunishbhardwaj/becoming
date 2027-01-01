-- 052 — Becoming for Coaches: the contract the coach signs too.
--
-- PRD §5, Contracts: "Coach co-signature, templates per program", and §3B
-- "Accountability contracts: signed commitments, co-signed by the coach". The
-- base app has one-sided contracts (migration 002); the promise screen showed a
-- fixed sample and no coach ever signed anything.
--
-- Additive only.

create table if not exists public.coach_contract_templates (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  title      text not null default '',
  body       text not null,
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists coach_contract_templates_coach on public.coach_contract_templates (coach_id, position);
alter table public.coach_contract_templates enable row level security;

create table if not exists public.coach_contract_signoffs (
  id            uuid primary key default gen_random_uuid(),
  coach_id      uuid not null references public.coaches(id) on delete cascade,
  client_id     uuid not null references auth.users(id) on delete cascade,
  contract_id   uuid not null references public.contracts(id) on delete cascade,
  signature_svg text,
  signed_at     timestamptz not null default now(),
  constraint coach_contract_signoffs_once unique (contract_id, coach_id)
);

alter table public.coach_contract_signoffs enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_contract_templates' and policyname = 'coach owns own contract templates') then
    create policy "coach owns own contract templates" on public.coach_contract_templates
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_contract_signoffs' and policyname = 'coach reads own signoffs') then
    create policy "coach reads own signoffs" on public.coach_contract_signoffs
      for select using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_contract_signoffs' and policyname = 'client reads own signoffs') then
    create policy "client reads own signoffs" on public.coach_contract_signoffs
      for select using (client_id = auth.uid());
  end if;
end $$;

create or replace function public.coach_save_contract_template(p_title text, p_body text)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  rec public.coach_contract_templates;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;

  insert into public.coach_contract_templates (coach_id, title, body, position)
  values (c, coalesce(btrim(p_title), ''), btrim(p_body),
          coalesce((select max(t.position) + 1 from public.coach_contract_templates t where t.coach_id = c), 0))
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'title', rec.title, 'body', rec.body);
end $$;

/**
 * One client's contracts, with whether the coach has signed.
 *
 * The base table is per-user; this reads it for the coach of that client, which
 * is the only way the coach's page can see a commitment the client signed.
 */
create or replace function public.coach_client_contracts(c uuid, client uuid)
  returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.owns_coach(c) then return '[]'::jsonb; end if;
  if not exists (select 1 from public.coach_clients cc where cc.coach_id = c and cc.client_id = client) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', k.id,
             'goal_id', k.goal_id,
             'change', k.change,
             'terms', k.terms,
             'signed_at', k.signed_at,
             'coach_signed_at', s.signed_at,
             'coach_signature', s.signature_svg)
           order by k.created_at desc)
      from public.contracts k
      left join public.coach_contract_signoffs s
             on s.contract_id = k.id and s.coach_id = c
     where k.user_id = client and k.retired_at is null), '[]'::jsonb);
end $$;

/** The coach signs a client's contract. */
create or replace function public.coach_sign_contract(p_contract uuid, p_signature text default null)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c    uuid := public.coach_tenant_id(auth.uid());
  who  uuid;
  rec  public.coach_contract_signoffs;
begin
  if c is null then return null; end if;

  select k.user_id into who from public.contracts k where k.id = p_contract;
  if who is null then return null; end if;
  if not exists (select 1 from public.coach_clients cc where cc.coach_id = c and cc.client_id = who) then
    return null;
  end if;

  insert into public.coach_contract_signoffs (coach_id, client_id, contract_id, signature_svg)
  values (c, who, p_contract, p_signature)
  on conflict (contract_id, coach_id) do update
    set signature_svg = coalesce(excluded.signature_svg, public.coach_contract_signoffs.signature_svg),
        signed_at = now()
  returning * into rec;

  return jsonb_build_object('contract_id', rec.contract_id, 'signed_at', rec.signed_at);
end $$;

/** The coach's own contract text, for the promise screen. */
create or replace function public.coach_contract_template() returns jsonb
  language sql stable security definer set search_path = public
as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'body', t.body)
    from public.coach_contract_templates t
   where t.coach_id = public.my_coach()
   order by t.position
   limit 1
$$;
