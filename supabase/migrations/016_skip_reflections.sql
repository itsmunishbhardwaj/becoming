-- Skip reflections: when a planned block is released, one line on what pulled the user away.
create table public.skip_reflections (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  block_id   uuid,
  title      text not null default '',
  pull       text not null check (pull in ('safety', 'comfort', 'approval', 'avoidance', 'certainty', 'familiarity')),
  note       text,
  created_at timestamptz not null default now()
);
alter table public.skip_reflections enable row level security;
create policy "owner" on public.skip_reflections
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
