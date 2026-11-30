-- Becoming — Google Calendar sync, Phase 1 (auth + bootstrap)
-- Run in: Supabase Dashboard → SQL Editor

-- Tokens table: client has NO direct access. Service role only (used by Vercel Functions).
create table if not exists google_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  access_token text,
  access_token_expires_at timestamptz,
  scope text,
  becoming_calendar_id text,
  becoming_tasklist_id text,
  connected_at timestamptz not null default now(),
  last_refreshed_at timestamptz,
  disconnected_at timestamptz
);

alter table google_tokens enable row level security;
-- No policies on purpose: service role bypasses RLS; authenticated clients are denied.

-- Client-safe status read via security-definer function.
create or replace function public.google_connection_status()
returns table (connected boolean, connected_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select
    (becoming_calendar_id is not null and disconnected_at is null) as connected,
    connected_at
  from google_tokens
  where user_id = auth.uid()
$$;

grant execute on function public.google_connection_status() to authenticated;
