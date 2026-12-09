import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase } from '../_lib/supabase';
import { drainOutbox } from '../_lib/gcalOutbox';
import { runPushes } from '../_lib/planner/push';
import { runReminderPushes } from '../_lib/reminders/index';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).end();
    return;
  }

  const secret = req.headers['x-cron-secret'];
  if (!secret || secret !== process.env['CRON_SECRET']) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const sb = serviceSupabase();

  // Fetch all users with pending outbox items
  const { data: rows } = await sb
    .from('gcal_outbox')
    .select('user_id')
    .eq('status', 'pending')
    .limit(100);

  const userIds = [...new Set((rows ?? []).map((r) => (r as { user_id: string }).user_id))];

  let drained = 0;
  for (const userId of userIds) {
    try {
      await drainOutbox(userId, sb);
      drained++;
    } catch (err) {
      console.error('[tick] drain failed for', userId, err);
    }
  }

  let pushes = { checked: 0, sent: 0 };
  try {
    pushes = await runPushes(sb);
  } catch (err) {
    console.error('[tick] pushes failed', err);
  }

  let reminders = { checked: 0, sent: 0 };
  try {
    reminders = await runReminderPushes(sb);
  } catch (err) {
    console.error('[tick] reminders failed', err);
  }

  res.status(200).json({ ok: true, users: userIds.length, drained, pushes, reminders });
}
