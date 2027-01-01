// The coach's own words.
//
// PRD §5: "Coach defines categories and ladder rung names", and Rounds: "the
// coach can rename". Until now these were constants: every coach's app said
// "EPICC", "Daily Lever" and "Round" whatever their program was called, which
// is the same complaint as "Carter appears nowhere" — the app was speaking in
// someone else's vocabulary.
//
// The words live in the tenant's brand row (Brand.words), so they follow the
// coach and not the device. Everything here is normalisation only: a coach can
// type anything, and the app still gets five rung names and at least one
// category to draw.

import type { GoalLevel } from './types';

export interface Words {
  /** One round: "Round", "Sprint", "Week", "Module". */
  round: string;
  /** Many: what the app says when it counts them. */
  roundPlural: string;
  /** The five rungs of the ladder, top to bottom, in the coach's language. */
  rungs: Record<GoalLevel, string>;
  /** The coach's framework as the categories a goal can belong to. */
  categories: string[];
}

export const DEFAULT_WORDS: Words = {
  round: 'Round',
  roundPlural: 'Rounds',
  rungs: {
    vision: 'Vision',
    year: '1-Year Goals',
    month: '1-Month Projects',
    lever: 'Daily Levers',
    constraint: 'Constraints',
  },
  categories: ['AI', 'Career', 'Health', 'Relationships', 'Reading'],
};

export const RUNG_ORDER: GoalLevel[] = ['vision', 'year', 'month', 'lever', 'constraint'];

/** A trimmed, single-line label, or '' when there is nothing usable. */
function word(value: unknown, max = 40): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** At most `max` distinct labels, in the order the coach wrote them. */
export function cleanList(value: unknown, max: number, each = 40): string[] {
  const raw = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const item of raw) {
    const clean = word(item, each);
    if (!clean) continue;
    if (out.some((x) => x.toLowerCase() === clean.toLowerCase())) continue;
    out.push(clean);
    if (out.length === max) break;
  }
  return out;
}

/**
 * Read whatever was stored as the coach's words, and fall back field by field.
 *
 * A half-written row is normal: a coach fills in the round word and leaves the
 * rungs alone, or an older tenant has no words at all. Nothing here throws, and
 * nothing comes back empty for a rung, so a screen never has to ask.
 */
export function normaliseWords(input: unknown, fallback: Words = DEFAULT_WORDS): Words {
  const raw = (input ?? {}) as Partial<Words>;
  const rungsIn = (raw.rungs ?? {}) as Partial<Record<GoalLevel, unknown>>;

  const rungs = { ...fallback.rungs };
  for (const level of RUNG_ORDER) {
    const clean = word(rungsIn[level], 40);
    if (clean) rungs[level] = clean;
  }

  const categories = cleanList(raw.categories, 12, 40);

  return {
    round: word(raw.round, 24) || fallback.round,
    roundPlural: word(raw.roundPlural, 24) || word(raw.round, 24) || fallback.roundPlural,
    rungs,
    categories: categories.length ? categories : fallback.categories,
  };
}

/** "1 Round" / "3 Sprints" — the count said in the coach's own word. */
export function roundCount(words: Words, n: number): string {
  return `${n} ${n === 1 ? words.round : words.roundPlural}`;
}
