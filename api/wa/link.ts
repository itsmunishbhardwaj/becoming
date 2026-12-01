import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase, userIdFromAuthHeader } from '../_lib/supabase';
import { sendText } from '../_lib/telegram';

const APP_ORIGIN = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';

/**
 * POST /api/wa/link
 * Called by the Angular app after the user signs in and visits /link?token=...
 * Body: { token: string }
 * Header: Authorization: Bearer <supabase-jwt>
 */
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

  const token = typeof req.body?.token === 'string' ? req.body.token : null;
  if (!token) {
    res.status(400).json({ error: 'Missing token' });
    return;
  }

  const sb = serviceSupabase();

  const { data: linkRow, error } = await sb
    .from('wa_link_tokens')
    .select('wa_id,expires_at,used_at')
    .eq('token', token)
    .maybeSingle();

  if (error || !linkRow) {
    res.status(404).json({ error: 'Token not found' });
    return;
  }
  if (linkRow.used_at) {
    res.status(410).json({ error: 'Token already used' });
    return;
  }
  if (new Date(linkRow.expires_at as string) < new Date()) {
    res.status(410).json({ error: 'Token expired' });
    return;
  }

  const waId = linkRow.wa_id as string;

  // Create or update wa_users row
  const { error: upsertError } = await sb.from('wa_users').upsert(
    { wa_id: waId, user_id: userId, linked_at: new Date().toISOString(), unlinked_at: null },
    { onConflict: 'wa_id' },
  );
  if (upsertError) {
    res.status(500).json({ error: `Link failed: ${upsertError.message}` });
    return;
  }

  // Mark token used
  await sb.from('wa_link_tokens').update({ used_at: new Date().toISOString() }).eq('token', token);

  // Welcome message on WhatsApp
  await sendText(
    waId,
    `You're in. I'm Carter — your Becoming coach.\n\nTell me what you're working on today, or just log what you did. I'll take care of the rest.\n\nTry: "swam 30 laps" or "hit the gym" or "create goal: read every day"`,
  ).catch(() => undefined);

  res.status(200).json({ ok: true, waId });
}
