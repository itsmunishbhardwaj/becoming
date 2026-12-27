import { describe, it, expect } from 'vitest';
import { lessonUnlock, programUnlock, nextOpenLesson, moduleUnlocked, opensLabel } from './drip';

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

  it('treats a missing module as missing, not open', () => {
    expect(lessonUnlock(open, null, base).unlocked).toBe(false);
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
