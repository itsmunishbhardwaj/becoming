-- 049 — Becoming for Coaches: what clients say, in the coach's own words.
--
-- PRD §3C, "Coach profile": photo, bio, credentials, specialties,
-- testimonials, booking link. The profile screen showed two invented
-- testimonials and a fixed credential list to every coach, including one who
-- had just signed up — Shefali's "it already claims credentials, client quotes,
-- 14 files and 85 transcripts".
--
-- One table, written by the coach, read by their clients. Empty means the
-- section does not render at all.
--
-- Additive only.

create table if not exists public.coach_testimonials (
  id         uuid primary key default gen_random_uuid(),
  coach_id   uuid not null references public.coaches(id) on delete cascade,
  quote      text not null,
  who        text not null default '',
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists coach_testimonials_coach on public.coach_testimonials (coach_id, position);

alter table public.coach_testimonials enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_testimonials' and policyname = 'coach writes own testimonials') then
    create policy "coach writes own testimonials" on public.coach_testimonials
      for all using (public.owns_coach(coach_id)) with check (public.owns_coach(coach_id));
  end if;

  -- A client of that coach may read them: they are on the coach's own page.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_testimonials' and policyname = 'client reads coach testimonials') then
    create policy "client reads coach testimonials" on public.coach_testimonials
      for select using (public.is_client_of(coach_id));
  end if;
end $$;

create or replace function public.coach_add_testimonial(p_quote text, p_who text default '')
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  rec public.coach_testimonials;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_quote), '') = '' then return null; end if;

  insert into public.coach_testimonials (coach_id, quote, who, position)
  values (c, btrim(p_quote), coalesce(btrim(p_who), ''),
          coalesce((select max(t.position) + 1 from public.coach_testimonials t where t.coach_id = c), 0))
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'quote', rec.quote, 'who', rec.who, 'position', rec.position);
end $$;

create or replace function public.coach_delete_testimonial(p_id uuid) returns boolean
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
begin
  if c is null then return false; end if;
  delete from public.coach_testimonials where id = p_id and coach_id = c;
  return found;
end $$;
