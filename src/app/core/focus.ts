// The Ulysses contract, on the client: one thing at a time, on a finish line.
//
// The rule and its reasoning live in api/_lib/focus.ts, which is what enforces
// it: the coach writes the three-month default when a goal has no date of its
// own, and reports the focus on every turn. This file mirrors the same two rules
// for display, so the screen and the coach never disagree about which goal is
// the one thing.
//
//   1. Every goal lands on a date: the user's own if they gave one, otherwise
//      three months out.
//   2. The focus is the running goal whose finish line comes first. The rest are
//      parked on purpose, not forgotten.

import { todayLocalISO } from './date';

export const FOCUS_MONTHS = 3;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `2027-01-02` + 3 months = `2027-04-02`. The 31st clamps to the month's last day. */
export function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The default finish line: three months from today. */
export function defaultEndDate(today: string = todayLocalISO()): string {
  return addMonthsISO(today, FOCUS_MONTHS);
}

/** Whole days from today to the end date; negative once it has passed, null with no date. */
export function daysLeft(endDate: string | null | undefined, today: string = todayLocalISO()): number | null {
  if (!endDate || !ISO_DATE.test(endDate) || !ISO_DATE.test(today)) return null;
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export interface FocusGoal {
  id: string;
  name: string;
  state?: string | null;
  endDate?: string | null;
  createdAt?: string | null;
}

export interface FocusPick<T extends FocusGoal> {
  focus: T | null;
  parked: T[];
  needsFinishLine: T[];
}

export function pickFocus<T extends FocusGoal>(goals: readonly T[]): FocusPick<T> {
  const running = goals.filter((g) => (g.state ?? 'active') === 'active');
  const dated = running
    .filter((g) => !!g.endDate && ISO_DATE.test(g.endDate))
    .sort((a, b) => {
      const byDate = String(a.endDate).localeCompare(String(b.endDate));
      if (byDate !== 0) return byDate;
      return String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
    });
  const focus = dated[0] ?? null;
  return {
    focus,
    parked: running.filter((g) => g !== focus),
    needsFinishLine: running.filter((g) => !g.endDate || !ISO_DATE.test(g.endDate)),
  };
}

/**
 * How the finish line reads on a card: "lands today", "25 days left", or '' when
 * there is no date or it has passed. A passed date is not printed as "overdue":
 * the app states where a goal stands, it does not count what you owe.
 */
export function deadlineLine(endDate: string | null | undefined, today: string = todayLocalISO()): string {
  const left = daysLeft(endDate, today);
  if (left === null || left < 0) return '';
  if (left === 0) return 'lands today';
  return `${left} day${left === 1 ? '' : 's'} left`;
}
