import { describe, it, expect } from 'vitest';
import { classifyItem, validateReady } from './refine.js';

describe('classifyItem', () => {
  it('classifies a task when done_when is set and estimate ≤ 120', () => {
    expect(classifyItem('Send the invoice', 'invoice sent', 30)).toBe('task');
  });
  it('classifies project when estimate > 120', () => {
    expect(classifyItem('Build the site', 'site is live', 180)).toBe('project');
  });
  it('classifies habit when title contains repeating pattern', () => {
    expect(classifyItem('Work out every day', null, null)).toBe('habit');
  });
  it('returns unsorted when no signals', () => {
    expect(classifyItem('Thing', null, null)).toBe('unsorted');
  });
  it('classifies goal_seed when title starts with "become"', () => {
    expect(classifyItem('Become a better writer', null, null)).toBe('goal_seed');
  });
});

describe('validateReady', () => {
  it('passes a valid task', () => {
    const r = validateReady({ title: 'Send invoice', done_when: 'invoice arrives in inbox', estimate_min: 30 });
    expect(r.ready).toBe(true);
    expect(r.gap).toBeNull();
  });
  it('fails when title does not start with an action verb', () => {
    const r = validateReady({ title: 'Invoice stuff', done_when: 'done', estimate_min: 30 });
    expect(r.ready).toBe(false);
    expect(r.gap).toMatch(/action verb/i);
  });
  it('fails on vague done_when: "work on it"', () => {
    const r = validateReady({ title: 'Send invoice', done_when: 'work on it', estimate_min: 30 });
    expect(r.ready).toBe(false);
    expect(r.gap).toMatch(/specific/i);
  });
  it('fails on vague done_when: "make progress"', () => {
    const r = validateReady({ title: 'Fix bug', done_when: 'make progress', estimate_min: 20 });
    expect(r.ready).toBe(false);
  });
  it('fails when done_when is null', () => {
    const r = validateReady({ title: 'Send invoice', done_when: null, estimate_min: 30 });
    expect(r.ready).toBe(false);
    expect(r.gap).toMatch(/done/i);
  });
  it('fails when estimate_min is null', () => {
    const r = validateReady({ title: 'Send invoice', done_when: 'arrives in inbox', estimate_min: null });
    expect(r.ready).toBe(false);
    expect(r.gap).toMatch(/estimate/i);
  });
  it('fails when estimate_min > 120', () => {
    const r = validateReady({ title: 'Send invoice', done_when: 'arrives in inbox', estimate_min: 150 });
    expect(r.ready).toBe(false);
    expect(r.gap).toMatch(/120/);
  });
});
