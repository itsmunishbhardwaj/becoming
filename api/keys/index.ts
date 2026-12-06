import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from '../_lib/supabase';
import { generateApiKey } from '../_lib/apiKeys';

/**
 * /api/keys — manage API keys for /api/tools. Auth: Supabase user JWT (the signed-in app user).
 *
 * GET    /api/keys            → { keys: [{id, name, key_prefix, created_at, last_used_at, revoked_at}] }
 * POST   /api/keys {name?}    → create a key; the plaintext key is returned ONCE: { id, key, key_prefix }
 * DELETE /api/keys {id}       → revoke a key (sets revoked_at)
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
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
