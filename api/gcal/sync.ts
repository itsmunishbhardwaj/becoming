import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase } from '../_lib/supabase';
import { calendarSyncChanges } from '../_lib/googleCalendar';

/**
 * GET /api/gcal/sync  — Vercel Cron, every 5 minutes.
 * Polls every connected user's Becoming calendar for incremental changes
 * and applies them back to Supabase.
 *
 * Rules:
 * - Event with becoming.refId → find log_event by id, update date/time if moved
 * - Event cancelled with refId → delete corresponding log_event
 * - Event with no refId (user created directly in GCal) → fuzzy-match goal
 *   by title prefix; create a loose log_event (goalId = null if no match)
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  // Allow Vercel cron (GET) and manual triggers (POST) only
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).end();
    return;
  }

  const secret = (req.headers['x-cron-secret'] as string | undefined)
    ?? (req.headers['authorization'] as string | undefined)?.replace('Bearer ', '');
  if (!secret || secret !== process.env['CRON_SECRET']) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const sb = serviceSupabase();

  // Fetch all currently connected users
  const { data: tokens, error } = await sb
    .from('google_tokens')
    .select('user_id')
    .is('disconnected_at', null)
    .not('becoming_calendar_id', 'is', null);

  if (error) {
    console.error('[gcal/sync] fetch tokens:', error.message);
    res.status(500).json({ error: error.message });
    return;
  }

  const userIds = (tokens ?? []).map((r) => (r as { user_id: string }).user_id);
  let processed = 0;
  let total = 0;

  for (const userId of userIds) {
    try {
      const { changes } = await calendarSyncChanges(userId);
      if (changes.length === 0) continue;
      total += changes.length;

      // Fetch user's goals once for fuzzy matching
      const { data: goals } = await sb
        .from('goals')
        .select('id,name')
        .eq('user_id', userId)
        .in('state', ['active', 'drift']);
      const goalList = (goals ?? []) as { id: string; name: string }[];

      for (const change of changes) {
        if (change.kind !== 'log' && change.kind !== null) continue; // only handle log events

        if (change.refId) {
          // Known event — update date if moved; never delete (Phase 0 — google_deleted_at added in Phase 6)
          if (change.status === 'cancelled') {
            continue;
          } else if (change.date) {
            await sb.from('log_events').update({ date: change.date })
              .eq('id', change.refId)
              .eq('user_id', userId);
          }
        } else if (change.status === 'confirmed' && change.date && change.eventId) {
          // Untagged event created directly in GCal — try to match a goal
          const title = change.summary ?? '';
          const cleanTitle = title.replace(/^✓\s*/, '');
          const matched = goalList.find((g) =>
            cleanTitle.toLowerCase().includes(g.name.toLowerCase()) ||
            g.name.toLowerCase().includes(cleanTitle.toLowerCase()),
          );

          // Check if we already have a log_event with this google_event_id
          const { data: existing } = await sb
            .from('log_events')
            .select('id')
            .eq('user_id', userId)
            .eq('google_event_id', change.eventId)
            .maybeSingle();
          if (existing) continue; // already synced

          await sb.from('log_events').insert({
            user_id: userId,
            date: change.date,
            goal_id: matched?.id ?? null,
            verb: 'tap',
            payload: cleanTitle || (matched?.name ?? 'GCal import'),
            google_event_id: change.eventId,
          });
        }
      }
      processed++;
    } catch (err) {
      console.error(`[gcal/sync] user ${userId}:`, err);
    }
  }

  console.log(`[gcal/sync] done: ${userIds.length} users, ${total} changes, ${processed} processed`);
  res.status(200).json({ ok: true, users: userIds.length, changes: total });
}
