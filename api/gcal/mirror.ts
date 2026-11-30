import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from '../_lib/supabase';
import { calendarLogEvent, calendarAddTask } from '../_lib/googleCalendar';

/**
 * POST /api/gcal/mirror
 * Mirrors a web UI log or task write to the user's Becoming Google Calendar.
 * Called fire-and-forget from store.ts after every appendLog / addTask.
 *
 * Body (log):  { kind: 'log', goalId: string, payload?: string, date: string }
 * Body (task): { kind: 'task', title: string, date: string }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.status(405).end(); return; }

  const userId = await userIdFromAuthHeader(req.headers.authorization);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }

  const { kind, goalId, payload, title, date } = req.body as {
    kind?: string; goalId?: string; payload?: string; title?: string; date?: string;
  };

  if (!date || (kind !== 'log' && kind !== 'task')) {
    res.status(400).json({ error: 'Invalid body' });
    return;
  }

  if (kind === 'log' && goalId) {
    const sb = serviceSupabase();
    const { data: goal } = await sb.from('goals').select('name').eq('id', goalId).eq('user_id', userId).single();
    const summary = goal
      ? `✓ ${(goal as { name: string }).name}${payload ? ` · ${payload}` : ''}`
      : (payload ?? 'Log');
    await calendarLogEvent(userId, { summary, date }).catch(() => undefined);
  } else if (kind === 'task' && title) {
    await calendarAddTask(userId, { title, date }).catch(() => undefined);
  }

  res.status(200).json({ ok: true });
}
