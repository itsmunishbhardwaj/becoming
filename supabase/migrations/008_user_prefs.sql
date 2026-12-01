-- 008 — user preferences (Phase 0)
create table if not exists public.user_prefs (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  timezone        text not null default 'Asia/Kolkata',
  day_start       time not null default '08:00',
  day_end         time not null default '22:00',
  daily_capacity  int not null default 3 check (daily_capacity between 1 and 12),
  buffer_min      int not null default 15,
  brief_at        time not null default '07:30',
  close_at        time not null default '21:30',
  brief_on        boolean not null default true,
  close_on        boolean not null default true,
  quiet_until     date,
  busy_calendar_ids text[] not null default '{primary}',
  updated_at      timestamptz not null default now()
);
alter table public.user_prefs enable row level security;
create policy "owner" on public.user_prefs
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- extend wa_messages for inbox hardening (Phase 0)
alter table public.wa_messages
  add column if not exists processed_at timestamptz,
  add column if not exists attempts     int not null default 0;
-- backfill processed_at so retry logic doesn't re-run entire chat history
update public.wa_messages set processed_at = created_at where processed_at is null;
