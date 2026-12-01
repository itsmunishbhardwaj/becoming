import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from '../_lib/supabase';
import {
  calendarLogEvent,
  calendarUpdateEvent,
  calendarDeleteEvent,
  calendarAddTask,
  calendarCompleteTask,
  calendarDeleteTask,
} from '../_lib/googleCalendar';

/**
 * POST /api/gcal/mirror
 * All GCal mutations from the web UI funnel through here.
 * Uses Supabase JWT for auth; service role for DB writes (ID storage).
 *
 * Supported operations (req.body.op):
 *   log          – create event; store google_event_id back to log_events
 *   delete-log   – delete event by log_event id
 *   update-note  – patch event description with note text
 *   task         – create task; store google_task_id back to tasks
 *   complete-task – mark task done/undone
 *   delete-task  – delete task
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.status(405).end(); return; }

  const userId = await userIdFromAuthHeader(req.headers.authorization);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }

  const body = req.body as Record<string, unknown>;
  const op = body['op'] as string | undefined;

  try {
    switch (op) {
      case 'log':       await handleLog(userId, body, res); break;
      case 'delete-log': await handleDeleteLog(userId, body, res); break;
      case 'update-note': await handleUpdateNote(userId, body, res); break;
      case 'task':      await handleTask(userId, body, res); break;
      case 'complete-task': await handleCompleteTask(userId, body, res); break;
      case 'delete-task': await handleDeleteTask(userId, body, res); break;
      default:
        res.status(400).json({ error: `Unknown op: ${op}` });
    }
  } catch (err) {
    console.error('[gcal/mirror] error:', err);
    res.status(200).json({ ok: false }); // never 500 to caller — GCal is best-effort
  }
}

async function handleLog(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { logEventId, goalId, payload, date } = body as {
    logEventId?: string; goalId?: string; payload?: string; date?: string;
  };
  if (!date || !goalId) { res.status(400).json({ error: 'Missing date or goalId' }); return; }

  const sb = serviceSupabase();
  const { data: goal } = await sb.from('goals').select('name').eq('id', goalId).eq('user_id', userId).single();
  const summary = goal
    ? `✓ ${(goal as { name: string }).name}${payload ? ` · ${payload}` : ''}`
    : (payload ?? 'Log');

  const eventId = await calendarLogEvent(userId, {
    summary, date,
    refId: logEventId,
  }).catch(() => null);

  // Store event ID back so we can delete/update later
  if (eventId && logEventId) {
    await sb.from('log_events').update({ google_event_id: eventId }).eq('id', logEventId).eq('user_id', userId);
  }

  res.status(200).json({ ok: true, eventId });
}

async function handleDeleteLog(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { logEventId } = body as { logEventId?: string };
  if (!logEventId) { res.status(400).json({ error: 'Missing logEventId' }); return; }

  const sb = serviceSupabase();
  const { data: row } = await sb
    .from('log_events')
    .select('google_event_id')
    .eq('id', logEventId)
    .eq('user_id', userId)
    .single();

  const googleEventId = (row as { google_event_id: string | null } | null)?.google_event_id;
  if (googleEventId) {
    await calendarDeleteEvent(userId, googleEventId).catch(() => undefined);
  }

  res.status(200).json({ ok: true });
}

async function handleUpdateNote(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { goalId, date, text } = body as { goalId?: string; date?: string; text?: string };
  if (!goalId || !date) { res.status(400).json({ error: 'Missing goalId or date' }); return; }

  const sb = serviceSupabase();
  const { data: row } = await sb
    .from('log_events')
    .select('google_event_id')
    .eq('user_id', userId)
    .eq('goal_id', goalId)
    .eq('date', date)
    .maybeSingle();

  const googleEventId = (row as { google_event_id: string | null } | null)?.google_event_id;
  if (googleEventId) {
    await calendarUpdateEvent(userId, googleEventId, { description: text ?? '' }).catch(() => undefined);
  }

  res.status(200).json({ ok: true });
}

async function handleTask(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { taskId, title, date } = body as { taskId?: string; title?: string; date?: string };
  if (!title || !date) { res.status(400).json({ error: 'Missing title or date' }); return; }

  const taskGoogleId = await calendarAddTask(userId, { title, date }).catch(() => null);

  if (taskGoogleId && taskId) {
    const sb = serviceSupabase();
    await sb.from('tasks').update({ google_task_id: taskGoogleId }).eq('id', taskId).eq('user_id', userId);
  }

  res.status(200).json({ ok: true, taskGoogleId });
}

async function handleCompleteTask(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { taskId, done } = body as { taskId?: string; done?: boolean };
  if (!taskId) { res.status(400).json({ error: 'Missing taskId' }); return; }

  const sb = serviceSupabase();
  const { data: row } = await sb
    .from('tasks')
    .select('google_task_id')
    .eq('id', taskId)
    .eq('user_id', userId)
    .single();

  const googleTaskId = (row as { google_task_id: string | null } | null)?.google_task_id;
  if (googleTaskId) {
    await calendarCompleteTask(userId, googleTaskId, done ?? false).catch(() => undefined);
  }

  res.status(200).json({ ok: true });
}

async function handleDeleteTask(userId: string, body: Record<string, unknown>, res: VercelResponse): Promise<void> {
  const { taskId } = body as { taskId?: string };
  if (!taskId) { res.status(400).json({ error: 'Missing taskId' }); return; }

  const sb = serviceSupabase();
  const { data: row } = await sb
    .from('tasks')
    .select('google_task_id')
    .eq('id', taskId)
    .eq('user_id', userId)
    .single();

  const googleTaskId = (row as { google_task_id: string | null } | null)?.google_task_id;
  if (googleTaskId) {
    await calendarDeleteTask(userId, googleTaskId).catch(() => undefined);
  }

  res.status(200).json({ ok: true });
}
