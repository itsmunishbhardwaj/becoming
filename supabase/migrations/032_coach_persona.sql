-- 032 — Becoming for Coaches: the persona record.
--
-- PRD §3A "Persona studio" and §5 "Under the hood": "a per-tenant persona
-- record plus a search index of the coach's uploaded content". This is the
-- record: one row per coach, the voice every AI message is written in.
--
-- Today the setup studio keeps the tone sliders, phrases and words to avoid on
-- the device (localStorage). This table is where they become the tenant's, so
-- the AI answers in that voice on every device and for every client.
--
-- Additive only. New table, new policies.

create table if not exists public.coach_personas (
  coach_id          uuid primary key references public.coaches(id) on delete cascade,
  display_name      text not null default '',
  photo_url         text not null default '',
  short_bio         text not null default '',
  -- 0 = direct, 100 = warm; 0 = serious, 100 = playful
  tone_warm         int not null default 50 check (tone_warm between 0 and 100),
  tone_playful      int not null default 40 check (tone_playful between 0 and 100),
  signature_phrases text[] not null default '{}',
  avoid_words       text[] not null default '{}',
  opening           text not null default '',
  closing           text not null default '',
  -- what the AI must not do. Defaults to the PRD's own list (§3A guardrails).
  guardrails        text[] not null default array[
                      'no medical advice',
                      'no legal advice',
                      'no therapy or diagnosis',
                      'no promises about promotions or pay'
                    ],
  handoff_label     text not null default 'Ask your coach directly',
  handoff_url       text not null default '',
  -- audio check-ins in a cloned voice are opt-in, in writing (§3A).
  voice_consent     boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.coach_personas enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_personas' and policyname = 'coach reads own persona') then
    create policy "coach reads own persona" on public.coach_personas
      for select using (public.owns_coach(coach_id) or public.is_client_of(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_personas' and policyname = 'coach writes own persona') then
    create policy "coach writes own persona" on public.coach_personas
      for insert with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_personas' and policyname = 'coach updates own persona') then
    create policy "coach updates own persona" on public.coach_personas
      for update using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_personas' and policyname = 'coach deletes own persona') then
    create policy "coach deletes own persona" on public.coach_personas
      for delete using (public.owns_coach(coach_id));
  end if;
end $$;
