# Becoming

A visual operating system for a life — organized by **purpose**, not time.

Not a calendar app, habit tracker, task manager, or journal. Goals are the foundation; the calendar is one visualization. Every design decision answers one question:

> Does this help the user understand who they are becoming?

![Year view — the year as history, each block a month](docs/screenshots/year.png)

## What it is today

An Angular app + serverless API on Vercel, backed by Supabase (auth, Postgres, RLS), with a Google-Calendar-style planning UI, a Telegram bot coach (Carter), and two-way Google Calendar sync.

**App screens**

- **Calendar** (`/calendar`) — year-as-history overview; `/schedule`, `/day/:date`, `/week/:week`, `/month/:month` zoom into a Google-Calendar-style frame
- **Goals** (`/goals`, `/goal/:id`) — the goal ladder: Vision → 1-Year → 1-Month → Daily Levers → Constraints, with parent links between goals
- **Plan** (`/plan`) — time-blocked day planning: propose a plan, commit it, move/skip/complete blocks, run a timer
- **To-do** (`/todo`) — tasks with swipe-to-complete / swipe-to-snooze on phones
- **Journal** (`/journal`) — dated entries linked to goals
- **Reset** (`/reset`) — the One-Day Reset flow
- **Game** (`/game`) — life-as-a-game board over your identity documents and goal ladder
- **Weekly review** (`/review`) — what moved, what stalled, what changes next week
- **Insights** (`/insights`) — streaks, sparklines, evidence log (proofs and violations of the identity you're building)
- **Coach Carter** (`/coach-carter`) — chat with the in-app coach
- Plus onboarding, sign-in, settings (API keys, notifications, timezone), quick-create, and a WhatsApp link flow

**Carter, the agent**

- Telegram bot + in-app chat backed by an LLM tool-calling loop (`api/_lib/carter.ts`): goals, logs, tasks, journal, identity documents, evidence, planner actions, memory capture/recall/refine
- `/api/agent/*` — LLM-agnostic tool endpoint for external agents, authenticated by per-user API keys created in Settings
- Day briefs, day close-outs, and optional reflection check-in pings pushed to your chat on a schedule (`api/_lib/planner/push.ts`)

**Sync and automation**

- Two-way Google Calendar sync: planned blocks push out through an outbox; edits made in Google Calendar sync back (`/api/gcal/*`, polled every 5 minutes)
- Cron tick (`/api/cron/tick`) drains the calendar outbox and sends scheduled briefs, close-outs, and reflection pings
- Supabase keep-alive workflow pings the database every 3 days so the free tier never sleeps

## Run

```bash
npm install
npm start        # ng serve
```

Local preview without signing in: add `?demo=1` on `localhost` (demo data, hard-gated to localhost).

## Test / build

```bash
npm run build                              # production build
npx tsc -p api --noEmit                    # type-check the API
npx vitest run --config vitest.config.api.ts
```

CI ("Test & Build") runs all three on every PR and push to main.

## Data

Supabase Postgres, one migration per feature in `supabase/migrations/` (currently 001–018), RLS on every user table. Notable tables: goals (with ladder levels + parent links), log_events, journal entries, tasks, contracts, mind_items + planner blocks, identity_docs, reflection_pings, skip_reflections, weekly_reviews, identity_evidence, gcal outbox, wa_users, API keys.

## Stack

Angular (standalone components) · Supabase (auth + Postgres + RLS) · Vercel serverless functions (`api/`) · Telegram Bot API · Google Calendar API · PWA manifest

## Read first

1. `CLAUDE.md` — how to work in this repo + non-negotiables
2. `docs/philosophy.md` — the full spec
3. `docs/brand.md` — brand + psychology rules for any UI work
4. `docs/design-system.md` — palette, type, motion
5. `docs/architecture.md` — data model direction
6. `docs/roadmap-live.md` — what's done, what's next
