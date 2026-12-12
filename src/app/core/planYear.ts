import type { Goal } from './types';

export const PLAN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * The day a goal begins: the earliest round start, or the day it was written
 * down when it has no rounds. No extra column is needed for this — the first
 * round already carries the start date.
 */
export function goalStartsOn(goal: Goal): string {
  const starts = (goal.rounds || []).map((r) => r.startDate).filter(Boolean).sort();
  if (starts.length > 0) return starts[0];
  return (goal.createdAt || '').slice(0, 10);
}

/** The calendar year a goal belongs to when you plan a year: the year it starts in. */
export function goalPlanYear(goal: Goal): number {
  const year = Number(goalStartsOn(goal).slice(0, 4));
  return Number.isFinite(year) && year > 1970 ? year : new Date().getFullYear();
}

/** Written down, not running yet. */
export function isPlanned(goal: Goal, todayISO: string): boolean {
  return goal.state === 'planned' && todayISO < goalStartsOn(goal);
}

/** A goal that is part of the live plan right now (started, or already due). */
export function isLive(goal: Goal, todayISO: string): boolean {
  return !isPlanned(goal, todayISO);
}

/** Whole days from one ISO day to another (positive when `to` is later). */
export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(`${fromISO}T00:00:00Z`);
  const b = Date.parse(`${toISO}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function nextYearOf(todayISO: string): number {
  return Number(todayISO.slice(0, 4)) + 1;
}

/** Month index (0-11) a goal starts in. */
export function startMonthIndex(goal: Goal): number {
  const m = Number(goalStartsOn(goal).slice(5, 7)) - 1;
  return Number.isFinite(m) && m >= 0 && m <= 11 ? m : 0;
}

/**
 * Move a goal's start to the first of `monthIdx` in `year`, keeping the end
 * date after it. Used while a goal is still planned.
 */
export function withStartMonth(goal: Goal, year: number, monthIdx: number): Goal {
  const pad = (n: number) => String(n).padStart(2, '0');
  const start = `${year}-${pad(monthIdx + 1)}-01`;
  const fallbackEnd = `${year}-12-31`;
  const end = goal.endDate && goal.endDate >= start ? goal.endDate : fallbackEnd;
  const rounds = (goal.rounds || []).map((r, i) => (
    i === 0
      ? { ...r, startDate: start, endDate: r.endDate < start ? end : r.endDate }
      : { ...r, startDate: r.startDate < start ? start : r.startDate, endDate: r.endDate < start ? end : r.endDate }
  ));
  return { ...goal, endDate: end, rounds: rounds.length > 0 ? rounds : [{ n: 1, targetValue: null, startDate: start, endDate: end }] };
}
