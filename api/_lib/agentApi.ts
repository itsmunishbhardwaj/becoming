import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from './supabase';
import { generateApiKey, userIdFromApiKey } from './apiKeys';
import { runTool, TOOL_SCHEMAS } from './carter';

function apiKeyFrom(req: VercelRequest): string | null {
  const header = (req.headers['x-api-key'] as string | undefined)
    ?? (req.headers['authorization'] as string | undefined)?.replace(/^Bearer\s+/i, '').trim();
  return header || null;
}

/**
 * /api/agent/tools — LLM-agnostic tool-call endpoint. Auth: API key
 * (Authorization: Bearer bcg_… or X-Api-Key), created in Settings → API access.
 *
 * GET  → { tools: [{name, description, parameters}] } — schemas for tool selection
 * POST { "tool": "list_goals", "arguments": { … } } → { "ok": true, "output": "…" }
 */
async function handleTools(req: VercelRequest, res: VercelResponse): Promise<void> {
  const key = apiKeyFrom(req);
  const identity = key ? await userIdFromApiKey(key) : null;
  if (!identity) { res.status(401).json({ error: 'Invalid or revoked API key' }); return; }

  if (req.method === 'GET') {
    res.status(200).json({ tools: TOOL_SCHEMAS });
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const tool = body['tool'] ?? body['name'];
  const args = body['arguments'] ?? body['args'] ?? {};
  if (typeof tool !== 'string' || !tool) { res.status(400).json({ error: 'Missing tool name' }); return; }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    res.status(400).json({ error: 'arguments must be an object' }); return;
  }

  try {
    const output = await runTool(tool, args as Record<string, unknown>, identity.userId);
    if (output.startsWith('Unknown tool:')) { res.status(400).json({ ok: false, error: output }); return; }
    // Tools report expected failures as "Error: …" text (bad input, not found). Surface those as ok:false.
    if (output.startsWith('Error:')) { res.status(422).json({ ok: false, error: output.replace(/^Error:\s*/, '') }); return; }
    res.status(200).json({ ok: true, output });
  } catch (err) {
    console.error('[agent:tools]', tool, err);
    res.status(500).json({ ok: false, error: 'Something went wrong.' });
  }
}

/**
 * /api/agent/keys — manage API keys for /api/agent/tools. Auth: Supabase user JWT (the signed-in app user).
 *
 * GET    → { keys: [{id, name, key_prefix, created_at, last_used_at, revoked_at}] }
 * POST   {name?} → create a key; the plaintext key is returned ONCE: { id, key, key_prefix }
 * DELETE {id}    → revoke a key (sets revoked_at)
 */
async function handleKeys(req: VercelRequest, res: VercelResponse): Promise<void> {
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  const sb = serviceSupabase();

  if (req.method === 'GET') {
    const { data, error } = await sb
      .from('api_keys')
      .select('id,name,key_prefix,created_at,last_used_at,revoked_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.status(200).json({ keys: data ?? [] });
    return;
  }

  if (req.method === 'POST') {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body['name'] === 'string' && body['name'].trim() ? body['name'].trim().slice(0, 80) : 'API key';
    const { key, prefix, hash } = generateApiKey();
    const { data, error } = await sb
      .from('api_keys')
      .insert({ user_id: userId, name, key_prefix: prefix, key_hash: hash })
      .select('id')
      .single();
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.status(201).json({ id: (data as { id: string }).id, key, key_prefix: prefix });
    return;
  }

  if (req.method === 'DELETE') {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = body['id'];
    if (typeof id !== 'string' || !id) { res.status(400).json({ error: 'Missing id' }); return; }
    const { error } = await sb
      .from('api_keys')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', id)
      .is('revoked_at', null);
    if (error) { res.status(500).json({ error: error.message }); return; }
    res.status(200).json({ ok: true });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}

/**
 * Single serverless function backing every /api/agent/* route — the Hobby plan
 * caps a deployment at 12 functions, so the agent API lives in one catch-all.
 * Route from the catch-all query param, falling back to the URL path: some
 * runtimes leave req.query empty on rewrite-free catch-all requests.
 */
export async function handleAgentApi(req: VercelRequest, res: VercelResponse): Promise<void> {
  const raw = (req.query as Record<string, unknown>)['path'];
  let seg = Array.isArray(raw) ? raw.join('/') : typeof raw === 'string' ? raw : '';
  if (!seg && req.url) {
    seg = req.url.split('?')[0].replace(/^\/api\/agent\/?/, '').replace(/\/$/, '');
  }
  if (seg === 'tools') return handleTools(req, res);
  if (seg === 'keys') return handleKeys(req, res);
  res.status(404).json({ error: 'Not found' });
}
