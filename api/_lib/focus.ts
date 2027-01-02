// The Ulysses contract — one thing at a time.
//
// Munish, 2 Jan 2027 (voice note): "everybody has like 10 things to do at a time
// and at the end of the year you don't get anything done. So let's divide goals
// such that the user is focused on one thing — depending upon the default rule
// for that one thing is three months ... if there's a deadline they already have
// and know, that deadline wins ... if they set a deadline, come up with a logical
// deadline based upon their context."
//
// Two rules, and both are enforced here rather than only asked for in the prompt:
//
//   1. Every goal lands on a date. A date the user names wins, untouched. With no
//      date, the goal lands three months out: a quarter is long enough to finish
//      something and short enough that the finish line stays visible.
//   2. One goal is in focus at a time: of the running goals, the one whose finish
//      line comes first. The rest are parked on purpose, not forgotten. Adding a
//      goal never steals focus from the thing already running.
//
// src/app/core/focus.ts mirrors the default date and the focus pick for the UI.
// The server is what enforces it: create_goal writes the default date, and
// list_goals reports the focus on every turn.

export const FOCUS_MONTHS = 3;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** `2027-01-02` + 3 months = `2027-04-02`. The 31st clamps to the month's last day. */
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The default finish line: three months from today. */
export function defaultEndDate(today: string): string {
  return addMonthsISO(today, FOCUS_MONTHS);
}

export interface ResolvedDeadline {
  endDate: string;
  source: 'user' | 'default';
}

/** A deadline the user gave wins as-is; without one, three months from today. */
export function resolveDeadline(userEndDate: unknown, today: string): ResolvedDeadline {
  if (isISODate(userEndDate)) return { endDate: userEndDate, source: 'user' };
  return { endDate: defaultEndDate(today), source: 'default' };
}

/** Whole days from today to the end date; negative once it has passed, null with no date. */
export function daysLeft(endDate: string | null | undefined, today: string): number | null {
  if (!isISODate(endDate) || !isISODate(today)) return null;
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** The goal fields the focus rule reads. Works on rows from the goals table. */
export interface FocusGoal {
  id: string;
  name?: string | null;
  state?: string | null;
  end_date?: string | null;
  created_at?: string | null;
}

export interface FocusPick<T extends FocusGoal> {
  /** The one goal in focus: soonest finish line among the running goals. */
  focus: T | null;
  /** Running goals that are not the focus. Waiting, not missed. */
  parked: T[];
  /** Running goals with no finish line, which cannot hold the focus yet. */
  needsFinishLine: T[];
}

export function pickFocus<T extends FocusGoal>(goals: readonly T[]): FocusPick<T> {
  const running = goals.filter((g) => (g.state ?? 'active') === 'active');
  const dated = running
    .filter((g) => isISODate(g.end_date))
    .sort((a, b) => {
      const byDate = String(a.end_date).localeCompare(String(b.end_date));
      if (byDate !== 0) return byDate;
      return String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
    });
  const focus = dated[0] ?? null;
  return {
    focus,
    parked: running.filter((g) => g !== focus),
    needsFinishLine: running.filter((g) => !isISODate(g.end_date)),
  };
}

/** One line about one goal, e.g. `"Claude cert" — 25 days left (ends 2027-01-27).` */
export function focusLine(goal: FocusGoal, today: string): string {
  const name = goal.name || goal.id;
  const left = daysLeft(goal.end_date, today);
  if (left === null) return `"${name}" has no finish line yet.`;
  if (left < 0) return `"${name}" passed its date ${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'} ago.`;
  if (left === 0) return `"${name}" lands today.`;
  return `"${name}" — ${left} day${left === 1 ? '' : 's'} left (ends ${goal.end_date}).`;
}

/** The focus, the parked goals and anything still missing a date, in one line. */
export function focusSummary(goals: readonly FocusGoal[], today: string): string {
  const { focus, parked, needsFinishLine } = pickFocus(goals);
  if (!focus) {
    if (needsFinishLine.length) {
      return 'No focus yet: no running goal has a finish line. Ask for one, or offer three months from today.';
    }
    return 'No running goals.';
  }
  const parts = [`Focus: ${focusLine(focus, today)}`];
  if (parked.length) {
    parts.push(`Parked until it lands: ${parked.map((g) => `"${g.name || g.id}"`).join(', ')}.`);
  }
  if (needsFinishLine.length) {
    parts.push(`No finish line: ${needsFinishLine.map((g) => `"${g.name || g.id}"`).join(', ')}.`);
  }
  return parts.join(' ');
}

/**
 * The philosophy as Coach Carter is told it. Kept short on purpose: the model's
 * input budget is the tightest constraint in this app (see persona.ts).
 */
export const FOCUS_PROMPT = `
One thing at a time — the Ulysses contract:
- Everyone carries ten things at once and finishes none of them by December. Becoming runs one focus at a time: the running goal whose finish line comes first. The rest are parked on purpose. When they want to add or chase a second thing, name the current focus and ask what gives way. Never shame a parked goal; it is waiting, not missed.
- Every goal lands on a date. A deadline they already have wins — an exam on the 27th, a trip, a review. Use their date exactly and do not move it.
- No deadline: the goal lands three months from today. create_goal does that for you; say it in one line ("Lands 2 April, three months out") and carry on.
- When they do set their own deadline, help them land on a realistic one from what you know, in a line or two of reasoning, not a Socratic interrogation: "Three sessions a week from now puts you mid-February; six weeks is honest." One question at most, and only when their context truly cannot settle it.
- Burning the boats means removing options, not adding pressure. When it gets hard, the first answer is not a new date; if they want to move it, they say so and you move it.`;
