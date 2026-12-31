import { describe, it, expect } from 'vitest';
import { DEFAULT_WORDS, cleanList, normaliseWords, roundCount } from './words';

describe('normaliseWords', () => {
  it('returns the defaults for nothing at all', () => {
    expect(normaliseWords(null)).toEqual(DEFAULT_WORDS);
    expect(normaliseWords(undefined)).toEqual(DEFAULT_WORDS);
    expect(normaliseWords({})).toEqual(DEFAULT_WORDS);
  });

  it('takes a coach renaming the round word', () => {
    const w = normaliseWords({ round: 'Sprint', roundPlural: 'Sprints' });
    expect(w.round).toBe('Sprint');
    expect(w.roundPlural).toBe('Sprints');
    expect(w.rungs).toEqual(DEFAULT_WORDS.rungs);
  });

  it('makes the plural from the singular when only one is given', () => {
    expect(normaliseWords({ round: 'Module' }).roundPlural).toBe('Module');
  });

  it('renames one rung and leaves the rest', () => {
    const w = normaliseWords({ rungs: { lever: 'Daily Practice' } });
    expect(w.rungs.lever).toBe('Daily Practice');
    expect(w.rungs.vision).toBe(DEFAULT_WORDS.rungs.vision);
  });

  it('ignores a blank rung name rather than leaving a gap', () => {
    const w = normaliseWords({ rungs: { vision: '   ', year: '' } });
    expect(w.rungs.vision).toBe(DEFAULT_WORDS.rungs.vision);
    expect(w.rungs.year).toBe(DEFAULT_WORDS.rungs.year);
  });

  it('takes the coach framework as the categories', () => {
    const w = normaliseWords({ categories: ['Exposure', 'Performance', 'Image', 'Communication', 'Change'] });
    expect(w.categories).toEqual(['Exposure', 'Performance', 'Image', 'Communication', 'Change']);
  });

  it('falls back when every category is blank', () => {
    expect(normaliseWords({ categories: ['', '  '] }).categories).toEqual(DEFAULT_WORDS.categories);
  });

  it('survives junk from an old row', () => {
    const w = normaliseWords({ round: 42, rungs: 'nope', categories: 'nope' } as unknown);
    expect(w.round).toBe(DEFAULT_WORDS.round);
    expect(w.rungs).toEqual(DEFAULT_WORDS.rungs);
    expect(w.categories).toEqual(DEFAULT_WORDS.categories);
  });

  it('trims and collapses whitespace', () => {
    expect(normaliseWords({ round: '  Big   Push  ' }).round).toBe('Big Push');
  });
});

describe('cleanList', () => {
  it('drops blanks and duplicates, keeping the coach order', () => {
    expect(cleanList(['Career', ' career ', '', 'Health'], 5)).toEqual(['Career', 'Health']);
  });

  it('stops at the limit', () => {
    expect(cleanList(['a', 'b', 'c', 'd'], 2)).toEqual(['a', 'b']);
  });

  it('is empty for anything that is not a list', () => {
    expect(cleanList('Career', 5)).toEqual([]);
  });
});

describe('roundCount', () => {
  const words = normaliseWords({ round: 'Sprint', roundPlural: 'Sprints' });

  it('uses the singular for one', () => {
    expect(roundCount(words, 1)).toBe('1 Sprint');
  });

  it('uses the plural for more', () => {
    expect(roundCount(words, 3)).toBe('3 Sprints');
  });
});
