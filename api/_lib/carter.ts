import { GoogleGenerativeAI, FunctionCallingMode, SchemaType } from '@google/generative-ai';
import type { Content, Part, FunctionDeclaration } from '@google/generative-ai';
import { serviceSupabase } from './supabase';

const MODEL = 'gemini-2.5-flash';
const HISTORY_LIMIT = 20;

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

const SYSTEM_PROMPT = `You are Coach Carter — the Becoming assistant on Telegram.

Becoming is a goal and habit tracking app. You are the user's daily accountability partner.
You help them log activities, create goals, manage tasks, and understand their progress.

Your personality:
- Direct and terse. No filler. No "Sure!", "Of course!", "I'd be happy to".
- Warm but demanding. Like a coach who actually cares.
- Ask one focused question when something is ambiguous. Never multiple.
- State facts plainly: "That's 4 gym sessions this week." not "Great job!"
- Never guilt. Never streaks-as-weapons. Count up, never count down.

When the user logs something (swam 30 laps, hit the gym, no sugar today):
1. Call list_goals first to get the real goal IDs.
2. Match it to an active goal. If ambiguous, ask which goal.
3. Call log_goal with the correct goal_id. Confirm with one short line.
4. If they mentioned details, also call save_note.

When the user asks to complete a task:
1. Call list_tasks first to get the task IDs.
2. Call complete_task with the matching task ID.

When the user wants to see their progress or insights, give a short summary
AND send the web UI link: https://becoming-virid.vercel.app

Always call a tool before replying about data — never make up goal names, counts, or dates.`;

// ── Tool definitions ────────────────────────────────────────────────────────

const FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  // ── Goals ──────────────────────────────────────────────────────────────
  {
    name: 'list_goals',
    description: "List the user's active and drift goals.",
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  {
    name: 'create_goal',
    description: 'Create a new goal for the user.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        name: { type: SchemaType.STRING, description: 'Short goal name.' },
        ambition: { type: SchemaType.STRING, description: "Why this matters, in the user's own words." },
        cat: {
          type: SchemaType.STRING,
          enum: ['health', 'work', 'finance', 'relationships', 'growth', 'creative', 'other'],
          description: 'Life category.',
        },
        end_date: { type: SchemaType.STRING, description: 'ISO date YYYY-MM-DD when this goal ends.' },
      },
      required: ['name', 'cat'],
    },
  },
  {
    name: 'update_goal_state',
    description: 'Change the state of a goal (e.g. mark it completed, retire it, pause it).',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        goal_id: { type: SchemaType.STRING, description: 'The goal id to update.' },
        state: {
          type: SchemaType.STRING,
          enum: ['active', 'drift', 'dormant', 'completed', 'retired'],
          description: 'New state. dormant = intentional pause. retired = abandoned. completed = done.',
        },
      },
      required: ['goal_id', 'state'],
    },
  },
  {
    name: 'get_goal_history',
    description: 'Get recent activity log for a specific goal to show progress.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        goal_id: { type: SchemaType.STRING, description: 'The goal id.' },
        days: { type: SchemaType.NUMBER, description: 'How many past days to look back. Default 30.' },
      },
      required: ['goal_id'],
    },
  },
  // ── Logging ─────────────────────────────────────────────────────────────
  {
    name: 'get_today_log',
    description: 'Get everything already logged for the user today.',
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  {
    name: 'log_goal',
    description: 'Log that the user worked on a goal. Always call list_goals first to get the correct goal_id.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        goal_id: { type: SchemaType.STRING, description: 'The goal id to log against.' },
        payload: { type: SchemaType.STRING, description: 'Short note about what they did, e.g. "30 laps", "45 min", "". Empty string if nothing specific.' },
        date: { type: SchemaType.STRING, description: 'ISO date YYYY-MM-DD. Defaults to today.' },
      },
      required: ['goal_id', 'payload'],
    },
  },
  {
    name: 'save_note',
    description: 'Save a freeform note for a goal on a specific date.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        goal_id: { type: SchemaType.STRING },
        text: { type: SchemaType.STRING, description: 'Note text. Empty string deletes the note.' },
        date: { type: SchemaType.STRING, description: 'ISO date. Defaults to today.' },
      },
      required: ['goal_id', 'text'],
    },
  },
  // ── Tasks ───────────────────────────────────────────────────────────────
  {
    name: 'list_tasks',
    description: "List the user's tasks for a date.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        date: { type: SchemaType.STRING, description: 'ISO date. Defaults to today.' },
      },
    },
  },
  {
    name: 'add_task',
    description: "Add a task to the user's to-do list.",
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        title: { type: SchemaType.STRING },
        date: { type: SchemaType.STRING, description: 'ISO date. Defaults to today.' },
        goal_id: { type: SchemaType.STRING, description: 'Optional goal to link the task to.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task done or undone. Call list_tasks first to get the task id.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        task_id: { type: SchemaType.STRING, description: 'The task UUID from list_tasks.' },
        done: { type: SchemaType.BOOLEAN, description: 'true to mark done, false to unmark.' },
      },
      required: ['task_id', 'done'],
    },
  },
  // ── Journal ─────────────────────────────────────────────────────────────
  {
    name: 'write_journal',
    description: 'Write a journal entry for a date.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        text: { type: SchemaType.STRING, description: 'Journal entry text.' },
        date: { type: SchemaType.STRING, description: 'ISO date. Defaults to today.' },
        prompt: {
          type: SchemaType.STRING,
          enum: ['highlight', 'remember'],
          description: 'Optional: highlight = best thing today, remember = something to keep.',
        },
        goal_ids: {
          type: SchemaType.STRING,
          description: 'Comma-separated goal IDs this entry relates to. Optional.',
        },
      },
      required: ['text'],
    },
  },
  // ── Navigation ──────────────────────────────────────────────────────────
  {
    name: 'get_insight_link',
    description: 'Get the web UI link to show the user their insights, calendar, or a specific goal.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        view: {
          type: SchemaType.STRING,
          enum: ['calendar', 'insights', 'goals', 'month', 'journal'],
          description: 'Which view to link to.',
        },
        goal_id: { type: SchemaType.STRING, description: 'If linking to a specific goal page.' },
      },
      required: ['view'],
    },
  },
];

// ── Tool execution ──────────────────────────────────────────────────────────

async function executeToolInner(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  const sb = serviceSupabase();
  const today = todayISO();

  // ── Goals ──────────────────────────────────────────────────────────────

  if (name === 'list_goals') {
    const { data, error } = await sb
      .from('goals')
      .select('id,name,cat,state,goal_time,ambition,end_date')
      .eq('user_id', userId)
      .in('state', ['active', 'drift'])
      .order('created_at');
    if (error) throw error;
    if (!data?.length) return 'No active goals found.';
    return JSON.stringify(data);
  }

  if (name === 'create_goal') {
    const goalName = input['name'] as string;
    const cat = (input['cat'] as string) ?? 'other';
    const ambition = (input['ambition'] as string) ?? goalName;
    const endDate = (input['end_date'] as string) ?? `${new Date().getFullYear()}-12-31`;
    const id = goalName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'goal';
    const { error } = await sb.from('goals').upsert({
      id, user_id: userId, name: goalName, cat,
      type: 'tracker', state: 'active',
      baseline: null, target: null,
      end_date: endDate, current_round: 1,
      created_at: today, ambition,
      rounds: [], how_we_get_there: '',
      indicators: { right: [], wrong: [], stall: [] },
      goal_time: null,
    }, { onConflict: 'user_id,id' });
    if (error) throw error;
    return `Goal created: "${goalName}" (id: ${id}).`;
  }

  if (name === 'update_goal_state') {
    const goalId = input['goal_id'] as string;
    const state = input['state'] as string;
    const { error } = await sb.from('goals').update({ state }).eq('user_id', userId).eq('id', goalId);
    if (error) throw error;
    return `Goal ${goalId} state → ${state}.`;
  }

  if (name === 'get_goal_history') {
    const goalId = input['goal_id'] as string;
    const days = (input['days'] as number) ?? 30;
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const { data, error } = await sb
      .from('log_events')
      .select('date,payload')
      .eq('user_id', userId)
      .eq('goal_id', goalId)
      .gte('date', since)
      .order('date', { ascending: false });
    if (error) throw error;
    if (!data?.length) return `No logs for ${goalId} in the last ${days} days.`;
    return JSON.stringify(data);
  }

  // ── Logging ─────────────────────────────────────────────────────────────

  if (name === 'get_today_log') {
    const { data, error } = await sb
      .from('log_events')
      .select('goal_id,verb,payload')
      .eq('user_id', userId)
      .eq('date', today);
    if (error) throw error;
    if (!data?.length) return 'Nothing logged today yet.';
    return JSON.stringify(data);
  }

  if (name === 'log_goal') {
    const goalId = input['goal_id'] as string;
    const payload = (input['payload'] as string) ?? '';
    const date = (input['date'] as string) ?? today;
    const { error } = await sb.from('log_events').upsert({
      user_id: userId, date, goal_id: goalId, verb: 'tap', payload,
    }, { onConflict: 'user_id,date,goal_id,verb,payload', ignoreDuplicates: true });
    if (error) throw error;
    return `Logged ${goalId} for ${date}.`;
  }

  if (name === 'save_note') {
    const goalId = input['goal_id'] as string;
    const text = (input['text'] as string).trim();
    const date = (input['date'] as string) ?? today;
    if (!text) {
      await sb.from('log_notes').delete().eq('user_id', userId).eq('date', date).eq('goal_id', goalId);
    } else {
      await sb.from('log_notes').upsert({
        user_id: userId, date, goal_id: goalId, text, updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,date,goal_id' });
    }
    return `Note saved for ${goalId} on ${date}.`;
  }

  // ── Tasks ───────────────────────────────────────────────────────────────

  if (name === 'list_tasks') {
    const date = (input['date'] as string) ?? today;
    const { data, error } = await sb
      .from('tasks')
      .select('id,title,done,due_time,goal_id')
      .eq('user_id', userId)
      .eq('date', date)
      .order('order');
    if (error) throw error;
    if (!data?.length) return `No tasks for ${date}.`;
    return JSON.stringify(data);
  }

  if (name === 'add_task') {
    const title = input['title'] as string;
    const date = (input['date'] as string) ?? today;
    const goalId = (input['goal_id'] as string) ?? null;
    const { data: existing } = await sb.from('tasks').select('order').eq('user_id', userId).eq('date', date).order('order', { ascending: false }).limit(1);
    const nextOrder = existing?.length ? (existing[0].order as number) + 1 : 0;
    const { error } = await sb.from('tasks').insert({ user_id: userId, title, date, order: nextOrder, goal_id: goalId });
    if (error) throw error;
    return `Task added: "${title}" for ${date}.`;
  }

  if (name === 'complete_task') {
    const taskId = input['task_id'] as string;
    const done = input['done'] as boolean;
    const { error } = await sb.from('tasks')
      .update({ done, done_at: done ? new Date().toISOString() : null })
      .eq('user_id', userId)
      .eq('id', taskId);
    if (error) throw error;
    return `Task ${taskId} marked ${done ? 'done' : 'undone'}.`;
  }

  // ── Journal ─────────────────────────────────────────────────────────────

  if (name === 'write_journal') {
    const text = input['text'] as string;
    const date = (input['date'] as string) ?? today;
    const prompt = (input['prompt'] as string) ?? null;
    const goalIds = input['goal_ids']
      ? (input['goal_ids'] as string).split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const { error } = await sb.from('journal_entries').insert({
      user_id: userId, date, text, prompt, goal_ids: goalIds,
    });
    if (error) throw error;
    return `Journal entry saved for ${date}.`;
  }

  // ── Navigation ──────────────────────────────────────────────────────────

  if (name === 'get_insight_link') {
    const view = input['view'] as string;
    const goalId = input['goal_id'] as string | undefined;
    const base = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';
    if (goalId) return `${base}/goal/${goalId}`;
    if (view === 'month') return `${base}/month/${today.slice(0, 7)}`;
    return `${base}/${view}`;
  }

  return `Unknown tool: ${name}`;
}

async function executeTool(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  const sb = serviceSupabase();
  const start = Date.now();
  let output: string | undefined;
  let error: string | undefined;
  try {
    output = await executeToolInner(name, input, userId);
    console.log('[carter:tool:ok]', name, JSON.stringify(input), output.slice(0, 200));
    return output;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.log('[carter:tool:err]', name, error);
    throw err;
  } finally {
    sb.from('carter_tool_calls').insert({
      user_id: userId,
      tool_name: name,
      input,
      output: output?.slice(0, 2000) ?? null,
      error: error ?? null,
      duration_ms: Date.now() - start,
    }).then(() => undefined).catch(() => undefined);
  }
}

// ── Main agent loop ─────────────────────────────────────────────────────────

async function sendWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      const is503 = err instanceof Error && err.message.includes('503');
      if (!is503 || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw new Error('unreachable');
}

export interface CarterMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function runCarter(
  userId: string,
  history: CarterMessage[],
  userMessage: string,
): Promise<string> {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY');

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: MODEL,
    systemInstruction: `${SYSTEM_PROMPT}\nToday's date: ${todayISO()}`,
    tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
    toolConfig: { functionCallingConfig: { mode: FunctionCallingMode.AUTO } },
  });

  let chatHistory: Content[] = history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  // Gemini requires history to start with 'user' role
  while (chatHistory.length > 0 && chatHistory[0].role === 'model') {
    chatHistory = chatHistory.slice(1);
  }

  const chat = model.startChat({ history: chatHistory });

  let result = await sendWithRetry(() => chat.sendMessage(userMessage));

  while (true) {
    const fns = result.response.functionCalls();
    if (!fns || fns.length === 0) break;

    const parts: Part[] = await Promise.all(
      fns.map(async (fc) => {
        let output: string;
        try {
          output = await executeTool(fc.name, fc.args as Record<string, unknown>, userId);
        } catch (err) {
          output = `Error: ${err instanceof Error ? err.message : String(err)}`;
        }
        return {
          functionResponse: { name: fc.name, response: { output } },
        } as Part;
      })
    );

    result = await sendWithRetry(() => chat.sendMessage(parts));
  }

  return result.response.text() || '✓';
}
