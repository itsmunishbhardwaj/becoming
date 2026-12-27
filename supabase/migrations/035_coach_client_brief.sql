-- 035 — Becoming for Coaches: the coach's notes on a client, and the brief.
--
-- PRD §3E "Client page" lists "notes, and the between-session brief"; §3D adds
-- the "between-session brief: a one-page summary per client before each
-- session". The brief is built from the client's real rows at request time
-- (progress, attempts, messages, wins, notes); the one written sentence is
-- cached here so opening the same brief twice does not pay for it twice.
--
-- Additive only. Two new tables, new policies.

-- ── The coach's private notes about a client ───────────────────────────────
create table if not exists public.coach_client_notes (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  client_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  constraint coach_client_notes_body_not_empty check (length(btrim(body)) > 0)
);

create index if not exists coach_client_notes_client
  on public.coach_client_notes (coach_id, client_id, created_at desc);
alter table public.coach_client_notes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_client_notes' and policyname = 'coach reads own notes') then
    create policy "coach reads own notes" on public.coach_client_notes
      for select using (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_client_notes' and policyname = 'coach writes own notes') then
    create policy "coach writes own notes" on public.coach_client_notes
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_client_notes' and policyname = 'coach removes own notes') then
    create policy "coach removes own notes" on public.coach_client_notes
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;

-- ── The written brief, cached against the facts it was written from ────────
create table if not exists public.coach_brief_summaries (
  coach_id    uuid not null references public.coaches(id) on delete cascade,
  client_id   uuid not null references auth.users(id) on delete cascade,
  facts_hash  text not null,
  summary     text not null,
  model       text not null default '',
  created_at  timestamptz not null default now(),
  primary key (coach_id, client_id)
);

alter table public.coach_brief_summaries enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_brief_summaries' and policyname = 'coach reads own briefs') then
    create policy "coach reads own briefs" on public.coach_brief_summaries
      for select using (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_brief_summaries' and policyname = 'coach writes own briefs') then
    create policy "coach writes own briefs" on public.coach_brief_summaries
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_brief_summaries' and policyname = 'coach updates own briefs') then
    create policy "coach updates own briefs" on public.coach_brief_summaries
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
end $$;
