import { describe, it, expect } from 'vitest';
import { addMonthsISO, deadlineLine, defaultEndDate, daysLeft, pickFocus } from './focus';

describe('the three-month default (client mirror of api/_lib/focus.ts)', () => {
  it('lands three months out and clamps short months', () => {
    expect(defaultEndDate('2027-01-02')).toBe('2027-04-02');
    expect(addMonthsISO('2027-01-31', 3)).toBe('2027-04-30');
    expect(addMonthsISO('2027-11-15', 3)).toBe('2028-02-15');
  });

  it('counts days to the finish line', () => {
    expect(daysLeft('2027-01-27', '2027-01-02')).toBe(25);
    expect(daysLeft(null, '2027-01-02')).toBeNull();
  });

  it('reads a finish line without counting what is owed', () => {
    expect(deadlineLine('2027-01-27', '2027-01-02')).toBe('25 days left');
    expect(deadlineLine('2027-01-03', '2027-01-02')).toBe('1 day left');
    expect(deadlineLine('2027-01-02', '2027-01-02')).toBe('lands today');
    expect(deadlineLine('2026-12-30', '2027-01-02')).toBe('');
    expect(deadlineLine(null, '2027-01-02')).toBe('');
  });
});

describe('pickFocus (client mirror)', () => {
  const goals = [
    { id: 'job', name: 'New job', state: 'active', endDate: '2027-02-28', createdAt: '2026-12-29' },
    { id: 'cert', name: 'Claude cert', state: 'active', endDate: '2027-01-27', createdAt: '2026-12-30' },
    { id: 'body', name: 'Body', state: 'active', endDate: '2027-03-31', createdAt: '2026-12-29' },
    { id: 'therapy', name: 'Therapy', state: 'dormant', endDate: '2027-01-10', createdAt: '2026-12-29' },
  ];

  it('picks the soonest running finish line and parks the rest', () => {
    const pick = pickFocus(goals);
    expect(pick.focus?.id).toBe('cert');
    expect(pick.parked.map((g) => g.id)).toEqual(['job', 'body']);
  });

  it('never lets a dormant goal hold the focus', () => {
    expect(pickFocus(goals).focus?.id).not.toBe('therapy');
  });
});
