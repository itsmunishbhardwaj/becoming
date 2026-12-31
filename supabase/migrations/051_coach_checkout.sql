-- 051 — Becoming for Coaches: taking the money, with the coach's own Stripe.
--
-- PRD §4 and Munish's 1 Jan note: the coach configures payments themselves. 050
-- stored their keys (the secret in Vault, never in the table). This adds what a
-- checkout and a webhook need:
--   * the coach's Stripe webhook signing secret, also in Vault
--   * a function the server may call to read a secret back (service role only)
--   * the payments themselves, so a paid session is recorded against a client
--
-- Additive only.

alter table public.coach_payments add column if not exists webhook_secret_id uuid;

/** The coach's Stripe secret key, for the server only. */
create or replace function public.coach_payment_secret(c uuid) returns text
  language plpgsql stable security definer set search_path = public
as $$
declare
  sid uuid;
  val text;
begin
  select secret_id into sid from public.coach_payments where coach_id = c;
  if sid is null then return null; end if;
  if not exists (select 1 from pg_namespace where nspname = 'vault') then return null; end if;
  select decrypted_secret into val from vault.decrypted_secrets where id = sid;
  return val;
end $$;

/** The coach's Stripe webhook signing secret, for the server only. */
create or replace function public.coach_webhook_secret(c uuid) returns text
  language plpgsql stable security definer set search_path = public
as $$
declare
  sid uuid;
  val text;
begin
  select webhook_secret_id into sid from public.coach_payments where coach_id = c;
  if sid is null then return null; end if;
  if not exists (select 1 from pg_namespace where nspname = 'vault') then return null; end if;
  select decrypted_secret into val from vault.decrypted_secrets where id = sid;
  return val;
end $$;

-- Neither is callable by a browser key, whatever the row says.
revoke all on function public.coach_payment_secret(uuid) from public, anon, authenticated;
revoke all on function public.coach_webhook_secret(uuid) from public, anon, authenticated;

create table if not exists public.coach_payments_received (
  id                 uuid primary key default gen_random_uuid(),
  coach_id           uuid not null references public.coaches(id) on delete cascade,
  client_id          uuid references auth.users(id) on delete set null,
  amount_cents       int not null default 0,
  currency           text not null default 'usd',
  status             text not null default 'paid',
  stripe_session_id  text unique,
  created_at         timestamptz not null default now()
);

create index if not exists coach_payments_received_coach on public.coach_payments_received (coach_id, created_at desc);

alter table public.coach_payments_received enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_payments_received' and policyname = 'coach reads own payments') then
    create policy "coach reads own payments" on public.coach_payments_received
      for select using (public.owns_coach(coach_id));
  end if;
  -- A client sees only their own payments.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_payments_received' and policyname = 'client reads own payments') then
    create policy "client reads own payments" on public.coach_payments_received
      for select using (client_id = auth.uid());
  end if;
end $$;

/** Record a paid session once, from the webhook. Service role only. */
create or replace function public.coach_record_payment(
  p_coach    uuid,
  p_client   uuid,
  p_amount   int,
  p_currency text,
  p_session  text
) returns boolean
  language plpgsql security definer set search_path = public
as $$
begin
  insert into public.coach_payments_received (coach_id, client_id, amount_cents, currency, stripe_session_id)
  values (p_coach, p_client, coalesce(p_amount, 0), coalesce(nullif(p_currency, ''), 'usd'), p_session)
  on conflict (stripe_session_id) do nothing;
  return found;
end $$;

revoke all on function public.coach_record_payment(uuid, uuid, int, text, text) from public, anon, authenticated;
