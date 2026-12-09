import type { ChatCompletionTool } from 'openai/resources';
import { isPlanAction, runPlanAction, PlannerError } from './index.js';

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ChatCompletionTool => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}) } },
});
const DATE = { type: 'string', description: 'ISO date YYYY-MM-DD. Defaults to today.' };

export const PLAN_TOOLS: ChatCompletionTool[] = [
  fn('get_prefs', "Read the user's planning preferences: day hours, daily capacity, buffer, brief and close times, quiet days, busy calendars."),
  fn('update_prefs', 'Change planning preferences. Only pass fields the user asked to change.', {
    timezone: { type: 'string', description: 'IANA name.' },
    day_start: { type: 'string', description: 'HH:MM 24h.' }, day_end: { type: 'string', description: 'HH:MM 24h.' },
    daily_capacity: { type: 'number', description: 'Max planned blocks per day, 1 to 12.' },
    buffer_min: { type: 'number', description: 'Minutes kept free around calendar events and between blocks.' },
    brief_at: { type: 'string', description: 'HH:MM morning brief time.' }, close_at: { type: 'string', description: 'HH:MM evening close time.' },
    brief_on: { type: 'boolean' }, close_on: { type: 'boolean' },
    quiet_until: { type: 'string', description: 'YYYY-MM-DD: no brief or close until after this date. Empty string clears it.' },
    busy_calendar_ids: { type: 'array', items: { type: 'string' }, description: "Google calendar ids that count as busy. Default ['primary']." },
  }),
  fn('get_availability', "Show free windows and busy times for a day, from the user's calendar plus already-planned blocks.", { date: DATE }),
  fn('propose_plan', "Propose a plan for a day: places ready items (those with a time estimate) into free windows, within daily capacity. Nothing is saved to the calendar until commit_plan. Show the proposal to the user and ask before committing.", {
    date: DATE, item_ids: { type: 'array', items: { type: 'string' }, description: 'Optional: only plan these memory item ids.' },
  }),
  fn('commit_plan', 'Commit the open proposal: creates timed blocks and writes them to Google Calendar. Only call after the user agrees to the proposal.', {
    proposal_id: { type: 'string' }, date: DATE,
  }),
  fn('discard_plan', 'Throw away an open proposal.', { proposal_id: { type: 'string' } }, ['proposal_id']),
  fn('list_blocks', 'List planned time blocks for a day.', { date: DATE }),
  fn('move_block', 'Move a planned block to a new start time (same length). Fails if it overlaps something.', {
    block_id: { type: 'string' }, start: { type: 'string', description: 'HH:MM 24h.' }, date: DATE,
  }, ['block_id', 'start']),
  fn('skip_block', 'Drop a planned block. Its item goes back to ready. Never frame it as failure. When the user says why they are dropping it, pass pull: what pulled them away (safety, comfort, approval, avoidance, certainty or familiarity) and optionally note.', {
    block_id: { type: 'string' },
    pull: { type: 'string', enum: ['safety', 'comfort', 'approval', 'avoidance', 'certainty', 'familiarity'] },
    note: { type: 'string' },
  }, ['block_id']),
  fn('complete_block', 'Mark a planned block done. Also marks its memory item done and stops its timer.', { block_id: { type: 'string' } }, ['block_id']),
  fn('replan_day', "Release blocks that already ended unfinished (back to ready) and propose a fresh plan for the rest of the day. Show the proposal and ask before committing.", { date: DATE }),
  fn('start_timer', 'Start tracking time on a planned block or a free-text label. Stops any running timer first.', {
    block_id: { type: 'string' }, label: { type: 'string' }, item_id: { type: 'string' },
  }),
  fn('stop_timer', 'Stop the running timer.'),
  fn('time_summary', 'Time tracked over the last N days, by day and by label, against planned minutes.', { days: { type: 'number', description: 'Default 7.' } }),
  fn('undo_last', 'Undo the most recent planner change (commit, move, skip or complete).'),
  fn('schedule_item', 'Set the due date and/or time estimate on a memory item so it can be planned.', {
    item_id: { type: 'string' }, due_on: { type: 'string', description: 'YYYY-MM-DD. Empty string clears.' },
    estimate_min: { type: 'number', description: 'Minutes, 5 to 480.' },
  }, ['item_id']),
  fn('add_block', 'Add one planned block at a specific time, no proposal flow. Fails if it overlaps.', {
    title: { type: 'string' }, date: DATE,
    start: { type: 'string', description: 'HH:MM 24h.' },
    duration_min: { type: 'number', description: 'Default 60, 5 to 480.' },
  }, ['title', 'start']),
  fn('log_actual', 'Log something that already happened, by when it happened.', {
    label: { type: 'string' }, date: DATE,
    start: { type: 'string', description: 'HH:MM 24h.' },
    end: { type: 'string', description: 'HH:MM 24h. Default: start + 30m.' },
  }, ['label', 'start']),
  fn('update_actual', 'Edit a logged time entry: label, start or end.', {
    entry_id: { type: 'string' }, label: { type: 'string' },
    start: { type: 'string', description: 'HH:MM 24h.' }, end: { type: 'string', description: 'HH:MM 24h.' },
  }, ['entry_id']),
  fn('delete_actual', 'Delete a finished time entry.', { entry_id: { type: 'string' } }, ['entry_id']),
];

export const PLAN_TOOL_NAMES = new Set(PLAN_TOOLS.map((t) => (t as { function: { name: string } }).function.name));

export async function executePlanTool(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  if (!isPlanAction(name)) return `Unknown tool: ${name}`;
  try {
    return JSON.stringify(await runPlanAction(name, input, userId));
  } catch (err) {
    if (err instanceof PlannerError) return `Error: ${err.message}`;
    throw err;
  }
}

export const PLAN_PROMPT = `

Planning (the user's day, not just their goals):
- "Plan my day" / "what should I do today": call propose_plan. Show the blocks as "10:00-10:30 Title" lines, plus anything unscheduled and why. Ask "Lock this in?" Do NOT call commit_plan until they say yes.
- Items with no time estimate can't be planned. Offer schedule_item or start_refine for them.
- Moving, skipping, finishing: use move_block, skip_block, complete_block (call list_blocks first for ids).
- Day went sideways: replan_day, show the new proposal, ask before committing. Skipped blocks are neutral: say "Released", never "missed" or "failed".
- Timers: start_timer / stop_timer. time_summary for "where did my time go".
- "Undo that": undo_last.
- Preferences ("wake me at 7", "only 2 things a day"): update_prefs, then confirm the new value in one line.
- All times are 24h HH:MM in the user's timezone.`;
