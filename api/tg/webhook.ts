import type { VercelRequest, VercelResponse } from '@vercel/node';
import { serviceSupabase } from '../_lib/supabase';
import { verifySignature, sendText, transcribeVoice, parseUpdate } from '../_lib/telegram';
import { runCarter } from '../_lib/carter';
import type { CarterMessage } from '../_lib/carter';

const HISTORY_LIMIT = 20;
const APP_ORIGIN = process.env['APP_ORIGIN'] ?? 'https://becoming-virid.vercel.app';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const sig = req.headers['x-telegram-bot-api-secret-token'] as string | undefined;
  if (!verifySignature(sig)) {
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }

  const messages = parseUpdate(req.body);
  for (const msg of messages) {
    try {
      let text = msg.text;
      if (msg.voiceFileId) {
        try {
          text = await transcribeVoice(msg.voiceFileId);
          console.log(`[carter:voice] transcribed ${msg.voiceFileId.slice(0, 8)}…: "${text.slice(0, 80)}"`);
        } catch (err) {
          console.error('[carter:voice] transcription failed:', err);
          await sendText(msg.tgId, "Couldn't transcribe that. Try again or type your message.");
          continue;
        }
      }
      if (!text) continue;
      await processMessage(msg.tgId, msg.messageId, text);
    } catch (err) {
      console.error('[carter] processMessage error:', err);
    }
  }

  res.status(200).json({ ok: true });
}

async function processMessage(tgId: string, messageId: string, text: string): Promise<void> {
  const sb = serviceSupabase();

  // Deduplicate
  const { error: dedupError } = await sb.from('wa_messages').insert({
    wa_id: tgId, message_id: messageId, role: 'user', content: text,
  });
  if (dedupError) {
    if (dedupError.code === '23505') return;
    throw dedupError;
  }

  // Look up linked user
  const { data: waUser } = await sb.from('wa_users').select('user_id').eq('wa_id', tgId).maybeSingle();

  if (!waUser) {
    await handleUnlinkedUser(tgId, sb);
    return;
  }

  const userId = waUser.user_id as string;

  // Load history
  const { data: histRows } = await sb
    .from('wa_messages')
    .select('role,content')
    .eq('wa_id', tgId)
    .neq('message_id', messageId)
    .order('created_at', { ascending: false })
    .limit(HISTORY_LIMIT);

  const history: CarterMessage[] = ((histRows ?? []) as { role: string; content: string }[])
    .reverse()
    .map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }));

  const reply = await runCarter(userId, history, text);

  await sb.from('wa_messages').insert({
    wa_id: tgId,
    message_id: `assistant-${Date.now()}`,
    role: 'assistant',
    content: reply,
  });

  await sendText(tgId, reply);
}

async function handleUnlinkedUser(tgId: string, sb: ReturnType<typeof serviceSupabase>): Promise<void> {
  const { data: existing } = await sb
    .from('wa_link_tokens')
    .select('token')
    .eq('wa_id', tgId)
    .gt('expires_at', new Date().toISOString())
    .is('used_at', null)
    .maybeSingle();

  let token: string;
  if (existing) {
    token = existing.token as string;
  } else {
    token = generateToken();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await sb.from('wa_link_tokens').insert({ token, wa_id: tgId, expires_at: expiresAt });
  }

  const linkUrl = `${APP_ORIGIN}/link?token=${token}`;
  await sendText(
    tgId,
    `Hey, I'm Carter — your Becoming coach.\n\nTo get started, link your account here:\n${linkUrl}\n\nThe link expires in 30 minutes.`,
  );
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}
