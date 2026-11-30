import Anthropic from '@anthropic-ai/sdk';
import { serviceSupabase } from './supabase';

const MODEL = 'claude-sonnet-4-6';
const HISTORY_LIMIT = 20;

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

const SYSTEM_PROMPT = `You are Coach Carter — the Becoming assistant on WhatsApp.

Becoming is a goal and habit tracking app. You are the user's daily accountability partner.
You help them log activities, create goals, add tasks, and understand their progress.

Your personality:
- Direct and terse. No filler. No "Sure!", "Of course!", "I'd be happy to".
- Warm but demanding. Like a coach who actually cares.
- Ask one focused question when something is ambiguous. Never multiple.
- State facts plainly: "That's 4 gym sessions this week." not "Great job!"
- Never guilt. Never streaks-as-weapons. Count up, never count down.

When the user logs something (swam 30 laps, hit the gym, no sugar today):
1. Match it to an active goal if obvious. If ambiguous, ask which goal.
2. Log it immediately. Confirm with one short line.
3. Add any notes they mentioned as a note on that goal.

When the user wants to see their progress or insights, give a short summary
AND send the web UI link: https://becoming-virid.vercel.app

Always call a tool before replying about data — never make up goal names, counts, or dates.`;

// ── Tool definitions ────────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'list_goals',
    description: 'List the user\'s active and drift goals.',
    input_schema: { type: 'object' as const, properties: {}, required: [] },
  },
  {
    name: 'get_today_log',
    description: 'Get everything already logged for the user today.',
    input_schema: { type: 'object' as const, properties: {}, required: [] },
  },
  {
    name: 'log_goal',
    description: 'Log that the user worked on a goal today.',
    input_schema: {
      type: 'object' as const,
      properties: {
        goal_id: { type: 'string', description: 'The goal id to log against.' },
        payload: { type: 'string', description: 'Short note about what they did, e.g. "30 laps", "45 min", "". Empty string if nothing specific.' },
        date: { type: 'string', description: 'ISO date YYYY-MM-DD. Defaults to today.' },
      },
      required: ['goal_id', 'payload'],
    },
  },
  {
    name: 'save_note',
    description: 'Save a note for a goal on a specific date.',
    input_schema: {
      type: 'object' as const,
      properties: {
        goal_id: { type: 'string' },
        text: { type: 'string' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
      },
      required: ['goal_id', 'text'],
    },
  },
  {
    name: 'add_task',
    description: 'Add a task to the user\'s to-do list.',
    input_schema: {
      type: 'object' as const,
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'ISO date. Defaults to today.' },
        goal_id: { type: 'string', description: 'Optional goal to link the task to.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'create_goal',
    description: 'Create a new goal for the user.',
    input_schema: {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: 'Short goal name.' },
        ambition: { type: 'string', description: 'Why this matters, in the user\'s own words.' },
        cat: {
          type: 'string',
          enum: ['health', 'work', 'finance', 'relationships', 'growth', 'creative', 'other'],
          description: 'Life category.',
        },
        end_date: { type: 'string', description: 'ISO date YYYY-MM-DD when this goal ends.' },
      },
      required: ['name', 'cat'],
    },
  },
  {
    name: 'get_insight_link',
    description: 'Get the web UI link to show the user their insights, calendar, or a specific goal.',
    input_schema: {
      type: 'object' as const,
      properties: {
        view: {
          type: 'string',
          enum: ['calendar', 'insights', 'goals', 'month', 'journal'],
          description: 'Which view to link to.',
        },
        goal_id: { type: 'string', description: 'If linking to a specific goal page.' },
      },
      required: ['view'],
    },
  },
];

// ── Tool execution ──────────────────────────────────────────────────────────

async function executeTool(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  const sb = serviceSupabase();
  const today = todayISO();

  if (name === 'list_goals') {
    const { data, error } = await sb.from('goals').select('id,name,cat,state,goal_time').eq('user_id', userId).in('state', ['active', 'drift']).order('created_at');
    if (error) throw error;
    if (!data?.length) return 'No active goals found.';
    return JSON.stringify(data);
  }

  if (name === 'get_today_log') {
    const { data, error } = await sb.from('log_events').select('goal_id,verb,payload').eq('user_id', userId).eq('date', today);
    if (error) throw error;
    if (!data?.length) return 'Nothing logged today yet.';
    return JSON.stringify(data);
  }

  if (name === 'log_goal') {
    const goalId = input['goal_id'] as string;
    const payload = (input['payload'] as string) ?? '';
    const date = (input['date'] as string) ?? today;
    const { error } = await sb.from('log_events').upsert({
      user_id: userId,
      date,
      goal_id: goalId,
      verb: 'tap',
      payload,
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

  if (name === 'create_goal') {
    const name = input['name'] as string;
    const cat = (input['cat'] as string) ?? 'other';
    const ambition = (input['ambition'] as string) ?? name;
    const endDate = (input['end_date'] as string) ?? `${new Date().getFullYear()}-12-31`;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'goal';
    const { error } = await sb.from('goals').upsert({
      id, user_id: userId, name, cat,
      type: 'tracker', state: 'active',
      baseline: null, target: null,
      end_date: endDate, current_round: 1,
      created_at: today, ambition,
      rounds: [], how_we_get_there: '',
      indicators: { right: [], wrong: [], stall: [] },
      goal_time: null,
    }, { onConflict: 'user_id,id' });
    if (error) throw error;
    return `Goal created: "${name}" (id: ${id}).`;
  }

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

// ── Main agent loop ─────────────────────────────────────────────────────────

export interface CarterMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function runCarter(
  userId: string,
  history: CarterMessage[],
  userMessage: string,
): Promise<string> {
  const client = new Anthropic({ apiKey: process.env['ANTHROPIC_API_KEY'] });

  const messages: Anthropic.MessageParam[] = [
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userMessage },
  ];

  let response = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: `${SYSTEM_PROMPT}\nToday's date: ${todayISO()}`,
    tools: TOOLS,
    messages,
  });

  // Agentic loop: keep calling tools until stop_reason is 'end_turn'
  while (response.stop_reason === 'tool_use') {
    const toolUseBlocks = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const block of toolUseBlocks) {
      let result: string;
      try {
        result = await executeTool(block.name, block.input as Record<string, unknown>, userId);
      } catch (err) {
        result = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
      toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: result });
    }

    messages.push({ role: 'assistant', content: response.content });
    messages.push({ role: 'user', content: toolResults });

    response = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      messages,
    });
  }

  const textBlock = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text');
  return textBlock?.text ?? '';
}
