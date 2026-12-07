-- 019 — Plan | Actual: did_entries records what actually happened, at real times.
-- Kept out of log_events (goal_id NOT NULL there; feeds streaks/insights/gcal sync).

create table public.did_entries (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  date              date not null,
  text              text not null,
  start_min         int,                        -- minutes from local midnight; null = untimed
  end_min           int,
  goal_id           text,                       -- optional; set only when the user confirms a goal link
  task_id           uuid references public.tasks(id) on delete set null,
  replaced_block_id uuid references public.plan_blocks(id) on delete set null,
  source            text not null default 'app', -- app | carter
  created_at        timestamptz not null default now()
);
create index on public.did_entries (user_id, date);
alter table public.did_entries enable row level security;
create policy "owner" on public.did_entries
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
