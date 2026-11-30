import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE = 'https://graph.facebook.com/v21.0';

function phoneNumberId(): string {
  const v = process.env['WA_PHONE_NUMBER_ID'];
  if (!v) throw new Error('Missing WA_PHONE_NUMBER_ID');
  return v;
}

function accessToken(): string {
  const v = process.env['WA_ACCESS_TOKEN'];
  if (!v) throw new Error('Missing WA_ACCESS_TOKEN');
  return v;
}

function appSecret(): string {
  const v = process.env['WA_APP_SECRET'];
  if (!v) throw new Error('Missing WA_APP_SECRET');
  return v;
}

export function verifySignature(rawBody: string, sigHeader: string | undefined): boolean {
  if (!sigHeader) return false;
  const expected = `sha256=${createHmac('sha256', appSecret()).update(rawBody).digest('hex')}`;
  if (expected.length !== sigHeader.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(sigHeader));
}

export async function sendText(to: string, text: string): Promise<void> {
  const res = await fetch(`${BASE}/${phoneNumberId()}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: text },
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`WhatsApp send failed ${res.status}: ${body}`);
  }
}

export function markRead(messageId: string): Promise<void> {
  return fetch(`${BASE}/${phoneNumberId()}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
    }),
  }).then(() => undefined);
}

export interface InboundMessage {
  messageId: string;
  waId: string;      // sender's E.164 phone
  text: string;
  timestamp: number;
}

export function parseWebhook(body: unknown): InboundMessage[] {
  const messages: InboundMessage[] = [];
  const entries = (body as { entry?: unknown[] }).entry ?? [];
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes ?? [];
    for (const change of changes) {
      const value = (change as { value?: unknown }).value as Record<string, unknown> | undefined;
      if (!value) continue;
      const msgs = (value['messages'] as unknown[] | undefined) ?? [];
      for (const m of msgs) {
        const msg = m as Record<string, unknown>;
        if (msg['type'] !== 'text') continue;
        const text = ((msg['text'] as Record<string, unknown>)?.['body'] as string) ?? '';
        const contacts = (value['contacts'] as unknown[] | undefined) ?? [];
        const waId = ((contacts[0] as Record<string, unknown>)?.['wa_id'] as string) ?? (msg['from'] as string);
        messages.push({
          messageId: msg['id'] as string,
          waId: `+${waId.replace(/^\+/, '')}`,
          text: text.trim(),
          timestamp: Number(msg['timestamp']),
        });
      }
    }
  }
  return messages;
}
