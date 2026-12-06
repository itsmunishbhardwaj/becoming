import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const mockUserIdFromApiKey = vi.fn();
const mockRunTool = vi.fn();
const mockUserIdFromAuthHeader = vi.fn();

vi.mock('./apiKeys', () => ({
  userIdFromApiKey: (...args: unknown[]) => mockUserIdFromApiKey(...args),
  generateApiKey: () => ({ key: 'bcg_new', prefix: 'bcg_new', hash: 'hash' }),
}));
vi.mock('./carter', () => ({
  runTool: (...args: unknown[]) => mockRunTool(...args),
  TOOL_SCHEMAS: [{ name: 'list_goals', description: 'x', parameters: { type: 'object' } }],
}));
vi.mock('./supabase', () => ({
  userIdFromAuthHeader: (...args: unknown[]) => mockUserIdFromAuthHeader(...args),
  serviceSupabase: () => { throw new Error('not used in these tests'); },
}));

import { handleAgentApi } from './agentApi.js';

interface MockRes { statusCode: number; payload: unknown; status(code: number): MockRes; json(p: unknown): MockRes }

function reqRes(method: string, path: string | string[], headers: Record<string, string> = {}, body?: unknown) {
  const segs = Array.isArray(path) ? path : [path];
  const req = { method, headers, body, query: { path }, url: `/api/agent/${segs.join('/')}` } as unknown as VercelRequest;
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
  mockUserIdFromAuthHeader.mockReset();
});

describe('routing', () => {
  it('404s on an unknown agent path', async () => {
    const { req, res } = reqRes('GET', ['nope']);
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('routes from req.url when req.query is empty', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const req = { method: 'GET', headers: { 'x-api-key': 'bcg_good' }, query: {}, url: '/api/agent/tools' } as unknown as VercelRequest;
    const res: MockRes = {
      statusCode: 0, payload: undefined,
      status(code: number) { this.statusCode = code; return this; },
      json(p: unknown) { this.payload = p; return this; },
    };
    await handleAgentApi(req, res as unknown as VercelResponse);
    expect(res.statusCode).toBe(200);
    expect((res.payload as { tools: unknown[] }).tools.length).toBeGreaterThan(0);
  });
});

describe('/api/agent/tools auth', () => {
  it('rejects with no key', async () => {
    const { req, res } = reqRes('GET', ['tools']);
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejects an unknown or revoked key', async () => {
    mockUserIdFromApiKey.mockResolvedValue(null);
    const { req, res } = reqRes('GET', ['tools'], { 'x-api-key': 'bcg_bad' });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(401);
  });

  it('accepts a Bearer key as well as X-Api-Key', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('GET', ['tools'], { authorization: 'Bearer bcg_good' });
    await handleAgentApi(req, res);
    expect(mockUserIdFromApiKey).toHaveBeenCalledWith('bcg_good');
    expect(res.statusCode).toBe(200);
  });
});

describe('GET /api/agent/tools', () => {
  it('returns the tool schemas', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('GET', 'tools', { 'x-api-key': 'bcg_good' });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(200);
    const body = res.payload as { tools: Array<{ name: string }> };
    expect(body.tools.map((t) => t.name)).toContain('list_goals');
  });
});

describe('POST /api/agent/tools', () => {
  it('runs the tool as the key owner and returns the output', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('[{"id":"gym"}]');
    const { req, res } = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { tool: 'list_goals', arguments: {} });
    await handleAgentApi(req, res);
    expect(mockRunTool).toHaveBeenCalledWith('list_goals', {}, 'u1');
    expect(res.statusCode).toBe(200);
    expect(res.payload).toMatchObject({ ok: true, output: '[{"id":"gym"}]', request_id: expect.any(String) });
  });

  it('returns ok:false when a tool reports an Error: result', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1' });
    mockRunTool.mockResolvedValue('Error: Block not found.');
    const { req, res } = reqRes('POST', 'tools', { authorization: 'Bearer bcg_x' }, { tool: 'skip_block', arguments: { block_id: 'x' } });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(422);
    expect(res.payload).toMatchObject({ ok: false, error: 'Block not found.' });
  });

  it('accepts name/args aliases', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('ok');
    const { req, res } = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { name: 'stop_timer', args: {} });
    await handleAgentApi(req, res);
    expect(mockRunTool).toHaveBeenCalledWith('stop_timer', {}, 'u1');
    expect(res.statusCode).toBe(200);
  });

  it('400s on a missing tool name and non-object arguments', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const a = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { arguments: {} });
    await handleAgentApi(a.req, a.res);
    expect(a.res.statusCode).toBe(400);
    const b = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { tool: 'list_goals', arguments: 'nope' });
    await handleAgentApi(b.req, b.res);
    expect(b.res.statusCode).toBe(400);
  });

  it('400s on an unknown tool', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockResolvedValue('Unknown tool: fly_to_moon');
    const { req, res } = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { tool: 'fly_to_moon' });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(400);
    expect((res.payload as { ok: boolean }).ok).toBe(false);
  });

  it('500s when the tool throws', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    mockRunTool.mockRejectedValue(new Error('db down'));
    const { req, res } = reqRes('POST', ['tools'], { 'x-api-key': 'bcg_good' }, { tool: 'list_goals' });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(500);
  });

  it('405s on other methods', async () => {
    mockUserIdFromApiKey.mockResolvedValue({ userId: 'u1', keyId: 'k1' });
    const { req, res } = reqRes('DELETE', ['tools'], { 'x-api-key': 'bcg_good' });
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(405);
  });
});

describe('/api/agent/keys auth', () => {
  it('rejects without a user JWT', async () => {
    mockUserIdFromAuthHeader.mockResolvedValue(null);
    const { req, res } = reqRes('GET', ['keys']);
    await handleAgentApi(req, res);
    expect(res.statusCode).toBe(401);
  });
});
