import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mockUserIdFromApiKey = vi.fn();
const mockRunTool = vi.fn();

vi.mock('../_lib/apiKeys', () => ({
  userIdFromApiKey: (...args: unknown[]) => mockUserIdFromApiKey(...args),
}));
vi.mock('../_lib/carter', () => ({
  runTool: (...args: unknown[]) => mockRunTool(...args),
  TOOL_SCHEMAS: [{ name: 'list_goals', description: 'x', parameters: { type: 'object' } }],
}));

import handler from './index.js';

interface MockRes { statusCode: number; payload: unknown; status(code: number): MockRes; json(p: unknown): MockRes }

function reqRes(method: string, headers: Record<string, string> = {}, body?: unknown) {
  const req = { method, headers, body } as unknown as VercelRequest;
  const res: MockRes = {
    statusCode: 0,
    payload: undefined,
    status(code: number) { this.statusCode = code; return this; },
    json(p: unknown) { this.payload = p; return this; },
  };
  return { req, res: res as unknown as VercelResponse & MockRes };
}

beforeEach(() => {
  mockUserIdFromApiKey.mockReset();
  mockRunTool.mockReset();
});

describe('/api/tools auth', () => {
  it('rejects with no key', async () => {
    const { req, res } = reqRes('GET');
    await handler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects an unknown or revoked key', async () => {
    mockUserIdFromApiKey.mockResolvedValue(null);
    const { req, res } = reqRes('GET', { 'x-api-key': 'bcg_bad' });
    await handler(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('accepts a Bearer key as well as X-Api-Key', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('GET', { authorization: 'Bearer bcg_good' });
    await handler(req, res);
    expect(mockUserIdFromApiKey).toHaveBeenCalledWith('bcg_good');
    expect(res.statusCode).toBe(200);
  });
});

describe('GET /api/tools', () => {
  it('returns the tool schemas', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('GET', { 'x-api-key': 'bcg_good' });
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    const body = res.payload as { tools: Array<{ name: string }> };
    expect(body.tools.map((t) => t.name)).toContain('list_goals');
  });
});

describe('POST /api/tools', () => {
  it('runs the tool as the key owner and returns the output', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('[{"id":"gym"}]');
    const { req, res } = reqRes('POST', { 'x-api-key': 'bcg_good' }, { tool: 'list_goals', arguments: {} });
    await handler(req, res);
    expect(mockRunTool).toHaveBeenCalledWith('list_goals', {}, 'u1');
    expect(res.statusCode).toBe(200);
    expect(res.payload).toEqual({ ok: true, output: '[{"id":"gym"}]' });
  });

  it('accepts name/args aliases', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('ok');
    const { req, res } = reqRes('POST', { 'x-api-key': 'bcg_good' }, { name: 'stop_timer', args: {} });
    await handler(req, res);
    expect(mockRunTool).toHaveBeenCalledWith('stop_timer', {}, 'u1');
    expect(res.statusCode).toBe(200);
  });

  it('400s on a missing tool name and non-object arguments', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const a = reqRes('POST', { 'x-api-key': 'bcg_good' }, { arguments: {} });
    await handler(a.req, a.res);
    expect(a.res.statusCode).toBe(400);
    const b = reqRes('POST', { 'x-api-key': 'bcg_good' }, { tool: 'list_goals', arguments: 'nope' });
    await handler(b.req, b.res);
    expect(b.res.statusCode).toBe(400);
  });

  it('400s on an unknown tool', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('Unknown tool: fly_to_moon');
    const { req, res } = reqRes('POST', { 'x-api-key': 'bcg_good' }, { tool: 'fly_to_moon' });
    await handler(req, res);
    expect(res.statusCode).toBe(400);
    expect((res.payload as { ok: boolean }).ok).toBe(false);
  });

  it('500s when the tool throws', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockRejectedValue(new Error('db down'));
    const { req, res } = reqRes('POST', { 'x-api-key': 'bcg_good' }, { tool: 'list_goals' });
    await handler(req, res);
    expect(res.statusCode).toBe(500);
  });

  it('405s on other methods', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('DELETE', { 'x-api-key': 'bcg_good' });
    await handler(req, res);
    expect(res.statusCode).toBe(405);
  });
});
