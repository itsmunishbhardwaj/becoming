-- 057 — Becoming for Coaches: the coach writes the journal prompt.
--
-- PRD §5, Journal: "Coach-written prompts and schedule". Migration 054 reads a
-- coach's prompts back to their clients but gave nobody a way to write one, so
-- every client kept seeing the app's fixed question under their coach's name.
-- This adds the writing side: list, add and remove.
--
-- Additive only.

/** The coach's journal prompts, in the order they will be asked. */
create or replace function public.coach_journal_prompts()
  returns jsonb
  language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'text', p.text, 'weekday', p.weekday, 'position', p.position)
         order by p.position), '[]'::jsonb)
    from public.coach_journal_prompts p
   where p.coach_id = public.coach_tenant_id(auth.uid())
$$;

/**
 * Add one prompt.
 *
 * `p_weekday` pins it to a day (0 = Sunday); null puts it in the rotation that
 * my_journal_prompt (054) walks by date.
 */
create or replace function public.coach_save_journal_prompt(p_text text, p_weekday int default null)
  returns jsonb
  language plpgsql security definer set search_path = public
as $$
declare
  c   uuid := public.coach_tenant_id(auth.uid());
  rec public.coach_journal_prompts;
begin
  if c is null then return null; end if;
  if coalesce(btrim(p_text), '') = '' then return null; end if;
  if p_weekday is not null and (p_weekday < 0 or p_weekday > 6) then return null; end if;

  insert into public.coach_journal_prompts (coach_id, text, weekday, position)
  values (c, btrim(p_text), p_weekday::smallint,
          coalesce((select max(p.position) + 1 from public.coach_journal_prompts p where p.coach_id = c), 0))
  returning * into rec;

  return jsonb_build_object('id', rec.id, 'text', rec.text, 'weekday', rec.weekday, 'position', rec.position);
end $$;

/** Take one prompt out of the rotation. */
create or replace function public.coach_delete_journal_prompt(p_id uuid)
  returns boolean
  language plpgsql security definer set search_path = public
as $$
declare
  c uuid := public.coach_tenant_id(auth.uid());
  gone int;
begin
  if c is null then return false; end if;
  delete from public.coach_journal_prompts p where p.id = p_id and p.coach_id = c;
  get diagnostics gone = row_count;
  return gone > 0;
end $$;
