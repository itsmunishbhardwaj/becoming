import { describe, it, expect } from 'vitest';
import { todayInZone } from './time.js';

describe('todayInZone', () => {
  it('returns IST date for a UTC timestamp that is still the previous day in UTC', () => {
    // 2026-12-01T18:35:00Z is 2026-12-02T00:05:00+05:30 (IST)
    const utcTs = new Date('2026-12-01T18:35:00Z').getTime();
    expect(todayInZone('Asia/Kolkata', utcTs)).toBe('2026-12-02');
  });

  it('handles DST zone America/New_York', () => {
    // 2026-03-08T05:30:00Z = 2026-03-08T00:30:00-05:00 (EST, before DST change at 02:00)
    expect(todayInZone('America/New_York', new Date('2026-03-08T05:30:00Z').getTime())).toBe('2026-03-08');
  });

  it('falls back to UTC if timezone is invalid', () => {
    expect(() => todayInZone('Not/AZone')).not.toThrow();
  });
});
