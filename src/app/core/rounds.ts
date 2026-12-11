import { goalStartsOn } from './planYear';
import type { Goal, Round } from './types';

export function computeCurrentRound(goal: Goal, today: string): number {
  const rounds = goal.rounds || [];
  if (rounds.length === 0) return 1;
  for (const r of rounds) {
    if (today >= r.startDate && today <= r.endDate) return r.n;
  }
  const first = rounds[0];
  if (today < first.startDate) return first.n;
  return rounds[rounds.length - 1].n;
}

export function advanceGoal(goal: Goal, today: string): { goal: Goal; changed: boolean } {
  // A goal written down for a later date wakes up on its start day.
  const due = goal.state === 'planned' && today >= goalStartsOn(goal);
  const current = due ? { ...goal, state: 'active' as const } : goal;
  const next = computeCurrentRound(current, today);
  if (!due && next <= current.currentRound) return { goal, changed: false };
  return {
    goal: { ...current, currentRound: Math.max(next, current.currentRound) },
    changed: true,
  };
}
