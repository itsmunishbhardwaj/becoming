# Retrospective logging — Plan | Actual (draft spec)

**Status:** draft. Direction approved by Munish (Dec 7, 10:09 PM); he has further changes to come. Not built yet.

## The gap

Everything in a day is plan-shaped. `log_events` requires a goal, tasks are intentions, and the journal is free text off on its own screen. When life happens and the plan slips, the calendar shows a plan with no progress and no explanation — only the journal tells the truth. Munish: "I want my calendar to also show the truth of what was planned and what was done."

## The design: two lanes, one timeline (chosen option B)

The Day view splits its schedule area into two halves under **one shared time axis** (same timezone, same hours, one UTC/GMT ruler on the left):

- **Left half: "Planned"** — the plan as it was made. Never rewritten by reality.
- **Right half: "Actual"** — what actually happened, each block at the time it really started.

Each half is labelled at the top. This uses the horizontal real estate on a laptop and still reads well on a phone; keep both columns on phone, with a Plan / Actual / Both toggle only if it gets too tight.

### Visual rules

- **Done as planned** → solid colour, solid text (same on both sides).
- **Planned but did not happen** → dashed box, grey unhighlighted text. It stays on the Planned side, frozen at its planned time.
- **Actually happened** → solid colour, solid text, on the Actual side at its real time — whether or not it was ever planned.
- So a dashed box on the left with nothing solid at that time on the right = a plan that slipped, visible at a glance.

### The discrepancy flow

Whenever actual differs from plan, **always ask for the time** it actually happened, and place the block at that timestamp on the Actual side:

- Tap a planned block whose time has passed → choices: "did it" (appears solid on Actual at the asked-for time), "did something else" (one line of text + the time, appears on Actual), "skipped" (dashed grey stays, no guilt styling).
- Unplanned things: one line + a time, appear as solid blocks on the Actual side at their real time.
- An Actual block that answers a Planned block links back to it (`replaced_block_id`), so the pair can be compared.

## Data model

New table `did_entries`:

```sql
create table public.did_entries (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  date              date not null,
  text              text not null,
  start_min         int,                       -- minutes from local midnight; null = untimed
  end_min           int,
  goal_id           text,                      -- optional, confirmed not assumed
  replaced_block_id uuid references plan_blocks(id) on delete set null,
  source            text not null default 'app',  -- app | carter
  created_at        timestamptz not null default now()
);
alter table public.did_entries enable row level security;
create policy "owner" on public.did_entries
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index on public.did_entries (user_id, date);
```

- `start_min`/`end_min` are the actual timestamps — the whole point of the feature. Collected by asking, never inferred.
- `replaced_block_id` ties an actual block to the planned block it displaced (null for things never planned).
- Kept out of `log_events` (whose goal_id is NOT NULL and which feeds streaks, insights, gcal sync) so goal math stays clean.
- `plan_blocks.status` already covers committed/done/skipped; no change needed there.

## Surfaces

- **Day view** — the two-lane split above. Entry point for "did it / did something else / skipped" and for adding unplanned items.
- **Carter** — a `log_did(text, start, end, goal_id?, replaced_block_id?)` tool. When the user says what they did, Carter always asks for the time if it wasn't given, and asks once before goal-linking (insights-are-questions rule).
- **Close-out / weekly review** — reads both lanes: "3 of 5 planned blocks done; the day actually went to X, Y, Z."

## Insights: planned pattern vs actual pattern

With a month or six months of actual timestamps, Insights gains a new section:

1. **When am I actually most active?** Histogram of `did_entries.start_min` across weeks/months — "you're most active around 6 PM" — versus the distribution of planned block starts. Actual truth, not intention.
2. **Plan-vs-actual gap per block type or goal.** Which plans consistently land late, early, or never. Dashed boxes with no solid counterpart, counted.
3. **Bridging the gap.** Once the actual pattern is visible, Insights proposes plan changes as questions: "You keep doing deep work at 18:00 instead of 11:00 — move the block?" Confirmed answers shift future plans toward reality; rejected ones are discarded.

This is why the Actual lane stores real timestamps: the bridge from "what my days actually look like" to "what I want them to look like" is built from this data.

## Generalising the flow

The Dec 7 flow, generalised: user says what they actually did → one `did_entries` row each, times asked, goal-linked only on confirmation → the Day shows plan vs actual side by side. Works for today, yesterday, and batch catch-up.

## Open questions

- Should Actual entries that match a goal count toward streaks? (Lean: no in v1; streaks stay strict.)
- End-of-day nudge if the plan slipped and Actual is empty? (Careful: no guilt UI.)
- Do completed tasks appear on the Actual lane automatically?

## v1 scope

Migration 019 (`did_entries`), Day view two-lane split with the discrepancy flow, `log_did` Carter tool, close-out/review reads. Insights section lands after enough real data exists. No streak changes.
