import type { ChatCompletionTool } from 'openai/resources';
import {
  addReminder, listReminders, completeReminder, snoozeReminder, deleteReminder, updateReminder,
  ReminderError, type ReminderRow,
} from './index.js';

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ChatCompletionTool => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}) } },
});

const DATE = { type: 'string', description: 'ISO date YYYY-MM-DD. Defaults to today.' };
const TIME = { type: 'string', description: 'HH:MM 24h, the user\'s local time.' };
const REMINDER_ID = { type: 'string', description: 'Reminder id from list_reminders.' };

export const REMINDER_TOOLS: ChatCompletionTool[] = [
  fn('add_reminder', "Set a reminder for something he asked to be reminded about. Resolve relative times (\"tomorrow\", \"in an hour\") against today's date and his timezone before calling, then say the exact day and time back to him.", {
    title: { type: 'string', description: 'What to remind him about, short.' },
    date: DATE, time: TIME,
    notes: { type: 'string', description: 'Optional detail.' },
    goal_id: { type: 'string', description: 'Optional goal id this reminder belongs to.' },
  }, ['title', 'time']),
  fn('list_reminders', 'List upcoming reminders, plus the last few that were done.', {
    days: { type: 'number', description: 'How far ahead to look. Default 30.' },
  }),
  fn('complete_reminder', 'Mark a reminder done.', { reminder_id: REMINDER_ID }, ['reminder_id']),
  fn('snooze_reminder', 'Push a reminder later. Default 10 minutes when no time is given.', {
    reminder_id: REMINDER_ID,
    minutes: { type: 'number', description: 'Minutes from now (or from its time, whichever is later).' },
    date: DATE, time: TIME,
  }, ['reminder_id']),
  fn('update_reminder', 'Change a reminder\'s text or time.', {
    reminder_id: REMINDER_ID,
    title: { type: 'string' }, notes: { type: 'string' }, date: DATE, time: TIME,
  }, ['reminder_id']),
  fn('delete_reminder', 'Delete a reminder for good.', { reminder_id: REMINDER_ID }, ['reminder_id']),
];

export const REMINDER_TOOL_NAMES = new Set(REMINDER_TOOLS.map((t) => (t as { function: { name: string } }).function.name));

function line(r: ReminderRow): string {
  const at = new Date(r.remind_at);
  return `${r.id} · ${r.title} · ${at.toISOString()}${r.notes ? ` · ${r.notes}` : ''} · ${r.status}`;
}

export async function executeReminderTool(name: string, input: Record<string, unknown>, userId: string): Promise<string> {
  try {
    if (name === 'add_reminder') {
      const row = await addReminder(userId, {
        title: input['title'], notes: input['notes'], goal_id: input['goal_id'],
        date: input['date'], time: input['time'], source: 'chat',
      });
      return `Saved. ${line(row)}`;
    }
    if (name === 'list_reminders') {
      const { upcoming, recent } = await listReminders(userId, { days: input['days'] as number | undefined });
      if (!upcoming.length && !recent.length) return 'No reminders set.';
      const parts: string[] = [];
      if (upcoming.length) parts.push(`Upcoming:\n${upcoming.map(line).join('\n')}`);
      if (recent.length) parts.push(`Recent:\n${recent.slice(0, 10).map(line).join('\n')}`);
      return parts.join('\n\n');
    }
    const id = typeof input['reminder_id'] === 'string' ? input['reminder_id'] : '';
    if (!id) return 'Error: reminder_id is required. Call list_reminders first.';
    if (name === 'complete_reminder') return `Done. ${line(await completeReminder(userId, id))}`;
    if (name === 'snooze_reminder') {
      const row = await snoozeReminder(userId, id, {
        minutes: input['minutes'] as number | undefined, date: input['date'], time: input['time'],
      });
      return `Snoozed. ${line(row)}`;
    }
    if (name === 'update_reminder') {
      const row = await updateReminder(userId, id, {
        title: input['title'], notes: input['notes'], date: input['date'], time: input['time'],
      });
      return `Updated. ${line(row)}`;
    }
    if (name === 'delete_reminder') {
      const { deleted } = await deleteReminder(userId, id);
      return deleted ? 'Deleted.' : 'Error: reminder not found. Call list_reminders for valid ids.';
    }
    return `Unknown tool: ${name}`;
  } catch (err) {
    if (err instanceof ReminderError) return `Error: ${err.message}`;
    throw err;
  }
}
