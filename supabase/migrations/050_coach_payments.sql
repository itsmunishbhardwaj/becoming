-- 050 — Becoming for Coaches: the coach's own payments, entered by the coach.
--
-- Munish, 1 Jan 2027: "payments, Stripe and custom domains are all to be
-- configured by the user (the coach) themselves through the UI. We shouldn't
-- need to know those details." So the app stores each coach's own Stripe
-- details and never needs an S3L account to take money.
--
-- The secret key is write-only through the API: there is no select policy on
-- this table, so the anon/authenticated key can never read a key back out. The
-- coach's screen asks coach_payment_status(), which says only whether a key is
-- set. A server route reads the row with the service role when it needs to
-- charge.
--
-- Additive only.

create table if not exists public.coach_payments (
  coach_id          uuid primary key references public.coaches(id) on delete cascade,
  provider          text not null default 'stripe',
  publishable_key   text not null default '',
  -- The secret key is never stored in this table. It goes into Supabase Vault
  -- (pgcrypto-backed), and only the secret's id is kept here. A row with a null
  -- secret_id is a coach who has not connected payments.
  secret_id         uuid,
  currency          text not null default 'usd',
  price_cents       int,
  price_label       text not null default '',
  connected_at      timestamptz,
  updated_at        timestamptz not null default now()
);

alter table public.coach_payments enable row level security;

-- No select policy at all: the row is written by the function below and read
-- only by the service role. A client of the coach can never see it, and neither
-- can the coach's own browser key. The secret itself lives in Vault, so even a
-- service-role read of this table does not expose it.

create or replace function public.coach_save_payments(
  p_publishable text,
  p_secret      text default null,
  p_price_cents int default null,
  p_price_label text default '',
  p_currency    text default 'usd'
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c       uuid := public.coach_tenant_id(auth.uid());
  rec     public.coach_payments;
  clean   text := coalesce(btrim(p_secret), '');
  new_id  uuid;
begin
  if c is null then return null; end if;

  -- A new key goes into Vault, and the row keeps only its id. An empty secret
  -- means "leave the one I already saved alone".
  if clean <> '' then
    if not exists (select 1 from pg_namespace where nspname = 'vault') then
      raise exception 'secure secret storage is not available in this database'
        using errcode = 'P0001';
    end if;
    new_id := vault.create_secret(clean, 'coach_payments:' || c::text);
  end if;

  insert into public.coach_payments as p (coach_id, publishable_key, secret_id, currency,
                                          price_cents, price_label, connected_at, updated_at)
  values (c, coalesce(btrim(p_publishable), ''), new_id,
          coalesce(nullif(btrim(p_currency), ''), 'usd'), p_price_cents,
          coalesce(btrim(p_price_label), ''),
          case when new_id is not null then now() else null end, now())
  on conflict (coach_id) do update
    set publishable_key = excluded.publishable_key,
        secret_id       = coalesce(excluded.secret_id, p.secret_id),
        currency        = excluded.currency,
        price_cents     = excluded.price_cents,
        price_label     = excluded.price_label,
        connected_at    = case when coalesce(excluded.secret_id, p.secret_id) is not null
                               then coalesce(p.connected_at, now()) else null end,
        updated_at      = now()
  returning * into rec;

  return jsonb_build_object(
    'publishable_key', rec.publishable_key,
    'has_secret', rec.secret_id is not null,
    'currency', rec.currency,
    'price_cents', rec.price_cents,
    'price_label', rec.price_label,
    'connected_at', rec.connected_at);
end $$;

/** What the coach's screen may know: never the secret itself. */
create or replace function public.coach_payment_status() returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
  rec public.coach_payments;
begin
  if c is null then return null; end if;

  select * into rec from public.coach_payments where coach_id = c;
  if not found then
    return jsonb_build_object('publishable_key', '', 'has_secret', false, 'currency', 'usd',
                              'price_cents', null, 'price_label', '', 'connected_at', null);
  end if;

  return jsonb_build_object(
    'publishable_key', rec.publishable_key,
    'has_secret', rec.secret_id is not null,
    'currency', rec.currency,
    'price_cents', rec.price_cents,
    'price_label', rec.price_label,
    'connected_at', rec.connected_at);
end $$;

/** Disconnect: clear the keys, keep the price so it is easy to reconnect. */
create or replace function public.coach_disconnect_payments() returns boolean
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return false; end if;
  update public.coach_payments
     set secret_id = null, connected_at = null, updated_at = now()
   where coach_id = c;
  return found;
end $$;
