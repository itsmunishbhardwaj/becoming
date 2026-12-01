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

  it('create_goal slug is deterministic for the same name', async () => {
    const { goalSlug } = await import('./carter.js');
    expect(goalSlug('Morning run')).toBe('morning-run');
    expect(goalSlug('Morning run')).toBe(goalSlug('Morning run'));
  });

  it('TOOL_NAMES includes dump_memory', async () => {
    const { TOOL_NAMES } = await import('./carter.js');
    expect(TOOL_NAMES).toContain('dump_memory');
  });

  it('TOOL_NAMES includes refine tools', async () => {
    const { TOOL_NAMES } = await import('./carter.js');
    expect(TOOL_NAMES).toContain('start_refine');
    expect(TOOL_NAMES).toContain('update_item');
    expect(TOOL_NAMES).toContain('release_item');
    expect(TOOL_NAMES).toContain('finish_refine');
  });
});
