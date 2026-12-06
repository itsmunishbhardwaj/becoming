-- 011 — planner: proposals, timed plan blocks, time tracking, undo, push dedupe

alter type gcal_op_kind add value if not exists 'block';
alter type gcal_op_kind add value if not exists 'update-block';
alter type gcal_op_kind add value if not exists 'delete-block';

create table public.plan_proposals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  date        date not null,
  blocks      jsonb not null default '[]',      -- [{item_id,title,start_at,end_at}]
  unscheduled jsonb not null default '[]',      -- [{item_id,title,reason}]
  status      text not null default 'open' check (status in ('open','committed','discarded')),
  created_at  timestamptz not null default now()
);
create index on public.plan_proposals (user_id, date, status);
alter table public.plan_proposals enable row level security;
create policy "owner" on public.plan_proposals
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.plan_blocks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  item_id       uuid references public.mind_items(id) on delete set null,
  title         text not null,
  date          date not null,
  start_at      timestamptz not null,
  end_at        timestamptz not null check (end_at > start_at),
  status        text not null default 'committed' check (status in ('committed','done','skipped')),
  gcal_event_id text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.plan_blocks (user_id, date, start_at);
alter table public.plan_blocks enable row level security;
create policy "owner" on public.plan_blocks
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.time_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  block_id   uuid references public.plan_blocks(id) on delete set null,
  item_id    uuid references public.mind_items(id) on delete set null,
  label      text not null,
  started_at timestamptz not null default now(),
  ended_at   timestamptz check (ended_at is null or ended_at >= started_at)
);
create unique index one_running_timer on public.time_entries (user_id) where ended_at is null;
create index on public.time_entries (user_id, started_at desc);
alter table public.time_entries enable row level security;
create policy "owner" on public.time_entries
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- one-step undo for planner mutations (service role only)
create table public.plan_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('commit','move','skip','complete')),
  before     jsonb not null,
  created_at timestamptz not null default now(),
  undone_at  timestamptz
);
create index on public.plan_events (user_id, created_at desc);
alter table public.plan_events enable row level security;

-- brief/close push dedupe (service role only)
create table public.planner_pushes (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind    text not null check (kind in ('brief','close')),
  date    date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, date)
);
alter table public.planner_pushes enable row level security;
