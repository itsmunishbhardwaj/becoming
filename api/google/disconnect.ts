import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from '../_lib/supabase';
import { revokeToken } from '../_lib/google';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const userId = await userIdFromAuthHeader(req.headers.authorization);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const supabase = serviceSupabase();
    const { data, error } = await supabase
      .from('google_tokens')
      .select('refresh_token')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(`google_tokens select: ${error.message}`);

    if (data?.refresh_token) {
      await revokeToken(data.refresh_token);
    }

    const { error: updateError } = await supabase
      .from('google_tokens')
      .update({
        refresh_token: '',
        access_token: null,
        access_token_expires_at: null,
        disconnected_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
    if (updateError) throw new Error(`google_tokens update: ${updateError.message}`);

    res.status(200).json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'disconnect failed';
    res.status(500).json({ error: message });
  }
}
