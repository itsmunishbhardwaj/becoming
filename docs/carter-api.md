# Carter API — Tool Reference

Carter is the Becoming AI coach, accessible via Telegram. It uses these tools to read and write data on the user's behalf. All tools are defined in `api/_lib/carter.ts`.

## Goals

| Tool | What it does | Key params |
|---|---|---|
| `list_goals` | List active + drift goals | — |
| `create_goal` | Create a new goal | `name` (req), `cat` (req), `ambition`, `end_date` |
| `update_goal` | Update goal fields (name, ambition, end_date, color) | `goal_id` (req), plus any of: `name`, `ambition`, `end_date`, `color` (hex) |
| `update_goal_state` | Change goal state | `goal_id` (req), `state` (req): `active` / `drift` / `dormant` / `completed` / `retired` |
| `get_goal_history` | Recent log activity for a goal | `goal_id` (req), `days` (default 30) |

## Logging

| Tool | What it does | Key params |
|---|---|---|
| `get_today_log` | Everything logged today | — |
| `log_goal` | Log a session against a goal | `goal_id` (req), `payload` (req), `date` (default today) |
| `save_note` | Save/update/delete a note on a goal | `goal_id` (req), `text` (req, empty = delete), `date` (default today) |

## Tasks

| Tool | What it does | Key params |
|---|---|---|
| `list_tasks` | List tasks for a date | `date` (default today) |
| `add_task` | Add a new task | `title` (req), `date` (default today), `goal_id` |
| `complete_task` | Mark a task done or undone | `task_id` (req, UUID from `list_tasks`), `done` (req, boolean) |

## Journal

| Tool | What it does | Key params |
|---|---|---|
| `write_journal` | Save a journal entry | `text` (req), `date` (default today), `prompt` (`highlight`/`remember`), `goal_ids` (comma-separated) |

## Navigation

| Tool | What it does | Key params |
|---|---|---|
| `get_insight_link` | Get a deep link to a UI view | `view` (req): `calendar`/`insights`/`goals`/`month`/`journal`, `goal_id` (for goal page) |

---

## Test sequence

Send these to Carter on Telegram in order to exercise every tool:

| # | Message | Tools fired |
|---|---|---|
| 1 | `list my goals` | `list_goals` |
| 2 | `log no sugar today` | `list_goals` → `log_goal` |
| 3 | `what did I log today` | `get_today_log` |
| 4 | `add task: review budget` | `add_task` |
| 5 | `what are my tasks today` | `list_tasks` |
| 6 | `mark review budget as done` | `list_tasks` → `complete_task` |
| 7 | `create a new goal: meditate daily, health` | `create_goal` |
| 8 | `how often did I log no-sugar this month` | `get_goal_history` |
| 9 | `pause my meditation goal` | `list_goals` → `update_goal_state` (dormant) |
| 10 | `journal: focused day, got a lot done` | `write_journal` |
| 11 | `show me my calendar` | `get_insight_link` |

---

## Audit log

Every tool call is persisted to `carter_tool_calls` in Supabase. Query it:

```sql
select created_at, tool_name, input, output, error, duration_ms
from carter_tool_calls
order by created_at desc
limit 50;
```
