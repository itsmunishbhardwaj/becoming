-- Weekly review: once a week, what moved, what stalled, what changes next week.
create table public.weekly_reviews (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_start date not null,                -- Monday of the reviewed week
  moved      text not null default '',
  stalled    text not null default '',
  change     text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);
alter table public.weekly_reviews enable row level security;
create policy "owner" on public.weekly_reviews
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
