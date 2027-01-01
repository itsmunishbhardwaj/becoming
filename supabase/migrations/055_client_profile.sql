-- 055 — Becoming for Coaches: the client's own profile and what they share.
--
-- PRD 5: Client profile — "Photo upload, role, goals, progress, badges,
-- notification settings", and the privacy rule that a client chooses what their
-- coach can see (journals private by default).
--
-- Additive only.

create table if not exists public.coach_client_profiles (
  client_id        uuid primary key references auth.users(id) on delete cascade,
  coach_id         uuid references public.coaches(id) on delete set null,
  role             text not null default '',
  photo_url        text not null default '',
  share_journal    boolean not null default false,
  notify_email     boolean not null default true,
  notify_whatsapp  boolean not null default false,
  updated_at       timestamptz not null default now()
);

alter table public.coach_client_profiles enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_client_profiles' and policyname = 'client owns own profile') then
    create policy "client owns own profile" on public.coach_client_profiles
      for all using (client_id = auth.uid()) with check (client_id = auth.uid());
  end if;

  -- The coach may read the profile of their own client, and nothing else.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'coach_client_profiles' and policyname = 'coach reads own client profiles') then
    create policy "coach reads own client profiles" on public.coach_client_profiles
      for select using (public.owns_coach(coach_id));
  end if;
end $$;

create or replace function public.my_client_profile() returns jsonb
  language plpgsql stable security definer set search_path = public
as $$
declare
  rec public.coach_client_profiles;
begin
  select * into rec from public.coach_client_profiles where client_id = auth.uid();
  if not found then
    return jsonb_build_object('role', '', 'photo_url', '', 'share_journal', false,
                              'notify_email', true, 'notify_whatsapp', false);
  end if;
  return jsonb_build_object('role', rec.role, 'photo_url', rec.photo_url,
                            'share_journal', rec.share_journal,
                            'notify_email', rec.notify_email,
                            'notify_whatsapp', rec.notify_whatsapp);
end $$;

create or replace function public.save_client_profile(
  p_role            text default null,
  p_photo           text default null,
  p_share_journal   boolean default null,
  p_notify_email    boolean default null,
  p_notify_whatsapp boolean default null
) returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  me  uuid := auth.uid();
  rec public.coach_client_profiles;
begin
  if me is null then return null; end if;

  insert into public.coach_client_profiles as p (client_id, coach_id, role, photo_url,
                                                 share_journal, notify_email, notify_whatsapp, updated_at)
  values (me, public.my_coach(), coalesce(p_role, ''), coalesce(p_photo, ''),
          coalesce(p_share_journal, false), coalesce(p_notify_email, true),
          coalesce(p_notify_whatsapp, false), now())
  on conflict (client_id) do update
    set role            = coalesce(p_role, p.role),
        photo_url       = coalesce(p_photo, p.photo_url),
        share_journal   = coalesce(p_share_journal, p.share_journal),
        notify_email    = coalesce(p_notify_email, p.notify_email),
        notify_whatsapp = coalesce(p_notify_whatsapp, p.notify_whatsapp),
        coach_id        = coalesce(p.coach_id, public.my_coach()),
        updated_at      = now()
  returning * into rec;

  return jsonb_build_object('role', rec.role, 'photo_url', rec.photo_url,
                            'share_journal', rec.share_journal,
                            'notify_email', rec.notify_email,
                            'notify_whatsapp', rec.notify_whatsapp);
end $$;
