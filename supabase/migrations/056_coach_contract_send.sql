-- 056 — Becoming for Coaches: a contract the coach writes and sends.
--
-- PRD §5, Contracts: "Coach co-signature, templates per program" and §3B
-- "Accountability contracts: signed commitments, co-signed by the coach".
-- Migration 052 gave the coach templates and a co-signature, but nothing could
-- create the commitment in the first place: the coach could only co-sign a row
-- the client had already written. This adds the missing half — the coach sends
-- the contract, the client signs it, the coach co-signs it.
--
-- Additive only.

/**
 * Send one client a contract.
 *
 * The commitment lives in the base `contracts` table against the client, so the
 * client's own screens and the coach's page read the same row. `goal_id` is
 * empty because a coach's contract is not tied to one of the client's goals.
 */
create or replace function public.coach_send_contract(p_client uuid, p_title text, p_body text)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  rec public.contracts;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_body), '') = '' then return null; end if;
  if not exists (
    select 1 from public.coach_clients cc
     where cc.coach_id = c and cc.client_id = p_client
  ) then
    return null;
  end if;

  insert into public.contracts (user_id, goal_id, change, terms)
  values (p_client, '', coalesce(nullif(btrim(p_title), ''), 'Our agreement'), btrim(p_body))
  returning * into rec;

  return jsonb_build_object(
    'id', rec.id,
    'title', rec.change,
    'body', rec.terms,
    'created_at', rec.created_at);
end $$;

/** The client signs the contract their coach sent. */
create or replace function public.my_sign_contract(p_contract uuid, p_signature text default null)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  me  uuid := auth.uid();
  rec public.contracts;
begin
  if me is null then return null; end if;

  update public.contracts
     set signed_at = coalesce(signed_at, now()),
         signature_svg = coalesce(nullif(btrim(coalesce(p_signature, '')), ''), signature_svg)
   where id = p_contract and user_id = me and retired_at is null
  returning * into rec;

  if rec.id is null then return null; end if;
  return jsonb_build_object('id', rec.id, 'signed_at', rec.signed_at);
end $$;

/**
 * The contracts on a client's account, with the coach's name and whether the
 * coach has co-signed. Read by the promise screen.
 */
create or replace function public.my_contracts()
  returns jsonb
  language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', k.id,
           'title', k.change,
           'body', k.terms,
           'signed_at', k.signed_at,
           'signature', k.signature_svg,
           'created_at', k.created_at,
           'coach_name', (select co.name from public.coaches co where co.id = public.my_coach()),
           'coach_signed_at', (select s.signed_at from public.coach_contract_signoffs s where s.contract_id = k.id limit 1)
         ) order by k.created_at desc), '[]'::jsonb)
    from public.contracts k
   where k.user_id = auth.uid() and k.retired_at is null
$$;

/**
 * The coach's side of one contract they sent: who has signed it.
 *
 * `coach_client_contracts` (052) already returns a client's contracts with the
 * coach's signature; this only adds nothing new, so the coach keeps using it.
 */
