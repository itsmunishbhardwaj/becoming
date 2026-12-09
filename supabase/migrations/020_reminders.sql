-- Reminders: "remind me of this/that" items, created from the app or from Coach Carter.
-- One table backs both, so chat and UI always agree.

create table public.reminders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null,
  notes      text,
  remind_at  timestamptz not null,
  goal_id    uuid references public.goals(id) on delete set null,
  source     text not null default 'ui' check (source in ('ui', 'chat')),
  status     text not null default 'pending' check (status in ('pending', 'sent', 'done', 'dismissed')),
  sent_at    timestamptz,
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.reminders (user_id, remind_at);
create index on public.reminders (status, remind_at) where status = 'pending';

alter table public.reminders enable row level security;
create policy "owner" on public.reminders
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
