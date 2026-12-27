-- 022 — Becoming for Coaches: real messaging between a coach and a client.
--
-- Additive only. New tables, a trigger, new policies. Nothing existing changes.

-- ── One thread per coach and client ────────────────────────────────────────
create table if not exists public.coach_threads (
  id              uuid primary key default gen_random_uuid(),
  coach_id        uuid not null references public.coaches(id) on delete cascade,
  client_id       uuid not null references auth.users(id) on delete cascade,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  constraint coach_threads_unique unique (coach_id, client_id)
);

create index if not exists coach_threads_client on public.coach_threads (client_id);
alter table public.coach_threads enable row level security;

-- ── Messages in a thread ───────────────────────────────────────────────────
create table if not exists public.coach_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.coach_threads(id) on delete cascade,
  sender_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  constraint coach_messages_body_not_empty check (length(btrim(body)) > 0)
);

create index if not exists coach_messages_thread on public.coach_messages (thread_id, created_at);
alter table public.coach_messages enable row level security;

-- ── Who is in a thread ─────────────────────────────────────────────────────
create or replace function public.in_thread(t uuid) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coach_threads th
        where th.id = t and (th.client_id = auth.uid() or public.owns_coach(th.coach_id))) $$;

-- A message bumps its thread so the coach's list orders by the newest reply.
create or replace function public.coach_messages_touch() returns trigger
  language plpgsql security definer set search_path = public
as $$
begin
  update public.coach_threads set last_message_at = new.created_at where id = new.thread_id;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'coach_messages_touch_thread') then
    create trigger coach_messages_touch_thread
      after insert on public.coach_messages
      for each row execute function public.coach_messages_touch();
  end if;
end $$;

-- ── Policies ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_threads' and policyname = 'participants read own threads') then
    create policy "participants read own threads" on public.coach_threads
      for select using (client_id = auth.uid() or public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_threads' and policyname = 'coach or client opens a thread') then
    create policy "coach or client opens a thread" on public.coach_threads
      for insert with check (public.owns_coach(coach_id) or (client_id = auth.uid() and public.is_client_of(coach_id)));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_threads' and policyname = 'coach closes own thread') then
    create policy "coach closes own thread" on public.coach_threads
      for delete using (public.owns_coach(coach_id));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_messages' and policyname = 'participants read messages') then
    create policy "participants read messages" on public.coach_messages
      for select using (public.in_thread(thread_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_messages' and policyname = 'participants send as themselves') then
    create policy "participants send as themselves" on public.coach_messages
      for insert with check (public.in_thread(thread_id) and sender_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_messages' and policyname = 'recipients mark messages read') then
    create policy "recipients mark messages read" on public.coach_messages
      for update using (public.in_thread(thread_id) and sender_id <> auth.uid())
      with check (public.in_thread(thread_id) and sender_id <> auth.uid());
  end if;
end $$;
