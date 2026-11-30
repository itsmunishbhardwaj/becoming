-- Becoming — WhatsApp / Carter bot (Phase A)
-- Run in: Supabase Dashboard → SQL Editor

-- Phone ↔ user mapping
create table if not exists wa_users (
  wa_id text primary key,           -- E.164 phone, e.g. +919876543210
  user_id uuid references auth.users(id) on delete cascade not null,
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz
);
alter table wa_users enable row level security;
-- Service-role only (same as google_tokens)

-- Link tokens: one-time tokens sent in the WhatsApp linking message
create table if not exists wa_link_tokens (
  token text primary key,
  wa_id text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table wa_link_tokens enable row level security;

-- Conversation history (rolling window per user)
create table if not exists wa_messages (
  id uuid primary key default gen_random_uuid(),
  wa_id text not null,
  message_id text unique not null,  -- Meta message id, for deduplication
  role text not null,               -- 'user' | 'assistant'
  content text not null,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);
alter table wa_messages enable row level security;
create index if not exists wa_messages_wa_id_created on wa_messages (wa_id, created_at desc);
