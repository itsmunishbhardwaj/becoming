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

function groqApiKey(): string {
  const key = process.env['GROQ_API_KEY'] ?? process.env['CARTER_LLM_API_KEY'];
  if (!key) throw new Error('GROQ_API_KEY not set');
  return key;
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

async function getFilePath(fileId: string): Promise<string> {
  const res = await fetch(`${BASE}/bot${botToken()}/getFile?file_id=${fileId}`);
  if (!res.ok) throw new Error(`getFile failed ${res.status}`);
  const json = await res.json() as { result: { file_path: string } };
  return json.result.file_path;
}

async function downloadFile(filePath: string): Promise<Buffer> {
  const res = await fetch(`${BASE}/file/bot${botToken()}/${filePath}`);
  if (!res.ok) throw new Error(`downloadFile failed ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function transcribeVoice(fileId: string): Promise<string> {
  const filePath = await getFilePath(fileId);
  const audioBuffer = await downloadFile(filePath);

  const fileName = filePath.split('/').pop() ?? 'voice.oga';
  const form = new globalThis.FormData();
  form.append('file', new Blob([new Uint8Array(audioBuffer)], { type: 'audio/ogg' }), fileName);
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'text');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqApiKey()}` },
    body: form,
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Whisper transcription failed ${res.status}: ${body}`);
  }

  return (await res.text()).trim();
}

export interface InboundMessage {
  messageId: string;
  tgId: string;
  text: string;
  timestamp: number;
  voiceFileId?: string;
}

export function parseUpdate(body: unknown): InboundMessage[] {
  const update = body as Record<string, unknown>;

  if (update['callback_query']) {
    const cq = update['callback_query'] as Record<string, unknown>;
    const from = cq['from'] as Record<string, unknown>;
    const tgId = String(from['id']);
    // Answer the callback query to clear the spinner (fire-and-forget)
    void fetch(`https://api.telegram.org/bot${botToken()}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: cq['id'] }),
    });
    return [{
      messageId: `cq-${String(cq['id'])}`,
      tgId,
      text: (cq['data'] as string | undefined) ?? '',
      timestamp: Date.now() / 1000,
    }];
  }

  const message = update['message'] as Record<string, unknown> | undefined;
  if (!message) return [];
  const chat = message['chat'] as Record<string, unknown>;
  const tgId = String(chat['id']);
  const messageId = String(update['update_id']);
  const timestamp = message['date'] as number;

  if (typeof message['text'] === 'string') {
    return [{ messageId, tgId, text: message['text'].trim(), timestamp }];
  }

  if (message['voice'] || message['audio']) {
    const obj = (message['voice'] ?? message['audio']) as Record<string, unknown>;
    const fileId = obj['file_id'] as string;
    return [{ messageId, tgId, text: '', voiceFileId: fileId, timestamp }];
  }

  return [];
}
