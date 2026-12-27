/**
 * Drip content, worked out the same way the database works it out.
 *
 * The coach's setting lives on their own rows: `coach_lessons.unlocks_day`
 * (days after a client joined), `coach_lessons.unlocks_after_lesson` (a
 * milestone: opens once that lesson is done) and `coach_modules.unlocks_week`
 * (the module's week, counted from the day the client joined). The database
 * refuses progress on a lesson that is not open (migration 037); this module is
 * what the screens draw, and it follows the same order of precedence so a
 * client never sees a locked lesson as open, or an open one as locked.
 */

export interface DripLesson {
  id: string;
  module_id: string;
  unlocks_day?: number | null;
  unlocks_after_lesson?: string | null;
}

export interface DripModule {
  id: string;
  unlocks_week?: number | null;
}

export type UnlockReason =
  | 'open'
  | 'coach'
  | 'day'
  | 'week'
  | 'milestone'
  | 'milestone_met'
  | 'missing'
  | 'signed_out'
  | 'not_a_client';

export interface UnlockState {
  unlocked: boolean;
  reason: UnlockReason;
  /** The day a day- or week-gated lesson opens. */
  unlocksAt: Date | null;
  /** The lesson a milestone gate waits on. */
  afterLessonId: string | null;
  /** Whole days still to wait, for "opens in 5 days". */
  daysToWait: number | null;
}

export interface UnlockContext {
  /** The day this client joined the coach's program. */
  joinedAt: Date | null;
  /** lesson id → percent, for the client. */
  progress: Record<string, number>;
  /** The coach looking at their own program is never gated. */
  isCoach: boolean;
  now?: Date;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * The day a module's week opens, counted from the day the client joined.
 *
 * Week 1 is the day someone joins, so the first module is open from the start;
 * week 3 is day 14, not day 21. The database works the same number out in
 * `week_open_day()` (migration 044), and `drip.spec.ts` pins both to the same
 * table so the two cannot drift apart.
 */
export function weekOpenDay(week: number | null | undefined): number {
  return Math.max((week ?? 1) - 1, 0) * 7;
}

function state(partial: Partial<UnlockState> & { unlocked: boolean; reason: UnlockReason }): UnlockState {
  return {
    unlocksAt: null,
    afterLessonId: null,
    daysToWait: null,
    ...partial,
  };
}

function daysUntil(at: Date, now: Date): number {
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.ceil(ms / DAY);
}

/**
 * Is this lesson open for this client?
 *
 * The order is the database's: the coach always sees everything; a lesson-level
 * day or milestone beats the module's week; the module's week beats nothing.
 *
 * The rule, in one place: the first module is open from the day someone joins;
 * a later module opens at the start of its week, so week 3 means day 14; a
 * lesson's own day N means day N; a milestone opens once the lesson before it
 * is done; nothing set means open.
 */
export function lessonUnlock(
  lesson: DripLesson,
  module: DripModule | null,
  ctx: UnlockContext,
): UnlockState {
  const now = ctx.now ?? new Date();
  if (!lesson) return state({ unlocked: false, reason: 'missing' });
  if (ctx.isCoach) return state({ unlocked: true, reason: 'coach' });

  const milestone = lesson.unlocks_after_lesson ?? null;
  if (milestone) {
    const done = (ctx.progress[milestone] ?? 0) >= 100;
    return state({
      unlocked: done,
      reason: done ? 'milestone_met' : 'milestone',
      afterLessonId: milestone,
    });
  }

  const day = lesson.unlocks_day;
  if (day !== null && day !== undefined) {
    const joined = ctx.joinedAt ?? now;
    const opensAt = new Date(joined.getTime() + Math.max(day, 0) * DAY);
    const open = now.getTime() >= opensAt.getTime();
    return state({
      unlocked: open,
      reason: 'day',
      unlocksAt: opensAt,
      daysToWait: open ? 0 : daysUntil(opensAt, now),
    });
  }

  // A module with no row, or no week set, has no week rule to apply: the lesson
  // is open. A lock is never invented from a row that is not there.
  const week = module?.unlocks_week ?? null;
  const weekDay = weekOpenDay(week);
  if (weekDay > 0) {
    const joined = ctx.joinedAt ?? now;
    const opensAt = new Date(joined.getTime() + weekDay * DAY);
    const open = now.getTime() >= opensAt.getTime();
    return state({
      unlocked: open,
      reason: 'week',
      unlocksAt: opensAt,
      daysToWait: open ? 0 : daysUntil(opensAt, now),
    });
  }

  return state({ unlocked: true, reason: 'open' });
}

/** Every lesson's state for a program, keyed by lesson id. */
export function programUnlock(
  lessons: DripLesson[],
  modules: DripModule[],
  ctx: UnlockContext,
): Record<string, UnlockState> {
  const byModule = new Map(modules.map((m) => [m.id, m]));
  const out: Record<string, UnlockState> = {};
  for (const lesson of lessons) {
    out[lesson.id] = lessonUnlock(lesson, byModule.get(lesson.module_id) ?? null, ctx);
  }
  return out;
}

/** The first lesson in program order that is open and not yet done. */
export function nextOpenLesson(
  lessons: DripLesson[],
  modules: DripModule[],
  ctx: UnlockContext,
): DripLesson | null {
  const states = programUnlock(lessons, modules, ctx);
  const order = new Map(modules.map((m, i) => [m.id, i]));
  const sorted = [...lessons].sort((a, b) => {
    const ma = order.get(a.module_id) ?? 0;
    const mb = order.get(b.module_id) ?? 0;
    return ma - mb;
  });
  for (const lesson of sorted) {
    const st = states[lesson.id];
    if (st?.unlocked && (ctx.progress[lesson.id] ?? 0) < 100) return lesson;
  }
  return sorted.find((l) => states[l.id]?.unlocked) ?? null;
}

/** A module is open when at least one of its lessons is. */
export function moduleUnlocked(moduleId: string, states: Record<string, UnlockState>, lessons: DripLesson[]): boolean {
  const own = lessons.filter((l) => l.module_id === moduleId);
  if (!own.length) return true;
  return own.some((l) => states[l.id]?.unlocked);
}

/** The date a locked module opens, or the lesson it waits on. */
export function moduleOpensAt(
  moduleId: string,
  states: Record<string, UnlockState>,
  lessons: DripLesson[],
): { at: Date | null; afterLessonId: string | null; days: number | null } {
  const own = lessons.filter((l) => l.module_id === moduleId);
  const locked = own.map((l) => states[l.id]).filter((s): s is UnlockState => Boolean(s) && !s!.unlocked);
  const at = locked.map((s) => s.unlocksAt).filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const after = locked.map((s) => s.afterLessonId).filter((id): id is string => Boolean(id))[0] ?? null;
  const days = locked.map((s) => s.daysToWait).filter((d): d is number => d !== null).sort((a, b) => b - a)[0] ?? null;
  return { at, afterLessonId: after, days };
}

/** "Opens 12 Jan" or "Opens in 5 days", for the client's map. */
export function opensLabel(
  opens: { at: Date | null; afterLessonId: string | null; days: number | null },
  afterTitle?: string | null,
): string {
  if (opens.afterLessonId) {
    return afterTitle ? `Opens after "${afterTitle}"` : 'Opens after the lesson before it';
  }
  if (opens.days !== null && opens.days > 0) {
    return opens.days === 1 ? 'Opens tomorrow' : `Opens in ${opens.days} days`;
  }
  if (opens.at) {
    return `Opens ${opens.at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  }
  return 'Opens later';
}
