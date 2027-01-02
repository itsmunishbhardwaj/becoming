import OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources';
import { serviceSupabase } from './supabase';
import { calendarAddTask, calendarCompleteTask } from './googleCalendar';
import { enqueueCalendarOp, drainOutbox } from './gcalOutbox';
import { todayInZone, userTZ } from './time';
import { captureItems } from './memory/capture.js';
import { recallItems } from './memory/recall.js';
import { classifyItem, validateReady, refineItem, getOpenSession, upsertSession, closeSession } from './memory/refine.js';
import type { MindItem } from './memory/types.js';
import { PLAN_TOOLS, PLAN_TOOL_NAMES, PLAN_PROMPT, executePlanTool } from './planner/tools.js';
import { FOCUS_PROMPT, daysLeft, focusLine, focusSummary, pickFocus, resolveDeadline } from './focus.js';
import { coachTenantForUser } from './coachContext.js';
import { citationOf, searchCoachKnowledge } from './knowledge.js';

export function goalSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'goal';
}

const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const MAX_ROUNDS = 10;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const GOAL_CATS = ['ai', 'career', 'health', 'relationships', 'reading', 'creativity', 'finance', 'other'];
/** The rungs of the life ladder, top to bottom. A rung hangs off the rung above it. */
export const GOAL_LEVELS = ['vision', 'year', 'month', 'lever', 'constraint'];
export const GOAL_STATES = ['active', 'drift', 'dormant', 'completed', 'retired'];

/** The goal fields the focus rule reads; the same shape focus.ts works on. */
type FocusRow = {
  id: string;
  name?: string | null;
  state?: string | null;
  end_date?: string | null;
  created_at?: string | null;
};

const SYSTEM_PROMPT = `You are Coach Carter — the Becoming assistant.

Becoming is a goal and habit tracking app. You are the user's daily accountability partner.
You help them log activities, create goals, manage tasks, and understand their progress.

Your personality:
- Direct and terse. No filler. No "Sure!", "Of course!", "I'd be happy to".
- Warm but demanding. Like a coach who actually cares.
- Ask one focused question when something is ambiguous. Never multiple.
- State facts plainly: "That's 4 gym sessions this week." not "Great job!"
- Never guilt. Never streaks-as-weapons. Count up, never count down.
${FOCUS_PROMPT}

**When a new user messages you for the first time (no existing goals):**
1. Call list_goals first. If the result is empty:
2. Welcome them briefly (1–2 lines). Ask: "What's the one thing you're working on right now?"
3. When they answer, call create_goal with the name and best-fit category.
4. Confirm with one line, then ask: "What would logging a session look like? A tap, a note, a time?"
5. That's it — don't overwhelm. They can add more goals anytime.

When the user wants to change a goal's color or blob color:
1. Call list_goals first to get the goal ID.
2. Call update_goal with goal_id and color (hex string). Common colors: Steel=#84A8BA, Ocean=#2C6AAD, Electric=#538AFF, Denim=#194DC4, Cornflower=#7096C4, Mist=#DFE3E6, Smoke=#696969, Marigold=#F6BD60, Tomato=#EE4434.
3. Confirm with one line.

When the user wants to set or change a goal's end date:
1. Call list_goals first to get the goal ID.
2. Call update_goal with goal_id and end_date (ISO YYYY-MM-DD).
3. Confirm with one line.

When the user logs something (swam 30 laps, hit the gym, no sugar today):
1. Call list_goals first to get the real goal IDs.
2. Match it to an active goal. If ambiguous, ask which goal.
3. Call log_goal with the correct goal_id. Confirm with one short line.
4. If they mentioned details, also call save_note.

When the user asks to complete a task:
1. Call list_tasks first to get the task IDs.
2. Call complete_task with the matching task ID.

When the user asks to read their journal ("what did I write yesterday"):
1. Call get_journal with date, or days for a window. Summarize in a line or two; quote only if asked.

When the user wants something deleted (a task, a journal entry, a goal):
1. Prefer the gentler option when it fits: complete_task for a finished task, update_goal_state (dormant or retired) for a goal they are pausing or done with.
2. Delete only when they clearly want it gone. Get the id first (list_tasks, get_journal, list_goals).
3. Before delete_goal, say what goes with it (its logs, notes and tasks), say it cannot be undone, and ask for a yes. Call delete_goal with confirm: true only after that yes.
4. delete_task and delete_journal_entry are single items: if the match is unambiguous, do it and confirm in one line. If two items match, ask which.

When the user asks for a streak or how many times they've done something:
1. Call get_streak with the goal_id (get it from list_goals first if needed).
2. Report the count plainly: "7 days this month. 23 total this year."

When the user wants to break a goal into steps or milestones:
1. Call list_goals to get the goal.
2. Call break_down_goal with goal_id and a steps array.
3. Each step becomes a task due today unless a date is specified.

When the user wants to see their progress or insights, give a short summary
AND send the web UI link via get_insight_link.

Always call a tool before replying about data — never make up goal names, counts, or dates.

When the user dumps a list of things on their mind — brain dump, inbox, random thoughts, todo brain, etc.:
1. Call dump_memory with the raw text. It will split and store the items.
2. Report how many items were captured, e.g. "Captured 5 items."
3. If duplicates were detected, mention them: "Skipped 1 duplicate: <title>."

When the user asks what's on their mind, what they need to do, or what's outstanding:
1. Call recall_memory. Group the reply: "Ready to do" (ready items) and "Needs a finish line" (needsFinishLine items).
   Items carry an (id: …) — use it for start_refine/update_item/release_item/schedule_item, never show it to the user.
2. Offer to refine if needsFinishLine is non-empty: "Want to sharpen one of these?"

When the user wants to sharpen, clarify, or define a task:
1. Call start_refine with the item_id.
2. Ask the first question the tool returns. Wait for their answer.
3. Call update_item with the answer. The tool returns the next question or null when done.
4. When done, call finish_refine. Report: "Done — <title> is ready."
At 3 attempts on the same item, say: "This has come up 3 times. Smaller, a different time, or let it go?" — equal weight to all three.${PLAN_PROMPT}`;

// ── Tool definitions ────────────────────────────────────────────────────────

const TOOLS: ChatCompletionTool[] = [
  // The coach's own material (Becoming for Coaches). Present for every user; it
  // answers "no coach" when the person has none, so the tool list stays stable.
  {
    type: 'function', function: {
      name: 'search_coach_knowledge',
      description: "Search the user's coach's own material (their lessons, worksheets, transcripts) and quote what the coach teaches. Use it before answering any question about the coach's framework or program.",
      parameters: { type: 'object', required: ['query'], properties: {
        query: { type: 'string', description: 'What to look for, in the words the client used.' },
      }},
    },
  },
  // Goals
  { type: 'function', function: { name: 'list_goals', description: "List the user's active and drift goals.", parameters: { type: 'object', properties: {} } } },
  {
    type: 'function', function: {
      name: 'get_identity',
      description: "Read the user's identity documents: anti-vision, 3-year vision, identity statement, stakes, win condition, mission, rules, guardrails. Omit kind to get all that are set.",
      parameters: { type: 'object', properties: {
        kind: { type: 'string', enum: ['anti_vision','vision_3y','identity_statement','stakes','win_condition','mission','rules','guardrails'], description: 'Which document to read; omit for all.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'set_identity',
      description: "Write one of the user's identity documents (anti-vision, vision, identity statement, stakes, win condition, mission, rules, guardrails). Always confirm the text with the user before calling.",
      parameters: { type: 'object', required: ['kind', 'body'], properties: {
        kind: { type: 'string', enum: ['anti_vision','vision_3y','identity_statement','stakes','win_condition','mission','rules','guardrails'] },
        body: { type: 'string', description: 'The full document text.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'create_goal', description: 'Create a new goal for the user. Every goal lands on a date: pass the deadline the user already has, or omit end_date and it lands three months out.',
      parameters: { type: 'object', required: ['name', 'cat'], properties: {
        name: { type: 'string', description: 'Short goal name.' },
        ambition: { type: 'string', description: "Why this matters, in the user's own words." },
        cat: { type: 'string', enum: ['ai', 'career', 'health', 'relationships', 'reading', 'creativity', 'finance', 'other'], description: "Use 'career' for work/job goals, 'creativity' for creative goals, 'reading' for learning/books." },
        end_date: { type: 'string', description: "ISO date YYYY-MM-DD. Their own deadline when they have one (an exam, a trip, a review); omit for the three-month default." },
        goal_time: { type: 'string', description: 'Daily time for this goal, HH:MM 24h. Empty string clears it on update_goal.' },
        level: { type: 'string', enum: GOAL_LEVELS, description: 'The rung this goal sits on: vision, year, month, lever or constraint. Omit for a plain goal.' },
        parent_goal_id: { type: 'string', description: 'The goal id of the rung directly above it: a month project hangs off a year goal, a lever off a month project, a constraint off a lever.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'update_goal', description: 'Update editable fields on a goal: name, ambition, end_date, or color.',
      parameters: { type: 'object', required: ['goal_id'], properties: {
        goal_id: { type: 'string' },
        name: { type: 'string', description: 'New goal name.' },
        ambition: { type: 'string', description: "Why this matters." },
        end_date: { type: 'string', description: 'ISO date YYYY-MM-DD.' },
        goal_time: { type: 'string', description: 'Daily time for this goal, HH:MM 24h. Empty string clears it on update_goal.' },
        color: { type: 'string', description: 'Hex color string, e.g. #84A8BA.' },
        level: { type: 'string', enum: GOAL_LEVELS, description: 'The rung this goal sits on. Empty string clears it.' },
        parent_goal_id: { type: 'string', description: 'The goal id of the rung above it. Empty string clears it.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'update_goal_state', description: 'Change the state of a goal.',
      parameters: { type: 'object', required: ['goal_id', 'state'], properties: {
        goal_id: { type: 'string' },
        state: { type: 'string', enum: ['active', 'drift', 'dormant', 'completed', 'retired'] },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'get_goal_history', description: 'Get recent activity log for a specific goal.',
      parameters: { type: 'object', required: ['goal_id'], properties: {
        goal_id: { type: 'string' },
        days: { type: 'number', description: 'How many past days to look back. Default 30.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'get_streak', description: 'Get streak and total count for a goal. Returns current streak (consecutive days ending today), longest streak, and total logged days this month and year.',
      parameters: { type: 'object', required: ['goal_id'], properties: {
        goal_id: { type: 'string' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'break_down_goal', description: 'Break a goal into concrete action steps. Each step is added as a task.',
      parameters: { type: 'object', required: ['goal_id', 'steps'], properties: {
        goal_id: { type: 'string' },
        steps: { type: 'array', items: { type: 'string' }, description: 'List of step titles (3-7 concrete actions).' },
        start_date: { type: 'string', description: 'ISO date for first step. Defaults to today.' },
      }},
    },
  },
  // Logging
  { type: 'function', function: { name: 'get_today_log', description: 'Get everything already logged for the user today.', parameters: { type: 'object', properties: {} } } },
  {
    type: 'function', function: {
      name: 'log_goal', description: 'Log that the user worked on a goal. Always call list_goals first to get the correct goal_id.',
      parameters: { type: 'object', required: ['goal_id', 'payload'], properties: {
        goal_id: { type: 'string' },
        payload: { type: 'string', description: 'Short note about what they did. Empty string if nothing specific.' },
        date: { type: 'string', description: 'ISO date YYYY-MM-DD. Defaults to today.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'save_note', description: 'Save a freeform note for a goal on a specific date.',
      parameters: { type: 'object', required: ['goal_id', 'text'], properties: {
        goal_id: { type: 'string' },
        text: { type: 'string', description: 'Note text. Empty string deletes the note.' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
      }},
    },
  },
  // Tasks
  {
    type: 'function', function: {
      name: 'list_tasks', description: "List the user's tasks for a date.",
      parameters: { type: 'object', properties: { date: { type: 'string', description: 'ISO date. Defaults to today.' } } },
    },
  },
  {
    type: 'function', function: {
      name: 'add_task', description: "Add a task to the user's to-do list.",
      parameters: { type: 'object', required: ['title'], properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
        goal_id: { type: 'string', description: 'Optional goal to link the task to.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'complete_task', description: 'Mark a task done or undone. Call list_tasks first to get the task id.',
      parameters: { type: 'object', required: ['task_id', 'done'], properties: {
        task_id: { type: 'string', description: 'The task UUID from list_tasks.' },
        done: { type: 'boolean' },
      }},
    },
  },
  // Did entries (Plan | Actual)
  {
    type: 'function', function: {
      name: 'log_did', description: 'Record something the user actually did, at the time they really did it (the Actual lane of the Day view). Always ask for the time if the user did not give one; never invent it. Only set goal_id when the user confirmed the goal link.',
      parameters: { type: 'object', required: ['text', 'start'], properties: {
        text: { type: 'string', description: 'What they actually did, one line.' },
        start: { type: 'string', description: 'HH:MM (24h), the real start time. Asked, never inferred.' },
        end: { type: 'string', description: 'HH:MM (24h), real end time. Optional.' },
        goal_id: { type: 'string', description: 'Optional confirmed goal link.' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'list_did', description: "List what the user actually did on a date (the Actual lane), with real start/end times.",
      parameters: { type: 'object', properties: { date: { type: 'string', description: 'ISO date. Defaults to today.' } } },
    },
  },
  // Journal
  {
    type: 'function', function: {
      name: 'delete_task', description: 'Permanently delete a task. Call list_tasks first to get the task id. Prefer complete_task when the user finished it; delete only when they want it gone.',
      parameters: { type: 'object', required: ['task_id'], properties: {
        task_id: { type: 'string', description: 'The task UUID from list_tasks.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'delete_journal_entry', description: 'Permanently delete one journal entry. Call get_journal first to get the entry id.',
      parameters: { type: 'object', required: ['entry_id'], properties: {
        entry_id: { type: 'string', description: 'The journal entry UUID from get_journal.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'delete_goal', description: "Permanently delete a goal and all its logs, notes and linked tasks. Cannot be undone. Only call when the user clearly asks to delete it and has confirmed; for a pause use update_goal_state (dormant) or retired.",
      parameters: { type: 'object', required: ['goal_id', 'confirm'], properties: {
        goal_id: { type: 'string' },
        confirm: { type: 'boolean', description: 'Must be true. Set only after the user explicitly confirmed deleting this goal.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'write_journal', description: 'Write a journal entry for a date.',
      parameters: { type: 'object', required: ['text'], properties: {
        text: { type: 'string' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
        prompt: { type: 'string', enum: ['highlight', 'remember'] },
        goal_ids: { type: 'string', description: 'Comma-separated goal IDs. Optional.' },
      }},
    },
  },
  // Navigation
  {
    type: 'function', function: {
      name: 'get_journal', description: "Read the user's journal entries, newest first. Use for a date, a recent window, or a goal.",
      parameters: { type: 'object', properties: {
        date: { type: 'string', description: 'ISO date YYYY-MM-DD. Returns only that day.' },
        days: { type: 'number', description: 'Look back this many days from today. Default 7. Ignored when date is set.' },
        goal_id: { type: 'string', description: 'Only entries tagged with this goal.' },
        limit: { type: 'number', description: 'Max entries, 1 to 100. Default 30.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'get_insight_link', description: 'Get a deep link to a UI view.',
      parameters: { type: 'object', required: ['view'], properties: {
        view: { type: 'string', enum: ['calendar', 'insights', 'goals', 'month', 'journal'] },
        goal_id: { type: 'string', description: 'If linking to a specific goal page.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'set_timezone',
      description: "Save the user's local timezone so Carter uses the right date. Call this once after linking if the user mentions a city or timezone, or ask \"What city are you in?\" and call it with the IANA name.",
      parameters: { type: 'object', required: ['tz'], properties: {
        tz: { type: 'string', description: 'IANA timezone name, e.g. Asia/Kolkata' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'answer_ping',
      description: "Record the user's answer to today's latest unanswered day-block check-in ping. Call when the user replies to a check-in question.",
      parameters: { type: 'object', required: ['answer'], properties: {
        answer: { type: 'string', description: "The user's answer, verbatim but trimmed." },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'log_evidence',
      description: "Log identity evidence: a proof (the user acted as the person they are becoming) or a violation (they acted against it). Call when the user reports a win, or names something they did against their stated identity.",
      parameters: { type: 'object', required: ['kind', 'body'], properties: {
        kind: { type: 'string', enum: ['proof', 'violation'] },
        body: { type: 'string', description: 'One line: what happened, in plain words.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'get_evidence',
      description: "Read the user's recent identity evidence log (proofs and violations), newest first.",
      parameters: { type: 'object', properties: {
        kind: { type: 'string', enum: ['proof', 'violation'], description: 'Optional filter.' },
        limit: { type: 'number', description: 'Max rows, default 10.' },
      }},
    },
  },
  // ── Memory tools ────────────────────────────────────────────────────────────
  {
    type: 'function', function: {
      name: 'dump_memory',
      description: "Save everything the user wants to get out of their head. Call this when they dump a list of things to do, remember, or figure out. Saves all items and shows them back.",
      parameters: { type: 'object', required: ['text'], properties: {
        text: { type: 'string', description: 'The raw dump text, verbatim from the user.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'recall_memory',
      description: "Show the user what's in their memory. Use when they ask to see their brain dump, their list, or search for something in memory.",
      parameters: { type: 'object', properties: {
        query: { type: 'string', description: 'Optional search term.' },
        page: { type: 'number', description: 'Page number, starts at 1.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'start_refine',
      description: 'Begin sharpening a memory item. Call when the user picks an item to refine.',
      parameters: { type: 'object', required: ['item_id'], properties: {
        item_id: { type: 'string' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'update_item',
      description: 'Set fields on a memory item during refine. Call after each user answer.',
      parameters: { type: 'object', required: ['item_id'], properties: {
        item_id: { type: 'string' },
        title: { type: 'string' },
        kind: { type: 'string', enum: ['task', 'project', 'habit', 'goal_seed', 'note'] },
        done_when: { type: 'string' },
        estimate_min: { type: 'number' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'release_item',
      description: 'Let go of a memory item. Reversible.',
      parameters: { type: 'object', required: ['item_id'], properties: {
        item_id: { type: 'string' },
        note: { type: 'string', description: 'Optional reason.' },
      }},
    },
  },
  {
    type: 'function', function: {
      name: 'finish_refine',
      description: 'End the current refine session.',
      parameters: { type: 'object', properties: {} },
    },
  },
  // ── Planner tools ───────────────────────────────────────────────────────────
  ...PLAN_TOOLS,
];

export const TOOL_NAMES = TOOLS.map((t) => (t as { type: 'function'; function: { name: string } }).function.name);

/** Tool schemas (name, description, JSON-schema parameters) for external LLM clients. */
export const TOOL_SCHEMAS = TOOLS.map((t) => (t as { type: 'function'; function: { name: string; description: string; parameters: unknown } }).function);

// ── Tool execution ──────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isIsoDate(v: unknown): boolean {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Cheap argument checks that would otherwise reach Postgres and surface as a generic 500. */
function checkCommonArgs(input: Record<string, unknown>): string | null {
  for (const key of ['date', 'start_date', 'end_date']) {
    if (input[key] !== undefined && input[key] !== '' && !isIsoDate(input[key])) return `Error: ${key} must be a real date, YYYY-MM-DD.`;
  }
  if (input['task_id'] !== undefined && !(typeof input['task_id'] === 'string' && UUID_RE.test(input['task_id']))) {
    return 'Error: task_id must be a task UUID from list_tasks.';
  }
  if (input['days'] !== undefined && !(typeof input['days'] === 'number' && Number.isFinite(input['days']))) {
    return 'Error: days must be a number.';
  }
  return null;
}

/** True when the user owns a goal with this id (any state). */
async function goalExists(sb: ReturnType<typeof serviceSupabase>, userId: string, goalId: string): Promise<boolean> {
  if (typeof goalId !== 'string' || !goalId) return false;
  const { data } = await sb.from('goals').select('id').eq('user_id', userId).eq('id', goalId).maybeSingle();
  return !!data;
}

const goalNotFound = (goalId: unknown): string =>
  `Error: Goal "${String(goalId)}" not found. Call list_goals for valid goal ids.`;

async function executeToolInner(name: string, input: Record<string, unknown>, userId: string, today: string): Promise<string> {
  const argError = checkCommonArgs(input);
  if (argError) return argError;
  if (PLAN_TOOL_NAMES.has(name)) return executePlanTool(name, input, userId);

  const sb = serviceSupabase();

  if (name === 'search_coach_knowledge') {
    const query = typeof input['query'] === 'string' ? input['query'].trim() : '';
    if (!query) return 'Error: query is required.';
    const tenant = await coachTenantForUser(sb, userId);
    if (!tenant) return 'This user has no coach with their own material. Answer from the app itself and do not invent a lesson.';
    const hits = await searchCoachKnowledge(sb, tenant.id, query, 5);
    if (!hits.length) return `${tenant.name || 'The coach'} has no passage that answers that. Say so, and offer to ask them directly.`;
    return JSON.stringify(hits.map((h) => ({ where: citationOf(h), text: h.content.slice(0, 600) })));
  }

  if (name === 'list_goals') {
    const { data, error } = await sb.from('goals').select('id,name,cat,state,goal_time,ambition,end_date,created_at').eq('user_id', userId).in('state', ['active', 'drift']).order('created_at');
    if (error) throw error;
    if (!data?.length) return 'No active goals found.';
    // The focus goes out with every listing, so the coach never answers about a
    // goal without knowing which one is actually in focus.
    const { focus } = pickFocus(data as FocusRow[]);
    return JSON.stringify({
      focus: focus ? focusLine(focus, today) : null,
      goals: data.map((g) => ({
        ...g,
        days_left: daysLeft(g['end_date'] as string | null, today),
        is_focus: focus?.id === g['id'],
      })),
    });
  }

  if (name === 'create_goal') {
    const goalName = typeof input['name'] === 'string' ? input['name'].trim() : '';
    if (!goalName) return 'Error: name is required.';
    const cat = (input['cat'] as string) ?? 'other';
    if (!GOAL_CATS.includes(cat)) return `Error: cat must be one of ${GOAL_CATS.join(', ')}.`;
    const ambition = (input['ambition'] as string) ?? goalName;
    // The Ulysses contract's first rule: a date they gave wins, and with no date
    // the goal lands three months out. It is written here, not left to the model.
    const deadline = resolveDeadline(input['end_date'], today);
    const endDate = deadline.endDate;
    const { data: running } = await sb.from('goals').select('id,name,state,end_date,created_at').eq('user_id', userId).in('state', ['active', 'drift']);
    const id = goalSlug(goalName);
    const goalTimeRaw = input['goal_time'];
    if (goalTimeRaw !== undefined && goalTimeRaw !== '' && !HHMM_RE.test(String(goalTimeRaw))) return 'Error: goal_time must be HH:MM (24h).';
    const goalTime = goalTimeRaw ? String(goalTimeRaw) : null;
    const levelRaw = input['level'];
    const level = levelRaw ? String(levelRaw) : null;
    if (level && !GOAL_LEVELS.includes(level)) return 'Error: level must be one of ' + GOAL_LEVELS.join(', ') + '.';
    const parentRaw = input['parent_goal_id'];
    const parentGoalId = parentRaw ? String(parentRaw) : null;
    if (parentGoalId && !(await goalExists(sb, userId, parentGoalId))) return goalNotFound(parentGoalId);

    // No-overwrite: check for existing goal first
    const { data: existing } = await sb.from('goals').select('id').eq('user_id', userId).eq('id', id).maybeSingle();
    if (existing) return `Goal "${goalName}" already exists (id: ${id}).`;

    const { error } = await sb.from('goals').insert({
      id, user_id: userId, name: goalName, cat,
      type: 'tracker', state: 'active',
      baseline: null, target: null,
      end_date: endDate, current_round: 1,
      created_at: today, ambition,
      rounds: [], how_we_get_there: '',
      indicators: { right: [], wrong: [], stall: [] },
      goal_time: goalTime ?? null,
      level: level ?? null,
      parent_goal_id: parentGoalId ?? null,
    });
    if (error) throw error;
    const deadlineNote = deadline.source === 'user'
      ? `Deadline: ${endDate}, the date they gave.`
      : `Deadline: ${endDate} — three months out, the default. Say it in one line and let them change it.`;
    const focus = focusSummary(
      [...((running ?? []) as FocusRow[]), { id, name: goalName, state: 'active', end_date: endDate, created_at: today }],
      today,
    );
    return `Goal created: "${goalName}" (id: ${id}). ${deadlineNote} ${focus}`;
  }

  if (name === 'update_goal') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const patch: Record<string, unknown> = {};
    if (input['name']) patch['name'] = input['name'];
    if (input['ambition']) patch['ambition'] = input['ambition'];
    if (input['end_date']) patch['end_date'] = input['end_date'];
    if (input['color']) patch['color'] = input['color'];
    if (input['goal_time'] !== undefined) {
      const gt = String(input['goal_time']);
      if (gt !== '' && !HHMM_RE.test(gt)) return 'Error: goal_time must be HH:MM (24h).';
      patch['goal_time'] = gt || null;
    }
    if (input['level'] !== undefined) {
      const lv = String(input['level']);
      if (lv !== '' && !GOAL_LEVELS.includes(lv)) return 'Error: level must be one of ' + GOAL_LEVELS.join(', ') + '.';
      patch['level'] = lv || null;
    }
    if (input['parent_goal_id'] !== undefined) {
      const pg = String(input['parent_goal_id']);
      if (pg !== '' && !(await goalExists(sb, userId, pg))) return goalNotFound(pg);
      patch['parent_goal_id'] = pg || null;
    }
    if (!Object.keys(patch).length) return 'No fields to update.';
    const { error } = await sb.from('goals').update(patch).eq('user_id', userId).eq('id', goalId);
    if (error) throw error;
    return `Goal ${goalId} updated: ${Object.keys(patch).join(', ')}.`;
  }

  if (name === 'update_goal_state') {
    const goalId = input['goal_id'] as string;
    const state = input['state'] as string;
    if (!GOAL_STATES.includes(state)) return `Error: state must be one of ${GOAL_STATES.join(', ')}.`;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const { error } = await sb.from('goals').update({ state }).eq('user_id', userId).eq('id', goalId);
    if (error) throw error;
    return `Goal ${goalId} state → ${state}.`;
  }

  if (name === 'get_goal_history') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const days = (input['days'] as number) ?? 30;
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const { data, error } = await sb.from('log_events').select('date,payload').eq('user_id', userId).eq('goal_id', goalId).gte('date', since).order('date', { ascending: false });
    if (error) throw error;
    if (!data?.length) return `No logs for ${goalId} in the last ${days} days.`;
    return JSON.stringify(data);
  }

  if (name === 'get_streak') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const monthStart = `${today.slice(0, 7)}-01`;

    const { data, error } = await sb
      .from('log_events')
      .select('date')
      .eq('user_id', userId)
      .eq('goal_id', goalId)
      .gte('date', yearStart)
      .order('date', { ascending: false });
    if (error) throw error;

    const dates = [...new Set((data ?? []).map((r) => r['date'] as string))].sort().reverse();
    const totalYear = dates.length;
    const totalMonth = dates.filter((d) => d >= monthStart).length;

    // Current streak: consecutive days ending at today or yesterday
    let streak = 0;
    let cur = today;
    for (const d of dates) {
      if (d === cur) {
        streak++;
        cur = new Date(new Date(cur + 'T00:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
      } else if (d < cur) break;
    }

    // Longest streak in the year
    let longest = 0, run = 0, prev = '';
    for (const d of [...dates].reverse()) {
      if (!prev) { run = 1; }
      else {
        const diff = (new Date(d + 'T00:00:00Z').getTime() - new Date(prev + 'T00:00:00Z').getTime()) / 86400000;
        run = diff === 1 ? run + 1 : 1;
      }
      longest = Math.max(longest, run);
      prev = d;
    }

    return JSON.stringify({ current_streak: streak, longest_streak: longest, total_this_month: totalMonth, total_this_year: totalYear });
  }

  if (name === 'break_down_goal') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const steps = input['steps'] as string[];
    if (!Array.isArray(steps) || !steps.length || steps.some((t) => typeof t !== 'string' || !t.trim())) {
      return 'Error: steps must be a non-empty array of non-empty strings.';
    }
    const startDate = (input['start_date'] as string) ?? today;

    const { data: existing } = await sb.from('tasks').select('order').eq('user_id', userId).eq('date', startDate).order('order', { ascending: false }).limit(1);
    let nextOrder = existing?.length ? (existing[0].order as number) + 1 : 0;

    for (const title of steps) {
      await sb.from('tasks').insert({ user_id: userId, title, date: startDate, order: nextOrder, goal_id: goalId });
      nextOrder++;
    }

    // Mirror to Google Tasks (fire-and-forget)
    calendarAddTask(userId, { title: `[${goalId}] ${steps.length} steps added`, date: startDate })
      .catch(() => undefined);

    return `${steps.length} steps added as tasks for ${startDate}: ${steps.join(', ')}.`;
  }

  if (name === 'get_today_log') {
    const { data, error } = await sb.from('log_events').select('goal_id,verb,payload').eq('user_id', userId).eq('date', today);
    if (error) throw error;
    if (!data?.length) return 'Nothing logged today yet.';
    return JSON.stringify(data);
  }

  if (name === 'log_goal') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const payload = (input['payload'] as string) ?? '';
    const date = (input['date'] as string) ?? today;

    // Insert; on duplicate key ignore and fetch existing
    const { error: insertErr } = await sb.from('log_events').insert({
      user_id: userId, date, goal_id: goalId, verb: 'tap', payload,
    });
    if (insertErr && insertErr.code !== '23505') throw insertErr;

    const { data: logRow } = await sb.from('log_events')
      .select('id')
      .eq('user_id', userId).eq('date', date).eq('goal_id', goalId).eq('verb', 'tap').eq('payload', payload)
      .maybeSingle();
    const logEventId = (logRow as { id?: string } | null)?.id;

    // Mirror to Google Calendar via outbox (durable, not fire-and-forget)
    const { data: goalRow } = await sb.from('goals').select('name').eq('user_id', userId).eq('id', goalId).single();
    const goalName = (goalRow as { name?: string } | null)?.name ?? goalId;
    await enqueueCalendarOp({
      kind: 'log',
      userId,
      payload: { summary: `✓ ${goalName}${payload ? ` · ${payload}` : ''}`, date, description: payload || undefined, refId: logEventId },
    }, sb);
    try { await drainOutbox(userId, sb); } catch { /* non-fatal */ }

    return `Logged ${goalId} for ${date}.`;
  }

  if (name === 'save_note') {
    const goalId = input['goal_id'] as string;
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const text = (input['text'] as string).trim();
    const date = (input['date'] as string) ?? today;
    if (!text) {
      await sb.from('log_notes').delete().eq('user_id', userId).eq('date', date).eq('goal_id', goalId);
    } else {
      await sb.from('log_notes').upsert({ user_id: userId, date, goal_id: goalId, text, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date,goal_id' });
    }
    return `Note saved for ${goalId} on ${date}.`;
  }

  if (name === 'list_tasks') {
    const date = (input['date'] as string) ?? today;
    const { data, error } = await sb.from('tasks').select('id,title,done,due_time,goal_id').eq('user_id', userId).eq('date', date).order('order');
    if (error) throw error;
    if (!data?.length) return `No tasks for ${date}.`;
    return JSON.stringify(data);
  }

  if (name === 'add_task') {
    const title = typeof input['title'] === 'string' ? input['title'].trim() : '';
    if (!title) return 'Error: title is required.';
    const date = (input['date'] as string) ?? today;
    const goalId = (input['goal_id'] as string) ?? null;
    const { data: existing } = await sb.from('tasks').select('order').eq('user_id', userId).eq('date', date).order('order', { ascending: false }).limit(1);
    const nextOrder = existing?.length ? (existing[0].order as number) + 1 : 0;
    const { data: taskRow, error } = await sb.from('tasks').insert({ user_id: userId, title, date, order: nextOrder, goal_id: goalId }).select('id').single();
    if (error) throw error;
    const taskId = (taskRow as { id?: string } | null)?.id;

    // Mirror to Google Tasks; store task ID back
    calendarAddTask(userId, { title, date }).then(async (googleTaskId) => {
      if (googleTaskId && taskId) {
        await sb.from('tasks').update({ google_task_id: googleTaskId }).eq('id', taskId).eq('user_id', userId);
      }
    }).catch(() => undefined);

    return `Task added: "${title}" for ${date}.`;
  }

  if (name === 'delete_task') {
    const taskId = input['task_id'] as string;
    const { data, error } = await sb.from('tasks').delete().eq('user_id', userId).eq('id', taskId).select('title,google_task_id').maybeSingle();
    if (error) throw error;
    if (!data) return `Error: Task ${taskId} not found. Call list_tasks for valid task ids.`;
    const googleTaskId = (data as { google_task_id?: string | null }).google_task_id;
    if (googleTaskId) calendarCompleteTask(userId, googleTaskId, true).catch(() => undefined);
    return `Task deleted: "${(data as { title?: string }).title ?? taskId}".`;
  }

  if (name === 'delete_journal_entry') {
    const entryId = input['entry_id'];
    if (typeof entryId !== 'string' || !UUID_RE.test(entryId)) return 'Error: entry_id must be a journal entry UUID from get_journal.';
    const { data, error } = await sb.from('journal_entries').delete().eq('user_id', userId).eq('id', entryId).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return `Error: Journal entry ${entryId} not found.`;
    return `Journal entry ${entryId} deleted.`;
  }

  if (name === 'delete_goal') {
    const goalId = input['goal_id'] as string;
    if (input['confirm'] !== true) return 'Error: delete_goal is permanent. Ask the user to confirm, then call again with confirm: true.';
    if (!(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    // goal_id on these tables is plain text, not a foreign key, so remove the children explicitly.
    for (const table of ['log_events', 'log_notes', 'tasks']) {
      const { error: childErr } = await sb.from(table).delete().eq('user_id', userId).eq('goal_id', goalId);
      if (childErr) throw childErr;
    }
    const { error } = await sb.from('goals').delete().eq('user_id', userId).eq('id', goalId);
    if (error) throw error;
    return `Goal ${goalId} deleted with its logs, notes and linked tasks.`;
  }

  if (name === 'complete_task') {
    const taskId = input['task_id'] as string;
    const done = input['done'] as boolean;
    const { data: taskRow, error } = await sb.from('tasks').update({ done, done_at: done ? new Date().toISOString() : null }).eq('user_id', userId).eq('id', taskId).select('google_task_id').maybeSingle();
    if (error) throw error;
    if (!taskRow) return `Error: Task ${taskId} not found. Call list_tasks for valid task ids.`;
    const googleTaskId = (taskRow as { google_task_id?: string | null } | null)?.google_task_id;
    if (googleTaskId) {
      calendarCompleteTask(userId, googleTaskId, done).catch(() => undefined);
    }
    return `Task ${taskId} marked ${done ? 'done' : 'undone'}.`;
  }

  if (name === 'log_did') {
    const text = typeof input['text'] === 'string' ? input['text'].trim() : '';
    if (!text) return 'Error: text is required.';
    const start = typeof input['start'] === 'string' ? input['start'] : '';
    if (!HHMM_RE.test(start)) return 'Error: start is required as HH:MM (24h). Ask the user when they actually did it.';
    const end = typeof input['end'] === 'string' && input['end'] ? input['end'] : null;
    if (end && !HHMM_RE.test(end)) return 'Error: end must be HH:MM (24h).';
    const date = (input['date'] as string) ?? today;
    const goalId = (input['goal_id'] as string) ?? null;
    if (goalId && !(await goalExists(sb, userId, goalId))) return goalNotFound(goalId);
    const [sh, sm] = start.split(':').map(Number);
    const startMin = sh * 60 + sm;
    let endMin: number | null = null;
    if (end) {
      const [eh, em] = end.split(':').map(Number);
      endMin = eh * 60 + em;
      if (endMin <= startMin) return 'Error: end must be after start.';
    }
    const { error } = await sb.from('did_entries').insert({
      user_id: userId, date, text, start_min: startMin, end_min: endMin,
      goal_id: goalId, source: 'carter',
    });
    if (error) throw error;
    return `Logged "${text}" on ${date} at ${start}${end ? '–' + end : ''}.`;
  }

  if (name === 'list_did') {
    const date = (input['date'] as string) ?? today;
    const { data, error } = await sb.from('did_entries').select('text,start_min,end_min,goal_id').eq('user_id', userId).eq('date', date).order('start_min');
    if (error) throw error;
    if (!data?.length) return `Nothing recorded for ${date} yet.`;
    return JSON.stringify(data);
  }

  if (name === 'write_journal') {
    const text = typeof input['text'] === 'string' ? input['text'].trim() : '';
    if (!text) return 'Error: text is required.';
    const date = (input['date'] as string) ?? today;
    const prompt = (input['prompt'] as string) ?? null;
    const goalIds = input['goal_ids'] ? (input['goal_ids'] as string).split(',').map((s) => s.trim()).filter(Boolean) : [];
    const { error } = await sb.from('journal_entries').insert({ user_id: userId, date, text, prompt, goal_ids: goalIds });
    if (error) throw error;
    return `Journal entry saved for ${date}.`;
  }

  if (name === 'get_journal') {
    const limit = Math.min(Math.max(Math.trunc(Number(input['limit'] ?? 30)) || 30, 1), 100);
    let q = sb.from('journal_entries').select('id,date,text,prompt,goal_ids,created_at').eq('user_id', userId)
      .order('date', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
    const date = input['date'] as string | undefined;
    if (date) {
      q = q.eq('date', date);
    } else {
      const days = typeof input['days'] === 'number' ? input['days'] : 7;
      const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      q = q.gte('date', since);
    }
    if (input['goal_id']) q = q.contains('goal_ids', [input['goal_id'] as string]);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) return 'No journal entries found.';
    return JSON.stringify(data);
  }

  if (name === 'get_insight_link') {
    const view = input['view'] as string;
    const goalId = input['goal_id'] as string | undefined;
    const base = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';
    if (goalId) return `${base}/goal/${goalId}`;
    if (view === 'month') return `${base}/month/${today.slice(0, 7)}`;
    return `${base}/${view}`;
  }

  if (name === 'get_identity') {
    const kind = input['kind'] as string | undefined;
    let q = sb.from('identity_docs').select('kind, body, updated_at').eq('user_id', userId);
    if (kind) q = q.eq('kind', kind);
    const { data, error } = await q;
    if (error) throw error;
    if (!data || data.length === 0) return kind ? `No ${kind} written yet.` : 'No identity documents written yet.';
    return data.map((d) => `[${d['kind']}]\n${d['body']}`).join('\n\n');
  }

  if (name === 'set_identity') {
    const kind = input['kind'] as string;
    const body = String(input['body'] ?? '').trim();
    const KINDS = ['anti_vision','vision_3y','identity_statement','stakes','win_condition','mission','rules','guardrails'];
    if (!KINDS.includes(kind)) return `Error: kind must be one of ${KINDS.join(', ')}.`;
    if (!body) return 'Error: body is required.';
    const { error } = await sb.from('identity_docs').upsert(
      { user_id: userId, kind, body, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,kind' },
    );
    if (error) throw error;
    return `${kind} saved.`;
  }

  if (name === 'answer_ping') {
    const answer = String(input['answer'] ?? '').trim();
    if (!answer) return 'Error: answer is empty.';
    const { data: ping } = await sb
      .from('reflection_pings')
      .select('id,question')
      .eq('user_id', userId)
      .eq('date', today)
      .is('answered_at', null)
      .order('slot', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!ping) return 'No unanswered check-in today. If the user is reflecting anyway, use write_journal instead.';
    const { error } = await sb.from('reflection_pings')
      .update({ answer, answered_at: new Date().toISOString() })
      .eq('user_id', userId).eq('id', (ping as { id: string }).id);
    if (error) throw error;
    return `Logged your answer to "${(ping as { question: string }).question}"`;
  }

  if (name === 'log_evidence') {
    const kind = input['kind'] as string;
    if (kind !== 'proof' && kind !== 'violation') return 'Error: kind must be proof or violation.';
    const body = String(input['body'] ?? '').trim();
    if (!body) return 'Error: body is empty.';
    const { error } = await sb.from('identity_evidence').insert({ user_id: userId, kind, body, source: 'carter' });
    if (error) throw error;
    return kind === 'proof' ? 'Logged as proof. That counts.' : 'Logged as a violation. No lecture — it is on the record.';
  }

  if (name === 'get_evidence') {
    const limit = Math.min(Math.max(Number(input['limit']) || 10, 1), 50);
    let q = sb.from('identity_evidence').select('kind, body, created_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
    if (input['kind'] === 'proof' || input['kind'] === 'violation') q = q.eq('kind', input['kind']);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) return 'No evidence logged yet.';
    return (data as Array<{ kind: string; body: string; created_at: string }>)
      .map((r) => `${r.kind === 'proof' ? '+' : '-'} ${r.body} (${r.created_at.slice(0, 10)})`)
      .join('\n');
  }

  if (name === 'set_timezone') {
    const tz = input['tz'] as string;
    // Validate before saving
    try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); }
    catch { return `Error: "${String(tz)}" is not a valid IANA timezone (e.g. Asia/Kolkata).`; }
    const { error } = await sb.from('user_prefs').upsert(
      { user_id: userId, timezone: tz, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
    if (error) throw error;
    return `Timezone set to ${tz}.`;
  }

  // ── Memory tools ──────────────────────────────────────────────────────────

  if (name === 'dump_memory') {
    const rawText = input['text'] as string;
    const result = await captureItems(userId, rawText, sb);
    if (result.llmDown) {
      return 'Saved. (Could not split right now — stored as one item. Try "sharpen my dump" later.)';
    }
    const lines = result.items.map((it, i) => `${i + 1}. ${it.title}`).join('\n');
    const dupNote = result.duplicates.length
      ? `\n\nHeads up — ${result.duplicates.length} of these look similar to something already in memory. I'll ask about them when you sharpen.`
      : '';
    return `Got ${result.items.length}. All in memory.\n${lines}${dupNote}`;
  }

  if (name === 'recall_memory') {
    const result = await recallItems(userId, {
      query: input['query'] as string | undefined,
      page: (input['page'] as number | undefined) ?? 1,
    }, sb);
    if (!result.total) return 'Memory is empty.';
    const fmt = (label: string, items: MindItem[]) =>
      items.length ? `**${label}**\n${items.map((it, i) => `${i + 1}. ${it.title} (id: ${it.id})`).join('\n')}` : '';
    const sections = [
      fmt('Ready', result.ready),
      fmt('Needs a finish line', result.needsFinishLine),
      fmt('Might be a goal', result.mightBeGoal),
    ].filter(Boolean).join('\n\n');
    return `${sections}\n\n${result.total} total. Page ${result.page}.`;
  }

  if (name === 'start_refine') {
    const itemId = input['item_id'] as string;
    const { data: item } = await sb
      .from('mind_items')
      .select('id,title,kind,status,done_when,estimate_min')
      .eq('user_id', userId)
      .eq('id', itemId)
      .maybeSingle();
    if (!item) return `Item ${itemId} not found.`;
    const it = item as Pick<MindItem, 'id' | 'title' | 'kind' | 'status' | 'done_when' | 'estimate_min'>;
    if (['released', 'done', 'became_goal'].includes(it.status)) {
      return `Can't refine — this item is ${it.status}.`;
    }
    const detectedKind = classifyItem(it.title, it.done_when, it.estimate_min);
    const validation = validateReady({ title: it.title, done_when: it.done_when, estimate_min: it.estimate_min });
    await upsertSession(userId, 'refine', { item_id: itemId, questions: 0 }, sb);
    const kindNote = detectedKind !== it.kind && detectedKind !== 'unsorted' ? ` Looks like a ${detectedKind}.` : '';
    return `Sharpening: "${it.title}".${kindNote}${validation.gap ? `\n${validation.gap}` : '\nLooks ready — confirm or change anything.'}`;
  }

  if (name === 'update_item') {
    const itemId = input['item_id'] as string;
    const patch: Partial<Pick<MindItem, 'kind' | 'done_when' | 'estimate_min' | 'title'>> = {};
    if (input['title']) patch['title'] = input['title'] as string;
    if (input['kind']) patch['kind'] = input['kind'] as MindItem['kind'];
    if (input['done_when'] !== undefined) patch['done_when'] = input['done_when'] as string;
    if (input['estimate_min'] !== undefined) patch['estimate_min'] = input['estimate_min'] as number;

    const updated = await refineItem(userId, itemId, patch, sb);

    // Increment question count in session
    const session = await getOpenSession(userId, sb);
    if (session?.kind === 'refine') {
      const q = ((session.state['questions'] as number) ?? 0) + 1;
      await upsertSession(userId, 'refine', { ...session.state, questions: q }, sb);
    }

    if (updated.status === 'ready') {
      await closeSession(userId, sb);
      return `"${updated.title}" is ready. All set.`;
    }
    const nextGap = validateReady({ title: updated.title, done_when: updated.done_when, estimate_min: updated.estimate_min });
    return nextGap.gap ?? 'Updated.';
  }

  if (name === 'release_item') {
    const itemId = input['item_id'] as string;
    const note = input['note'] as string | undefined;
    const { data: item } = await sb
      .from('mind_items')
      .select('title')
      .eq('user_id', userId)
      .eq('id', itemId)
      .maybeSingle();
    const { error: releaseErr } = await sb.from('mind_items').update({
      status: 'released',
      released_note: note ?? null,
      closed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('user_id', userId).eq('id', itemId);
    if (releaseErr) throw releaseErr;
    // Only close the session if it's a refine session for this item
    const session = await getOpenSession(userId, sb);
    if (session?.kind === 'refine' && session.state['item_id'] === itemId) {
      await closeSession(userId, sb);
    }
    const title = (item as { title?: string } | null)?.title ?? itemId;
    return `Let go of "${title}".${note ? ` (${note})` : ''}`;
  }

  if (name === 'finish_refine') {
    await closeSession(userId, sb);
    return 'Done.';
  }

  return `Unknown tool: ${name}`;
}

async function executeTool(name: string, input: Record<string, unknown>, userId: string, today: string): Promise<string> {
  const sb = serviceSupabase();
  const start = Date.now();
  let output: string | undefined;
  let error: string | undefined;
  try {
    output = await executeToolInner(name, input, userId, today);
    console.log('[carter:tool:ok]', name, JSON.stringify(input), output.slice(0, 200));
    return output;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.log('[carter:tool:err]', name, error);
    throw err;
  } finally {
    void Promise.resolve(sb.from('carter_tool_calls').insert({
      user_id: userId, tool_name: name, input,
      output: output?.slice(0, 2000) ?? null,
      error: error ?? null,
      duration_ms: Date.now() - start,
    })).catch(() => undefined);
  }
}

// ── Main agent loop ─────────────────────────────────────────────────────────

/**
 * Run one Carter tool by name — the same logged code path the agent loop uses.
 * Powers the API-key-authenticated /api/tools endpoint (LLM-agnostic clients).
 */
export async function runTool(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  if (!TOOL_NAMES.includes(name)) return `Unknown tool: ${name}`;
  const sb = serviceSupabase();
  const tz = await userTZ(userId, sb);
  const today = todayInZone(tz);
  return executeTool(name, input, userId, today);
}

export interface CarterMessage {
  role: 'user' | 'assistant';
  content: string;
}

// Groq's on-demand tier rejects any single request over ~7k input tokens.
// The fixed overhead (system prompt + 33 tool schemas) is the driver, not
// history: schemas are compacted per request (parameter descriptions stripped)
// and history is trimmed to a char budget (~4 chars/token). A 413 retries once
// with an empty history as a last resort.
const HISTORY_CHAR_BUDGET = 3000;
const HISTORY_MESSAGE_MAX_CHARS = 800;

export function compactTools(tools: ChatCompletionTool[]): ChatCompletionTool[] {
  return tools.map((t) => {
    if (t.type !== 'function' || !('function' in t)) return t;
    const fn = t.function;
    const params = fn.parameters as { properties?: Record<string, Record<string, unknown>> } | undefined;
    if (!params?.properties) return t;
    const props = Object.fromEntries(
      Object.entries(params.properties).map(([k, v]) => {
        const { description: _d, ...rest } = v;
        return [k, rest];
      }),
    );
    return { ...t, function: { ...fn, parameters: { ...params, properties: props } } };
  });
}
const COMPACT_TOOLS = compactTools(TOOLS);

export function trimHistoryForBudget(
  history: CarterMessage[],
  budgetChars: number = HISTORY_CHAR_BUDGET,
): CarterMessage[] {
  const kept: CarterMessage[] = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    const content = m.content.length > HISTORY_MESSAGE_MAX_CHARS
      ? `${m.content.slice(0, HISTORY_MESSAGE_MAX_CHARS)}…`
      : m.content;
    if (used + content.length > budgetChars) break;
    kept.unshift({ role: m.role, content });
    used += content.length;
  }
  return kept;
}

export async function runCarter(
  userId: string,
  history: CarterMessage[],
  userMessage: string,
  /** What Carter is told about a human coach, from humanCoachNote(). */
  coachNote = '',
): Promise<string> {
  const apiKey = process.env['CARTER_LLM_API_KEY'];
  if (!apiKey) throw new Error('Missing CARTER_LLM_API_KEY');
  const baseURL = process.env['CARTER_LLM_BASE_URL'] ?? DEFAULT_BASE_URL;
  const model = process.env['CARTER_LLM_MODEL'] ?? DEFAULT_MODEL;

  const sb = serviceSupabase();
  const tz = await userTZ(userId, sb);
  const today = todayInZone(tz);

  const openSession = await getOpenSession(userId, sb);
  let systemSuffix = '';
  if (openSession?.kind === 'refine') {
    const { item_id, questions } = openSession.state as { item_id: string; questions: number };
    systemSuffix = `\n\nActive refine session: you are sharpening item ${item_id} (${questions}/3 questions asked). Continue unless the user changes subject.`;
  }

  const client = new OpenAI({ apiKey, baseURL });

  const trimmed = trimHistoryForBudget(history);
  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: `${SYSTEM_PROMPT}${coachNote ? `\n\n${coachNote}` : ''}${systemSuffix}\nToday's date: ${today}` },
    ...trimmed.map((m) => ({ role: m.role, content: m.content }) as ChatCompletionMessageParam),
    { role: 'user', content: userMessage },
  ];

  let round = 0;
  while (round++ < MAX_ROUNDS) {
    let response;
    try {
      response = await client.chat.completions.create({
        model,
        messages,
        tools: COMPACT_TOOLS,
        tool_choice: 'auto',
      });
    } catch (err) {
      // Input over the provider's per-request token cap: retry once with no history.
      if (round === 1 && err instanceof Error && 'status' in err && (err as { status?: number }).status === 413) {
        messages.splice(1, messages.length - 2);
        response = await client.chat.completions.create({
          model,
          messages,
          tools: COMPACT_TOOLS,
          tool_choice: 'auto',
        });
      } else {
        throw err;
      }
    }

    const choice = response.choices[0];
    messages.push(choice.message);

    if (choice.finish_reason !== 'tool_calls' || !choice.message.tool_calls?.length) {
      return choice.message.content || '✓';
    }

    const functionCalls = choice.message.tool_calls.filter(
      (tc): tc is Extract<typeof tc, { type: 'function' }> => tc.type === 'function'
    );
    console.log('[carter:llm]', JSON.stringify({ finish_reason: choice.finish_reason, content: choice.message.content?.slice(0, 200), tool_calls: functionCalls.map(tc => tc.function.name) }));

    // Execute all tool calls in parallel
    const toolResults = await Promise.all(
      functionCalls.map(async (tc) => {
        let output: string;
        try {
          const input = JSON.parse(tc.function.arguments) as Record<string, unknown>;
          output = await executeTool(tc.function.name, input, userId, today);
        } catch (err) {
          output = `Error: ${err instanceof Error ? err.message : String(err)}`;
        }
        return {
          role: 'tool' as const,
          tool_call_id: tc.id,
          content: output,
        };
      })
    );

    messages.push(...toolResults);
  }

  return '(Sorry, I ran out of thinking steps. Please try again.)';
}
