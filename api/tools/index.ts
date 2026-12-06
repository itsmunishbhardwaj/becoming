import type { VercelRequest, VercelResponse } from '@vercel/node';
import { userIdFromApiKey } from '../_lib/apiKeys';
import { runTool, TOOL_SCHEMAS } from '../_lib/carter';

function apiKeyFrom(req: VercelRequest): string | null {
  const header = (req.headers['x-api-key'] as string | undefined)
    ?? (req.headers['authorization'] as string | undefined)?.replace(/^Bearer\s+/i, '').trim();
  return header || null;
}

/**
 * /api/tools — LLM-agnostic tool-call endpoint. Auth: API key
 * (Authorization: Bearer bcg_… or X-Api-Key), created in Settings → API access.
 *
 * GET  /api/tools           → { tools: [{name, description, parameters}] } — schemas for tool selection
 * POST /api/tools           → run one tool through Carter's exact code path
 *     { "tool": "list_goals", "arguments": { … } }  →  { "ok": true, "output": "…" }
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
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
    res.status(200).json({ ok: true, output });
  } catch (err) {
    console.error('[tools]', tool, err);
    res.status(500).json({ ok: false, error: 'Something went wrong.' });
  }
}
