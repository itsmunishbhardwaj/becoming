-- Becoming — Carter tool call audit log
-- Run in: Supabase Dashboard → SQL Editor

create table if not exists carter_tool_calls (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid references auth.users(id) on delete cascade,
  tool_name   text not null,
  input       jsonb,
  output      text,
  error       text,
  duration_ms int
);

alter table carter_tool_calls enable row level security;
-- Service-role only: no user-facing RLS policy needed

create index carter_tool_calls_user_created on carter_tool_calls(user_id, created_at desc);
create index carter_tool_calls_tool_name on carter_tool_calls(tool_name, created_at desc);
