-- 024 — Becoming for Coaches: Supabase Storage for coach content.
--
-- Additive only. One new private bucket (`coach-content`) and the policies that
-- keep each coach's files inside their own folder. Nothing existing is altered.
--
-- Path convention (one folder per tenant, then what the file is for):
--   <coach_id>/lessons/<lesson_id>/<file>    a lesson's video, audio or worksheet
--   <coach_id>/library/<item_id>/<file>      a content-library item
--   <coach_id>/knowledge/<file>              material the AI is trained on
--   <coach_id>/homework/<client_id>/<file>   a client's homework attachment
--
-- The bucket is private: every read goes through a short-lived signed URL.

insert into storage.buckets (id, name, public, file_size_limit)
values ('coach-content', 'coach-content', false, 52428800)
on conflict (id) do nothing;

-- ── Who may touch a path ───────────────────────────────────────────────────
-- security definer so a storage policy can ask about public.coaches without
-- recursing through that table's own policies.

create or replace function public.storage_first_folder(p text) returns text
  language sql immutable
as $$ select split_part(coalesce(p, ''), '/', 1) $$;

create or replace function public.storage_second_folder(p text) returns text
  language sql immutable
as $$ select split_part(coalesce(p, ''), '/', 2) $$;

create or replace function public.owns_storage_path(p text) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coaches c
        where c.id::text = public.storage_first_folder(p) and c.owner_id = auth.uid()) $$;

-- A client may read their own coach's lesson and library files, never the
-- material the coach only gave the AI.
create or replace function public.client_reads_storage_path(p text) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (
       select 1 from public.coaches c
        where c.id::text = public.storage_first_folder(p)
          and public.is_client_of(c.id)
          and public.storage_second_folder(p) in ('lessons', 'library')) $$;

-- ── Policies on the bucket ─────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'coach content: owner reads') then
    create policy "coach content: owner reads" on storage.objects
      for select to authenticated
      using (bucket_id = 'coach-content' and public.owns_storage_path(name));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'coach content: owner uploads') then
    create policy "coach content: owner uploads" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'coach-content' and public.owns_storage_path(name));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'coach content: owner replaces') then
    create policy "coach content: owner replaces" on storage.objects
      for update to authenticated
      using (bucket_id = 'coach-content' and public.owns_storage_path(name))
      with check (bucket_id = 'coach-content' and public.owns_storage_path(name));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'coach content: owner deletes') then
    create policy "coach content: owner deletes" on storage.objects
      for delete to authenticated
      using (bucket_id = 'coach-content' and public.owns_storage_path(name));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'coach content: client reads') then
    create policy "coach content: client reads" on storage.objects
      for select to authenticated
      using (bucket_id = 'coach-content' and public.client_reads_storage_path(name));
  end if;
end $$;
