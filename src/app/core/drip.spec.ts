import { describe, it, expect } from 'vitest';
import { lessonUnlock, programUnlock, nextOpenLesson, moduleUnlocked, opensLabel, weekOpenDay } from './drip';

const joined = new Date('2026-12-01T09:00:00Z');
const now = new Date('2026-12-08T09:00:00Z'); // seven days later
const base = { joinedAt: joined, progress: {}, isCoach: false, now };

const open = { id: 'l1', module_id: 'm1' };
const m1 = { id: 'm1', unlocks_week: 1 };
const m3 = { id: 'm3', unlocks_week: 3 };

describe('lessonUnlock', () => {
  it('opens a lesson with no rule at all', () => {
    expect(lessonUnlock(open, m1, base).unlocked).toBe(true);
  });

  it('opens the first module on the day the client joins', () => {
    expect(lessonUnlock(open, m1, base).unlocked).toBe(true);
  });

  it('holds a week-three module until two weeks have passed', () => {
    const state = lessonUnlock(open, m3, base);
    expect(state.unlocked).toBe(false);
    expect(state.reason).toBe('week');
    expect(state.daysToWait).toBe(7);
  });

  it('opens the same module once the days have passed', () => {
    const later = { ...base, now: new Date('2026-12-15T09:00:00Z') };
    expect(lessonUnlock(open, m3, later).unlocked).toBe(true);
  });

  it('holds a day-gated lesson until its day', () => {
    const lesson = { id: 'l2', module_id: 'm1', unlocks_day: 10 };
    const state = lessonUnlock(lesson, m1, base);
    expect(state.unlocked).toBe(false);
    expect(state.reason).toBe('day');
    expect(state.daysToWait).toBe(3);
  });

  it('lets a day gate beat the module week', () => {
    const lesson = { id: 'l3', module_id: 'm3', unlocks_day: 1 };
    const state = lessonUnlock(lesson, m3, base);
    expect(state.unlocked).toBe(true);
    expect(state.reason).toBe('day');
  });

  it('keeps a milestone lesson shut until the lesson before it is done', () => {
    const lesson = { id: 'l4', module_id: 'm1', unlocks_after_lesson: 'l1' };
    expect(lessonUnlock(lesson, m1, base).unlocked).toBe(false);
    const done = { ...base, progress: { l1: 100 } };
    const state = lessonUnlock(lesson, m1, done);
    expect(state.unlocked).toBe(true);
    expect(state.reason).toBe('milestone_met');
  });

  it('never gates the coach looking at their own program', () => {
    const state = lessonUnlock(open, m3, { ...base, isCoach: true });
    expect(state.unlocked).toBe(true);
    expect(state.reason).toBe('coach');
  });

  it('opens a lesson whose module row is missing: there is no week rule to apply', () => {
    expect(lessonUnlock(open, null, base).unlocked).toBe(true);
    expect(lessonUnlock(open, null, base).reason).toBe('open');
  });

  it('opens a module with no week set, and one set to week 1', () => {
    expect(lessonUnlock(open, { id: 'm0', unlocks_week: null }, base).unlocked).toBe(true);
    expect(lessonUnlock(open, { id: 'm0', unlocks_week: 1 }, base).unlocked).toBe(true);
  });
});

describe('the week rule, as the database works it out', () => {
  // week -> the day it opens, counted from the day the client joined.
  // Migration 044's week_open_day() must return the same numbers.
  const table: [number, number][] = [
    [1, 0],
    [2, 7],
    [3, 14],
    [5, 28],
    [7, 42],
    [9, 56],
  ];

  for (const [week, day] of table) {
    it(`opens week ${week} on day ${day}`, () => {
      expect(weekOpenDay(week)).toBe(day);
      const at = new Date(joined.getTime() + day * 86_400_000);
      const justBefore = { ...base, now: new Date(at.getTime() - 1000) };
      const justAfter = { ...base, now: at };
      const m = { id: 'mw', unlocks_week: week };
      if (day === 0) {
        expect(lessonUnlock(open, m, base).unlocked).toBe(true);
      } else {
        expect(lessonUnlock(open, m, justBefore).unlocked).toBe(false);
        expect(lessonUnlock(open, m, justAfter).unlocked).toBe(true);
      }
    });
  }

  it('says what a fresh client sees on day one, day eight and day fifteen', () => {
    const modules = [
      { id: 'w1', unlocks_week: 1 },
      { id: 'w3', unlocks_week: 3 },
      { id: 'w5', unlocks_week: 5 },
    ];
    const lessons = [
      { id: 'a', module_id: 'w1' },
      { id: 'b', module_id: 'w3' },
      { id: 'c', module_id: 'w5' },
    ];
    const day = (n: number) => ({ ...base, now: new Date(joined.getTime() + n * 86_400_000) });

    const one = programUnlock(lessons, modules, day(0));
    expect([one['a'].unlocked, one['b'].unlocked, one['c'].unlocked]).toEqual([true, false, false]);
    expect(one['b'].daysToWait).toBe(14);

    const eight = programUnlock(lessons, modules, day(8));
    expect([eight['a'].unlocked, eight['b'].unlocked, eight['c'].unlocked]).toEqual([true, false, false]);
    expect(eight['b'].daysToWait).toBe(6);

    const fifteen = programUnlock(lessons, modules, day(15));
    expect([fifteen['a'].unlocked, fifteen['b'].unlocked, fifteen['c'].unlocked]).toEqual([true, true, false]);
    expect(fifteen['c'].daysToWait).toBe(13);
  });
});

describe('programUnlock and the map', () => {
  const lessons = [
    { id: 'l1', module_id: 'm1' },
    { id: 'l2', module_id: 'm3' },
  ];
  const modules = [m1, m3];

  it('answers for every lesson', () => {
    const states = programUnlock(lessons, modules, base);
    expect(states['l1'].unlocked).toBe(true);
    expect(states['l2'].unlocked).toBe(false);
  });

  it('calls a module open when any of its lessons is', () => {
    const states = programUnlock(lessons, modules, base);
    expect(moduleUnlocked('m1', states, lessons)).toBe(true);
    expect(moduleUnlocked('m3', states, lessons)).toBe(false);
  });

  it('offers the first open lesson that is not finished', () => {
    expect(nextOpenLesson(lessons, modules, base)?.id).toBe('l1');
    const finished = { ...base, progress: { l1: 100 } };
    expect(nextOpenLesson(lessons, modules, finished)?.id).toBe('l1');
  });

  it('says when a locked module opens, in words', () => {
    const states = programUnlock(lessons, modules, base);
    const state = states['l2'];
    const line = opensLabel({ at: state.unlocksAt, afterLessonId: state.afterLessonId, days: state.daysToWait });
    expect(line).toBe('Opens in 7 days');
  });

  it('names the lesson a milestone waits on', () => {
    const line = opensLabel({ at: null, afterLessonId: 'l1', days: null }, 'The one move');
    expect(line).toBe('Opens after "The one move"');
  });
});
