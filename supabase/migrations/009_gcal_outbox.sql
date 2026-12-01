-- 009 — durable Google Calendar write queue (Phase 0, service-only)
create type gcal_op_kind as enum ('log', 'delete-log', 'task', 'complete-task', 'delete-task');
create type gcal_op_status as enum ('pending', 'done', 'failed');

create table public.gcal_outbox (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         gcal_op_kind not null,
  payload      jsonb not null default '{}',
  status       gcal_op_status not null default 'pending',
  attempts     int2 not null default 0,
  last_error   text,
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index on public.gcal_outbox(user_id, status, created_at);
alter table public.gcal_outbox enable row level security;
-- Service role bypasses RLS; no user-facing reads needed.
