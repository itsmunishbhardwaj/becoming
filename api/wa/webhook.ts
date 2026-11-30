import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase } from '../_lib/supabase';
import { verifySignature, sendText, markRead, parseWebhook } from '../_lib/whatsapp';
import { runCarter } from '../_lib/carter';
import type { CarterMessage } from '../_lib/carter';

const HISTORY_LIMIT = 20;
const APP_ORIGIN = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';

function verifyToken(): string {
  const v = process.env['WA_VERIFY_TOKEN'];
  if (!v) throw new Error('Missing WA_VERIFY_TOKEN');
  return v;
}

// GET — Meta webhook verification challenge
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === verifyToken()) {
      res.status(200).send(challenge);
    } else {
      res.status(403).send('Forbidden');
    }
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  // Verify Meta signature
  const rawBody = JSON.stringify(req.body);
  const sig = req.headers['x-hub-signature-256'] as string | undefined;
  if (!verifySignature(rawBody, sig)) {
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }

  // Acknowledge immediately — Meta expects 200 within 20s
  res.status(200).json({ ok: true });

  // Process messages async (after responding)
  const messages = parseWebhook(req.body);
  for (const msg of messages) {
    try {
      await processMessage(msg.waId, msg.messageId, msg.text);
    } catch (err) {
      console.error('[carter] processMessage error:', err);
    }
  }
}

async function processMessage(waId: string, messageId: string, text: string): Promise<void> {
  const sb = serviceSupabase();

  // Deduplicate
  const { error: dedupError } = await sb.from('wa_messages').insert({
    wa_id: waId, message_id: messageId, role: 'user', content: text,
  });
  if (dedupError) {
    // Unique constraint violation = duplicate. Skip.
    if (dedupError.code === '23505') return;
    throw dedupError;
  }

  // Mark read
  await markRead(messageId).catch(() => undefined);

  // Look up user
  const { data: waUser } = await sb.from('wa_users').select('user_id').eq('wa_id', waId).maybeSingle();

  if (!waUser) {
    await handleUnlinkedUser(waId, sb);
    return;
  }

  const userId = waUser.user_id as string;

  // Load history
  const { data: histRows } = await sb
    .from('wa_messages')
    .select('role,content')
    .eq('wa_id', waId)
    .neq('message_id', messageId)   // exclude the message we just inserted
    .order('created_at', { ascending: false })
    .limit(HISTORY_LIMIT);

  const history: CarterMessage[] = ((histRows ?? []) as { role: string; content: string }[])
    .reverse()
    .map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }));

  // Run Carter
  const reply = await runCarter(userId, history, text);

  // Store assistant reply
  await sb.from('wa_messages').insert({
    wa_id: waId,
    message_id: `assistant-${Date.now()}`,
    role: 'assistant',
    content: reply,
  });

  // Send reply
  await sendText(waId, reply);
}

async function handleUnlinkedUser(waId: string, sb: ReturnType<typeof serviceSupabase>): Promise<void> {
  // Check if a pending link token already exists
  const { data: existing } = await sb
    .from('wa_link_tokens')
    .select('token')
    .eq('wa_id', waId)
    .gt('expires_at', new Date().toISOString())
    .is('used_at', null)
    .maybeSingle();

  let token: string;
  if (existing) {
    token = existing.token as string;
  } else {
    token = generateToken();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30 min
    await sb.from('wa_link_tokens').insert({ token, wa_id: waId, expires_at: expiresAt });
  }

  const linkUrl = `${APP_ORIGIN}/link?token=${token}`;
  await sendText(
    waId,
    `Hey, I'm Carter — your Becoming coach.\n\nTo get started, link your account here:\n${linkUrl}\n\nThe link expires in 30 minutes.`,
  );
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
