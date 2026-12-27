-- 026 — Becoming for Coaches: a lesson's own video, audio or worksheet, and its drip.
--
-- Additive only: new columns on the existing coach_lessons table. Nothing is
-- dropped, renamed or rewritten, and the existing `kind` check is untouched —
-- a lesson's media is told apart by its file's mime type, not a new kind.
--
-- The drip setting lives on the lesson so the client app has one place to read:
--   unlocks_day            opens N days after the client joined the program
--   unlocks_after_lesson   opens once that other lesson is finished
-- Both null means the lesson is open as soon as its module is.
-- (Module-level drip already exists as coach_modules.unlocks_week.)

alter table public.coach_lessons add column if not exists storage_path text;
alter table public.coach_lessons add column if not exists file_name text not null default '';
alter table public.coach_lessons add column if not exists mime_type text not null default '';
alter table public.coach_lessons add column if not exists size_bytes bigint not null default 0;
alter table public.coach_lessons add column if not exists unlocks_day int
  check (unlocks_day is null or (unlocks_day >= 0 and unlocks_day <= 365));
alter table public.coach_lessons add column if not exists unlocks_after_lesson uuid
  references public.coach_lessons(id) on delete set null;
alter table public.coach_lessons add column if not exists updated_at timestamptz not null default now();

create index if not exists coach_lessons_unlocks_after on public.coach_lessons (unlocks_after_lesson);
