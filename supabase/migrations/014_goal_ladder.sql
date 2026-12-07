-- Life-game ladder: goals form Vision -> 1-Year -> 1-Month -> Daily Levers -> Constraints.
-- goals.id is a text slug, so parent_goal_id is text too (no FK: deletes just orphan children).
alter table public.goals
  add column if not exists level text check (level in ('vision', 'year', 'month', 'lever', 'constraint')),
  add column if not exists parent_goal_id text;
create index if not exists goals_parent_idx on public.goals(parent_goal_id);
