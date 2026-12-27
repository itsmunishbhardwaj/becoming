-- 034 — Becoming for Coaches: the wins wall, on real rows.
--
-- PRD §3B "Cohort feed and wins wall" and §3E "Community: one switch, kept
-- simple": one shared feed per program with three post types only — wins,
-- questions, and the coach's weekly prompt. The coach can pin or hide a post.
-- The screen exists today on sample data; this is the table behind it.
--
-- Additive only. Two new tables, new policies, new triggers.

create table if not exists public.coach_wins (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  -- null = the coach's own post (the weekly prompt)
  client_id  uuid references auth.users(id) on delete cascade,
  kind       text not null default 'win' check (kind in ('win', 'question', 'prompt')),
  body       text not null,
  pinned     boolean not null default false,
  hidden     boolean not null default false,
  created_at timestamptz not null default now(),
  constraint coach_wins_body_not_empty check (length(btrim(body)) > 0),
  constraint coach_wins_prompt_has_no_client check (kind <> 'prompt' or client_id is null)
);

create index if not exists coach_wins_coach on public.coach_wins (coach_id, created_at desc);
create index if not exists coach_wins_client on public.coach_wins (client_id);
alter table public.coach_wins enable row level security;

create table if not exists public.coach_win_cheers (
  win_id     uuid not null references public.coach_wins(id) on delete cascade,
  client_id  uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (win_id, client_id)
);

alter table public.coach_win_cheers enable row level security;

-- Who may read a win: the coach whose program it is, and the clients on it.
create or replace function public.reads_win(w uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coach_wins ww
        where ww.id = w
          and (public.owns_coach(ww.coach_id) or public.is_client_of(ww.coach_id))) $$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_wins' and policyname = 'program reads its wins') then
    create policy "program reads its wins" on public.coach_wins
      for select using (
        public.owns_coach(coach_id)
        or (public.is_client_of(coach_id) and hidden = false)
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_wins' and policyname = 'client posts own win') then
    create policy "client posts own win" on public.coach_wins
      for insert with check (client_id = auth.uid() and public.is_client_of(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_wins' and policyname = 'coach posts a prompt') then
    create policy "coach posts a prompt" on public.coach_wins
      for insert with check (client_id is null and public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_wins' and policyname = 'coach moderates wins') then
    create policy "coach moderates wins" on public.coach_wins
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_wins' and policyname = 'author or coach removes a win') then
    create policy "author or coach removes a win" on public.coach_wins
      for delete using (client_id = auth.uid() or public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_win_cheers' and policyname = 'program reads cheers') then
    create policy "program reads cheers" on public.coach_win_cheers
      for select using (public.reads_win(win_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_win_cheers' and policyname = 'client cheers as themselves') then
    create policy "client cheers as themselves" on public.coach_win_cheers
      for insert with check (client_id = auth.uid() and public.reads_win(win_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_win_cheers' and policyname = 'client takes back a cheer') then
    create policy "client takes back a cheer" on public.coach_win_cheers
      for delete using (client_id = auth.uid());
  end if;
end $$;

-- ── The feed, with counts, in one call ────────────────────────────────────
-- One row per post, newest first, with the number of cheers and whether the
-- person asking is one of them. Pinned posts come first, then the rest.
create or replace function public.coach_wins_feed(p_coach uuid, p_limit int default 30)
returns table (
  id         uuid,
  client_id  uuid,
  name       text,
  kind       text,
  body       text,
  pinned     boolean,
  cheers     int,
  cheered    boolean,
  created_at timestamptz
) language sql stable security definer set search_path = public
as $$
  select w.id,
         w.client_id,
         coalesce(cc.name, '') as name,
         w.kind,
         w.body,
         w.pinned,
         (select count(*)::int from public.coach_win_cheers ch where ch.win_id = w.id) as cheers,
         exists (select 1 from public.coach_win_cheers ch where ch.win_id = w.id and ch.client_id = auth.uid()) as cheered,
         w.created_at
    from public.coach_wins w
    left join public.coach_clients cc on cc.client_id = w.client_id and cc.coach_id = w.coach_id
   where w.coach_id = p_coach
     and w.hidden = false
     and (public.owns_coach(p_coach) or public.is_client_of(p_coach))
   order by w.pinned desc, w.created_at desc
   limit greatest(1, least(coalesce(p_limit, 30), 100))
$$;
