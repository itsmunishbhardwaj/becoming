import type { VercelRequest, VercelResponse } from '@vercel/node';
import { userIdFromAuthHeader } from '../_lib/supabase';
import { signState } from '../_lib/oauthState';
import { authUrl } from '../_lib/google';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const userId = await userIdFromAuthHeader(req.headers.authorization);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const state = signState(userId);
    const url = authUrl(state);
    res.status(200).json({ url });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'oauth start failed';
    res.status(500).json({ error: message });
  }
}
