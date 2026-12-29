-- 042 — Becoming for Coaches: one invite code per coach.
--
-- Two tenants sharing a code is not cosmetic: `join_coach` looks a code up with
-- `limit 1`, so a client typing a shared code lands on whichever tenant the
-- planner returned, and the coach whose link they were given sees nobody join.
-- The seeded default ("EPICC-2027", the sample program's code) made that likely
-- for every coach who saved the studio without touching the field.
--
-- What this does, in order:
--   1. a generated code, `COACH-XXXXXX`, six characters from md5 of randomness
--      and the clock, upper case, so it reads out loud and is not guessable;
--   2. every tenant that shares a code with an older one gets a new code, and
--      the oldest keeps the original, so nobody's handed-out code stops working
--      where it can be helped;
--   3. blank codes are filled in;
--   4. a unique index on the code, compared case-insensitively, which is how
--      join_coach and the sign-in screen compare it;
--   5. a trigger on insert and update, so a new tenant is given a code even if
--      the app sends the sample one, a blank, or a duplicate.
--
-- Additive and safe: no rows are deleted, and no coach's program, clients or
-- content is touched. Only the code changes, and only where it had to.

create or replace function public.coach_new_code() returns text
  language sql volatile
as $$ select 'COACH-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)) $$;

-- ── 1. Resolve the duplicates that already exist ───────────────────────────
do $$
declare
  dupe record;
  row_id uuid;
begin
  for dupe in
    select upper(btrim(coalesce(invite_code, ''))) as code
      from public.coaches
     group by 1
    having count(*) > 1
  loop
    -- the oldest keeps it; everyone else gets a fresh one that is not taken
    for row_id in
      select id from public.coaches
       where upper(btrim(coalesce(invite_code, ''))) = dupe.code
       order by created_at, id
       offset 1
    loop
      loop
        begin
          update public.coaches set invite_code = public.coach_new_code() where id = row_id;
          exit;
        exception when unique_violation then
          -- collided with a code someone already has: draw again
        end;
      end loop;
    end loop;
  end loop;
end $$;

-- ── 2. Fill in blanks ─────────────────────────────────────────────────────
update public.coaches
   set invite_code = public.coach_new_code()
 where invite_code is null or btrim(invite_code) = '';

-- ── 3. One code per coach, compared the way the app compares it ───────────
create unique index if not exists coaches_invite_code_key
  on public.coaches (upper(btrim(invite_code)));

-- ── 4. Every new or edited tenant gets a usable, unique code ──────────────
create or replace function public.coach_invite_code_guard() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare
  wanted text := upper(btrim(coalesce(new.invite_code, '')));
  taken  boolean;
begin
  if wanted = '' then
    new.invite_code := public.coach_new_code();
    return new;
  end if;

  select exists (
    select 1 from public.coaches c
     where upper(btrim(c.invite_code)) = wanted
       and c.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) into taken;

  -- A code someone else already has is replaced rather than rejected: the coach
  -- keeps saving, and their screen shows the code they actually ended up with.
  if taken then
    new.invite_code := public.coach_new_code();
  else
    new.invite_code := wanted;
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'coaches_invite_code_guard') then
    create trigger coaches_invite_code_guard
      before insert or update of invite_code on public.coaches
      for each row execute function public.coach_invite_code_guard();
  end if;
end $$;

-- ── 5. What the codes look like now ───────────────────────────────────────
-- COACH-4F2A9C, COACH-71B0DE: the word, a dash, six upper-case hex characters.
-- A coach can still type their own (EPICC-2027 and the like); it is kept as long
-- as nobody else has it.
