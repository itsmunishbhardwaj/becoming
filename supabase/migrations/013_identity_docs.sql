-- 013 — Identity documents (Dan Koe "fix your life in 1 day" features):
-- one row per user per kind: anti_vision, vision_3y, identity_statement,
-- stakes, win_condition, mission, rules, guardrails.

create table public.identity_docs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in (
    'anti_vision', 'vision_3y', 'identity_statement',
    'stakes', 'win_condition', 'mission', 'rules', 'guardrails'
  )),
  body       text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, kind)
);
alter table public.identity_docs enable row level security;
create policy "owner" on public.identity_docs
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
