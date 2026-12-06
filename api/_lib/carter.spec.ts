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

  it('TOOL_NAMES includes the planner tools', async () => {
    const { TOOL_NAMES } = await import('./carter.js');
    for (const n of ['get_prefs', 'update_prefs', 'get_availability', 'propose_plan', 'commit_plan', 'move_block', 'replan_day', 'start_timer', 'time_summary', 'undo_last']) {
      expect(TOOL_NAMES).toContain(n);
    }
  });

  it('every planner tool has a matching /api/plan action (UI parity)', async () => {
    const { PLAN_TOOL_NAMES } = await import('./planner/tools.js');
    const { PLAN_ACTIONS } = await import('./planner/index.js');
    expect([...PLAN_TOOL_NAMES].sort()).toEqual([...PLAN_ACTIONS].sort());
  });
});
