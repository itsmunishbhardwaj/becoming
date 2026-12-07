import { todayLocalISO, addDaysLocalISO } from '../core/date';
import type { Goal, Log, LogEvent } from '../core/types';

/**
 * Local-dev demo mode (`?demo=1` on `ng serve`) so the calendar UI can be
 * previewed and screenshotted without signing in. Hard-gated to localhost:
 * it can never activate on a deployed origin.
 */
export const DEMO_MODE =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
  new URLSearchParams(window.location.search).has('demo');

function demoGoal(partial: Partial<Goal> & { id: string; name: string; cat: string }): Goal {
  return {
    type: 'habit',
    state: 'active',
    baseline: null,
    target: null,
    endDate: null,
    currentRound: 1,
    createdAt: '2026-01-01',
    ambition: '',
    rounds: [{ n: 1, targetValue: null, startDate: '2026-01-01', endDate: '2026-12-31' }],
    howWeGetThere: '',
    indicators: { right: [], wrong: [], stall: [] },
    goalTime: null,
    ...partial,
  };
}

export const DEMO_GOALS: Goal[] = [
  demoGoal({ id: 'demo-gym', name: 'Gym', cat: 'health', goalTime: '07:00' }),
  demoGoal({ id: 'demo-deep', name: 'Deep work', cat: 'career', goalTime: '09:30' }),
  demoGoal({ id: 'demo-read', name: 'Read 20 pages', cat: 'reading', goalTime: 'allday' }),
  demoGoal({ id: 'demo-meditate', name: 'Meditate', cat: 'creativity' }),
  demoGoal({ id: 'demo-vision', name: 'Work for myself, strong body, present family', cat: 'career' }),
  demoGoal({ id: 'demo-year', name: 'Ship the side project to 100 users', cat: 'career', level: 'year', parentGoalId: 'demo-vision' }),
  demoGoal({ id: 'demo-month', name: 'Close the beta in March', cat: 'career', level: 'month', parentGoalId: 'demo-year' }),
  demoGoal({ id: 'demo-lever', name: 'No phone before deep work', cat: 'career', level: 'constraint', parentGoalId: 'demo-deep' }),
];
DEMO_GOALS.find((g) => g.id === 'demo-vision')!.level = 'vision';
DEMO_GOALS.find((g) => g.id === 'demo-deep')!.level = 'lever';
DEMO_GOALS.find((g) => g.id === 'demo-deep')!.parentGoalId = 'demo-month';
DEMO_GOALS.find((g) => g.id === 'demo-gym')!.level = 'lever';

/** Deterministic hash so the demo calendar looks the same on every load. */
function seedOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function demoEventsFor(date: string): LogEvent[] {
  const out: LogEvent[] = [];
  const dow = new Date(date + 'T00:00:00').getDay();
  const weekday = dow >= 1 && dow <= 5;
  const h = seedOf(date);
  if (h % 100 < 65) out.push({ verb: 'session', goalId: 'demo-gym', time: '07:00', durationMin: 60 });
  if (weekday && (h >> 3) % 100 < 70) out.push({ verb: 'session', goalId: 'demo-deep', time: '09:30', durationMin: 120 });
  if ((h >> 5) % 100 < 55) out.push({ verb: 'done', goalId: 'demo-read' });
  if ((h >> 7) % 100 < 40) out.push({ verb: 'session', goalId: 'demo-meditate', time: '21:30', durationMin: 15 });
  return out;
}

/** Mutable in-memory logs so demo marking works during a session. */
const demoStore = new Map<string, Log>();

export function demoReadLog(date: string): Log {
  const existing = demoStore.get(date);
  if (existing) return existing;
  return { date, events: demoEventsFor(date), notes: {} };
}

export function demoReadLogsInRange(from: string, to: string): Log[] {
  const out: Log[] = [];
  let cur = from;
  while (cur <= to) {
    const log = demoReadLog(cur);
    if (log.events.length > 0 || Object.keys(log.notes).length > 0) out.push(log);
    cur = addDaysLocalISO(cur, 1);
  }
  return out;
}

export function demoAppendLog(date: string, event: LogEvent): void {
  const log = demoStore.get(date) ?? demoReadLog(date);
  const next: Log = { ...log, events: [...log.events, event] };
  demoStore.set(date, next);
}

export function demoSaveNote(date: string, goalId: string, value: string): void {
  const log = demoStore.get(date) ?? demoReadLog(date);
  const notes = { ...log.notes };
  if (value) notes[goalId] = value; else delete notes[goalId];
  demoStore.set(date, { ...log, notes });
}

export function demoDeleteLogEvent(date: string, event: LogEvent): void {
  const log = demoStore.get(date) ?? demoReadLog(date);
  const idx = log.events.indexOf(event);
  const events = idx >= 0
    ? log.events.filter((_, i) => i !== idx)
    : log.events.filter((e) => e !== event);
  demoStore.set(date, { ...log, events });
}

/** Seed "today" with a couple of events so the day/week views show content. */
export function demoSeedToday(): void {
  const today = todayLocalISO();
  if (!demoStore.has(today)) {
    demoStore.set(today, { date: today, events: demoEventsFor(today), notes: {} });
  }
}

/** Demo journal entries: one for today, one for yesterday. */
export function demoListJournal(from?: string, to?: string): import('../core/types').JournalEntry[] {
  const today = todayLocalISO();
  const yesterday = addDaysLocalISO(today, -1);
  const all: import('../core/types').JournalEntry[] = [
    {
      id: 'demo-j1',
      date: today,
      text: 'Solid morning. Gym before work and the deep work block actually held.',
      prompt: 'highlight',
      goalIds: ['demo-gym'],
      createdAt: `${today}T08:30:00`,
      editedAt: null,
    },
    {
      id: 'demo-j2',
      date: yesterday,
      text: 'Slow day. Skipped reading, watched a movie instead. No regrets.',
      prompt: null,
      goalIds: [],
      createdAt: `${yesterday}T21:10:00`,
      editedAt: null,
    },
  ];
  return all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to));
}
