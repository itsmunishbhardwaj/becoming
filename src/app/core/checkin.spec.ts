import { describe, it, expect } from 'vitest';
import { dayKey, shift, daysBetween, questionFor, statsFor, coachKpis } from './checkin';

const today = '2026-12-31';

describe('dayKey', () => {
  it('keeps the local calendar day, not the UTC one', () => {
    // 00:30 on the 31st in India is still the 30th in UTC.
    const late = new Date(2026, 11, 31, 0, 30);
    expect(dayKey(late)).toBe('2026-12-31');
  });

  it('pads a single-digit month and day', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('shift', () => {
  it('walks back across a month boundary', () => {
    expect(shift('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('walks forward across a leap day', () => {
    expect(shift('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('daysBetween', () => {
  it('counts whole days', () => {
    expect(daysBetween('2026-12-24', '2026-12-31')).toBe(7);
  });

  it('goes negative when the second day is earlier', () => {
    expect(daysBetween('2026-12-31', '2026-12-24')).toBe(-7);
  });
});

describe('questionFor', () => {
  const prompts = ['Where were you seen this week?', 'What did you avoid?', 'Who did you help?'];

  it('is empty when the coach has written nothing', () => {
    expect(questionFor([], today)).toBe('');
  });

  it('gives the same question all day', () => {
    expect(questionFor(prompts, today)).toBe(questionFor(prompts, today));
  });

  it('moves on to another question the next day', () => {
    const days = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
    const asked = days.map((d) => questionFor(prompts, d));
    expect(new Set(asked).size).toBeGreaterThan(1);
  });

  it('ignores blank entries in the coach list', () => {
    expect(questionFor(['  ', ''], today)).toBe('');
  });
});

describe('statsFor', () => {
  const joinedLongAgo = '2026-11-01';

  it('counts a week of answers', () => {
    const dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
    const s = statsFor(dates, today, joinedLongAgo);
    expect(s.done7).toBe(7);
    expect(s.expected7).toBe(7);
    expect(s.rate).toBe(100);
    expect(s.streak).toBe(7);
    expect(s.activeThisWeek).toBe(true);
  });

  it('keeps a streak alive while today is still open', () => {
    const s = statsFor(['2026-12-29', '2026-12-30'], today, joinedLongAgo);
    expect(s.streak).toBe(2);
    expect(s.last).toBe('2026-12-30');
  });

  it('breaks a streak once a whole day has gone by', () => {
    const s = statsFor(['2026-12-28', '2026-12-29'], today, joinedLongAgo);
    expect(s.streak).toBe(0);
    expect(s.last).toBe('2026-12-29');
  });

  it('expects nothing from a client who joined today', () => {
    const s = statsFor([], today, today);
    expect(s.expected7).toBe(1);
    expect(s.rate).toBe(0);
    expect(s.activeThisWeek).toBe(false);
  });

  it('expects only the days since a client joined', () => {
    const s = statsFor(['2026-12-30', '2026-12-31'], today, '2026-12-30');
    expect(s.expected7).toBe(2);
    expect(s.rate).toBe(100);
  });

  it('handles a client with no answers at all', () => {
    const s = statsFor([], today, joinedLongAgo);
    expect(s).toMatchObject({ done7: 0, expected7: 7, rate: 0, streak: 0, last: null });
  });
});

describe('coachKpis', () => {
  it('is all zeroes with no clients', () => {
    expect(coachKpis([], today)).toEqual({
      clients: 0,
      weeklyActive: 0,
      checkinRate: 0,
      quiet: 0,
      bestStreak: 0,
    });
  });

  it('separates the active from the quiet', () => {
    const people = [
      { client_id: 'a', name: 'Maya', joined: '2026-11-01', dates: ['2026-12-30', '2026-12-31'] },
      { client_id: 'b', name: 'Priya', joined: '2026-11-01', dates: ['2026-12-20'] },
      { client_id: 'c', name: 'Tom', joined: '2026-11-01', dates: [] },
    ];
    const k = coachKpis(people, today);
    expect(k.clients).toBe(3);
    expect(k.weeklyActive).toBe(33);
    expect(k.quiet).toBe(2);
    expect(k.bestStreak).toBe(2);
    // Maya answered twice this week, Priya's only answer was eleven days ago,
    // and Tom has never answered: two answers against twenty-one expected days.
    expect(k.checkinRate).toBe(Math.round((2 / 21) * 100));
  });

  it('does not call a client quiet on the day they join', () => {
    const people = [{ client_id: 'a', name: 'New', joined: today, dates: [] }];
    expect(coachKpis(people, today).quiet).toBe(0);
  });
});
