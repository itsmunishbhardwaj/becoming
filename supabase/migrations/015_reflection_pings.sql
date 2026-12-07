-- One-Day Reset day-block pings: scheduled self-check questions sent between 12:30 and 18:30.
create table public.reflection_pings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  date        date not null,
  slot        smallint not null,           -- 0,1,2 for 12:30 / 15:00 / 17:30
  question    text not null,
  answer      text,
  sent_at     timestamptz,
  answered_at timestamptz,
  unique (user_id, date, slot)
);
alter table public.reflection_pings enable row level security;
create policy "owner" on public.reflection_pings
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.user_prefs
  add column if not exists pings_on boolean not null default false;
