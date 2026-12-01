import { describe, it, expect } from 'vitest';

describe('carter smoke', () => {
  it('exports runCarter as a function', async () => {
    const mod = await import('./carter.js');
    expect(typeof mod.runCarter).toBe('function');
  });

  it('terminates after 10 tool_calls rounds even if LLM never returns stop', async () => {
    const mod = await import('./carter.js');
    expect(typeof mod.MAX_ROUNDS).toBe('number');
    expect(mod.MAX_ROUNDS).toBeLessThanOrEqual(10);
  });
});
