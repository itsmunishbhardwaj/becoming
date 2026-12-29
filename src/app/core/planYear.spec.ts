import { describe, it, expect } from 'vitest';
import {
  goalStartsOn, goalPlanYear, isPlanned, isLive, daysBetween, withStartMonth, startMonthIndex,
} from './planYear';
import type { Goal } from './types';

function goal(partial: Partial<Goal>): Goal {
  return {
    id: 'g', name: 'Therapy', cat: 'health', type: 'tracker', state: 'planned',
    baseline: null, target: null, endDate: '2027-12-31', currentRound: 1,
    createdAt: '2026-12-11', ambition: '', howWeGetThere: '',
    rounds: [{ n: 1, targetValue: null, startDate: '2027-02-01', endDate: '2027-12-31' }],
    indicators: { right: [], wrong: [], stall: [] },
    ...partial,
  };
}

describe('goalStartsOn', () => {
  it('uses the earliest round start', () => {
    expect(goalStartsOn(goal({
      rounds: [
        { n: 2, targetValue: null, startDate: '2027-06-01', endDate: '2027-12-31' },
        { n: 1, targetValue: null, startDate: '2027-02-01', endDate: '2027-05-31' },
      ],
    }))).toBe('2027-02-01');
  });
  it('falls back to the creation day when there are no rounds', () => {
    expect(goalStartsOn(goal({ rounds: [] }))).toBe('2026-12-11');
  });
});

describe('goalPlanYear', () => {
  it('is the year the goal starts in', () => {
    expect(goalPlanYear(goal({}))).toBe(2027);
  });
});

describe('isPlanned', () => {
  it('is true before the start day', () => {
    expect(isPlanned(goal({}), '2026-12-11')).toBe(true);
  });
  it('is false on the start day, even before the state flips', () => {
    expect(isPlanned(goal({}), '2027-02-01')).toBe(false);
    expect(isLive(goal({}), '2027-02-01')).toBe(true);
  });
  it('is false once the goal is active', () => {
    expect(isPlanned(goal({ state: 'active' }), '2026-12-11')).toBe(false);
  });
});

describe('daysBetween', () => {
  it('counts whole days forward and backward', () => {
    expect(daysBetween('2026-12-11', '2027-01-01')).toBe(21);
    expect(daysBetween('2027-01-01', '2026-12-11')).toBe(-21);
  });
});

describe('withStartMonth', () => {
  it('moves the start to the first of the chosen month', () => {
    const next = withStartMonth(goal({}), 2027, 1);
    expect(next.rounds[0].startDate).toBe('2027-02-01');
    expect(startMonthIndex(next)).toBe(1);
  });
  it('keeps the end date after the new start', () => {
    const next = withStartMonth(goal({ endDate: '2027-03-31', rounds: [{ n: 1, targetValue: null, startDate: '2027-02-01', endDate: '2027-03-31' }] }), 2027, 8);
    expect(next.rounds[0].startDate).toBe('2027-09-01');
    expect(next.endDate).toBe('2027-12-31');
  });
});
