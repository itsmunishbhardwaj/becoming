import { describe, it, expect } from 'vitest';
import { formatMinutes, elapsedMinutes } from './planFormat';

describe('planFormat', () => {
  it('formats minutes', () => {
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(95)).toBe('1h 35m');
  });
  it('computes elapsed minutes and never goes negative', () => {
    const t = Date.parse('2026-12-07T10:00:00Z');
    expect(elapsedMinutes('2026-12-07T09:30:00Z', t)).toBe(30);
    expect(elapsedMinutes('2026-12-07T11:00:00Z', t)).toBe(0);
  });
});
