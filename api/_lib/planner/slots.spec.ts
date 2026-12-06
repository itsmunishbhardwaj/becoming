import { describe, it, expect } from 'vitest';
import { mergeIntervals, freeSlots, proposeBlocks, rankItems, overlaps } from './slots.js';

const item = (id: string, est: number, due: string | null = null, tp = 0) =>
  ({ id, title: id, estimate_min: est, due_on: due, times_planned: tp });

describe('mergeIntervals', () => {
  it('merges overlapping and touching', () => {
    expect(mergeIntervals([{ start: 60, end: 90 }, { start: 80, end: 120 }, { start: 120, end: 130 }]))
      .toEqual([{ start: 60, end: 130 }]);
  });
  it('drops empty intervals', () => {
    expect(mergeIntervals([{ start: 10, end: 10 }])).toEqual([]);
  });
});

describe('freeSlots', () => {
  it('returns whole day when nothing is busy', () => {
    expect(freeSlots([], 480, 1320, 15)).toEqual([{ start: 480, end: 1320 }]);
  });
  it('pads busy by buffer', () => {
    // busy 600-660, buffer 15 → blocked 585-675
    expect(freeSlots([{ start: 600, end: 660 }], 480, 1320, 15)).toEqual([
      { start: 480, end: 585 }, { start: 675, end: 1320 },
    ]);
  });
  it('clips to notBefore', () => {
    expect(freeSlots([], 480, 1320, 15, 15, 900)).toEqual([{ start: 900, end: 1320 }]);
  });
  it('drops gaps shorter than minLen', () => {
    expect(freeSlots([{ start: 500, end: 520 }, { start: 530, end: 600 }], 480, 600, 0, 15))
      .toEqual([{ start: 480, end: 500 }]);
  });
  it('handles busy that spills outside the day', () => {
    expect(freeSlots([{ start: 1300, end: 1500 }], 480, 1320, 0)).toEqual([{ start: 480, end: 1300 }]);
  });
});

describe('rankItems', () => {
  it('sorts by due date, then deferrals, then length', () => {
    const r = rankItems([item('c', 30), item('a', 60, '2026-12-08'), item('b', 20, '2026-12-08', 2), item('d', 10)]);
    expect(r.map((i) => i.id)).toEqual(['b', 'a', 'd', 'c']);
  });
});

describe('proposeBlocks', () => {
  it('packs into slots with buffer between blocks', () => {
    const p = proposeBlocks([item('a', 30), item('b', 30)], [{ start: 480, end: 600 }], 3, 15);
    expect(p.blocks).toEqual([
      { item_id: 'a', title: 'a', start: 480, end: 510 },
      { item_id: 'b', title: 'b', start: 525, end: 555 },
    ]);
    expect(p.unscheduled).toEqual([]);
  });
  it('respects capacity', () => {
    const p = proposeBlocks([item('a', 15), item('b', 15), item('c', 15)], [{ start: 480, end: 900 }], 2, 0);
    expect(p.blocks).toHaveLength(2);
    expect(p.unscheduled).toEqual([{ item_id: 'c', title: 'c', reason: 'capacity' }]);
  });
  it('reports items that do not fit anywhere', () => {
    const p = proposeBlocks([item('big', 240)], [{ start: 480, end: 540 }], 3, 0);
    expect(p.blocks).toEqual([]);
    expect(p.unscheduled[0].reason).toBe('no_room');
  });
  it('falls through to a later slot', () => {
    const p = proposeBlocks([item('a', 90)], [{ start: 480, end: 520 }, { start: 600, end: 720 }], 3, 0);
    expect(p.blocks[0].start).toBe(600);
  });
});

describe('overlaps', () => {
  it('detects overlap and allows touching', () => {
    expect(overlaps({ start: 60, end: 90 }, [{ start: 80, end: 100 }])).toBe(true);
    expect(overlaps({ start: 60, end: 90 }, [{ start: 90, end: 100 }])).toBe(false);
  });
});
