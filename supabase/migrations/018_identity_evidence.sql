-- Evidence log: proofs for and violations against the identity he is building.
-- Violations are auto-flagged by the planner (e.g. a released block); proofs are logged
-- by the user or by Carter when he reports a win.
create table public.identity_evidence (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('proof', 'violation')),
  body       text not null,
  source     text not null default 'app',  -- app | planner | carter
  created_at timestamptz not null default now()
);
alter table public.identity_evidence enable row level security;
create policy "owner" on public.identity_evidence
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index identity_evidence_user_idx on public.identity_evidence(user_id, created_at desc);
