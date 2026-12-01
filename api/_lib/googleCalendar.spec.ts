import { describe, it, expect } from 'vitest';

describe('googleCalendar smoke', () => {
  it('exports calendarSyncChanges', async () => {
    const mod = await import('./googleCalendar.js');
    expect(typeof mod.calendarSyncChanges).toBe('function');
  });
});
