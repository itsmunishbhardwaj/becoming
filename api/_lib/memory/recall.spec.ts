import { describe, it, expect } from 'vitest';
import { groupItems } from './recall.js';
import type { MindItem } from './types.js';

const item = (overrides: Partial<MindItem>): MindItem => ({
  id: crypto.randomUUID(), user_id: 'u', raw_text: 'x', title: 'Do something',
  kind: 'unsorted', status: 'captured', done_when: null, estimate_min: null,
  goal_id: null, created_at: new Date().toISOString(),
  ...overrides,
} as MindItem);

describe('groupItems', () => {
  it('puts ready items in ready group', () => {
    const result = groupItems([item({ status: 'ready' })]);
    expect(result.ready).toHaveLength(1);
    expect(result.needsFinishLine).toHaveLength(0);
  });

  it('puts goal_seed in mightBeGoal', () => {
    const result = groupItems([item({ kind: 'goal_seed' })]);
    expect(result.mightBeGoal).toHaveLength(1);
  });

  it('puts habit in mightBeGoal', () => {
    const result = groupItems([item({ kind: 'habit' })]);
    expect(result.mightBeGoal).toHaveLength(1);
  });

  it('puts unsorted captured item in needsFinishLine', () => {
    const result = groupItems([item({ kind: 'unsorted', status: 'captured' })]);
    expect(result.needsFinishLine).toHaveLength(1);
  });

  it('excludes released and done items', () => {
    const result = groupItems([item({ status: 'released' }), item({ status: 'done' })]);
    expect(result.ready.length + result.needsFinishLine.length + result.mightBeGoal.length).toBe(0);
  });

  it('excludes became_goal items', () => {
    const result = groupItems([item({ status: 'became_goal' })]);
    expect(result.ready.length + result.needsFinishLine.length + result.mightBeGoal.length).toBe(0);
  });

  it('note kind is excluded from needsFinishLine', () => {
    const result = groupItems([item({ kind: 'note', status: 'captured' })]);
    expect(result.needsFinishLine).toHaveLength(0);
  });

  it('ready item is not duplicated in other groups', () => {
    const result = groupItems([item({ status: 'ready', kind: 'goal_seed' })]);
    expect(result.ready).toHaveLength(1);
    expect(result.mightBeGoal).toHaveLength(0);
  });
});
