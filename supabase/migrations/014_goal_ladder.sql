-- Life-game ladder: goals form Anti-Vision -> Vision -> 1-Year -> 1-Month -> Daily Levers -> Constraints.
alter table public.goals
  add column if not exists level text check (level in ('vision', 'year', 'month', 'lever', 'constraint')),
  add column if not exists parent_goal_id uuid references public.goals(id) on delete set null;
create index if not exists goals_parent_idx on public.goals(parent_goal_id);
