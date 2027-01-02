import { describe, it, expect } from 'vitest';
import {
  addMonthsISO,
  defaultEndDate,
  daysLeft,
  focusLine,
  focusSummary,
  pickFocus,
  resolveDeadline,
} from './focus.js';

describe('the three-month default', () => {
  it('lands three months out', () => {
    expect(defaultEndDate('2027-01-02')).toBe('2027-04-02');
    expect(defaultEndDate('2027-11-15')).toBe('2028-02-15');
  });

  it('clamps a 31st to the shorter month', () => {
    expect(addMonthsISO('2027-01-31', 3)).toBe('2027-04-30');
    expect(addMonthsISO('2027-05-31', 9)).toBe('2028-02-29');
  });

  it('leaves a deadline the user gave alone', () => {
    expect(resolveDeadline('2027-01-27', '2027-01-02')).toEqual({ endDate: '2027-01-27', source: 'user' });
    expect(resolveDeadline(undefined, '2027-01-02')).toEqual({ endDate: '2027-04-02', source: 'default' });
    expect(resolveDeadline('', '2027-01-02')).toEqual({ endDate: '2027-04-02', source: 'default' });
  });

  it('ignores a date that is not a real day', () => {
    expect(resolveDeadline('2027-02-30', '2027-01-02').source).toBe('default');
    expect(resolveDeadline('next spring', '2027-01-02').source).toBe('default');
  });
});

describe('daysLeft', () => {
  it('counts forward and backward from today', () => {
    expect(daysLeft('2027-01-27', '2027-01-02')).toBe(25);
    expect(daysLeft('2027-01-02', '2027-01-02')).toBe(0);
    expect(daysLeft('2026-12-30', '2027-01-02')).toBe(-3);
    expect(daysLeft(null, '2027-01-02')).toBeNull();
  });
});

describe('pickFocus', () => {
  const goals = [
    { id: 'job', name: 'New job', state: 'active', end_date: '2027-02-28', created_at: '2026-12-29' },
    { id: 'cert', name: 'Claude cert', state: 'active', end_date: '2027-01-27', created_at: '2026-12-30' },
    { id: 'body', name: 'Body', state: 'active', end_date: '2027-03-31', created_at: '2026-12-29' },
    { id: 'therapy', name: 'Therapy', state: 'dormant', end_date: '2027-01-10', created_at: '2026-12-29' },
  ];

  it('puts the soonest finish line in focus and parks the rest', () => {
    const pick = pickFocus(goals);
    expect(pick.focus?.id).toBe('cert');
    expect(pick.parked.map((g) => g.id)).toEqual(['job', 'body']);
  });

  it('never lets a dormant goal take the focus', () => {
    expect(pickFocus(goals).focus?.id).not.toBe('therapy');
  });

  it('adding a goal does not steal focus from the one already running', () => {
    const added = [...goals, { id: 'new', name: 'Something new', state: 'active', end_date: '2027-04-02', created_at: '2027-01-02' }];
    expect(pickFocus(added).focus?.id).toBe('cert');
  });

  it('a goal with no date cannot hold the focus and is named as needing one', () => {
    const undated = [{ id: 'x', name: 'Someday', state: 'active', end_date: null, created_at: '2027-01-02' }];
    const pick = pickFocus(undated);
    expect(pick.focus).toBeNull();
    expect(pick.needsFinishLine.map((g) => g.id)).toEqual(['x']);
  });
});

describe('the line the coach reads', () => {
  it('states the focus and the parked goals', () => {
    const summary = focusSummary(
      [
        { id: 'cert', name: 'Claude cert', state: 'active', end_date: '2027-01-27' },
        { id: 'job', name: 'New job', state: 'active', end_date: '2027-02-28' },
      ],
      '2027-01-02',
    );
    expect(summary).toContain('Focus: "Claude cert" — 25 days left (ends 2027-01-27).');
    expect(summary).toContain('Parked until it lands: "New job".');
  });

  it('says so plainly when there is nothing running', () => {
    expect(focusSummary([], '2027-01-02')).toBe('No running goals.');
  });

  it('speaks about one goal without guilt when its date has passed', () => {
    expect(focusLine({ id: 'a', name: 'A', end_date: '2026-12-30' }, '2027-01-02')).toContain('passed its date 3 days ago');
  });
});
