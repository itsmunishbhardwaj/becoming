-- Becoming — Google Calendar full sync: store event/task IDs for update+delete

alter table log_events add column if not exists google_event_id text;
alter table tasks      add column if not exists google_task_id  text;

-- Per-user sync token for incremental GCal poll (Phase 3 sync-back)
create table if not exists google_sync_tokens (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  sync_token text        not null,
  updated_at timestamptz not null default now()
);
alter table google_sync_tokens enable row level security;
-- Service-role only
