# Planning a year before it starts (2026-12-11)

Munish, 11 Dec 2026: "becoming should be able to help you start planning for the next
year goals ahead of time… I don't see a 2027 calendar on becoming as of now."

## What was actually missing

The year view already renders any year (`/calendar/:year`, arrows step a year at a time),
so a 2027 grid was reachable. What was missing was anything to put *in* it:

- A goal had no notion of starting later. `createdAt`, `endDate` and `rounds[]` exist, but
  a goal created today was live today, so a 2027 goal would sit in "Your goals" with zero
  momentum and, after a week, an insight asking whether it had drifted. That is guilt for
  something that has not begun.
- The ladder had no year. Next year's 1-year goals would sit beside this year's.
- The home "This year" strip and the year grid are current-year surfaces, with no path
  from one year to the next.

## The model

- **No migration.** A goal already carries its start date in `rounds[0].startDate`
  (`buildRounds` writes it). `core/planYear.ts` reads it: `goalStartsOn`, `goalPlanYear`.
- **`state: 'planned'`** is a new value of the existing text column. A planned goal asks
  nothing and counts as nothing until its start day. Every existing `state === 'active'`
  filter (day, week, log sheet, journal, insights, Carter, to-do) therefore skips it for
  free, which is the behaviour we want.
- **`advanceGoal` wakes it.** On the start day the goal flips to `active` and the round
  advances; this already runs on the home screen, so no cron is needed.
- A planned goal is hidden from "Your goals" and from the current ladder, and appears on
  its year's plan instead. After it starts it behaves like any other goal.

## Screens

- **`/planning/:year`** — "Next year / 2027". Same five rungs as the home ladder, each with
  an inline add form: name, category, start month, and the rung above as parent. Each
  planned goal can change its start month or be removed. Header says when the first thing
  starts ("in 21 days, on 1 February 2027").
- **Year view** gains a plan strip: how many goals are written down for that year, and a
  link to the plan. On the current year it points at next year instead ("Plan 2027 →"),
  which is the path he was missing. Month headings carry the planned goal that starts there.
- **Home** gains one line under the goals list — "3 goals written down for 2027, not
  started →" — and a "Plan 2027 →" link in the "This year" footer row.

## Not built yet (next iteration, needs his input)

- A cadence on a planned goal ("every month"), which is what "save for therapy regularly"
  actually is. `rounds` can hold it; the UI to set it does not exist.
- A money target on a goal. Becoming has no amount field anywhere, so "₹X a month" needs a
  decision about where that number lives before it is built.
- Coach Carter writing a plan from a conversation ("put therapy in from February"). The
  planner tool schema would need the same planned/start-month fields.
