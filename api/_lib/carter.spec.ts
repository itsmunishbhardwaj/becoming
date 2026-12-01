import { describe, it, expect } from 'vitest';

describe('carter smoke', () => {
  it('exports runCarter as a function', async () => {
    const mod = await import('./carter.js');
    expect(typeof mod.runCarter).toBe('function');
  });
});
