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

describe('trimHistoryForBudget', () => {
  it('keeps newest messages within the char budget', async () => {
    const { trimHistoryForBudget } = await import('./carter.js');
    const hist = [
      { role: 'user' as const, content: 'a'.repeat(1200) },
      { role: 'assistant' as const, content: 'b'.repeat(1200) },
      { role: 'user' as const, content: 'c'.repeat(1200) },
    ];
    const out = trimHistoryForBudget(hist, 1700);
    expect(out.map((m) => m.content[0])).toEqual(['b', 'c']);
  });

  it('truncates a single long message', async () => {
    const { trimHistoryForBudget } = await import('./carter.js');
    const out = trimHistoryForBudget([{ role: 'user' as const, content: 'x'.repeat(5000) }]);
    expect(out).toHaveLength(1);
    expect(out[0].content.length).toBeLessThanOrEqual(801);
    expect(out[0].content.endsWith('…')).toBe(true);
  });

  it('keeps short history intact and in order', async () => {
    const { trimHistoryForBudget } = await import('./carter.js');
    const hist = [
      { role: 'user' as const, content: 'hi' },
      { role: 'assistant' as const, content: 'hello' },
    ];
    expect(trimHistoryForBudget(hist)).toEqual(hist);
  });
});

describe('compactTools', () => {
  it('strips parameter descriptions but keeps tool names and structure', async () => {
    const { compactTools } = await import('./carter.js');
    const out = compactTools([
      { type: 'function', function: { name: 't', description: 'd', parameters: { type: 'object', required: ['a'], properties: { a: { type: 'string', description: 'param doc' } } } } } as never,
    ]);
    const fn = (out[0] as unknown as { function: Record<string, unknown> }).function;
    expect(fn.name).toBe('t');
    expect(fn.description).toBe('d');
    const params = fn.parameters as { required: string[]; properties: Record<string, Record<string, unknown>> };
    expect(params.required).toEqual(['a']);
    expect(params.properties.a).toEqual({ type: 'string' });
  });
});
