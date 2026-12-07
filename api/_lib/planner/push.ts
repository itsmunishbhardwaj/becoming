// Morning brief and evening close. Called from /api/cron/tick.
// Deterministic text (no LLM): cheap, predictable, and never guilt-trips.
import { serviceSupabase } from '../supabase.js';
import { sendText } from '../telegram.js';
import { hhmmToMin, minutesInZone, minToHHMM } from '../time.js';
import { getPrefs, listBlocks, timeSummary, type Prefs } from './index.js';

type Sb = ReturnType<typeof serviceSupabase>;

/** Fire window: a push is due from its time until this many minutes later. */
export const PUSH_WINDOW_MIN = 120;

export function isDue(nowMin: number, atHHMM: string, windowMin = PUSH_WINDOW_MIN): boolean {
  const at = hhmmToMin(atHHMM);
  return nowMin >= at && nowMin < at + windowMin;
}

export function quietToday(prefs: Pick<Prefs, 'quiet_until'>, today: string): boolean {
  return !!prefs.quiet_until && today <= prefs.quiet_until;
}

export function formatBrief(blocks: Array<{ title: string; start: string; end: string }>, readyCount: number): string {
  if (!blocks.length) {
    return readyCount
      ? `Morning. Nothing planned today. ${readyCount} item${readyCount === 1 ? ' is' : 's are'} ready. Say "plan my day" and I'll propose a plan.`
      : 'Morning. Nothing planned and nothing ready. Dump what is on your mind and I will sort it.';
  }
  const lines = blocks.map((b) => `${b.start}-${b.end} ${b.title}`).join('\n');
  return `Today:\n${lines}\n\nSay "move", "skip" or "replan" any time.`;
}

export function formatClose(done: number, open: Array<{ title: string }>, trackedMin: number): string {
  const parts = [`${done} done today.`];
  if (trackedMin > 0) parts.push(`${Math.floor(trackedMin / 60)}h ${trackedMin % 60}m tracked.`);
  if (open.length) {
    parts.push(`Still open: ${open.map((o) => o.title).join(', ')}. Say "replan" to release them and fit what is left, or leave them for tomorrow.`);
  }
  return parts.join(' ');
}

// Day-block self-check questions, one per slot (12:30, 15:00, 17:30 local).
const PING_SLOTS = ['12:30', '15:00', '17:30'] as const;
const PING_QUESTIONS = [
  'What are you doing right now? Is it what you planned, or what your ego picked?',
  'What did you do in the last two hours to protect your ego?',
  'What would you do in the next hour if you weren\'t afraid?',
] as const;

async function claim(sb: Sb, userId: string, kind: 'brief' | 'close', date: string): Promise<boolean> {
  const { error } = await sb.from('planner_pushes').insert({ user_id: userId, kind, date });
  if (!error) return true;
  if (error.code === '23505') return false;
  throw error;
}

export async function runPushes(sb: Sb = serviceSupabase(), nowMs = Date.now()): Promise<{ checked: number; sent: number }> {
  const { data: users } = await sb.from('wa_users').select('user_id,wa_id').is('unlinked_at', null);
  let sent = 0;
  const list = (users ?? []) as Array<{ user_id: string; wa_id: string }>;
  for (const u of list) {
    try {
      const prefs = await getPrefs(u.user_id, sb);
      const now = minutesInZone(nowMs, prefs.timezone);
      if (quietToday(prefs, now.date)) continue;

      if (prefs.brief_on && isDue(now.minutes, prefs.brief_at) && await claim(sb, u.user_id, 'brief', now.date)) {
        const blocks = (await listBlocks(u.user_id, now.date, sb)).filter((b) => b.status === 'committed');
        const { count } = await sb.from('mind_items').select('id', { count: 'exact', head: true })
          .eq('user_id', u.user_id).eq('status', 'ready').not('estimate_min', 'is', null);
        await sendText(u.wa_id, formatBrief(blocks.map((b) => ({
          title: b.title,
          start: minToHHMM(minutesInZone(b.start_at, prefs.timezone).minutes),
          end: minToHHMM(minutesInZone(b.end_at, prefs.timezone).minutes),
        })), count ?? 0));
        sent++;
      }

      if (prefs.close_on && isDue(now.minutes, prefs.close_at) && await claim(sb, u.user_id, 'close', now.date)) {
        const blocks = await listBlocks(u.user_id, now.date, sb);
        const done = blocks.filter((b) => b.status === 'done').length;
        const open = blocks.filter((b) => b.status === 'committed');
        const summary = await timeSummary(u.user_id, 1, sb);
        await sendText(u.wa_id, formatClose(done, open, summary.by_day[now.date] ?? 0));
        sent++;
      }
      if (prefs.pings_on) {
        for (let slot = 0; slot < PING_SLOTS.length; slot++) {
          if (!isDue(now.minutes, PING_SLOTS[slot], 30)) continue;
          // Claim the slot in reflection_pings: the unique (user,date,slot) key dedupes.
          const { error } = await sb.from('reflection_pings').insert({
            user_id: u.user_id, date: now.date, slot,
            question: PING_QUESTIONS[slot], sent_at: new Date(nowMs).toISOString(),
          });
          if (error) continue; // already sent (or table missing pre-migration)
          await sendText(u.wa_id, `Check-in: ${PING_QUESTIONS[slot]} Reply here and it lands in your reset log.`);
          sent++;
          break; // one ping per tick at most
        }
      }
    } catch (err) {
      console.error('[planner:push] failed for', u.user_id, err instanceof Error ? err.message : err);
    }
  }
  return { checked: list.length, sent };
}
