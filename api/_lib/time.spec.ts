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

import { zonedToUtcISO, minutesInZone, hhmmToMin, minToHHMM, addDaysISO } from './time';
describe('zone helpers', () => {
  it('converts Asia/Kolkata wall time to UTC', () => {
    expect(zonedToUtcISO('2026-12-07', 9 * 60 + 30, 'Asia/Kolkata')).toBe('2026-12-07T04:00:00.000Z');
  });
  it('converts across DST (America/New_York, winter)', () => {
    expect(zonedToUtcISO('2026-12-07', 9 * 60, 'America/New_York')).toBe('2026-12-07T14:00:00.000Z');
  });
  it('round-trips', () => {
    const iso = zonedToUtcISO('2026-12-07', 14 * 60 + 45, 'Asia/Kolkata');
    expect(minutesInZone(iso, 'Asia/Kolkata')).toEqual({ date: '2026-12-07', minutes: 14 * 60 + 45 });
  });
  it('hh:mm helpers', () => {
    expect(hhmmToMin('07:30:00')).toBe(450);
    expect(minToHHMM(450)).toBe('07:30');
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
  });
});
