-- 010 — persistent memory (Phase 1)
create extension if not exists pg_trgm;

create table public.mind_items (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  raw_text         text not null,
  title            text not null,
  kind             text not null default 'unsorted'
                     check (kind in ('unsorted','task','project','habit','goal_seed','note')),
  status           text not null default 'captured'
                     check (status in ('captured','ready','planned','done','released','became_goal')),
  done_when        text,
  next_step        text,
  estimate_min     int check (estimate_min between 5 and 480),
  due_on           date,
  goal_id          text,
  parent_id        uuid references public.mind_items(id) on delete set null,
  position         int not null default 0,
  capture_id       uuid,
  source_message_id text,
  times_planned    int not null default 0,
  released_note    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  closed_at        timestamptz,
  foreign key (user_id, goal_id) references public.goals(user_id, id)
    on delete set null (goal_id)
);
create index on public.mind_items (user_id, status, updated_at desc);
create index on public.mind_items using gin (title gin_trgm_ops);
alter table public.mind_items enable row level security;
create policy "owner" on public.mind_items
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.carter_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('dump','refine','goal','plan','close')),
  state      jsonb not null default '{}',
  status     text not null default 'open'
               check (status in ('open','paused','done','dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_open_session on public.carter_sessions (user_id)
  where status = 'open';
-- service role only; no user-facing reads needed
alter table public.carter_sessions enable row level security;

-- RPC for trgm similarity search (service role caller)
create or replace function public.find_similar_items(
  p_user_id  uuid,
  p_title    text,
  p_threshold float default 0.6
) returns table (id uuid, title text, similarity float) language sql security definer as $$
  select id, title, similarity(title, p_title) as similarity
  from public.mind_items
  where user_id = p_user_id
    and status not in ('released','done','became_goal')
    and similarity(title, p_title) >= p_threshold
  order by similarity desc
  limit 5;
$$;
