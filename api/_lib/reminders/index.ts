// Reminders: the single implementation behind both the Reminders sheet in the app
// and Coach Carter's reminder tools, so what he says to Carter shows up in the UI
// and what he adds in the UI is what Carter talks about.
import { serviceSupabase } from '../supabase.js';
import { sendText } from '../telegram.js';
import { hhmmToMin, minToHHMM, minutesInZone, todayInZone, userTZ, zonedToUtcISO } from '../time.js';

type Sb = ReturnType<typeof serviceSupabase>;

export class ReminderError extends Error {}

export interface ReminderRow {
  id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  goal_id: string | null;
  source: 'ui' | 'chat';
  status: 'pending' | 'sent' | 'done' | 'dismissed';
  sent_at: string | null;
  done_at: string | null;
}

const COLS = 'id,title,notes,remind_at,goal_id,source,status,sent_at,done_at';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const MAX_TITLE = 140;

function assertDate(v: unknown, label = 'date'): string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw new ReminderError(`${label} must be YYYY-MM-DD.`);
  return v;
}

function assertTime(v: unknown, label = 'time'): string {
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new ReminderError(`${label} must be HH:MM (24h).`);
  return v.slice(0, 5);
}

function assertTitle(v: unknown): string {
  const title = typeof v === 'string' ? v.trim() : '';
  if (!title) throw new ReminderError('title is required.');
  if (title.length > MAX_TITLE) throw new ReminderError(`title is too long (${MAX_TITLE} chars).`);
  return title;
}

function assertNotes(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new ReminderError('notes must be text.');
  const notes = v.trim();
  return notes ? notes.slice(0, 1000) : null;
}

/** remind_at comes from the app as date + time in the user's zone, or as an ISO instant. */
async function resolveWhen(
  userId: string,
  input: { date?: unknown; time?: unknown; remind_at?: unknown },
  sb: Sb,
): Promise<string> {
  if (typeof input.remind_at === 'string' && input.remind_at) {
    const ms = Date.parse(input.remind_at);
    if (Number.isNaN(ms)) throw new ReminderError('remind_at must be an ISO date-time.');
    return new Date(ms).toISOString();
  }
  const tz = await userTZ(userId, sb);
  const date = assertDate(input.date ?? todayInZone(tz), 'date');
  const time = assertTime(input.time, 'time');
  return zonedToUtcISO(date, hhmmToMin(time), tz);
}

export async function listReminders(
  userId: string,
  input: { days?: number } = {},
  sb: Sb = serviceSupabase(),
): Promise<{ upcoming: ReminderRow[]; recent: ReminderRow[] }> {
  const days = Number.isFinite(input.days) && (input.days as number) > 0 ? Math.min(365, Number(input.days)) : 30;
  const now = Date.now();
  const horizon = new Date(now + days * 24 * 60 * 60 * 1000).toISOString();

  const { data: upcoming, error } = await sb.from('reminders').select(COLS)
    .eq('user_id', userId).eq('status', 'pending')
    .gte('remind_at', new Date(now - 24 * 60 * 60 * 1000).toISOString())
    .lte('remind_at', horizon)
    .order('remind_at', { ascending: true }).limit(100);
  if (error) throw error;

  const { data: recent } = await sb.from('reminders').select(COLS)
    .eq('user_id', userId).in('status', ['done', 'dismissed', 'sent'])
    .order('remind_at', { ascending: false }).limit(20);

  return {
    upcoming: (upcoming ?? []) as ReminderRow[],
    recent: (recent ?? []) as ReminderRow[],
  };
}

export async function addReminder(
  userId: string,
  input: { title: unknown; notes?: unknown; goal_id?: unknown; source?: 'ui' | 'chat'; date?: unknown; time?: unknown; remind_at?: unknown },
  sb: Sb = serviceSupabase(),
): Promise<ReminderRow> {
  const title = assertTitle(input.title);
  const remind_at = await resolveWhen(userId, input, sb);
  const goal_id = typeof input.goal_id === 'string' && input.goal_id ? input.goal_id : null;
  if (goal_id) {
    const { data } = await sb.from('goals').select('id').eq('user_id', userId).eq('id', goal_id).maybeSingle();
    if (!data) throw new ReminderError('That goal was not found. Call list_goals for valid ids.');
  }
  const { data, error } = await sb.from('reminders').insert({
    user_id: userId, title, notes: assertNotes(input.notes), remind_at, goal_id,
    source: input.source === 'chat' ? 'chat' : 'ui',
  }).select(COLS).single();
  if (error) throw error;
  return data as ReminderRow;
}

export async function updateReminder(
  userId: string,
  id: string,
  input: { title?: unknown; notes?: unknown; date?: unknown; time?: unknown; remind_at?: unknown },
  sb: Sb = serviceSupabase(),
): Promise<ReminderRow> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.title !== undefined) patch['title'] = assertTitle(input.title);
  if (input.notes !== undefined) patch['notes'] = assertNotes(input.notes);
  if (input.remind_at !== undefined || input.date !== undefined || input.time !== undefined) {
    patch['remind_at'] = await resolveWhen(userId, input, sb);
    patch['status'] = 'pending';
    patch['sent_at'] = null;
  }
  const { data, error } = await sb.from('reminders').update(patch)
    .eq('user_id', userId).eq('id', id).select(COLS).single();
  if (error) throw error;
  return data as ReminderRow;
}

export async function completeReminder(userId: string, id: string, sb: Sb = serviceSupabase()): Promise<ReminderRow> {
  const { data, error } = await sb.from('reminders').update({ status: 'done', done_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', id).select(COLS).single();
  if (error) throw error;
  return data as ReminderRow;
}

export async function snoozeReminder(
  userId: string,
  id: string,
  input: { minutes?: number; date?: unknown; time?: unknown },
  sb: Sb = serviceSupabase(),
): Promise<ReminderRow> {
  const { data: cur } = await sb.from('reminders').select(COLS).eq('user_id', userId).eq('id', id).maybeSingle();
  if (!cur) throw new ReminderError('Reminder not found.');
  const row = cur as ReminderRow;
  let remind_at: string;
  if (input.date !== undefined || input.time !== undefined) {
    remind_at = await resolveWhen(userId, input, sb);
  } else {
    const minutes = Number.isFinite(input.minutes) ? Math.max(1, Math.min(7 * 24 * 60, Number(input.minutes))) : 10;
    const base = Math.max(Date.parse(row.remind_at), Date.now());
    remind_at = new Date(base + minutes * 60 * 1000).toISOString();
  }
  const { data, error } = await sb.from('reminders').update({
    remind_at, status: 'pending', sent_at: null, done_at: null, updated_at: new Date().toISOString(),
  }).eq('user_id', userId).eq('id', id).select(COLS).single();
  if (error) throw error;
  return data as ReminderRow;
}

export async function deleteReminder(userId: string, id: string, sb: Sb = serviceSupabase()): Promise<{ deleted: boolean }> {
  const { data, error } = await sb.from('reminders').delete().eq('user_id', userId).eq('id', id).select('id');
  if (error) throw error;
  return { deleted: (data ?? []).length > 0 };
}

/** "Reminder: call the bank at 4:00 PM" — short, no guilt, one line. */
export function formatReminder(row: Pick<ReminderRow, 'title' | 'notes' | 'remind_at'>, tz: string): string {
  const at = minutesInZone(row.remind_at, tz).minutes;
  const time = minToHHMM(at);
  const notes = row.notes ? ` (${row.notes})` : '';
  return `Reminder: ${row.title}${notes} · ${time}`;
}

/**
 * Send every reminder that has come due. Called from /api/cron/tick.
 * A reminder that fires while nothing is deliverable stays pending and is retried
 * on the next tick, so a missed tick is not a lost reminder.
 */
export async function runReminderPushes(sb: Sb = serviceSupabase(), nowMs = Date.now()): Promise<{ checked: number; sent: number }> {
  const nowIso = new Date(nowMs).toISOString();
  const staleIso = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString();

  const { data: due, error } = await sb.from('reminders').select(`user_id,${COLS}`)
    .eq('status', 'pending').lte('remind_at', nowIso).gte('remind_at', staleIso)
    .order('remind_at', { ascending: true }).limit(200);
  if (error || !due) return { checked: 0, sent: 0 };

  const rows = due as Array<ReminderRow & { user_id: string }>;
  if (!rows.length) return { checked: 0, sent: 0 };

  const { data: links } = await sb.from('wa_users').select('user_id,wa_id').is('unlinked_at', null);
  const waByUser = new Map<string, string>();
  for (const l of (links ?? []) as Array<{ user_id: string; wa_id: string }>) waByUser.set(l.user_id, l.wa_id);

  let sent = 0;
  for (const row of rows) {
    const ownerId = row.user_id;
    const waId = waByUser.get(ownerId);
    if (!waId) continue; // no channel linked: stays pending, visible in the app
    try {
      const tz = await userTZ(ownerId, sb);
      await sendText(waId, formatReminder(row, tz));
      await sb.from('reminders').update({ status: 'sent', sent_at: new Date(nowMs).toISOString() })
        .eq('user_id', ownerId).eq('id', row.id);
      sent++;
    } catch (err) {
      console.error('[reminders] send failed', row.id, err instanceof Error ? err.message : err);
    }
  }
  return { checked: rows.length, sent };
}
