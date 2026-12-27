-- 027 — Becoming for Coaches: where a client stopped, so the player resumes there.
--
-- Additive only: new columns on the existing coach_lesson_progress table.
-- `percent` already says how much was watched; `position_sec` says where the
-- playhead was, which is what "resume where you left off" actually needs.

alter table public.coach_lesson_progress add column if not exists position_sec int not null default 0
  check (position_sec >= 0);
alter table public.coach_lesson_progress add column if not exists started_at timestamptz;
alter table public.coach_lesson_progress add column if not exists completed_at timestamptz;
alter table public.coach_lesson_progress add column if not exists last_viewed_at timestamptz;
