import type { VercelRequest, VercelResponse } from '@vercel/node';
import { userIdFromAuthHeader } from '../supabase.js';
import {
  addReminder, listReminders, updateReminder, completeReminder, snoozeReminder, deleteReminder,
  ReminderError,
} from './index.js';

/**
 * POST /api/agent/reminders  { action, ...params }
 * Routed through the /api/agent catch-all (the Hobby plan caps a deployment at 12
 * functions). Auth: Supabase user JWT. The same actions Coach Carter's reminder
 * tools run, so the app and chat stay in step.
 */
export const REMINDER_ACTIONS = [
  'list_reminders', 'add_reminder', 'update_reminder', 'complete_reminder', 'snooze_reminder', 'delete_reminder',
] as const;
export type ReminderAction = typeof REMINDER_ACTIONS[number];

export function isReminderAction(name: string): name is ReminderAction {
  return (REMINDER_ACTIONS as readonly string[]).includes(name);
}

export async function runReminderAction(action: ReminderAction, input: Record<string, unknown>, userId: string): Promise<unknown> {
  const str = (k: string): string => {
    const v = input[k];
    if (typeof v !== 'string' || !v) throw new ReminderError(`${k} is required.`);
    return v;
  };
  switch (action) {
    case 'list_reminders': return listReminders(userId, { days: input['days'] as number | undefined });
    case 'add_reminder': return addReminder(userId, {
      title: input['title'], notes: input['notes'], goal_id: input['goal_id'],
      date: input['date'], time: input['time'], remind_at: input['remind_at'], source: 'ui',
    });
    case 'update_reminder': return updateReminder(userId, str('reminder_id'), {
      title: input['title'], notes: input['notes'], date: input['date'], time: input['time'], remind_at: input['remind_at'],
    });
    case 'complete_reminder': return completeReminder(userId, str('reminder_id'));
    case 'snooze_reminder': return snoozeReminder(userId, str('reminder_id'), {
      minutes: input['minutes'] as number | undefined, date: input['date'], time: input['time'],
    });
    case 'delete_reminder': return deleteReminder(userId, str('reminder_id'));
  }
}

export async function handleReminders(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const action = body['action'];
  if (typeof action !== 'string' || !isReminderAction(action)) { res.status(400).json({ error: 'Unknown action' }); return; }
  try {
    const result = await runReminderAction(action, body, userId);
    res.status(200).json({ ok: true, result });
  } catch (err) {
    if (err instanceof ReminderError) { res.status(422).json({ ok: false, error: err.message }); return; }
    console.error('[reminders]', action, err);
    res.status(500).json({ ok: false, error: 'Something went wrong.' });
  }
}
