import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomUUID } from 'node:crypto';
import { serviceSupabase, userIdFromAuthHeader } from './supabase';
import { runCarter, type CarterMessage } from './carter';
import { humanCoachNote } from './humanCoach';

const HISTORY_LIMIT = 20;
const MAX_MESSAGE = 4000;

/**
 * Web chat with Coach Carter. Auth: Supabase user JWT.
 * GET  → { messages: [{role, content, at}] } (newest last)
 * POST { message } → { reply }
 * Uses the same runCarter brain and tools as Telegram. History is shared with the
 * user's linked Telegram chat when there is one, otherwise it is kept under web:<userId>.
 * Routed through the /api/agent catch-all (Hobby plan caps deployments at 12 functions).
 */
export async function handleChat(req: VercelRequest, res: VercelResponse): Promise<void> {
  const userId = await userIdFromAuthHeader(req.headers['authorization'] as string | undefined);
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  const sb = serviceSupabase();

  const { data: linked } = await sb.from('wa_users').select('wa_id').eq('user_id', userId).is('unlinked_at', null).limit(1);
  const waId = (linked?.[0]?.wa_id as string | undefined) ?? `web:${userId}`;

  if (req.method === 'GET') {
    const { data, error } = await sb.from('wa_messages').select('role,content,created_at')
      .eq('wa_id', waId).order('created_at', { ascending: false }).limit(HISTORY_LIMIT);
    if (error) { res.status(500).json({ error: 'Could not load the chat.' }); return; }
    const messages = (data ?? []).reverse().map((r) => ({ role: r.role as string, content: r.content as string, at: r.created_at as string }));
    res.status(200).json({ messages });
    return;
  }

  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
  const text = typeof (req.body as Record<string, unknown> | undefined)?.['message'] === 'string'
    ? ((req.body as Record<string, string>)['message']).trim() : '';
  if (!text) { res.status(400).json({ error: 'Message is required.' }); return; }
  if (text.length > MAX_MESSAGE) { res.status(400).json({ error: 'Message is too long.' }); return; }

  try {
    const { data: histRows } = await sb.from('wa_messages').select('role,content')
      .eq('wa_id', waId).order('created_at', { ascending: false }).limit(HISTORY_LIMIT);
    const history: CarterMessage[] = ((histRows ?? []) as { role: string; content: string }[])
      .reverse().map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }));

    // The client app sends the human coach's card with each message; a client
    // on the default AI coach sends nothing, and Carter gets no extra line.
    const coachNote = humanCoachNote((req.body as Record<string, unknown>)['coach']);

    await sb.from('wa_messages').insert({ wa_id: waId, message_id: `web-user-${randomUUID()}`, role: 'user', content: text });
    const reply = await runCarter(userId, history, text, coachNote);
    await sb.from('wa_messages').insert({ wa_id: waId, message_id: `web-assistant-${randomUUID()}`, role: 'assistant', content: reply });
    res.status(200).json({ reply });
  } catch (err) {
    console.error('[chat]', err);
    res.status(500).json({ error: 'Carter could not answer. Try again.' });
  }
}
