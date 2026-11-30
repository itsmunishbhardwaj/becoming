import { timingSafeEqual } from 'node:crypto';

const BASE = 'https://api.telegram.org';

function botToken(): string {
  const v = process.env['TELEGRAM_BOT_TOKEN'];
  if (!v) throw new Error('Missing TELEGRAM_BOT_TOKEN');
  return v;
}

function webhookSecret(): string {
  const v = process.env['TELEGRAM_WEBHOOK_SECRET'];
  if (!v) throw new Error('Missing TELEGRAM_WEBHOOK_SECRET');
  return v;
}

export function verifySignature(sigHeader: string | undefined): boolean {
  if (!sigHeader) return false;
  const expected = webhookSecret();
  if (expected.length !== sigHeader.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(sigHeader));
}

export async function sendText(chatId: string, text: string): Promise<void> {
  const res = await fetch(`${BASE}/bot${botToken()}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Telegram send failed ${res.status}: ${body}`);
  }
}

export interface InboundMessage {
  messageId: string;
  tgId: string;
  text: string;
  timestamp: number;
}

export function parseUpdate(body: unknown): InboundMessage[] {
  const update = body as Record<string, unknown>;
  const message = update['message'] as Record<string, unknown> | undefined;
  if (!message || typeof message['text'] !== 'string') return [];
  const chat = message['chat'] as Record<string, unknown>;
  return [{
    messageId: String(update['update_id']),
    tgId: String(chat['id']),
    text: (message['text'] as string).trim(),
    timestamp: message['date'] as number,
  }];
}
