-- 012 — API keys: let external LLM clients (e.g. Instinct) call Carter's tools over HTTP
-- Keys are shown once at creation; only the SHA-256 hash is stored.

create table public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null default 'API key',
  key_prefix   text not null,              -- e.g. bcg_1a2b3c4d — display + support identification
  key_hash     text not null unique,       -- sha256 hex of the full key
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index on public.api_keys (user_id) where revoked_at is null;
alter table public.api_keys enable row level security;
create policy "owner" on public.api_keys
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
