import { describe, it, expect } from 'vitest';
import { isDue, quietToday, formatBrief, formatClose } from './push.js';

describe('isDue', () => {
  it('is due inside the window only', () => {
    expect(isDue(449, '07:30')).toBe(false);
    expect(isDue(450, '07:30')).toBe(true);
    expect(isDue(569, '07:30')).toBe(true);
    expect(isDue(570, '07:30')).toBe(false);
  });
});

describe('quietToday', () => {
  it('is quiet through the quiet_until date inclusive', () => {
    expect(quietToday({ quiet_until: '2026-12-10' }, '2026-12-10')).toBe(true);
    expect(quietToday({ quiet_until: '2026-12-10' }, '2026-12-11')).toBe(false);
    expect(quietToday({ quiet_until: null }, '2026-12-10')).toBe(false);
  });
});

describe('formatBrief', () => {
  it('lists blocks', () => {
    expect(formatBrief([{ title: 'Write', start: '10:00', end: '10:30' }], 0)).toContain('10:00-10:30 Write');
  });
  it('offers to plan when empty but items are ready', () => {
    expect(formatBrief([], 2)).toContain('plan my day');
  });
});

describe('formatClose', () => {
  it('uses neutral wording, no failure language', () => {
    const t = formatClose(2, [{ title: 'Taxes' }], 95);
    expect(t).toContain('2 done today');
    expect(t).toContain('1h 35m');
    expect(t).not.toMatch(/miss|fail|behind/i);
  });
});
